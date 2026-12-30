import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import repo from "../../../.claude/settings.json" with { type: "json" };
import template from "./settings.json" with { type: "json" };

// https://code.claude.com/docs/en/permissions ("Wildcard patterns"): `*` stands in for any
// text, and a trailing ` *` that is the rule's only wildcard also matches the bare command.
function matches(rule: string, command: string): boolean {
  const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1];
  if (pattern === undefined) return false;
  const parts = pattern.split("*").map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`));
  const bare = parts.length === 2 && pattern.endsWith(" *");
  return new RegExp(bare ? `^${parts[0]?.slice(0, -1)}(?: .*)?$` : `^${parts.join(".*")}$`, "s").test(command);
}

/**
 * Whether the settings keep Claude, working in `cwd`, from reading a file. A rule is a gitignore pattern: `//` starts
 * at the root of the disk, and anything else at `cwd`. The last relative rule that matches wins, and one that starts
 * with `!` lets the file through: https://code.claude.com/docs/en/permissions ("Read and Edit").
 */
function isReadDenied({ permissions }: Settings, path: string, cwd = "/work/app"): boolean {
  let isDenied = false;
  for (const rule of permissions.deny) {
    const [, bang, root, glob] = /^Read\((!?)(\/\/)?((?!~).+)\)$/.exec(rule) ?? [];
    if (glob === undefined) continue;
    const source = glob
      .split(/(\*\*\/|\*)/)
      .map((part) => (part === "**/" ? "(?:.*/)?" : part === "*" ? "[^/]*" : RegExp.escape(part)))
      .join("");
    const from = root === undefined ? `${cwd}/` : "/";
    if (!path.startsWith(from) || !new RegExp(`^${source}$`).test(path.slice(from.length))) continue;
    if (root !== undefined) return true;
    isDenied = bang === "";
  }
  return isDenied;
}

type Settings = Pick<typeof template, "hooks"> & {
  readonly permissions: { readonly deny: readonly string[]; readonly ask: readonly string[] };
};
type Hook = Settings["hooks"]["PreToolUse"][number]["hooks"][number];

const LOSES_WORK =
  "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.";

const CHECKOUT_LOSES_WORK =
  "git checkout with a file or --force throws away changes that no commit has: commit them first. To change to a branch, use git switch.";

const ROOT = join(import.meta.dirname, "../../..");
/** Half the time of a hook goes to reading its TypeScript, which is the same for each of the 1,000 runs here. */
const COMPILED = mkdtempSync(join(tmpdir(), "coding-kit-compiled-"));
afterAll(() => {
  rmSync(COMPILED, { recursive: true, force: true });
});

/** The hooks that see a shell command before it runs. */
function bashHandlers({ hooks }: Settings): readonly Hook[] {
  return hooks.PreToolUse.filter(({ matcher }) => matcher === "Bash").flatMap((group) => group.hooks);
}

/** The programs that they run, each once: an `if` holds one rule, so a program that reads two commands has two hooks. */
function bashHooks(settings: Settings): readonly Hook[] {
  return [...new Map(bashHandlers(settings).map((hook) => [hook.args.join(" "), hook])).values()];
}

/** Whether Claude asks before it changes a file of the project: `/` starts a rule at the project's top folder. */
function isEditAsked({ permissions }: Settings, path: string): boolean {
  return permissions.ask.some((rule) => {
    const glob = /^Edit\(\/((?!\/).+)\)$/.exec(rule)?.[1];
    return glob !== undefined && matchesGlob(path, glob);
  });
}

/**
 * Exit code 2 stops the command, and Claude reads what stderr says:
 * https://code.claude.com/docs/en/hooks ("Exit code 2 behavior per event").
 */
function argsOf(hook: Hook, root = ROOT): string[] {
  return hook.args.map((arg) => arg.replace(/^\$\{CLAUDE_PROJECT_DIR\}/, root));
}

function bashCall(command: string, cwd = ROOT): string {
  return JSON.stringify({ cwd, tool_name: "Bash", tool_input: { command } });
}

type Answer = { readonly status: number | null; readonly said: string };

