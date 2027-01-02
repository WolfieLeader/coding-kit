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
                      make verify. It runs without a shell, so put more than one command in a script of your own.
                      The status names it for everyone who can read the repository, so it can hold no secret

HEAD has to be on origin, with no uncommitted changes and no files that git doesn't know. When its pull request is
stacked on another branch, that branch has to be in HEAD and its top commit signed off, or passed by the check "Verify"
of CI. The checks get the commit of that branch as $VERIFY_BASE, or else the default branch of the repository. They also
get CI=1, so that verify.ts fails when a tool is missing, and doesn't skip its check.

It exits with 1 when the checks fail, and with 2 when it could not sign off. Only a person should run it, and no git hook.
`;

const SIGNOFF = "signoff";
/**
 * The job in CI that says that the checks of a branch below passed, as `verify.yml` of the kit names it. When yours has
 * another name, such as `Check`, write that here: GitHub tells capital letters from small ones, and finds nothing else.
 */
export const CI_CHECK = "Verify";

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
const MAX_COMMAND = 80;

/** Who ran what: the default command, or the one of `--verify`. */
export function describeStatus(name: string, command = "local verify"): string {
  const plain = (text: string): string => text.replace(/\p{Cc}+/gu, " ").trim();
  const ran = plain(command);
  const what = `: ${ran.length > MAX_COMMAND ? `${ran.slice(0, MAX_COMMAND)}…` : ran} passed`;
  return `${plain(name).slice(0, MAX_DESCRIPTION - what.length)}${what}`;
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

/** HEAD, when the files are as it has them, and no others are here: else the checks would read something else. */
function cleanHead(repo: Repo): string {
  const head = git(repo, "rev-parse", "--verify", "HEAD^{commit}");
  if (!isTrue(repo, "diff", "--quiet", "HEAD", "--") || !isTrue(repo, "diff", "--cached", "--quiet", "--")) {
    throw new Error("uncommitted changes to tracked files: commit them, so the checks read what is signed off");
  }
  const unknown = git(repo, "ls-files", "--others", "--exclude-standard", "--directory", "--no-empty-directory");
  if (unknown !== "") {
    throw new Error(
      `files that git doesn't know: ${unknown.split("\n").join(", ")}. The checks may read them, so commit them, or name your own scratch files in .git/info/exclude`,
    );
  }
  return head;
}

/** Who signs off. Git ends with 1, and says nothing, when it has no name. */
function readName({ root, env }: Repo): string {
  const name = spawnSync("git", ["config", "user.name"], { cwd: root, env, encoding: "utf8" }).stdout.trim();
  if (name === "") throw new Error("git config user.name is not set; set it before signing off");
  return name;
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

/**
 * The checks compare with this branch and read only what is new, so what is below has to have passed them too. Gives back
 * its commit: the name alone could mean a local branch `origin/…` as well, and it can move while the checks run.
 */
function requireSignedBase(repo: Repo, slug: string, base: string): string {
  const name = `origin/${base}`;
  const ref = `refs/remotes/${name}`;
  git(repo, "fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${base}:${ref}`);
  const top = git(repo, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
  if (!isTrue(repo, "merge-base", "--is-ancestor", top, "HEAD")) {
    throw new Error(`${name} has commits that HEAD doesn't: rebase on it, or merge it`);
  }
  const commit = `repos/${slug}/commits/${top}`;
  const isPassed = listFrom(repo, `${commit}/status?per_page=100`, "statuses").some(
    (status) =>
      field(status, "state") === "success" && [SIGNOFF, CI_CHECK].some((of) => of === field(status, "context")),
  );
  if (isPassed) return top;
  // A job of GitHub Actions is a check run, and no status.
  const query = `check_name=${encodeURIComponent(CI_CHECK)}&per_page=100`;
  const runs = listFrom(repo, `${commit}/check-runs?${query}`, "check_runs");
  if (runs.length > 0 && runs.every((check) => field(check, "conclusion") === "success")) return top;
  throw new Error(
    `${name} is not signed off, and no check "${CI_CHECK}" passed there: check that branch out and sign it off`,
  );
}

/** The program and its arguments. By default, what the `pre-push` hook runs. */
function readCommand(repo: Repo, command: string | undefined): readonly string[] {
  const has = (file: string): boolean => existsSync(path.join(repo.root, file));
  if (command !== undefined) {
    // To a shell, a second line is a second command. Here it would be arguments of the first one.
    if (/\p{Cc}/u.test(command)) {
      throw new Error("--verify takes one line without control characters: put several commands in a script");
    }
    // As an argument of the first program, the `&&` in `pnpm lint && pnpm test` would drop the tests.
    if (/[;&|<>()$`"'\\]/.test(command)) {
      throw new Error("--verify runs without a shell: put quotes, variables and several commands in a script");
    }
    return command.split(" ").filter(Boolean);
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
  const ran = options.verify === undefined ? undefined : [program, ...rest].join(" ");
  const description = describeStatus(readName(repo), ran);
  const from = isStacked ? requireSignedBase(repo, slug, base) : `refs/remotes/origin/${base}`;

  // Without `CI`, verify.ts skips a check whose tool isn't installed, and still passes.
  const checkEnv = { ...repo.env, CI: "1", VERIFY_BASE: from };
  const { status, error, signal } = spawnSync(program, rest, { cwd: repo.root, env: checkEnv, stdio: "inherit" });
  if (error !== undefined) throw new Error(`the checks didn't run: ${error.message}`);
  if (status !== 0) {
    console.error(`signoff: the checks failed (${String(status ?? signal)}), so nothing is signed off`);
    return 1;
  }
  // A run can take minutes, and can fix files or leave new ones.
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
