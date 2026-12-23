import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export type Repo = { readonly repo: string; readonly sha: string; readonly files: number };
export type TypeScriptRepo = Repo & { readonly config: object };
export type GoRepo = Repo & { readonly role: string; readonly modules: readonly string[] };

export const CACHE = process.env["CORPUS_CACHE"] ?? join(homedir(), ".cache", "coding-kit-corpus");

export const REPOS = JSON.parse(readFileSync(join(import.meta.dirname, "repos.json"), "utf8")) as {
  readonly typescript: readonly TypeScriptRepo[];
  readonly go: readonly GoRepo[];
};

const exec = promisify(execFile);

function checkoutDir({ repo, sha }: Repo): string {
  return join(CACHE, repo, sha);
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
    await git("fetch", "--quiet", "--depth=1", `https://github.com/${repo.repo}`, repo.sha);
    await git("checkout", "--quiet", "--force", "FETCH_HEAD");
  }
  return realpathSync(dir);
}

/** Throws unless `files` in repos.json is how many files with these endings the folders of a checkout hold. */
export async function checkFiles(
  { repo, files }: Repo,
  dir: string,
  folders: readonly string[],
  endings: readonly string[],
): Promise<void> {
  const { stdout } = await exec("git", ["-C", dir, "ls-files", "--", ...folders], {
    maxBuffer: 64 * 1024 * 1024,
  });
  const found = stdout
    .split("\n")
    .filter((path) => endings.some((ending) => path.endsWith(ending))).length;
  if (found !== files)
    throw new Error(`${repo} has ${String(found)} files: set "files" in repos.json`);
}

/** The checked out file that `owner/repo/path` names. */
export function cachedFile(path: string): string {
  const repo = [...REPOS.typescript, ...REPOS.go].find((candidate) =>
    path.startsWith(`${candidate.repo}/`),
  );
  if (repo === undefined) throw new Error(`No repository holds ${path}`);
  return join(checkoutDir(repo), path.slice(repo.repo.length + 1));
}
