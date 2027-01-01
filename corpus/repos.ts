import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { withSuiteLock } from "../kits/repo/verify/suite-lock.ts";
import { type CodingKitConfigOptions, defineCodingKitConfig } from "../kits/typescript/coding-kit/src/index.ts";

export type Repo = { readonly repo: string; readonly sha: string; readonly files: number };
/** `exclude`: files and folders that its own team would not lint, since a tool wrote them or they are copies. */
export type SourceRepo = Repo & { readonly exclude?: readonly string[] };
export type TypeScriptRepo = SourceRepo & { readonly config: CodingKitConfigOptions };
export type GoRepo = Repo & { readonly role: string; readonly modules: readonly string[] };
export type PythonRepo = SourceRepo;
export type RustRepo = SourceRepo;

export const CACHE = process.env["CORPUS_CACHE"] ?? join(homedir(), ".cache", "coding-kit-corpus");

export const REPOS = JSON.parse(readFileSync(join(import.meta.dirname, "repos.json"), "utf8")) as {
  readonly typescript: readonly TypeScriptRepo[];
  readonly go: readonly GoRepo[];
  readonly python: readonly PythonRepo[];
  readonly rust: readonly RustRepo[];
};

/** Count a repository once even when several package overrides enable the same rule. */
const enabledFiles = new Map<string, number>();
for (const { config, files } of REPOS.typescript) {
  const resolved = defineCodingKitConfig(config);
  const enabled = new Set<string>();
  for (const entry of [resolved, ...(resolved.overrides ?? [])]) {
    for (const [name, value] of Object.entries(entry.rules ?? {})) {
      const level = Array.isArray(value) ? value[0] : value;
      if (name.startsWith("coding-kit/") && level !== "off" && level !== "allow" && level !== 0)
        enabled.add(name.slice("coding-kit/".length));
    }
  }
  for (const rule of enabled) enabledFiles.set(rule, (enabledFiles.get(rule) ?? 0) + files);
}

/** The rules that `cargo coding-kit` leaves off: `OPTIONAL` in kits/rust/analyzers/src/rules/mod.rs. */
const RUST_OPTIONAL: readonly string[] = [
  "blocking-in-async",
  "detached-spawn",
  "unbounded-channel",
  "write-needs-where",
];

const pythonTotal = REPOS.python.reduce((sum, repo) => sum + repo.files, 0);
const rustTotal = REPOS.rust.reduce((sum, repo) => sum + repo.files, 0);

export const FILES = {
  typescript: {
    total: REPOS.typescript.reduce((sum, repo) => sum + repo.files, 0),
    enabled: (rule: string) => enabledFiles.get(rule) ?? 0,
  },
  go: {
    total: REPOS.go.reduce((sum, repo) => sum + repo.files, 0),
    // httperrortext returns before inspecting any file in a CLI. The other rules read them all.
    enabled: (rule: string) =>
      REPOS.go.reduce((sum, { files, role }) => (rule === "httperrortext" && role === "cli" ? sum : sum + files), 0),
  },
  python: {
    total: pythonTotal,
    enabled: (_rule: string) => pythonTotal,
  },
  rust: {
    total: rustTotal,
    enabled: (rule: string) => (RUST_OPTIONAL.includes(rule) ? 0 : rustTotal),
  },
};

const ALL_REPOS: readonly Repo[] = [...REPOS.typescript, ...REPOS.go, ...REPOS.python, ...REPOS.rust];

const exec = promisify(execFile);

function checkoutDir({ repo, sha }: Repo, cache = CACHE): string {
  return join(cache, repo, sha);
}

/** What `lint.ts` writes for each checkout of the kit: a Go binary of 13 MB, and an Oxlint config in each repository. */
const BINARY_RE = /^coding-kit(?:-[0-9a-f]{8})?$/;
const CONFIG_RE = /^oxlint\.corpus(?:-[0-9a-f]{8}(?:-\d+)?)?\.config\.mts$/;
/** A checkout, with the lock and the unfinished copies that a run which was killed leaves beside it. */
const CHECKOUT_RE = /^([0-9a-f]{40})(\.(?:lock|tmp-).*)?$/;
const DAY = 24 * 60 * 60 * 1000;
/** Longer than any run, so nothing that another one still uses goes. A checkout that comes back writes its own again. */
const LEFTOVER_AGE = DAY;
/** Another branch may pin another commit, so one that this branch doesn't know stays for a week after its last run. */
const UNPINNED_AGE = 7 * DAY;

function folders(path: string): string[] {
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => join(path, name));
}

/** Checkouts of commits that `repos.json` no longer names, and what killed runs left beside any checkout. */
function pruneCheckouts(cache: string): void {
  const pinned = new Set(ALL_REPOS.map((repo) => checkoutDir(repo, cache)));
  for (const repo of folders(cache).flatMap(folders)) {
    for (const name of readdirSync(repo)) {
      const path = join(repo, name);
      const [match, , leftover] = CHECKOUT_RE.exec(name) ?? [];
      if (match === undefined || pinned.has(path)) continue;
      const used = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity;
      const age = leftover === undefined ? UNPINNED_AGE : LEFTOVER_AGE;
      if (used < Date.now() - age) rmSync(path, { recursive: true, force: true });
    }
  }
}

