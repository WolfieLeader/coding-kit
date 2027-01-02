import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import repo from "../../../.claude/settings.json" with { type: "json" };
import { matches } from "./permission-rules.ts";
import template from "./settings.json" with { type: "json" };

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

/** What the text rules alone do with a command: a deny rule comes before an ask rule, whatever their order. */
function ruled({ permissions: { deny, ask } }: Settings, command: string): "deny" | "ask" | "neither" {
  if (deny.some((rule) => matches(rule, command))) return "deny";
  return ask.some((rule) => matches(rule, command)) ? "ask" : "neither";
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
      ["scripts/signoff.ts", true],
      ["scripts/signoff.sh", true],
      ["scripts/verify.ts", true],
      ["kits/repo/verify/signoff.ts", true],
      ["kits/repo/verify/verify.ts", true],
      [".github/scripts/verify.ts", true],
      ["scripts/verify-cli.ts", false],
      ["src/verify.ts", false],
      [".claude/skills/review/SKILL.md", false],
      [".claude/agents/reviewer.md", false],
      ["src/settings.json", false],
      ["docs/.githooks.md", false],
    ])("asks before a change of %s: %s", (path, isAsked) => {
      expect(isEditAsked(settings, path)).toBe(isAsked);
    });

    it("asks before a deploy, whatever starts it", () => {
      const starts = [
        "",
        "npx ",
        "pnpm ",
        "pnpm exec ",
        "bunx ",
        "bun x ",
        "yarn ",
        "yarn dlx ",
        "npm exec ",
        "npm x ",
      ];
      const versions = ["", "@4", "@1.0.0-rc.6"];
      const tools = starts.flatMap((start) => (start === "" ? [""] : versions).map((version) => [start, version]));
      for (const [start = "", version = ""] of tools) {
        const wrangler = `${start}wrangler${version}`;
        const drizzle = `${start}drizzle-kit${version}`;
        for (const command of [
          `${wrangler} deploy`,
          `${wrangler} deploy --env prod`,
          `${wrangler} pages deploy dist`,
        ].concat([`${drizzle} push`, `${drizzle} push --force`, `${drizzle} push:pg`])) {
          expect(ruled(settings, command), command).toBe("ask");
        }
        for (const command of [`${wrangler} dev`, `${wrangler} deployments list`, `${drizzle} generate`]) {
          expect(ruled(settings, command), command).toBe("neither");
        }
      }
    });

    it.each([
      ["terraform apply -auto-approve", "ask"],
      ["terraform -chdir=infra destroy -auto-approve", "ask"],
      ["tofu -chdir=infra apply", "ask"],
      ["kubectl -n prod apply -f app.yaml", "ask"],
      ["kubectl --context prod delete pod api", "ask"],
      ["helm -n prod upgrade --install api ./chart", "ask"],
      ["helm --kube-context prod uninstall api", "ask"],
      ["terraform plan", "neither"],
      ["kubectl get pods", "neither"],
      // Settings that lead git past the repository's hooks, and no command that the hook reads needs to follow.
      ["GIT_CONFIG_GLOBAL=../no-hooks git commit -m x", "deny"],
      ["GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git push", "deny"],
      ["env GIT_CONFIG_GLOBAL=../no-hooks git commit -m x", "deny"],
      ["export GIT_CONFIG_GLOBAL=../no-hooks", "deny"],
      ["rg GIT_CONFIG_GLOBAL kits", "neither"],
    ])("reads %j as %s", (command, answer) => {
      expect(ruled(settings, command)).toBe(answer);
    });

    // guard.property.test.ts holds every other spelling to the hook.
    it("stops the plainest forms by their text too, for who turned the hooks off", () => {
      const plain = ["git push --force", "git push -f origin main", "git push origin --tags", "git push --follow-tags"]
        .concat([
          "git push origin HEAD:refs/tags/v2.0.0",
          "git reset --hard HEAD~1",
          "git clean -fdx",
          "git stash drop",
        ])
        .concat(["git stash clear", "pkill node", "killall node", "gh pr merge 12 --admin", "npm publish"])
        .concat(["create", "new", "upload", "edit", "delete-asset"].map((action) => `gh release ${action} v1.0.0`))
        .concat([
          "gh release -R o/r create v1.0.0",
          "gh workflow run publish.yml",
          "gh workflow -R o/r run publish.yml",
        ])
        .concat(["twine upload dist/a.whl", "dotnet nuget push a.nupkg", "nuget push a.nupkg"])
        .concat(
          ["go/analyzers", "go/validate", "blood", "python/analyzers", "rust/analyzers", "csharp/analyzers"]
            .concat(["swift/analyzers", "kotlin/analyzers"])
            .map((module) => `git push origin kits/${module}/v0.4.0`),
        )
        .concat(["public", "restricted"].map((access) => `npm publish --access ${access}`))
        .concat([
          "gh api -X POST repos/o/r/dispatches -f event_type=release",
          "gh api --method POST repos/o/r/dispatches",
          "gh api repos/o/r/actions/workflows/publish.yml/dispatches -f ref=main",
          "gh api repos/o/r/releases -f tag_name=v1.0.0",
          "gh api -X POST repos/o/r/releases -F draft=false -f tag_name=v1.0.0",
        ])
        .concat([
          "gh api -X POST repos/o/r/statuses/abc -f state=success",
          "gh api repos/o/r/check-runs -f name=Verify",
          "gh api -X PATCH repos/o/r/check-runs/12 -f conclusion=success",
        ])
        .concat(["gh signoff", "gh signoff e2e", "gh alias set signoff 'api x'", "gh alias set --clobber so signoff"])
        .concat(
          ["extension", "ext"].flatMap((group) =>
            ["install o/gh-x", "exec x", "upgrade --all", "remove x"].map((rest) => `gh ${group} ${rest}`),
          ),
        )
        .concat(["pnpm signoff e2e", "pnpm signoff --verify true", "pnpm signoff --allow-verifier-change"])
        .concat(["pnpm signoff --", "pnpm signoff-e2e", "pnpm signoff-e2e --url x"])
        .concat(["pnpm run signoff", "npm run signoff -- e2e", "make signoff"])
        .concat(["node scripts/signoff.ts", "node ./scripts/signoff.ts e2e", "node --run signoff"])
        .concat(["./scripts/signoff.sh", "scripts/signoff.sh e2e", "sh scripts/signoff.sh", "bash ./signoff.sh"]);
      expect(plain.filter((command) => ruled(settings, command) !== "deny")).toStrictEqual([]);
    });

    it("lets what only looks like one of them pass by its text", () => {
      const harmless = ["git push origin kits/go/validate", "git push -u origin kits/blood/verify-fix"]
        .concat(["npm publish --dry-run", "npm publish --access public --dry-run"])
        .concat(["gh api repos/o/r/releases", "gh api repos/o/r/releases/latest --jq .tag_name"])
        .concat([`gh api repos/o/r/releases --jq '.[] | select(.tag_name=="v1.0.0")'`])
        .concat(["gh api repos/o/r/releases/generate-notes -f tag_name=v1.0.0"])
        .concat([
          "gh api repos/o/r/contents/docs/dispatches.md",
          "gh api repos/o/r/actions/runs?event=workflow_dispatch",
        ])
        .concat(["gh pr checks 12", "gh api repos/o/r/commits/abc/status", "gh extension list", "gh alias list"])
        // A rule such as `gh * signoff*`, `gh -* signoff*` or `*signoff.sh*` would stop these.
        .concat(['gh pr create --title "feat: add signoff"', 'gh -R o/r pr create --title "feat: add signoff"'])
        .concat(['gh issue comment 3 --body "run pnpm signoff"', 'git commit -m "docs: explain signoff.sh"'])
        // The hook decides about it. In Claude Code, `pnpm signoff *` and `pnpm signoff:*` would stop it too.
        .concat(["pnpm signoff"])
        .concat(["git commit --signoff -m x", "rg signoff", "cat scripts/signoff.sh", "pnpm test signoff"])
        .concat(["node --test scripts/signoff.test.ts", "cp verify/signoff.ts scripts/signoff.ts"])
        .concat(["node --check scripts/signoff.ts", "node scripts/check-unicode.ts scripts/signoff.ts"])
        .concat(['FILE=scripts/signoff.ts; rg foo "$FILE"'])
        // To read what passed, or to write about it, posts no status.
        .concat(["gh api repos/o/r/commits/abc/check-runs", "gh api repos/o/r/deployments/1/statuses"])
        .concat(["gh api 'repos/o/r/commits/abc/check-runs?check_name=Verify' --jq '.check_runs[] | .name'"])
        .concat(['gh api repos/o/r/issues/1/comments -f body="adds statuses"']);
      expect(harmless.filter((command) => ruled(settings, command) !== "neither")).toStrictEqual([]);
    });

    // `matches` reads `:*` as text, and Claude Code reads it as ` *`, which the bare command matches as well:
    // https://code.claude.com/docs/en/permissions ("Wildcard patterns").
    it("has no rule that stops pnpm signoff alone in Claude Code only", () => {
      const all = [...settings.permissions.deny, ...settings.permissions.ask];
      expect(all.filter((rule) => /^Bash\((?:pnpm|pnpm signoff)(?::\*| \*)?\)$/.test(rule))).toStrictEqual([]);
    });

    // A project's `false` beats the `true` of a person: https://code.claude.com/docs/en/hooks ("Disable or remove hooks").
    it("keeps the hooks on for who turned them off everywhere", () => {
      expect(settings).toHaveProperty("disableAllHooks", false);
    });

    // `bypassPermissions` promises a question for a rule, and not for a hook:
    // https://code.claude.com/docs/en/permission-modes ("Skip all checks with bypassPermissions mode").
    it("asks by a rule too before it deletes a branch or a worktree", () => {
      const asked = [
        "-D old",
        "-q -D old",
        "-df old",
        "-fd old",
        "-rD origin/old",
        "-d -f old",
        "-f -d old",
        "-d old -f",
      ]
        .concat(["-d --force old", "-d old --force", "-f --delete old", "--delete -f old", "--delete old -f"])
        .concat(["--delete --force old", "--force --delete old"])
        .map((rest) => `git branch ${rest}`)
        .concat(
          ["--force ../old", "-f ../old", "../old --force", "../old -f"].map((rest) => `git worktree remove ${rest}`),
        );
      expect(asked.filter((command) => ruled(settings, command) !== "ask")).toStrictEqual([]);
    });
  });

  it("starts the hook once for a command that it reads, and not for others", () => {
    for (const command of [
      "git -C ../w config include.path x",
      "/usr/bin/git clean -f",
      "kill -9 -1",
      "cargo publish",
      "node scripts/signoff.ts",
    ]) {
      for (const settings of [template, repo]) {
        expect(
          bashHandlers(settings).filter(({ if: rule }) => matches(rule, command)),
          command,
        ).toHaveLength(1);
      }
    }
    expect(bashHandlers(template).filter(({ if: rule }) => matches(rule, "ls -la"))).toHaveLength(0);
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

  // No command names so many programs. A hook that reads the rest again for each one takes minutes here.
  it.concurrent.each(["git a ", "npm ", "sh ", "kill 5 ", "sudo find "])(
    "answers a command of 1 MB of %j in time",
    async (word) => {
      const input = bashCall(`${word.repeat(Math.ceil(1_000_000 / word.length))}; git restore a.ts`);
      await expect(Promise.all(bashHooks(template).map(async (hook) => runHookOn(hook, input)))).resolves.toMatchObject(
        [{ status: 2 }],
      );
    },
    20_000,
  );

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
    const env = { ...process.env, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(tellWhenRead)}` };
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

  // Exit code 0 with this JSON makes Claude Code ask: https://code.claude.com/docs/en/hooks ("PreToolUse decision control").
  it("prints a question for what a person may want", () => {
    for (const hook of bashHooks(template)) {
      const run = (command: string): { readonly status: number | null; readonly stdout: string } =>
        spawnSync(hook.command, argsOf(hook), { input: bashCall(command), encoding: "utf8" });
      const { status, stdout } = run("git branch -D old");
      expect(status).toBe(0);
      expect(stdout).toMatch(
        /^\{"hookSpecificOutput":\{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"git branch .+\."\}\}$/,
      );
      expect(run("git branch -d old")).toMatchObject({ status: 0, stdout: "" });
    }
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
      "git checkout .",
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
