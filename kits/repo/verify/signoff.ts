// Runs the checks of the repository on the commit that is checked out, and tells GitHub that they passed: with a commit
// status, `signoff`, that a branch rule can require in place of the same run in CI. It needs `gh`, and no extension of it.
//
// A person runs it. The status is posted with that person's login and nothing proves who typed the command, so agents
// must not (`claude/settings.json` stops them), and no git hook may: an agent's push would sign off its own work.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

type Env = Readonly<Record<string, string | undefined>>;

interface Repo {
  readonly root: string;
  readonly env: Env;
}

const USAGE = "usage: node scripts/signoff.ts [context] [--url <address>] [--commit <ref>] [--verify <command>]";

const HELP = `
Runs the checks on HEAD, and when they pass, posts a commit status to GitHub that says so.

  context             the name of the status: signoff, or signoff/e2e for e2e
  --url <address>     a page that the status links to, such as a report
  --commit <ref>      fails unless this is HEAD, which is the commit that the checks read
  --verify <command>  what to run in the root of the repository: node --run verify with a package.json, or else
                      make verify. It runs without a shell, so put more than one command in a script of your own

HEAD has to be on origin, with no uncommitted changes. When its pull request is stacked on another branch, that branch
has to be in HEAD and its top commit signed off, or "verified" by CI. The checks get that branch as $VERIFY_BASE, or else
the default branch of the repository.

It exits with 1 when the checks fail, and with 2 when it could not sign off. Only a person should run it, and no git hook.
`;

const SIGNOFF = "signoff";
/** What says that the checks of a branch below passed: this script, or the job of that name in CI. */
const CI = "verified";

/** The name of the status. Any other than `signoff` goes below it, so that none can pass for a check of CI. */
export function contextOf(name: string = SIGNOFF): string {
  if (!/^[a-z\d][\w.-]*(?:\/[a-z\d][\w.-]*)*$/i.test(name)) {
    throw new Error(`${JSON.stringify(name)} is no name for a status: use letters, digits and . _ - /`);
  }
  return name === SIGNOFF || name.startsWith(`${SIGNOFF}/`) ? name : `${SIGNOFF}/${name}`;
}

/** Everyone who can read the repository sees it, so it holds no login. */
export function addressOf(text: string): string {
  const url = URL.parse(text);
  if (url === null || !/^https?:$/.test(url.protocol) || `${url.username}${url.password}` !== "") {
    throw new Error("--url takes an http or https address, without a login in it");
  }
  return url.href;
}

/** `acme/shop` for an address of it on github.com, or nothing. */
export function slugOf(remote: string): string | undefined {
  const [, owner, name] =
    /^(?:(?:https|ssh):\/\/)?(?:[^@/\s]+@)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote) ?? [];
  return owner === undefined || name === undefined ? undefined : `${owner}/${name}`;
}

/** GitHub refuses a longer one. */
const MAX_DESCRIPTION = 140;

export function describeStatus(name: string): string {
  const what = ": local verify passed";
  return `${name.slice(0, MAX_DESCRIPTION - what.length)}${what}`;
}

function run({ root, env }: Repo, program: string, args: readonly string[]): string {
  const res = spawnSync(program, args, { cwd: root, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) {
    throw new Error(`${program} ${args.join(" ")} failed: ${res.error?.message ?? res.stderr.trim()}`);
  }
  return res.stdout.trim();
}

const git = (repo: Repo, ...args: readonly string[]): string => run(repo, "git", args);
const isTrue = ({ root, env }: Repo, ...args: readonly string[]): boolean =>
  spawnSync("git", args, { cwd: root, env }).status === 0;

const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;

/** Reads a list from GitHub: the answer, or the field of it with this name. */
function listFrom(repo: Repo, endpoint: string, name?: string): readonly unknown[] {
  const answer: unknown = JSON.parse(run(repo, "gh", ["api", endpoint]));
  const list = name === undefined ? answer : field(answer, name);
  if (!Array.isArray(list)) throw new Error(`gh api ${endpoint} gave no list`);
  return list;
}

/** The repository that this folder is in. Git's own variables, which a hook has, would lead the checks to another one. */
function findRepo(cwd: string, env: Env): Repo {
  const local = new Set(git({ root: cwd, env }, "rev-parse", "--local-env-vars").split("\n"));
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => !local.has(name)));
  return { root: git({ root: cwd, env: own }, "rev-parse", "--show-toplevel"), env: own };
}

/** HEAD, when the tracked files are as it has them: else the checks would read something else. */
function cleanHead(repo: Repo): string {
  const head = git(repo, "rev-parse", "--verify", "HEAD^{commit}");
  if (!isTrue(repo, "diff", "--quiet", "HEAD", "--") || !isTrue(repo, "diff", "--cached", "--quiet", "--")) {
    throw new Error("uncommitted changes to tracked files: commit them, so the checks read what is signed off");
  }
  return head;
}

function requirePushed(repo: Repo, head: string): void {
  const isPushed = (): boolean => git(repo, "branch", "-r", "--list", "origin/*", "--contains", head) !== "";
  if (isPushed()) return;
  git(repo, "fetch", "--quiet", "origin");
  if (!isPushed()) throw new Error(`${head.slice(0, 12)} is not on origin: push it first`);
}