/** Without this, the cache keeps the binary of each worktree and every commit that was ever pinned. */
export function pruneCache(cache = CACHE): void {
  if (existsSync(cache)) pruneCheckouts(cache);
  const repos = ALL_REPOS.map((repo) => [checkoutDir(repo, cache), CONFIG_RE] as const);
  for (const [folder, leftover] of [[cache, BINARY_RE] as const, ...repos]) {
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder).filter((entry) => leftover.test(entry))) {
      const path = join(folder, name);
      const written = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity;
      if (written < Date.now() - LEFTOVER_AGE) rmSync(path, { force: true });
    }
  }
}

/** Long enough for another run to fetch the largest repository. */
const CHECKOUT_WAIT = 10 * 60 * 1000;

/**
 * The repository at its pinned commit, fetched once, with nothing in it that an earlier run changed.
 * Runs share the cache, so one at a time prepares a checkout, and a new one shows up only when it is whole.
 */
export async function checkout(repo: Repo): Promise<string> {
  const dir = checkoutDir(repo);
  mkdirSync(dirname(dir), { recursive: true });
  await withSuiteLock(
    { name: `${repo.repo} checkout`, lockPath: `${dir}.lock`, timeoutMs: CHECKOUT_WAIT },
    async () => {
      // Git moves HEAD last, so a checkout that was cut off still has another one.
      const head = await git(dir, "rev-parse", "HEAD").catch(() => undefined);
      if (head?.stdout.trim() === repo.sha) await restore(dir);
      else await fetchInto(dir, repo);
      const now = new Date();
      utimesSync(dir, now, now); // `pruneCache` reads when a checkout was last used.
    },
  );
  return realpathSync(dir);
}

function git(dir: string, ...args: readonly string[]): Promise<{ readonly stdout: string }> {
  return exec("git", ["-C", dir, ...args]);
}

/** Another run may be linting here, so its Oxlint config stays, and Git writes no file that is right already. */
async function restore(dir: string): Promise<void> {
  await git(dir, "reset", "--quiet", "--hard");
  await git(dir, "clean", "--quiet", "-ffdx", "-e", "oxlint.corpus*.config.mts");
}

async function fetchInto(dir: string, { repo, sha }: Repo): Promise<void> {
  const fresh = mkdtempSync(`${dir}.tmp-`);
  try {
    await git(fresh, "init", "--quiet");
    for (let attempt = 1; ; attempt += 1) {
      try {
        await git(fresh, "fetch", "--quiet", "--depth=1", `https://github.com/${repo}`, sha);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        await delay(250 * attempt);
      }
    }
    await git(fresh, "checkout", "--quiet", "--force", "FETCH_HEAD");
    rmSync(dir, { recursive: true, force: true });
    renameSync(fresh, dir);
  } finally {
    rmSync(fresh, { recursive: true, force: true });
  }
}

function isExcluded(path: string, exclude: readonly string[]): boolean {
  return exclude.some((raw) => {
    const prefix = raw.replace(/\/+$/, "");
    return path === prefix || path.startsWith(`${prefix}/`);
  });
}

/**
 * Minimal folders and files to pass to an analyzer so every file in `files` is checked and none
 * under `exclude` is visited. Returns `["."]` when nothing is excluded.
 */
export function includedTargets(files: readonly string[], exclude: readonly string[] = []): string[] {
  if (exclude.length === 0) return ["."];
  const ancestors = new Set<string>();
  for (const raw of exclude) {
    const parts = raw.replace(/\/+$/, "").split("/");
    for (let i = 1; i < parts.length; i += 1) ancestors.add(parts.slice(0, i).join("/"));
  }
  const targets = new Set<string>();
  for (const file of files) {
    const parts = file.split("/");
    let i = 1;
    while (i < parts.length && ancestors.has(parts.slice(0, i).join("/"))) i += 1;
    targets.add(parts.slice(0, i).join("/"));
  }
  return [...targets].toSorted();
}

/**
 * Throws unless `files` in repos.json is how many files with these endings the folders of a checkout hold,
 * excluding any paths under `exclude`, and returns those tracked paths.
 */
export async function checkFiles(
  { repo, files }: Repo,
  dir: string,
  folders: readonly string[],
  endings: readonly string[],
  exclude: readonly string[] = [],
): Promise<string[]> {
  const { stdout } = await exec("git", ["-C", dir, "ls-files", "-z", "--", ...folders], {
    maxBuffer: 64 * 1024 * 1024,
  });
  const found = stdout
    .split("\0")
    .filter((path) => endings.some((ending) => path.endsWith(ending)) && !isExcluded(path, exclude));
  if (found.length !== files) throw new Error(`${repo} has ${String(found.length)} files: set "files" in repos.json`);
  return found;
}

/** The checked out file that `owner/repo/path` names. */
export function cachedFile(path: string): string {
  const repo = ALL_REPOS.find((candidate) => path.startsWith(`${candidate.repo}/`));
  if (repo === undefined) throw new Error(`No repository holds ${path}`);
  return join(checkoutDir(repo), path.slice(repo.repo.length + 1));
}