async function runHookOn(hook: Hook, input: string, root = ROOT, env = process.env): Promise<Answer> {
  return new Promise((resolve) => {
    const options = { env: { ...env, NODE_COMPILE_CACHE: COMPILED }, timeout: 10_000 };
    const child = execFile(hook.command, argsOf(hook, root), options, (_error, _stdout, stderr) => {
      resolve({ status: child.exitCode, said: stderr.trim() });
    });
    // A hook that ends before it read everything closes the pipe, and its exit code says the rest.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

async function runHook(hook: Hook, command: string, root = ROOT): Promise<Answer> {
  const answer = await runHookOn(hook, bashCall(command), root);
  // It also says 2 when it read nothing, and then it says nothing about the command.
  expect(answer.said).not.toContain("can't read");
  return answer;
}

/** A hook that stops a command comes before every rule, and deny rules before ask rules, whatever their order. */
async function decide(settings: Settings, command: string): Promise<"deny" | "ask" | "neither"> {
  const hooks = bashHandlers(settings).filter((hook) => matches(hook.if, command));
  const ran = await Promise.all(hooks.map(async (hook) => runHook(hook, command)));
  // Any other code is a hook that broke. `onFailure` stops the command then, but not for what is in it.
  expect(ran.filter(({ status }) => status !== 0 && status !== 2)).toStrictEqual([]);
  if (ran.some(({ status }) => status === 2)) return "deny";
  const { permissions } = settings;
  if (permissions.deny.some((rule) => matches(rule, command))) return "deny";
  return permissions.ask.some((rule) => matches(rule, command)) ? "ask" : "neither";
}

describe("Claude Code settings template", () => {
  it("adds no attribution to a commit or a pull request", () => {
    expect(Object.values(template.attribution).filter(Boolean)).toStrictEqual([]);
  });

  it.each([
    ["the template", template],
    ["this repository", repo],
  ])("lists each Read exception after a relative rule it can carve from, in %s", (_, settings) => {
    // A `!` rule reads its pattern as relative and carves only from relative rules listed
    // before it: https://code.claude.com/docs/en/permissions ("Special characters and `!` negation").
    const reads = settings.permissions.deny.filter((rule) => rule.startsWith("Read("));
    for (const [index, rule] of reads.entries()) {
      if (!rule.startsWith("Read(!")) continue;
      expect(rule).not.toMatch(/^Read\(!(?:\/|~)/);
      expect(reads.slice(0, index).some((before) => !/^Read\((?:!|\/|~)/.test(before))).toBe(true);
    }
  });

  describe.each([
    ["the template", template],
    ["this repository", repo],
  ])("in %s", (_, settings) => {
    // Another worktree of the repository, and a folder that Claude Code was not started in.
    it.each(["/work/app/", "/work/app/packages/api/", "/work/app-fix/", "/work/app/.claude/worktrees/fix/", "/etc/x/"])(
      "keeps the secrets in %s closed",
      (folder) => {
        const secrets = [".env", ".env.local", ".env.production.local", ".env.staging", ".env.production"]
          .concat([".env.development", ".env.test", ".dev.vars", ".dev.vars.local", ".dev.vars.staging"])
          .concat([".dev.vars.production", "tls.pem", "AuthKey.p8", "cert.p12", "tls.key"])
          .concat([".pypirc", ".cargo/credentials.toml", ".cargo/credentials"])
          .concat(["terraform.tfstate", "terraform.tfstate.backup", "terraform.tfstate.1700000000.backup"])
          .concat([".vault-token", "kubeconfig", "id_dsa", "id_ecdsa_sk", "id_ed25519_sk"])
          .concat(["credentials.tfrc.json", ".my.cnf", ".s3cfg", "truststore.jks", "app.keystore", "key.ppk"])
          .concat([".secrets/api.txt", ".gem/credentials", ".claude/.credentials.json", ".codex/auth.json"]);
        expect(secrets.filter((name) => !isReadDenied(settings, folder + name))).toStrictEqual([]);
      },
    );

    it("denies reads of home-directory secret stores", () => {
      expect(settings.permissions.deny).toStrictEqual(
        expect.arrayContaining([
          "Read(~/.gnupg/**)",
          "Read(~/.password-store/**)",
          "Read(~/.config/gcloud/**)",
          "Read(~/.aws/sso/**)",
          "Read(~/.aws/cli/**)",
        ]),
      );
    });

    it.each(["/work/app/", "/work/app/packages/api/", "/work/app-fix/"])("leaves the examples in %s open", (folder) => {
      const examples = [
        ".env.example",
        ".env.local.example",
        ".env.sample",
        ".env.template",
        ".env.dist",
        ".env.tpl",
        ".dev.vars.example",
      ];
      const names = [...examples, "env.ts", ".environment", "keys.ts", "main.tf"];
      expect(names.filter((name) => isReadDenied(settings, folder + name))).toStrictEqual([]);
    });

    it("closes any other .env file of the project it was started in", () => {
      expect(isReadDenied(settings, "/work/app/.env.prod-eu")).toBe(true);
      expect(isReadDenied(settings, "/work/app/.dev.vars.eu")).toBe(true);
    });

    // Who changes these changes what stops them.
    it.each([
      [".claude/settings.json", true],
      [".claude/settings.local.json", true],
      [".claude/hooks/git-restore.mts", true],
      [".claude/hooks/lib/shell.mts", true],
      [".githooks/pre-push", true],
      [".claude/skills/review/SKILL.md", false],
      [".claude/agents/reviewer.md", false],
      ["src/settings.json", false],
      ["docs/.githooks.md", false],
    ])("asks before a change of %s: %s", (path, isAsked) => {
      expect(isEditAsked(settings, path)).toBe(isAsked);
    });

    // An option can follow what it is about.
    it.concurrent.each([
      ["git clean . -f", "deny"],
      ["git clean -d src -f", "deny"],
      ["git clean src --force", "deny"],
      ["git -C ../w clean src -f", "deny"],
      ["git branch old -D", "ask"],
      ["git branch -q old -D", "ask"],
      ["git branch --delete --force old", "ask"],
      ["git branch --force --delete old", "ask"],
      ["git branch old --delete --force", "ask"],
      ["git branch --delete old --force", "ask"],
      ["git -C ../w branch old -D", "ask"],
      ["git -C ../w branch --delete --force old", "ask"],
      ["git -C ../w branch old --force --delete", "ask"],
      ["git branch --delete merged", "neither"],
      ["git branch -d fix/force-Delete", "neither"],
      ["git branch -m old-D new", "neither"],
      ["git branch --list 'fix-D*'", "neither"],
      ["git branch --force main origin/main", "neither"],
      ["git clean src -n", "neither"],
      // Hook-parsed decisions: real flags are blocked, prose and read-only lookups pass.
      ['git commit -m "never use --no-verify or --hard"', "neither"],
      ["git commit -m --no-verify", "neither"],
      ["git commit --message --no-verify", "neither"],
      ['git commit -uno -m "fix: untracked files"', "neither"],
      ["git commit -mnote", "neither"],
      ['git commit -m "avoid -c core.hooksPath=/dev/null"', "neither"],
      ["git commit -- --no-verify", "neither"],
      ["git commit --no-verify -m x", "deny"],
      ["git commit -n -m x", "deny"],
      ["git commit -anm x", "deny"],
      ["git push --no-verify", "deny"],
      ["git push -n origin main", "neither"],
      ["git push -o +tag origin main", "neither"],
      ["git merge --no-verify main", "deny"],
      ["git merge --no-verify-signatures main", "neither"],
      ["git merge -n main", "neither"],
      ["git pull --no-verify", "deny"],
      ["git rebase --no-verify main", "deny"],
      ["git rebase -n main", "neither"],
      ["git am -n patch.mbox", "deny"],
      ["git config core.hooksPath /dev/null", "deny"],
      ["git config core.hooksPath .githooks", "deny"],
      ["git config core.hookspath /dev/null", "deny"],
      ["git -C ../w config core.hooksPath /dev/null", "deny"],
      ["git config --unset core.hooksPath", "deny"],
      ["git config --get core.hooksPath", "neither"],
      ["git config core.hooksPath", "neither"],
      ["git -c Core.HooksPath=/dev/null status", "deny"],
      ["git --config-env='includeIf.gitdir:/x=y/.path=V' commit -m x", "deny"],
      // Finding 1: arbitrary wrappers, function bodies, and multiple find -exec clauses.
      ["stdbuf -oL git reset --hard", "deny"],
      ["noglob git push --force", "deny"],
      ["caffeinate git clean -fdx", "deny"],
      ["caffeinate git stash clear", "deny"],
      ["mise exec -- git push --force", "deny"],
      ["direnv exec . git reset --hard", "deny"],
      ["pnpm exec git reset --hard", "deny"],
      ["docker compose exec app git reset --hard", "deny"],
      ["sudo -Eu root git reset --hard", "deny"],
      ["time -o f git reset --hard", "deny"],
      ["function f { git reset --hard; }; f", "deny"],
      ["find . -exec echo {} \\; -exec git checkout -- {} \\;", "deny"],
      // Round 3 Edge Case 1: wrapper argument named `git` or `*/git` must not hide the real `git` command.
      ["sudo -u git git reset --hard", "deny"],
      ["sudo -u git -H git push --force", "deny"],
      ["env -C /srv/git git clean -fdx", "deny"],
      ["docker exec -u git gitea git reset --hard", "deny"],
      ["docker compose exec git git reset --hard", "deny"],
      ["direnv exec /srv/git git reset --hard", "deny"],
      ["sudo -u git echo git reset --hard", "neither"],
      // Round 3 Edge Case 3: `fd -x`/`-X`/`--exec`/`--exec-batch` runs commands while plain `fd` searches.
      ["fd . -X git reset --hard", "deny"],
      ["fd -H f -x git checkout --", "deny"],
      ["fd -t d .git --exec git clean -fdx", "deny"],
      ["fd . --exec-batch git push --force", "deny"],
      ["fd -Hx git reset --hard", "deny"],
      ["fd git", "neither"],
      ["fd -H git reset", "neither"],
      ["fd -ex git reset --hard", "neither"],
      ["caffeinate gh api -X POST repos/o/r/git/refs", "deny"],
      ["function f { echo git reset --hard; }; f", "neither"],
      ["rg git -c core.hooksPath src/", "neither"],
      ["grep git reset --hard README.md", "neither"],
      // Finding 2: nested git commands, aliases, and clone -c.
      ["git submodule foreach --recursive git reset --hard", "deny"],
      ["git submodule foreach git clean -fdx", "deny"],
      ["git submodule foreach --recursive 'git reset --hard'", "deny"],
      ["git submodule foreach git status", "neither"],
      ["git bisect run git reset --hard", "deny"],
      ["git bisect run pnpm test", "neither"],
      ["git rebase --exec 'git commit --amend --no-verify --no-edit' main", "deny"],
      ["git rebase -x 'git reset --hard' main", "deny"],
      ["git rebase -ix 'git reset --hard' main", "deny"],
      ["git rebase -x 'pnpm test' main", "neither"],
      ["git -c alias.x='commit --no-verify' x -m y", "deny"],
      ["git -c alias.x='!git reset --hard' x", "deny"],
      ["git -c alias.x='reset' x --hard", "deny"],
      ["git -c alias.a=reset -c alias.b='a --hard' b", "deny"],
      ["git -c alias.a=status -c alias.b='a -sb' b", "neither"],
      ["git -c alias.a=a a", "neither"],
      ["git -c alias.st='status -sb' st", "neither"],
      ["git for-each-repo --config=x reset --hard", "deny"],
      ["git for-each-repo --config x -- -c core.hooksPath=/dev/null commit -m x", "deny"],
      ["git for-each-repo --config=x status", "neither"],
      ["git ci --no-verify -m x", "deny"],
      ['git ci -m "never use --no-verify"', "neither"],
      ["git clone -c core.hooksPath=/tmp/x https://example.com/repo.git", "deny"],
      ["git clone --config core.hooksPath=/tmp/x https://example.com/repo.git", "deny"],
      ["git clone --config=include.path=/tmp/x https://example.com/repo.git", "deny"],
      ["git clone -c core.autocrlf=false https://example.com/repo.git", "neither"],
      // Finding 3: git pull optional-value flags must not swallow --no-verify.
      ["git pull --recurse-submodules --no-verify", "deny"],
      ["git pull -j --no-verify", "deny"],
      ["git pull --jobs --no-verify", "deny"],
      // Finding 5: git restore --no-staged and --no-worktree toggling.
      ["git restore --staged --no-staged f", "deny"],
      ["git restore --no-worktree --worktree --staged f", "deny"],
      ["git restore --worktree --no-worktree --staged f", "neither"],
      ["git restore --staged --worktree --no-worktree f", "neither"],
      ["git restore --no-staged --staged f", "neither"],
      ["git restore --source main --staged f", "neither"],
      ["git restore --source=main --staged f", "neither"],
      ["git restore -s main --staged f", "neither"],
      ["git restore --staged --source main f", "neither"],
      ["git restore --staged -- src/a.ts -W", "neither"],
      ["git restore --source main f", "deny"],
      ["git restore -s --staged f", "deny"],
      ["git restore --source -S f", "deny"],
      ["git restore --source main --staged --worktree f", "deny"],
      ["gh api repos/example/app/git/refs/heads/main", "neither"],
      ["gh api /repos/example/app/git/refs/heads/main --jq .object.sha", "neither"],
      ["gh api repos/example/app/git/refs/tags", "neither"],
      ["gh api repos/example/app/git/refs -X GET -f per_page=10", "neither"],
      ["gh api repos/example/app/git/refs --method=GET -F per_page=10", "neither"],
      ["gh api repos/example/app/git/refs -f ref=refs/tags/v0.5.0 -f sha=abc", "deny"],
      ["gh api repos/example/app/git/refs -F ref=refs/tags/v0.5.0", "deny"],
      ["gh api -X POST /repos/example/app/git/refs --input ref.json", "deny"],
      ["gh api /repos/example/app/git/refs --input ref.json", "deny"],
      ["gh api -X DELETE /repos/example/app/git/refs/tags/v0.5.0", "deny"],
      ["gh api -X PATCH /repos/example/app/git/refs/heads/main -f sha=abc", "deny"],
      // Finding 4: gh api /git/refs fragment, percent-encoding, double-slash, and dynamic arg bypasses.
      ["gh api 'repos/o/r/git/refs#' -f ref=refs/tags/v9 -f sha=abc", "deny"],
      ["gh api 'repos/o/r/git/refs%2Ftags%2Fv1' -X DELETE", "deny"],
      ["gh api 'repos/o/r/git/%72efs' -X POST", "deny"],
      ["gh api 'repos/o/r/git//refs' -X POST", "deny"],
      ["gh api repos/o/r/git/refs/tags/v1 $FLAGS", "deny"],
      ["gh api $FLAGS repos/o/r/git/refs/tags/v1", "deny"],
      ["gh api $(echo repos/o/r/git/refs) -X POST", "deny"],
      ['cd "$(git rev-parse --show-toplevel)" && gh api "repos/$REPO/$PATH" -X POST', "deny"],
      ['gh api "repos/$REPO/git/$TARGET" -X POST', "deny"],
      ['cd "$(git rev-parse --show-toplevel)" && gh api "repos/$REPO/issues/12/../../$TARGET" -X POST', "deny"],
      // Round 3 Edge Case 2: safe `gh api` writes to non-git/refs resources with `$` in endpoint.
      ['gh api "repos/$REPO/issues/12/comments" -f body="Fixed in github actions"', "neither"],
      [
        'cd "$(git rev-parse --show-toplevel)" && gh api -X PATCH "repos/$REPO/issues/comments/$ID" -f body=ok',
        "neither",
      ],
      ['gh api "repos/$REPO/git/blobs" -f content=x', "neither"],
      ['gh api "repos/$OWNER/$REPO/git/trees" -f tree=x', "neither"],
      ['gh api "repos/$REPO/git/commits" -f message=x', "neither"],
      ["bun publish", "deny"],
      ["bun publish --access public", "deny"],
      ["bun --cwd packages/app publish", "deny"],
      ["bun test publish", "neither"],
      ["wrangler deploy", "ask"],
      ["wrangler deploy --env production", "ask"],
      ["wrangler pages deploy dist", "ask"],
      ["npx wrangler deploy", "ask"],
      ["npx wrangler@4 deploy --env prod", "ask"],
      ["pnpm wrangler deploy", "ask"],
      ["pnpm exec wrangler deploy --env prod", "ask"],
      ["bunx wrangler deploy", "ask"],
      ["bunx wrangler@4.0.0 deploy", "ask"],
      ["yarn dlx wrangler@4 deploy", "ask"],
      ["yarn wrangler deploy", "ask"],
      ["yarn wrangler deploy --env prod", "ask"],
      ["yarn wrangler deployments list", "neither"],
      ["npm exec wrangler deploy", "ask"],
      ["npm x wrangler@4 deploy --env prod", "ask"],
      ["wrangler dev", "neither"],
      ["wrangler deployments list", "neither"],
      ["npx wrangler deployments list", "neither"],
      ["drizzle-kit push", "ask"],
      ["drizzle-kit push --force", "ask"],
      ["drizzle-kit push:pg", "ask"],
      ["npx drizzle-kit push", "ask"],
      ["npx drizzle-kit push:pg", "ask"],
      ["npx drizzle-kit@1.0.0-rc.6 push", "ask"],
      ["pnpm drizzle-kit push", "ask"],
      ["pnpm exec drizzle-kit push", "ask"],
      ["pnpm exec drizzle-kit push:mysql --force", "ask"],
      ["bunx drizzle-kit push", "ask"],
      ["bunx drizzle-kit@1.0.0-rc.6 push --force", "ask"],
      ["yarn dlx drizzle-kit@1.0.0-rc.6 push", "ask"],
      ["yarn drizzle-kit push:pg", "ask"],
      ["npm exec drizzle-kit push", "ask"],
      ["npm x drizzle-kit push", "ask"],
      ["drizzle-kit generate", "neither"],
      ["pnpm exec drizzle-kit generate", "neither"],
    ])("reads %j as %s", async (command, answer) => {
      await expect(decide(settings, command)).resolves.toBe(answer);
    });

    it("leaves noisy text-pattern rules out of settings while keeping zero-FP fallbacks", () => {
      const noisy = [
        "Bash(git * --no-verify*)",
        "Bash(git -c core.hooksPath*)",
        "Bash(git * --hard*)",
        "Bash(git push * +*)",
        "Bash(git clean -*f*)",
        "Bash(git checkout .)",
        "Bash(git switch -f *)",
        "Bash(git restore --source *)",
        "Bash(gh api *git/refs*)",
        "Bash(kill -1)",
        "Bash(kill 0)",
      ];
      for (const rule of noisy) expect(settings.permissions.deny).not.toContain(rule);
      expect(settings.permissions.ask).not.toContain("Bash(git config *core.hooksPath*)");
      // Exact zero-FP fallbacks stay active even if hooks are disabled.
      expect(settings.permissions.deny).toStrictEqual(
        expect.arrayContaining([
          "Bash(git push --force)",
          "Bash(git push --force *)",
          "Bash(git push -f)",
          "Bash(git push -f *)",
          "Bash(git reset --hard)",
          "Bash(git reset --hard *)",
          "Bash(git clean -f*)",
          "Bash(git stash drop*)",
          "Bash(git stash clear*)",
          "Bash(pkill *)",
          "Bash(killall *)",
        ]),
      );
    });

    describe.each(["git", "git -C ../w"])("%s branch", (start) => {
      // Git takes `-D` for `--delete --force`, and each half in its short or long form, in any order.
      it.concurrent.each([
        "-D old",
        "-Dq old",
        "-df old",
        "-fd old",
        "-rD origin/old",
        "-d -f old",
        "-f -d old",
        "-d old -f",
      ])("asks before %s", async (rest) => {
        await expect(decide(settings, `${start} branch ${rest}`)).resolves.toBe("ask");
      });
      it.concurrent.each(["-d --force old", "-d old --force", "-f --delete old", "--delete -f old", "--delete old -f"])(
        "asks before %s",
        async (rest) => {
          await expect(decide(settings, `${start} branch ${rest}`)).resolves.toBe("ask");
        },
      );
      it.concurrent.each([
        "-d fix/foo",
        "-d fix-f",
        "-d feat/Dark",
        "-m old-D new",
        "-f main origin/main",
        "--list '*-f'",
      ])("leaves %s alone", async (rest) => {
        await expect(decide(settings, `${start} branch ${rest}`)).resolves.toBe("neither");
      });
    });
  });

  it.concurrent.each([
    "terraform apply -auto-approve",
    "terraform -chdir=infra apply",
    "terraform -chdir=infra destroy -auto-approve",
    "tofu apply -auto-approve",
    "tofu -chdir=infra destroy",
    "kubectl -n prod apply -f app.yaml",
    "kubectl --context prod delete pod api",
    "helm -n prod upgrade --install api ./chart",
    "helm --kube-context prod uninstall api",
    "gh pr merge 12 --squash",
    "git branch -D old",
    "git -C ../main branch -D old",
    "git worktree remove --force ../old",
    "git worktree remove ../old --force",
    "git worktree remove -f ../old",
    "git worktree remove ../old -f",
    // Twice also removes a locked one.
    "git worktree remove -ff ../old",
    "git worktree remove -f -f ../old",
    "git worktree remove --force --force ../old",
    "git -C ../main worktree remove --force ../old",
    "git -C ../main worktree remove -ff ../old",
    "git -C ../main worktree remove ../old -f",
  ])("asks before %j", async (command) => {
    await expect(decide(template, command)).resolves.toBe("ask");
  });

  it.concurrent.each([
    "git push --tags",
    "git push origin --tags",
    "git push origin main --follow-tags",
    "git -C . push --tags",
    "git -C ../other push origin main --tags",
    "git -C ../other push --follow-tags",
    "git push origin HEAD:refs/tags/v2.0.0",
    "git push origin v0.4.0",
    "git push origin tag v1.2.3",
    // The tag of a Go module in a folder.
    "git push origin analyzers/v0.4.0",
    "git push origin pkg/api/v1.2.3",
    "git push origin tag analyzers/v0.4.0",
    "git push origin HEAD:refs/heads/main analyzers/v0.4.0",
    // GitHub makes the tag that a release or a ref names, and no push happens.
    "gh release create v0.5.0 --target main",
    "gh release new v0.5.0",
    "gh release -R example/app create v0.5.0",
    "gh release -R example/app new v0.5.0",
    // Whoever downloads a release gets the files that are in it now.
    "gh release upload v0.5.0 dist/app.tar.gz --clobber",
    "gh release edit v0.5.0 --draft=false",
    "gh release delete-asset v0.5.0 app.tar.gz --yes",
    "gh release -R example/app upload v0.5.0 dist/app.tar.gz",
    "gh release -R example/app edit v0.5.0 --latest",
    "gh release --repo example/app delete-asset v0.5.0 app.tar.gz",
    "gh api repos/example/app/git/refs -f ref=refs/tags/v0.5.0 -f sha=abc",
    "gh api -X POST /repos/example/app/git/refs --input ref.json",
    "gh api repos/example/app/releases -f tag_name=v0.5.0",
    // A workflow that a person starts by hand can release or deploy.
    "gh workflow run",
    "gh workflow run publish.yml --ref main",
    "gh workflow -R example/app run publish.yml",
    "gh workflow --repo example/app run publish.yml -f version=0.5.0",
    "gh api -X POST repos/example/app/actions/workflows/publish.yml/dispatches -f ref=main",
    "gh api /repos/example/app/dispatches -f event_type=release",
    "npm publish",
    "npm publish --access public",
    "pnpm publish",
    "pnpm --filter coding-kit publish --no-git-checks",
    "pnpm -r publish",
    "uv publish",
    "uv publish --token xyz",
    "twine upload dist/*",
    "cargo publish",
    "cargo publish --locked",
    "cargo +nightly publish",
    "cargo +1.101.0 publish --workspace",
    "dotnet nuget push dist/Example.1.2.3.nupkg --source https://api.nuget.org/v3/index.json",
    "nuget push dist/Example.1.2.3.nupkg",
    "git reset --hard",
    "git reset --hard origin/main",
    "git -C ../other reset --hard HEAD~1",
    "git clean -fd",
    "git clean -xdf",
    "git clean -d --force",
    "git clean . -f",
    "git clean src -fd",
    "git clean . --force",
    "git checkout .",
    "git checkout -- src/a.ts",
    "git checkout HEAD -- src/a.ts",
    "git checkout origin/main -- src/a.ts",
    "git checkout HEAD~1 -- src/a.ts src/b.ts",
    "git -C ../other checkout -- src/a.ts",
    "git -C ../other checkout main -- src/a.ts",
    "git checkout -f",
    "git checkout -f main",
    "git checkout --force main",
    "git switch --discard-changes main",
    "git switch -f main",
    "git switch --force main",
    "git switch main --force",
    "git switch main -f",
    "git switch -c fix/new --force",
    "git restore .",
    "git restore src/a.ts",
    "git restore src/a.ts src/b.ts",
    "git restore ':(glob)src/**'",
    "git restore -q src/a.ts",
    "git -C ../other restore src/a.ts",
    "git -C ../other restore --staged --worktree src/a.ts",
    "git --no-pager restore src/a.ts",
    "git -P -c core.pager=cat restore src/a.ts",
    "git -C '../my app' restore src/a.ts",
    'git restore "src/a b.ts"',
    "git restore -- src/a.ts",
    "git restore --worktree src/a.ts",
    "git restore -W src/a.ts",
    // With the index too, a file goes back to its last commit.
    "git restore --staged --worktree src/a.ts",
    "git restore --worktree --staged .",
    "git restore -S --worktree src/a.ts",
    "git restore -SW src/a.ts",
    "git restore -WS src/a.ts",
    "git restore src/a.ts -W",
    "git restore src/a.ts -SW",
    "git restore src/a.ts -WS",
    "git restore -S -W src/a.ts",
    "git restore --staged -W .",
    "git restore --source HEAD~1 src/a.ts",
    "git restore --source=HEAD~1 src/a.ts",
    "git restore -s HEAD~1 src/a.ts",
    // `s` takes the rest as its value, and this one isn't `-S`.
    "git restore -sStaging src/a.ts",
    // git takes the start of an option for the whole.
    "git restore --staged --w src/a.ts",
    "git restore --staged --work src/a.ts",
    "git restore --staged --worktre src/a.ts",
    // Git's own options that take the next word.
    "git --git-dir .git restore src/a.ts",
    "git --work-tree . restore src/a.ts",
    "git --namespace x restore src/a.ts",
    "git --super-prefix x/ restore src/a.ts",
    "git --config-env a.b=HOME restore src/a.ts",
    "git --attr-source HEAD restore src/a.ts",
    "git --shallow-file x restore src/a.ts",
    'git -C "" restore src/a.ts',
    "git -C $(git rev-parse --show-toplevel) restore src/a.ts",
    "git -C `pwd` restore src/a.ts",
    // Something in front of it.
    "for f in a.ts; do git restore $f; done",
    "if true; then git restore a.ts; else git restore b.ts; fi",
    "{ git restore a.ts; }",
    "! git restore a.ts",
    "(git restore a.ts)",
    "case x in x)git restore a.ts;; esac",
    "command git restore a.ts",
    "time git restore a.ts",
    "timeout -k 5 5 git restore a.ts",
    "nice -n 10 git restore a.ts",
    "nohup git restore a.ts",
    "env -u HOME FOO=1 git restore a.ts",
    "git diff --name-only | xargs git restore",
    "find . -name '*.ts' -exec git restore {} +",
    "/usr/bin/git restore a.ts",
    "git.exe restore a.ts",
    "git\trestore a.ts",
    String.raw`\git restore a.ts`,
    'git "restore" a.ts',
    // The shell drops these before git sees them.
    "git restore a.ts # not --staged",
    "git restore a.ts > --staged",
    "git 2>/dev/null restore a.ts",
    "git \\\n  restore a.ts",
    "git restore -- --staged",
    "git stash drop",
    "git stash drop stash@{1}",
    "git stash clear",
    "git push --force",
    "git push --force origin feature",
    "git push origin feature --force",
    "git push origin --force feature",
    "git push -f",
    "git push -f origin feature",
    "git push origin feature -f",
    "git push origin -f feature",
    "git push origin +feature",
    "git commit --no-verify -m x",
    // Settings that lead git past the repository's hooks.
    "git -c core.hooksPath=/dev/null commit -m x",
    "git -C ../w -c core.hooksPath=/dev/null commit -m x",
    "git -c user.name=x -c core.hooksPath=/dev/null commit -m x",
    "git -c include.path=../no-hooks commit -m x",
    "git -C ../w -c include.path=../no-hooks commit -m x",
    "git -c user.name=x -c include.path=../no-hooks commit -m x",
    // Git reads the first and the last part of a key in any case.
    "git -c core.hookspath=/dev/null commit -m x",
    "git -C ../w -c core.hookspath=/dev/null commit -m x",
    "git -c includeIf.gitdir:/.path=../no-hooks commit -m x",
    "git -c includeif.gitdir:/.path=../no-hooks commit -m x",
    "git -C ../w -c includeIf.gitdir:/.path=../no-hooks commit -m x",
    ...["include.path", "includeIf.gitdir:/.path", "includeif.onbranch:main.path"].flatMap((key) => [
      ...["", "--local ", "--global ", "--system "].map((scope) => "git config " + scope + key + " config.ini"),
      "git --config-env=" + key + "=CONFIG status",
      "git -C ../w --config-env " + key + "=CONFIG status",
    ]),
    "git --config-env=core.hooksPath=HOOKS commit -m x",
    "git --config-env core.hookspath=HOOKS commit -m x",
    "git -C ../w --config-env=core.hooksPath=HOOKS commit -m x",
    "GIT_CONFIG_GLOBAL=../no-hooks git commit -m x",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git push",
    "env GIT_CONFIG_GLOBAL=../no-hooks git commit -m x",
    "export GIT_CONFIG_GLOBAL=../no-hooks",
    "gh pr merge 12 --admin",
    // The same in another folder.
    "git -C . push origin HEAD:refs/tags/v2.0.0",
    "git -C . push origin v0.4.0",
    "git -C . push origin v1.2.3",
    "git -C . push origin tag v1.2.3",
    "git -C . push origin analyzers/v0.4.0",
    "git -C . push origin pkg/api/v1.2.3",
    "git -C ../w push --force",
    "git -C ../w push --force origin feature",
    "git -C ../w push origin feature --force",
    "git -C ../w push -f",
    "git -C ../w push -f origin feature",
    "git -C ../w push origin feature -f",
    "git -C ../w push origin -f feature",
    "git -C ../w push origin +feature",
    "git -C ../w clean -fd",
    "git -C ../w clean -xdf",
    "git -C ../w clean -d --force",
    "git -C ../w clean . -f",
    "git -C ../w clean . --force",
    "git -C ../w stash drop",
    "git -C ../w stash drop stash@{1}",
    "git -C ../w stash clear",
    "git -C ../w checkout .",
    "git -C ../w checkout -f",
    "git -C ../w checkout -f main",
    "git -C ../w checkout --force",
    "git -C ../w checkout --force main",
    "git -C ../w switch --discard-changes main",
    "git -C ../w switch -f main",
    "git -C ../w switch --force main",
    "git -C ../w switch main -f",
    "git -C ../w switch main --force",
  ])("denies %j", async (command) => {
    await expect(decide(template, command)).resolves.toBe("deny");
  });

  // Each one sits next to a command above.
  it.concurrent.each([
    "git push",
    "git push -u origin fix/first-tags",
    "git push origin release/v1.2",
    "git push -u origin docs/v0.4-notes",
    "git push --force-with-lease",
    "git push --force-with-lease origin feature",
    "git push origin feature --force-with-lease --force-if-includes",
    "git tag --list v0.*",
    "git fetch --tags",
    "npm pack --dry-run",
    "npm view coding-kit version",
    "pnpm --filter coding-kit build",
    "uv build",
    "uv sync --locked",
    "twine check dist/*",
    "cargo package --locked",
    "cargo check --workspace",
    "dotnet pack -c Release",
    "dotnet nuget list source",
    "dotnet nuget locals all --list",
    "nuget list Example",
    "git reset --soft HEAD~1",
    "git reset HEAD src/a.ts",
    "git clean -nd",
    "git clean -nd src",
    "git clean src -n",
    "git -c user.name=x status",
    "git config --get include.path",
    "git config --get include.path --show-origin",
    "git -C ../w config --get include.path --show-origin",
    "git config --global --get includeIf.gitdir:/.path",
    "git config --get includeif.onbranch:main.path",
    "git config --list",
    "git config --local --list --show-origin",
    "git config --get core.hookspath",
    "git grep includeIf",
    "git --config-env=http.extraHeader=HEADER fetch",
    "rg GIT_CONFIG_GLOBAL kits",
    "gh release list",
    "gh release view v0.5.0",
    "gh release download v0.5.0",
    "gh release -R example/app view v0.5.0 --json assets",
    "gh api repos/example/app/releases/latest",
    "gh api repos/example/app/git/ref/heads/main",
    "gh workflow list",
    "gh workflow view publish.yml",
    "gh workflow -R example/app view publish.yml",
    "gh run list --workflow publish.yml",
    "gh run watch 12",
    "gh api repos/example/app/actions/workflows/publish.yml/runs",
    "git checkout -b fix/new",
    "git checkout main",
    "git -C ../other checkout main",
    "git switch main",
    "git switch -c fix/new",
    "git switch -c fix/new-flag --track origin/fix/new-flag",
    // Takes a file out of the next commit, and leaves the file as it is.
    "git restore --staged src/a.ts",
    "git restore --staged .",
    "git restore -S src/a.ts",
    "git restore src/a.ts --staged",
    "git restore --staged src/a.ts src/WS-W.ts",
    "git -C ../other restore --staged src/a.ts",
    "git -C ../other restore -S .",
    "git restore --help",
    "git restore -h",
    "legit restore src/a.ts",
    "git restore -Sq src/a.ts",
    "git restore -qS src/a.ts",
    "git restore --st src/a.ts",
    "git restore --staged -sHEAD~1 src/a.ts",
    "git restore \\\n  --staged src/a.ts",
    "git restore $(git diff --name-only) --staged",
    "git restore 2>/dev/null --staged src/a.ts",
    "git restore src/a.ts 2>&1 --staged",
    "git commit -m 'fix: git restore src/a.ts'",
    'git commit -m "costs $5; git restore a stops"',
    "git commit -m 'costs 5; git restore a stops'",
    String.raw`git commit -m "say \"no\"; git restore a stops"`,
    "git worktree remove ../my-feature",
    "git worktree remove ../fix-force",
    "git -C ../main worktree remove ../old",
    "git -C ../main push origin fix/first-tags",
    "git stash list",
    "git stash push -u -m wip",
    "git branch -d merged",
    "gh pr view 12",
    "git -C ../w push",
    "git -C ../w push --force-with-lease",
    "git -C ../w push --force-with-lease origin feature",
    "git -C ../w push origin feature --force-with-lease --force-if-includes",
    "git -C ../w push -u origin fix/first-force",
    "git -C ../w push origin release/v1.2",
    "git -C ../w push -u origin docs/v0.4-notes",
    "git -C ../w branch -d merged",
    "git -C ../w clean -nd",
    "git -C ../w stash list",
    "git -C ../w stash push -u -m wip",
    "git -C ../w checkout -b fix/new",
    "git -C ../w switch main",
    "git -C ../w switch -c fix/new-flag",
    "terraform plan",
    "kubectl get pods",
  ])("leaves %j alone", async (command) => {
    await expect(decide(template, command)).resolves.toBe("neither");
  });

  // A rule sees only text, and these spell the same command in other ways. The hook reads them as the shell and git do.
  describe("the hook alone", () => {
    const [hook] = bashHooks(template);
    if (hook === undefined) throw new Error("the template has no hook");

    const keys = ["include.path", "'include.path'", '"include.path"', 'include".path"', "Include.Path"]
      .concat("includeIf.gitdir:/.path", "'includeif.gitdir:~/a b/.path'", "includeIf.onbranch:main.path")
      .concat("'includeIf.hasconfig:remote.*.url:https://example.com/**.path'");
    it.concurrent.each([
      ...keys.map((key) => `git config ${key} ../no-hooks`),
      ...["--local", "--global", "--system", "--worktree", "--file .git/config", "-f .git/config", "--type path"].map(
        (scope) => `git config ${scope} include.path ../no-hooks`,
      ),
      "git config -t path include.path ../no-hooks",
      "git config set -t path include.path ../no-hooks",
      "git config --unset -t path include.path",
      "git config -zf .git/config include.path ../no-hooks",
      "git config -zt path include.path ../no-hooks",
      // The value of an option, and not `-l` or `--list`.
      "git config -flocal include.path ../no-hooks",
      "git config --comment --list include.path ../no-hooks",
      "git config -- include.path ../no-hooks",
      "git -C ../w config include.path ../no-hooks",
      "git --no-pager config 'include.path' ../no-hooks",
      "git -c a.b=c -P config --global include.path ../no-hooks",
      "git config --add include.path ../no-hooks",
      "git config --replace-all include.path ../no-hooks",
      "git config set include.path ../no-hooks",
      "git config set --global --append include.path ../no-hooks",
      "git config --global set include.path ../no-hooks",
      // Without the settings that a file brought in, its hooks are gone too.
      "git config --unset include.path",
      "git config --unset-all includeIf.onbranch:main.path",
      "git config unset --all include.path",
      // It gives settings that are there the name of an include.
      "git config --rename-section harmless include",
      "git config rename-section harmless 'includeIf.gitdir:/'",
      "git config --remove-section include",
      "git config core.hooksPath /dev/null",
      "git config core.hookspath /dev/null",
      "git config --global Core.HooksPath /dev/null",
      "git config set core.hooksPath /dev/null",
      "git config --unset core.hooksPath",
      "git config --remove-section core",
      "git config --rename-section harmless core",
      'git config include.path "$HOME/no-hooks"',
      "git config include.path $(pwd)/no-hooks",
      "true && git config include.path ../no-hooks",
    ])("stops %j", async (command) => {
      const { status, said } = await runHook(hook, command);
      expect(said).toContain("git config");
      expect(status).toBe(2);
    });

    it.concurrent.each([
      "git config --get include.path --show-origin",
      "git config --show-origin --get include.path",
      "git -C ../w config --get include.path",
      "git config --get-all include.path",
      "git config --get-regexp include.path '.*hooks'",
      "git config --get include.path '.*hooks'",
      "git config get --show-origin include.path",
      "git config get include.path --show-origin",
      "git config --global get --all include.path",
      "git config include.path",
      "git config --global include.path",
      "git config -t path include.path",
      "git config --list --show-origin",
      "git config list",
      "git config -l",
      "git config user.name include.path",
      "git config include.pathology x",
      "git config myinclude.path x",
      "git config --rename-section include.old harmless",
      "git config core.pager cat",
      "git config --get core.hooksPath",
      "git config --get core.hookspath",
      "git config core.hooksPath",
      "git config user.name core.hooksPath",
      "git log --grep 'config include.path x'",
      "git commit -m 'git config include.path x'",
      "echo git-config include.path x",
    ])("lets %j pass", async (command) => {
      await expect(runHook(hook, command)).resolves.toStrictEqual({ status: 0, said: "" });
    });

    it.concurrent.each([
      ["git -c push.default=current push --force", "git push"],
      ["git -c a.b=c push origin main -f", "git push"],
      ["git push origin +main", "git push"],
      ["git push origin '+main'", "git push"],
      ["git push origin +HEAD:main", "git push"],
      ["git push -uf origin main", "git push"],
      ["git push -fu origin main", "git push"],
      ["git push -- origin +main", "git push"],
      ["git push --force-with-lease --force", "git push"],
      ["git push origin a +b", "git push"],
      ["git push --mirror", "git push"],
      ["git push --mirror origin", "git push"],
      ["git push origin --mir", "git push"],
      ["git push -o +tag origin +main", "git push"],
      ["command git push -f", "git push"],
      ["git --git-dir=.git push --force origin a", "git push"],
      ["git switch -qf main", "git switch"],
      ["git switch -fq main", "git switch"],
      ["git switch --discard-changes main", "git switch"],
      ["git switch --discard main", "git switch"],
      ["git --no-pager switch main --force", "git switch"],
      ["git switch -f -c new", "git switch"],
      ["git reset --hard", "git reset"],
      ["git reset --har HEAD~1", "git reset"],
      ["git reset -q --hard", "git reset"],
      ["git --no-pager reset --hard", "git reset"],
      ["git reset '--hard' HEAD~1", "git reset"],
      ["git clean -f", "git clean"],
      ["git clean -xdf", "git clean"],
      ["git clean --forc", "git clean"],
      ["git --no-pager clean -d --force src", "git clean"],
      ["git clean 'src' -df", "git clean"],
      ["git stash drop", "git stash"],
      ["git stash clear", "git stash"],
      ["git --no-pager stash drop stash@{1}", "git stash"],
      ["git stash 'drop' -q", "git stash"],
      ["{ git stash clear; }", "git stash"],
      ["git commit --no-verify -m x", "git"],
      ["git commit -n -m x", "git"],
      ["git commit -anm x", "git"],
      ["git commit --no-veri -m x", "git"],
      ["git -C ../w commit --no-verify -m x", "git"],
      ["true && git commit --no-verify -m x", "git"],
      ["git push --no-verify", "git"],
      ["git merge --no-verify main", "git"],
      ["git pull --no-verify", "git"],
      ["git rebase --no-verify main", "git"],
      ["git am -n patch.mbox", "git"],
      ["git am --no-verify patch.mbox", "git"],
      ["git -c core.hooksPath=/dev/null commit -m x", "git"],
      ["git -c Core.HooksPath=/dev/null status", "git"],
      ["git -c include.path=../no-hooks status", "git"],
      ["git -c includeIf.gitdir:/.path=../no-hooks status", "git"],
      ["git --config-env=Core.HooksPath=HOOKS commit -m x", "git"],
      ["git --config-env include.path=CONFIG status", "git"],
      ["true && git -c core.hooksPath=/dev/null commit -m x", "git"],
      ["gh api repos/example/app/git/refs -f ref=refs/tags/v0.5.0 -f sha=abc", "gh api"],
      ["gh api -X POST /repos/example/app/git/refs --input ref.json", "gh api"],
      ["gh api -XPOST /repos/example/app/git/refs", "gh api"],
      ["gh api --method=post repos/example/app/git/refs", "gh api"],
      ["gh api /repos/example/app/git/refs --input ref.json", "gh api"],
      ["gh api -X DELETE /repos/example/app/git/refs/tags/v0.5.0", "gh api"],
      ["gh api -X PATCH /repos/example/app/git/refs/heads/main -f sha=abc", "gh api"],
      ["env gh api -X POST repos/example/app/git/refs", "gh api"],
      ['gh api "repos/$REPO/$PATH" -X POST', "gh api"],
      ['gh api "repos/$REPO/git/$TARGET" -X POST', "gh api"],
      ['gh api "repos/$REPO/issues/12/../../$TARGET" -X POST', "gh api"],
    ])("stops %j and says what to do", async (command, name) => {
      const { status, said } = await runHook(hook, command);
      expect(said).toMatch(new RegExp(`^${name} .*: .+\\.$`));
      expect(status).toBe(2);
    });

    it.concurrent.each([
      "git push",
      "git push --force-with-lease",
      "git push --force-with-lease=main:abc --force-if-includes origin main",
      "git push -u origin fix/a+b",
      "git push -o ci.skip=-f origin main",
      "git push -of origin main",
      "git push -o +tag origin main",
      "git push -uo +tag origin main",
      "git push --push-option +tag origin main",
      "git push --push-option=+tag origin main",
      "git push --no-mirror origin main",
      "git push origin a:b --no-verify-f",
      "git switch main",
      "git switch -c fix/-f",
      "git switch -cf",
      "git switch -C fix main",
      "git switch --detach HEAD~1",
      "git switch -",
      "git reset",
      "git reset --soft HEAD~1",
      "git reset -- --hard",
      "git reset HEAD src/hard.ts",
      "git clean -n",
      "git clean -nd",
      "git clean -n -ef",
      "git clean -n -- -f",
      "git stash",
      "git stash push -m drop",
      "git stash -- drop",
      "git stash pop",
      "git stash list",
      "git log --grep=--hard -- push",
      "git commit -m 'git push --force'",
      'git commit -m "never use --no-verify or --hard"',
      "git commit -m --no-verify",
      "git commit --message --no-verify",
      'git commit -uno -m "fix: untracked"',
      "git commit -mnote",
      "git commit -- --no-verify",
      "git push -n origin main",
      "git merge --no-verify-signatures main",
      "git merge -n main",
      "git rebase -n main",
      "git -c user.name=x status",
      "git --config-env=http.extraHeader=HEADER fetch",
      "git restore --source main --staged f",
      "git restore --source=main --staged f",
      "git restore -s main --staged f",
      "gh api repos/example/app/git/refs/heads/main",
      "gh api repos/example/app/git/refs -X GET -f per_page=10",
      "gh api repos/example/app/git/refs --method=GET -F per_page=10",
      "echo git commit --no-verify",
      "gh pr create --title 'git reset --hard'",
      "cat > a.md <<'EOF'\ngit push --force\nEOF",
    ])("lets %j pass, which throws nothing away", async (command) => {
      await expect(runHook(hook, command)).resolves.toStrictEqual({ status: 0, said: "" });
    });

    it("runs once for each command that has git in it", () => {
      for (const command of ["git -C ../w config include.path x", "git -c a.b=c push -f", "/usr/bin/git clean -f"]) {
        for (const settings of [template, repo]) {
          expect(bashHandlers(settings).filter(({ if: rule }) => matches(rule, command))).toHaveLength(1);
        }
      }
      expect(bashHandlers(template).filter(({ if: rule }) => matches(rule, "ls -la"))).toHaveLength(0);
    });
  });

  // Claude Code runs the hook when any part of a command matches, and when it can't tell the parts apart:
  // https://code.claude.com/docs/en/hooks ("How `if` patterns match Bash commands").
  it.concurrent.each([
    ["git add . && git restore src/a.ts", 2],
    ["git restore --staged src/a.ts; git restore src/b.ts", 2],
    ["GIT_TRACE=1 git restore src/a.ts", 2],
    ["cd web\ngit restore src/a.ts", 2],
    ["echo $(git restore src/a.ts)", 2],
    ["git restore -S -W src/a.ts", 2],
    ["git restore src/a.ts && git diff --staged", 2],
    ["git restore src/a.ts | rg -S x", 2],
    ["git restore --staged src/a.ts && git status", 0],
    ["git restore --staged src/a.ts 2>&1 | tail -1", 0],
    ["echo $(date)", 0],
    ["rg 'git restore' docs", 0],
    // Text that only names it: a message, and a file that is written.
    ["git commit -m 'docs: explain\n\ngit restore src/a.ts throws work away'", 0],
    ['git commit -m "docs: say (git restore src/a.ts) stops"', 0],
    ["cat > a.md <<'EOF'\nSee `git restore a.ts`.\ngit restore a.ts\nEOF", 0],
    ["cat > a.md <<-EOF\n\tgit restore a.ts\n\tEOF", 0],
    ["cat > a.md <<EOF\ngit restore a.ts\nEOF\ngit restore b.ts", 2],
    ["cat <<-EOF > a.md && git restore b.ts\n\ttext\n\tEOF", 2],
    ["cat <<< text\ngit restore b.ts", 2],
    ["git restore --staged -- src/a.ts -W", 0],
    ["git restore --staged src/a.ts # and not -W", 0],
    ['echo "$(git restore src/a.ts)"', 2],
    ['echo "`git restore src/a.ts`" done', 2],
    ["echo `echo \\`git restore src/a.ts\\``", 2],
    ["cat <(git restore src/a.ts)", 2],
    ['echo "$( (true); git restore src/a.ts)"', 2],
    [String.raw`echo 'a\'; git restore src/a.ts`, 2],
    ["# don't\ngit restore a.ts\n# it's", 2],
    ["true # `it's`\ngit restore a.ts", 2],
    ["echo `true # x`; git restore a.ts", 2],
    ["echo a#'b'; git restore a.ts", 2],
    [String.raw`echo $'it\'s'; git restore a.ts`, 2],
    ["echo 'a' \"it's\"; git restore a.ts", 2],
    // The shell runs `$(…)` in the text of a heredoc, but not when its name is in quotes.
    ["cat <<EOF\nIt's $(git restore a.ts)\nEOF", 2],
    ["cat <<'EOF'\nIt's $(git restore a.ts)\nEOF", 0],
    ["gh pr create --body \"$(cat <<'EOF'\nIt's `git restore a.ts`;\ngit restore a.ts\nEOF\n)\"", 0],
    ["gh pr create --body \"$(cat <<'EOF'\nIt's\nEOF\n)\" && git restore a.ts", 2],
    ["cat <<A <<B\ngit restore a.ts\nA\ngit restore b.ts\nB", 0],
    // A shift, and no heredoc.
    ["echo $((1<<n))\ngit restore a.ts", 2],
  ])("reads each part of %j", async (command, status) => {
    await expect(
      Promise.all(bashHooks(template).map(async (hook) => (await runHook(hook, command)).status)),
    ).resolves.toStrictEqual([status]);
  });

  // Only 2 stops the command, so a hook that can't read its input must say 2 as well.
  it.concurrent.each([
    ["nothing", "", 2],
    ["broken JSON", '{"tool_name": "Bash"', 2],
    ["no object", "null", 2],
    ["a Bash call with no command", '{"tool_name": "Bash", "tool_input": {}}', 2],
    ["another tool", '{"tool_name": "Read", "tool_input": {"file_path": "git restore a.ts"}}', 0],
  ])("answers %s", async (_, input, status) => {
    await expect(
      Promise.all(bashHooks(template).map(async (hook) => (await runHookOn(hook, input)).status)),
    ).resolves.toStrictEqual([status]);
  });

  // The hook is `.mts`: in this folder Node reads a `.ts` file as CommonJS, and `import` fails.
  it("works in a repository whose code is CommonJS", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-hook-"));
    try {
      cpSync(import.meta.dirname, join(dir, ".claude"), { recursive: true });
      writeFileSync(join(dir, "package.json"), '{"type": "commonjs"}');
      const run = async (command: string): Promise<unknown> =>
        Promise.all(bashHooks(template).map(async (hook) => (await runHook(hook, command, dir)).status));
      await expect(run("git restore src/a.ts")).resolves.toStrictEqual([2]);
      await expect(run("git restore --staged src/a.ts")).resolves.toStrictEqual([0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails: without it, a hook that is missing,
  // crashes or takes too long lets the command run.
  it("stops the command when a hook fails or hangs", () => {
    for (const hook of bashHandlers(template)) expect(hook).toMatchObject({ onFailure: "block", timeout: 10 });
  });

  // Far more than a command has. A hook that reads a part again for each part before it takes minutes here.
  it.concurrent.each([
    ["options", `git ${"-C -a ".repeat(200_000)}restore a.ts`],
    ["git", `${"git -C ".repeat(200_001)}x status; git restore a.ts`],
    ["heredocs that never end", `${"cat <<a\n".repeat(200_000)}git restore a.ts`],
    ["quotes", `${"'a' \"b\" ".repeat(200_000)}; git restore a.ts`],
    ["comments", `${"# it's\n".repeat(200_000)}git restore a.ts`],
    ["commands in it, side by side", `${"$(a) ".repeat(200_000)}; git restore a.ts`],
    ["braces", `git checkout ${"{".repeat(400_000)}; git restore a.ts`],
  ])(
    "reads a command with 200,000 or more %s in time",
    async (_, command) => {
      await expect(Promise.all(bashHooks(template).map(async (hook) => runHook(hook, command)))).resolves.toStrictEqual(
        [{ status: 2, said: LOSES_WORK }],
      );
    },
    20_000,
  );

  it.concurrent.each([
    [50, LOSES_WORK],
    [
      50_000,
      "The safety hook can't read this command, so it doesn't run. RangeError: its commands are nested too deep",
    ],
  ])("answers a git restore that is %i commands deep", async (depth, said) => {
    const input = bashCall(`${"$(".repeat(depth)}git restore a.ts${")".repeat(depth)}`);
    await expect(Promise.all(bashHooks(template).map(async (hook) => runHookOn(hook, input)))).resolves.toStrictEqual([
      { status: 2, said },
    ]);
  });

  // Claude Code starts the hook and then writes to it, so the hook can read before the command is there.
  it("waits for a command that comes late and in parts", async () => {
    const tellWhenRead = `
      const { get } = Object.getOwnPropertyDescriptor(process, "stdin");
      const read = function (...args) {
        process.stdout.write("reads");
        return Object.getPrototypeOf(this).read.apply(this, args);
      };
      const getAndWatch = () => Object.assign(get.call(process), { read });
      Object.defineProperty(process, "stdin", { configurable: true, enumerable: true, get: getAndWatch });`;
    const env = {
      ...process.env,
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(tellWhenRead)}`,
    };
    for (const hook of bashHooks(template)) {
      const child = spawn(hook.command, argsOf(hook), { env });
      const said: string[] = [];
      child.stderr.on("data", (part) => said.push(String(part)));
      const closed = once(child, "close");
      await Promise.race([once(child.stdout, "data"), closed]);
      const input = bashCall("echo restored");
      child.stdin.write(input.slice(0, 20));
      child.stdin.end(input.slice(20));
      expect({ closed: await closed, said }).toStrictEqual({ closed: [0, null], said: [] });
    }
  });

  it("reads a command of 1 MB", async () => {
    const long = "x".repeat(1_000_000);
    const run = async (command: string): Promise<unknown> =>
      Promise.all(bashHooks(template).map(async (hook) => (await runHook(hook, command)).status));
    await expect(run(`echo restored ${long}`)).resolves.toStrictEqual([0]);
    await expect(run(`echo ${long}; git restore a.ts`)).resolves.toStrictEqual([2]);
  });

  it("says what to do in place of a git restore that it stops", async () => {
    await expect(
      Promise.all(bashHooks(template).map(async (hook) => (await runHook(hook, "git restore src/a.ts")).said)),
    ).resolves.toStrictEqual([LOSES_WORK]);
  });

  describe("a git checkout in a repository", () => {
    let dir = "";
    const git = (...args: readonly string[]): unknown =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
        cwd: dir,
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
      });
    // The repository is the home folder as well.
    const answers = async (command: string): Promise<unknown> =>
      Promise.all(
        bashHooks(template).map(async (hook) =>
          runHookOn(hook, bashCall(command, dir), ROOT, { ...process.env, HOME: dir }),
        ),
      );

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), "coding-kit-checkout-"));
      for (const folder of ["src", "web", "main", "docs", "feat"]) mkdirSync(join(dir, folder));
      for (const file of ["src/a.ts", "src/a b.ts", "web/app.ts", "main/x.ts", "docs/x.md"]) {
        writeFileSync(join(dir, file), "");
      }
      git("init", "-q", "-b", "main");
      git("add", ".");
      git("commit", "-q", "--no-verify", "-m", "init");
      // Another repository, with a branch that has the name of a folder of this one.
      git("init", "-q", "-b", "feat", "nested");
      git("-C", "nested", "commit", "-q", "--no-verify", "--allow-empty", "-m", "init");
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it.concurrent.each([
      "git checkout src/a.ts",
      "git checkout HEAD src/a.ts",
      "git checkout HEAD~1 gone.ts src/a.ts",
      "git checkout -q src/a.ts",
      "git checkout --ours src/a.ts",
      "git checkout 'src/a b.ts'",
      "git checkout src",
      "git checkout ./main",
      // A folder that no branch is named after.
      "git checkout docs",
      // With a second name, the first is where the files come from.
      "git checkout main docs",
      "git checkout HEAD .",
      // The shell or git finds the files, and no branch can have such a name.
      "git checkout src/*.ts",
      "git checkout HEAD 'src/?.ts'",
      "git checkout src/{a,b}.ts",
      "git checkout ':(glob)src/**'",
      "git checkout :/",
      "git checkout --pathspec-from-file=list.txt",
      "git -c core.pager=cat checkout -- gone.ts",
      "git -C web checkout app.ts",
      "git -C web -C ../src checkout a.ts",
      "git -C src checkout ../web/app.ts",
      "cd web && git checkout app.ts",
      "(cd web && ls); git checkout src/a.ts",
      // A folder that only the shell knows.
      "git -C $(git rev-parse --show-toplevel) checkout src/a.ts",
      'cd "$root" && git checkout src/a.ts',
      "git status && git checkout src/a.ts",
      "git checkout -b fix/new && git checkout src/a.ts",
      // Force, wherever it stands.
      "git checkout -f",
      "git checkout main -f",
      "git checkout -qf main",
      "git checkout -fq main",
      "git checkout --quiet --force main",
      "git checkout --quiet --forc main",
      "git checkout -b nb -f",
      "git checkout -fb nb",
      "git checkout --detach -f",
      // Where the shell goes first.
      "git -C ~/web checkout app.ts",
      'git -C "$HOME/web" checkout app.ts',
      `git -C \${HOME}/web checkout app.ts`,
      "cd /; cd ~ && git checkout src/a.ts",
      "cd ~/web && git checkout app.ts",
      "cd / && git checkout ~/src/a.ts",
      "{ cd web; git checkout app.ts; }",
      "if cd web; then git checkout app.ts; fi",
      "cd -P web && git checkout app.ts",
      "cd -- web && git checkout app.ts",
      "(cd web); cd src && git checkout a.ts",
      // After `--` stand only files, and xargs adds them.
      "git diff --name-only -z | xargs -0 git checkout --",
      "git diff --name-only | xargs git checkout HEAD --",
      "git checkout HEAD -- gone.ts",
      // Only the first name can be a branch, so what the shell puts after it is a file.
      'git checkout HEAD "$(echo src/a.ts)"',
      "git checkout HEAD $(echo src/a.ts)",
      'git checkout HEAD "$file"',
    ])("stops %j", async (command) => {
      await expect(answers(command)).resolves.toStrictEqual([{ status: 2, said: CHECKOUT_LOSES_WORK }]);
    });

    it.concurrent.each([
      // There is a folder with this name too, and git changes to the branch.
      "git checkout main",
      "git checkout main --",
      "git -C web checkout main",
      "git -C .. checkout main",
      "git checkout other",
      "git checkout -",
      "git checkout HEAD~1",
      "git checkout HEAD gone.ts",
      "git checkout v1.0.0",
      "git checkout",
      // A new branch may have the name of a folder, or start at one that has it.
      "git checkout -b docs",
      "git checkout -qb docs main",
      "git checkout -B docs",
      "git checkout --orphan docs",
      "git checkout --orph docs",
      "git checkout -t origin/docs",
      "git checkout --track origin/docs",
      "git checkout --detach main",
      "git commit -m 'git checkout src/a.ts'",
      "echo checkout src/a.ts",
      "git log checkout src/a.ts",
      // An `f` that is no force.
      "git checkout -b fix/foo",
      "git checkout -bf",
      "git checkout -qbf main",
      "git checkout --conflict=merge main",
      "git checkout fix/-f",
      "cd nested && git checkout feat",
      "git -C nested checkout feat",
      "cd -P web && git checkout main",
      "git branch | xargs git checkout",
      // Could be a branch, with quotes and without.
      "git checkout $(cat branch)",
      'git checkout "$(cat branch)"',
      'git checkout "$branch"',
      'git checkout -b "$(cat branch)"',
      "git checkout -b fix/2",
      "git checkout -b2",
    ])("lets %j pass", async (command) => {
      await expect(answers(command)).resolves.toStrictEqual([{ status: 0, said: "" }]);
    });

    it("answers a command that goes into its folder 200 times in time", async () => {
      await expect(answers("cd . && git checkout main; ".repeat(200))).resolves.toStrictEqual([
        { status: 0, said: "" },
      ]);
    }, 20_000);

    it("runs its hook for a git checkout, in another folder too", () => {
      for (const command of ["git checkout src/a.ts", "git -C web checkout app.ts"]) {
        expect(bashHandlers(template).filter((hook) => matches(hook.if, command))).toHaveLength(1);
      }
    });
  });

  // The hook makes a merge again, so it needs the settings that git had: none of this machine's.
  const NO_CONFIG = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };

  describe("--ours and --theirs in the middle of a merge", () => {
    let dir = "";
    const git = (...args: readonly string[]): string =>
      spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
        cwd: dir,
        encoding: "utf8",
        env: NO_CONFIG,
      }).stdout;
    const inConflict = ["a.ts", "b c.ts", "src/a.ts", "src/b.ts", "web/a.ts", "odd[1].ts", "$name.ts"];
    const commit = (text: string, files: readonly string[]): void => {
      for (const file of files) writeFileSync(join(dir, file), text);
      git("add", ".");
      git("commit", "-q", "--no-verify", "-m", text);
    };
    const answer = async (command: string): Promise<unknown> =>
      Promise.all(bashHooks(template).map(async (hook) => runHookOn(hook, bashCall(command, dir), ROOT, NO_CONFIG)));

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), "coding-kit-merge-"));
      for (const folder of ["src", "web"]) mkdirSync(join(dir, folder));
      git("init", "-q", "-b", "main");
      commit("base", [...inConflict, "solved.ts", "clean.ts", "web/clean.ts", "web/b.ts", "odd1.ts"]);
      git("checkout", "-q", "-b", "theirs");
      commit("theirs", [...inConflict, "solved.ts"]);
      git("checkout", "-q", "main");
      commit("ours", [...inConflict, "solved.ts"]);
      git("merge", "-q", "theirs");
      git("add", "solved.ts");
      // Work that no commit has.
      for (const file of ["clean.ts", "web/clean.ts", "web/b.ts", "odd1.ts"]) writeFileSync(join(dir, file), "mine");
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it("has the files in conflict that it is about", () => {
      const found = git("diff", "--name-only", "--diff-filter=U", "-z").split("\0").filter(Boolean);
      expect(found.toSorted()).toStrictEqual(inConflict.toSorted());
    });

    it.concurrent.each([
      "git checkout --ours a.ts",
      "git checkout --theirs a.ts src/a.ts",
      "git checkout --theirs -- a.ts",
      "git restore --ours a.ts",
      "git restore --theirs ./src/a.ts 'b c.ts'",
      "git restore a.ts --ours",
      "git checkout --ours a.ts && git add a.ts",
      "git status; git -C web checkout --ours a.ts",
      "cd src && git checkout --theirs b.ts",
    ])("lets %j pass", async (command) => {
      await expect(answer(command)).resolves.toStrictEqual([{ status: 0, said: "" }]);
    });

    it.concurrent.each([
      // Nothing says which side to take.
      "git checkout a.ts",
      "git restore a.ts",
      // A file that is not in conflict, also beside one that is.
      "git checkout --ours clean.ts",
      "git restore --theirs clean.ts",
      "git restore --theirs solved.ts",
      "git checkout --ours a.ts clean.ts",
      "git restore --ours -- a.ts clean.ts",
      // Not each path by its name.
      "git checkout --ours .",
      "git checkout --theirs -- .",
      "git restore --ours .",
      "git restore --ours :/",
      "git checkout --ours src",
      "git restore --theirs src/",
      "git restore --theirs ''",
      "git restore --ours *.ts",
      "git restore --ours 'src/*.ts'",
      "git restore --ours src/{a,b}.ts",
      "git restore --ours ':(glob)src/**'",
      "git restore --ours $(git diff --name-only --diff-filter=U)",
      // To git this is a pattern for `odd1.ts`, and to the shell this may be any name.
      "git restore --ours 'odd[1].ts'",
      "git restore --ours $name.ts",
      "git diff --name-only | xargs git restore --ours a.ts",
      "git restore --ours --pathspec-from-file=list.txt",
      "git restore --ours",
      // Another option may change what it does.
      "git restore --ours --source=HEAD a.ts",
      "git restore --ours -W a.ts",
      "git checkout --ours -f a.ts",
      "git checkout --ours HEAD a.ts",
      "git restore -- --ours a.ts",
      // The file of that name in the other folder, or in one that only the shell knows.
      "cd web && git checkout --ours b.ts src/b.ts",
      "cd src && git checkout --ours ../web/b.ts",
      "git -C web restore --ours b.ts",
      'cd "$dir" && git restore --ours a.ts',
      'git -C "$dir" restore --ours a.ts',
      'cd "$(git rev-parse --show-toplevel)" && git checkout --ours a.ts',
      'git -C "$(git rev-parse --show-toplevel)" checkout --theirs a.ts',
      'cd "`git rev-parse --show-toplevel`" && git restore --ours a.ts',
      // A file that only the shell knows. Git takes nothing but files with a side, however that is spelled.
      'git checkout --ours "$(echo ../)a.ts"',
      'git checkout --theirs "$name"',
      'git checkout --our "$(echo ../)a.ts"',
      'git checkout -2 "$(echo ../)a.ts"',
      'git checkout -q3 "$(echo ../)a.ts"',
      "pushd web && git restore --ours a.ts",
      "cd - && git restore --ours a.ts",
      // Another repository, or another index.
      "git --git-dir=../other/.git restore --ours a.ts",
      "git --work-tree=../other restore --ours a.ts",
      "GIT_WORK_TREE=../other git restore --ours a.ts",
      "export GIT_WORK_TREE=../other && git restore --ours a.ts",
      "GIT_INDEX_FILE=../index; export GIT_INDEX_FILE; git checkout --ours a.ts",
      "git restore --ours a.ts; git restore clean.ts",
    ])("stops %j", async (command) => {
      const said = command.includes(" checkout ") ? CHECKOUT_LOSES_WORK : LOSES_WORK;
      await expect(answer(command)).resolves.toStrictEqual([{ status: 2, said }]);
    });
  });

  describe("--ours and --theirs, only for what git itself wrote", () => {
    let dir = "";
    const git = (...args: readonly string[]): string =>
      spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
        cwd: dir,
        encoding: "utf8",
        env: NO_CONFIG,
      }).stdout;
    const write = (file: string, text: string): void => {
      writeFileSync(join(dir, file), text);
    };
    const commit = (name: string): void => {
      git("add", ".");
      git("commit", "-q", "--no-verify", "-m", name);
    };
    // Two conflicts with a line between them that both sides have, as `git merge-file` and a merge may cut differently.
    const lines = (text: string): string => `first\n${text} 1\n}\n${text} 2\nlast\n`;
    const answer = async (command: string): Promise<unknown> =>
      Promise.all(bashHooks(template).map(async (hook) => runHookOn(hook, bashCall(command, dir), ROOT, NO_CONFIG)));
    const PASSES = [{ status: 0, said: "" }];
    const STOPS = [{ status: 2, said: CHECKOUT_LOSES_WORK }];

    /** `a.ts` and `packages/k.ts` differ on two branches, `new.ts` is new on both, and `gone.ts` is gone on one. */
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "coding-kit-sides-"));
      git("init", "-q", "-b", "main");
      for (const folder of ["packages", "packages/ui", "apps"]) mkdirSync(join(dir, folder));
      symlinkSync("../packages/ui", join(dir, "apps/ui"));
      const both = ["a.ts", "packages/k.ts"];
      for (const file of [...both, "gone.ts", "apps/k.ts", "packages/ui/x.ts"]) write(file, lines("base"));
      commit("base");
      git("checkout", "-q", "-b", "other");
      for (const file of [...both, "new.ts", "gone.ts"]) write(file, lines("other"));
      commit("other");
      git("checkout", "-q", "main");
      for (const file of [...both, "new.ts"]) write(file, lines("main"));
      rmSync(join(dir, "gone.ts"));
      commit("main");
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    const unmerged = (): readonly string[] =>
      git("diff", "--name-only", "--diff-filter=U", "-z").split("\0").filter(Boolean);
    const ALL = ["a.ts", "gone.ts", "new.ts", "packages/k.ts"];

    it.each([
      ["merge", ["merge", "-q", "other"]],
      ["merge that shows the base too", ["-c", "merge.conflictStyle=diff3", "merge", "-q", "other"]],
      ["rebase", ["rebase", "-q", "other"]],
      ["rebase with patches", ["rebase", "-q", "--apply", "other"]],
      ["cherry-pick", ["cherry-pick", "other"]],
      ["merge of a commit", ["merge", "-q", "other^0"]],
      ["rebase that shows the base too", ["-c", "merge.conflictStyle=diff3", "rebase", "-q", "other"]],
      [
        "rebase with patches that shows the base too",
        ["-c", "merge.conflictStyle=diff3", "rebase", "-q", "--apply", "other"],
      ],
      ["cherry-pick that shows the base too", ["-c", "merge.conflictStyle=diff3", "cherry-pick", "other"]],
    ])("passes in a %s until a file is edited by hand", async (_name, start) => {
      if (start.includes("merge.conflictStyle=diff3")) git("config", "merge.conflictStyle", "diff3");
      git(...start);
      expect(unmerged()).toStrictEqual(ALL);
      for (const file of ALL) await expect(answer(`git checkout --theirs ${file}`)).resolves.toStrictEqual(PASSES);

      // A note beside the name of a side, on the line that git wrote.
      const written = readFileSync(join(dir, "a.ts"), "utf8");
      const markers = new Set(written.match(/^[<|>]{7} .*$/gm));
      expect(markers.size).toBe(start.includes("merge.conflictStyle=diff3") ? 3 : 2);
      for (const marker of markers) {
        write(
          "a.ts",
          written.replace(marker, () => `${marker} and mine`),
        );
        expect({ marker, answer: await answer("git checkout --ours a.ts") }).toStrictEqual({ marker, answer: STOPS });
      }

      write("a.ts", lines("solved"));
      expect(unmerged()).toStrictEqual(ALL);
      await expect(answer("git checkout --ours a.ts")).resolves.toStrictEqual(STOPS);
      await expect(answer("git checkout --ours new.ts a.ts")).resolves.toStrictEqual(STOPS);
      await expect(answer("git checkout --ours new.ts")).resolves.toStrictEqual(PASSES);
    });

    it("passes when git writes the lines of a file with CRLF", async () => {
      git("config", "core.autocrlf", "true");
      git("merge", "-q", "other");
      await expect(answer("git checkout --ours a.ts")).resolves.toStrictEqual(PASSES);
    });

    it("stops after one line is solved, and the other conflict is still open", async () => {
      git("merge", "-q", "other");
      const written = readFileSync(join(dir, "a.ts"), "utf8");
      write("a.ts", written.replace("last", "last, and mine"));
      await expect(answer("git checkout --theirs a.ts")).resolves.toStrictEqual(STOPS);
    });

    it("stops after an edit of a line that only looks like the end of a conflict", async () => {
      const quotes = "<<<<<<< HEAD\n||||||| old quote\n>>>>>>> old quote\n";
      write("a.ts", quotes + lines("main"));
      commit("main quotes");
      git("checkout", "-q", "other");
      write("a.ts", quotes + lines("other"));
      commit("other quotes");
      git("checkout", "-q", "main");
      git("merge", "-q", "other");
      const written = readFileSync(join(dir, "a.ts"), "utf8");
      expect(written).toContain(quotes);
      await expect(answer("git checkout --ours a.ts")).resolves.toStrictEqual(PASSES);
      for (const [quote, edit] of [
        [">>>>>>> old quote", ">>>>>>> MY EDIT"],
        ["||||||| old quote", "||||||| MY EDIT"],
        ["<<<<<<< HEAD", "<<<<<<< MY EDIT"],
      ] as const) {
        write("a.ts", written.replace(quote, edit));
        expect({ quote, answer: await answer("git checkout --ours a.ts") }).toStrictEqual({ quote, answer: STOPS });
      }
    });

    // Then git writes `HEAD:moved.ts` for a side, and it takes the first line of a long subject.
    it.each(["merge", "rebase", "cherry-pick"])("passes in a %s of a file that one side moved", async (start) => {
      const long = (text: string): string => `${"same\n".repeat(20)}${text}\nlast\n`;
      write("long.ts", long("base"));
      commit("long");
      git("checkout", "-q", "-b", "right");
      write("long.ts", long("right"));
      commit("right: ünï\nover two lines\n\nand why");
      git("checkout", "-q", "main");
      git("mv", "long.ts", "moved.ts");
      write("moved.ts", long("left"));
      commit("left: ünï\nover two lines\n\nand why");
      git(start, "right");
      expect(unmerged()).toStrictEqual(["moved.ts"]);
      expect(readFileSync(join(dir, "moved.ts"), "utf8")).toMatch(/^<{7} HEAD:.*\.ts$/m);
      await expect(answer("git checkout --ours moved.ts")).resolves.toStrictEqual(PASSES);
    });

    it("stops when a link stands where the file was", async () => {
      git("merge", "-q", "other");
      cpSync(join(dir, "a.ts"), join(dir, "copy.ts"));
      rmSync(join(dir, "a.ts"));
      symlinkSync("copy.ts", join(dir, "a.ts"));
      await expect(answer("git checkout --theirs a.ts")).resolves.toStrictEqual(STOPS);
    });

    it("stops after git checkout -m, whose conflict holds work that no commit has", async () => {
      write("a.ts", lines("mine"));
      git("checkout", "-q", "-m", "other");
      expect(unmerged()).toStrictEqual(["a.ts"]);
      await expect(answer("git checkout --ours a.ts")).resolves.toStrictEqual(STOPS);
      await expect(answer("git checkout --theirs a.ts")).resolves.toStrictEqual(STOPS);
    });

    it("stops after a stash that doesn't fit", async () => {
      write("a.ts", lines("mine"));
      git("stash", "-q");
      write("a.ts", lines("later"));
      commit("later");
      git("stash", "pop", "-q");
      expect(unmerged()).toStrictEqual(["a.ts"]);
      await expect(answer("git checkout --theirs a.ts")).resolves.toStrictEqual(STOPS);
    });

    it("looks where git does when a folder is a link", async () => {
      git("merge", "-q", "other");
      await expect(answer("git -C apps/ui checkout --ours ../k.ts")).resolves.toStrictEqual(PASSES);
      write("packages/k.ts", lines("solved"));
      write("apps/k.ts", lines("mine"));
      for (const command of [
        "git -C apps/ui checkout --ours ../k.ts",
        "git -C apps/ui/.. checkout --ours k.ts",
        "git -C apps/ui -C .. checkout --ours k.ts",
        "cd apps/ui && git checkout --ours ../k.ts",
        "cd -P apps/ui/.. && git checkout --ours k.ts",
        "cd -P apps/ui && cd .. && git checkout --ours k.ts",
        "cd apps/ui && cd .. && git checkout --ours k.ts",
        "git -C apps/ui checkout ../k.ts",
      ]) {
        expect({ command, answer: await answer(command) }).toStrictEqual({ command, answer: STOPS });
      }
    });

    it("sees a file that is there only behind the link", async () => {
      rmSync(join(dir, "apps/k.ts"));
      write("packages/k.ts", lines("mine"));
      await expect(answer("git -C apps/ui checkout ../k.ts")).resolves.toStrictEqual(STOPS);
      await expect(answer("cd apps/ui && git checkout ../k.ts")).resolves.toStrictEqual(STOPS);
    });
  });

  it("stops this repository's Go module and Blood kit tags, and no branch or path beside them", async () => {
    await expect(decide(repo, "git push origin kits/go/analyzers/v0.4.0")).resolves.toBe("deny");
    await expect(decide(repo, "git push origin kits/blood/v0.4.0")).resolves.toBe("deny");
    await expect(decide(repo, "git -C . push origin kits/go/analyzers/v0.4.0")).resolves.toBe("deny");
    await expect(decide(repo, "git -C . push origin kits/blood/v0.4.0")).resolves.toBe("deny");
    await expect(decide(repo, "git push -u origin fix/kits-go")).resolves.toBe("neither");
    await expect(decide(repo, "git -C . push -u origin fix/kits-go")).resolves.toBe("neither");
    await expect(decide(repo, "git add kits/go/README.md")).resolves.toBe("neither");
  });

  describe.each([
    ["the template", template],
    ["this repository", repo],
  ])("broad process kills in %s", (_, settings) => {
    it.concurrent.each([
      "pkill server",
      "pkill -f 'my-app'",
      "pkill -9 node",
      "sleep 1 && pkill -f server",
      "curl http://127.0.0.1:8080; /usr/bin/pkill -9 app",
      "env FOO=1 pkill -f worker",
      "nice -n 5 pkill worker",
      "timeout 5 pkill worker",
      "xargs -r pkill",
      "killall node",
      "killall -9 Docker",
      "true && /usr/bin/killall -TERM app",
      "kill -1",
      "kill -9 -1",
      "kill -TERM -1",
      "kill -s KILL -1",
      "kill --signal=TERM -1",
      "kill -- -1",
      "kill -9 12345 -1",
      "kill 0",
      "kill -TERM 0",
      "kill -9 0",
      "kill -s TERM 0",
      "kill -- 0",
      "sleep 1 && kill -9 -1",
      "sleep 1; kill -TERM 0",
      "/bin/kill -9 -1",
      "kill\t-9 -1",
      "kill -9 0 123",
      "find . -exec pkill x \\;",
      "/usr/bin/env pkill x",
      "/usr/bin/sudo pkill x",
      "/usr/bin/xargs pkill",
      "sudo --user root pkill x",
      "xargs --max-args 1 pkill",
      "xargs -J % pkill %",
      "xargs -R 1 pkill",
      "time -p pkill x",
      "exec -a n pkill x",
      "if /usr/bin/pkill x; then true; fi",
      "while /usr/bin/pkill x; do break; done",
      "until /usr/bin/pkill x; do break; done",
    ])("denies %s", async (command) => {
      await expect(decide(settings, command)).resolves.toBe("deny");
    });

    it.concurrent.each([
      "kill 12345",
      "kill -TERM 12345",
      'kill -9 "$pid"',
      'kill -0 "$pid"',
      'kill -s 0 "$pid"',
      'kill -n 0 "$pid"',
      "kill --signal 0 123",
      "kill -1 12345",
      "kill -s INT 42",
      "kill --signal=TERM 42",
      "kill -l",
      "command -v pkill",
      "which killall",
      "grep pkill README.md",
      "rg killall src/",
      'git commit -m "deny pkill and killall"',
      'echo "kill -9 -1"',
      'printf "pkill -f test\\n"',
    ])("passes %s", async (command) => {
      await expect(decide(settings, command)).resolves.toBe("neither");
    });
  });

  // `.gitignore` hides what else is in `.claude/`. A hook that a clone doesn't have fails, and then no
  // command that it reads can run.
  it("runs only hooks that are in git", () => {
    const files = bashHooks(repo).flatMap((hook) =>
      hook.args.map((arg) => arg.replace(/^\$\{CLAUDE_PROJECT_DIR\}\//, "")),
    );
    expect(files).toStrictEqual([".claude/hooks/git-restore.mts"]);
    for (const path of [".claude/hooks", ...files.map((file) => file.replace(".claude/", "kits/repo/claude/"))]) {
      const ignored = spawnSync("git", ["check-ignore", "--no-index", "-q", path], { cwd: ROOT });
      expect({ path, status: ignored.status }).toStrictEqual({ path, status: 1 });
    }
  });

  it("is what this repository runs", () => {
    expect(repo.attribution).toStrictEqual(template.attribution);
    expect(repo.permissions.deny).toStrictEqual(expect.arrayContaining(template.permissions.deny));
    expect(repo.permissions.ask).toStrictEqual(expect.arrayContaining(template.permissions.ask));
    expect(repo.hooks.PreToolUse).toStrictEqual(expect.arrayContaining(template.hooks.PreToolUse));
  });
});