/** The branch to compare with: the one that the pull request of HEAD merges into, or else the default one. */
function findBase(repo: Repo, slug: string, head: string): { readonly base: string; readonly isStacked: boolean } {
  const main = run(repo, "gh", ["api", `repos/${slug}`, "--jq", ".default_branch"]);
  // GitHub lists each pull request that holds the commit, also those above it in a stack.
  const pulls = listFrom(repo, `repos/${slug}/commits/${head}/pulls?per_page=100`).filter(
    (pull) => field(pull, "state") === "open" && field(field(pull, "head"), "sha") === head,
  );
  const [base, ...others] = new Set(pulls.map((pull) => field(field(pull, "base"), "ref")));
  // The status counts for all of them. Against the default branch, the checks read what any of them would.
  return typeof base !== "string" || others.length > 0 || base === main
    ? { base: main, isStacked: false }
    : { base, isStacked: true };
}

/** The checks compare with this branch and read only what is new, so what is below has to have passed them too. */
function requireSignedBase(repo: Repo, slug: string, base: string): void {
  const name = `origin/${base}`;
  git(repo, "fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${base}:refs/remotes/${name}`);
  if (!isTrue(repo, "merge-base", "--is-ancestor", name, "HEAD")) {
    throw new Error(`${name} has commits that HEAD doesn't: rebase on it, or merge it`);
  }
  const commit = `repos/${slug}/commits/${git(repo, "rev-parse", "--verify", `${name}^{commit}`)}`;
  const isPassed = listFrom(repo, `${commit}/status?per_page=100`, "statuses").some(
    (status) => field(status, "state") === "success" && [SIGNOFF, CI].some((of) => of === field(status, "context")),
  );
  if (isPassed) return;
  // A job of GitHub Actions is a check run, and no status.
  const runs = listFrom(repo, `${commit}/check-runs?check_name=${CI}&per_page=100`, "check_runs");
  if (runs.length > 0 && runs.every((check) => field(check, "conclusion") === "success")) return;
  throw new Error(
    `${name} is not signed off, and no check "${CI}" passed there: check that branch out and sign it off`,
  );
}

/** The program and its arguments. By default, what the `pre-push` hook runs. */
function readCommand(repo: Repo, command: string | undefined): readonly string[] {
  const has = (file: string): boolean => existsSync(path.join(repo.root, file));
  if (command !== undefined) {
    // As an argument of the first program, the `&&` in `pnpm lint && pnpm test` would drop the tests.
    if (/[;&|<>()$`"'\\]/.test(command)) {
      throw new Error("--verify runs without a shell: put quotes, variables and several commands in a script");
    }
    return command.split(/\s+/).filter((word) => word !== "");
  }
  if (has("package.json")) return ["node", "--run", "verify"];
  if (!has("Makefile")) throw new Error("neither package.json nor Makefile is here, so nothing checks this commit");
  if (has("verify")) {
    const { stdout } = spawnSync("make", ["-pnq", "verify"], { cwd: repo.root, env: repo.env, encoding: "utf8" });
    if (!/^\.PHONY:(?:.* )?verify(?: |$)/m.test(stdout)) {
      throw new Error("a file or folder named verify keeps make from running the target: add .PHONY: verify");
    }
  }
  return ["make", "verify"];
}

function readOptions(args: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      url: { type: "string" },
      commit: { type: "string" },
      verify: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (positionals.length > 1) throw new Error("it takes one context");
  return {
    ...values,
    context: contextOf(positionals[0]),
    target: values.url === undefined ? [] : ["-f", `target_url=${addressOf(values.url)}`],
  };
}

/** Signs HEAD off, and gives back the exit code. */
function signoff(args: readonly string[], cwd: string, env: Env): number {
  const options = readOptions(args);
  if (options.help) {
    console.log(`${USAGE}\n${HELP}`);
    return 0;
  }
  const repo = findRepo(cwd, env);
  const [program, ...rest] = readCommand(repo, options.verify);
  if (program === undefined) throw new Error("--verify names no program");

  const head = cleanHead(repo);
  const { commit } = options;
  if (commit !== undefined && git(repo, "rev-parse", "--verify", "--end-of-options", `${commit}^{commit}`) !== head) {
    throw new Error(`${commit} is not HEAD: check it out, since the checks read the files that are here`);
  }
  requirePushed(repo, head);
  const slug =
    slugOf(git(repo, "remote", "get-url", "origin")) ??
    run(repo, "gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
  const { base, isStacked } = findBase(repo, slug, head);
  if (isStacked) requireSignedBase(repo, slug, base);
  const description = describeStatus(git(repo, "config", "user.name"));
  const unknown = git(repo, "ls-files", "--others", "--exclude-standard", "--directory", "--no-empty-directory")
    .split("\n")
    .filter(Boolean);
  for (const file of unknown) console.error(`warning: not in this commit, and the checks may read it: ${file}`);

  const verify = { cwd: repo.root, env: { ...repo.env, VERIFY_BASE: `origin/${base}` }, stdio: "inherit" } as const;
  const { status, error, signal } = spawnSync(program, rest, verify);
  if (error !== undefined) throw new Error(`the checks didn't run: ${error.message}`);
  if (status !== 0) {
    console.error(`signoff: the checks failed (${String(status ?? signal)}), so nothing is signed off`);
    return 1;
  }
  // A run can take minutes, and can fix files.
  if (cleanHead(repo) !== head) throw new Error("HEAD moved while the checks ran: run it again");

  const post = ["api", "-X", "POST", `repos/${slug}/statuses/${head}`, "-f", "state=success"];
  run(repo, "gh", [...post, "-f", `context=${options.context}`, "-f", `description=${description}`, ...options.target]);
  console.log(`ok: ${options.context} on ${head.slice(0, 12)} of ${slug}`);
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = signoff(process.argv.slice(2), process.cwd(), process.env);
  } catch (error: unknown) {
    console.error(`signoff: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
