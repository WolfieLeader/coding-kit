import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { type CodingKitConfigOptions, defineCodingKitConfig } from "../kits/typescript/coding-kit/src/index.ts";

export type Repo = { readonly repo: string; readonly sha: string; readonly files: number };
export type TypeScriptRepo = Repo & { readonly config: CodingKitConfigOptions };
export type GoRepo = Repo & { readonly role: string; readonly modules: readonly string[] };
export type SourceRepo = Repo & { readonly exclude?: readonly string[] };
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

const pythonTotal = REPOS.python.reduce((sum, repo) => sum + repo.files, 0);
const rustTotal = REPOS.rust.reduce((sum, repo) => sum + repo.files, 0);

export const FILES = {
  typescript: {
    total: REPOS.typescript.reduce((sum, repo) => sum + repo.files, 0),
    enabled: (rule: string) => enabledFiles.get(rule) ?? 0,
  },
  go: {
    total: REPOS.go.reduce((sum, repo) => sum + repo.files, 0),
    // httperrortext returns before inspecting any file in a CLI.
    enabled: (rule: string) =>
      REPOS.go.reduce((sum, { files, role }) => (rule === "httperrortext" && role === "cli" ? sum : sum + files), 0),
  },
  python: {
    total: pythonTotal,
    enabled: (_rule: string) => pythonTotal,
  },
  rust: {
    total: rustTotal,
    enabled: (_rule: string) => rustTotal,
  },
};

const ALL_REPOS: readonly Repo[] = [...REPOS.typescript, ...REPOS.go, ...REPOS.python, ...REPOS.rust];

const exec = promisify(execFile);

function checkoutDir({ repo, sha }: Repo, cache = CACHE): string {
  return join(cache, repo, sha);
}

/** What `lint.ts` writes for each checkout of the kit: a Go binary of 13 MB, and an Oxlint config in each repository. */
const BINARY_RE = /^coding-kit(?:-[0-9a-f]{8})?$/;
const CONFIG_RE = /^oxlint\.corpus(?:-[0-9a-f]{8})?\.config\.mts$/;
/** Longer than any run, so nothing that another one still uses goes. A checkout that comes back writes its own again. */
const LEFTOVER_AGE = 24 * 60 * 60 * 1000;

/** Without this, each worktree that ever ran the corpus or the invariants keeps its binary. */
export function pruneCache(cache = CACHE): void {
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

/** The repository at its pinned commit, fetched once. */
export async function checkout(repo: Repo): Promise<string> {
  const dir = checkoutDir(repo);
  const git = (...args: string[]): Promise<{ readonly stdout: string }> => exec("git", ["-C", dir, ...args]);
  // Git moves HEAD last, so a checkout that was cut off still has another one.
  const head = await git("rev-parse", "HEAD").catch(() => undefined);
  if (head?.stdout.trim() !== repo.sha) {
    mkdirSync(dir, { recursive: true });
    await git("init", "--quiet");
    for (let attempt = 1; ; attempt += 1) {
      try {
        await git("fetch", "--quiet", "--depth=1", `https://github.com/${repo.repo}`, repo.sha);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        await delay(250 * attempt);
      }
    }
    await git("checkout", "--quiet", "--force", "FETCH_HEAD");
  }
  return realpathSync(dir);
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
