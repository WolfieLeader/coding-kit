import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import repo from "../../../.claude/settings.json" with { type: "json" };
import template from "./settings.json" with { type: "json" };

// https://code.claude.com/docs/en/permissions ("Wildcard patterns"): `*` stands in for any
// text, and a trailing ` *` that is the rule's only wildcard also matches the bare command.
function matches(rule: string, command: string): boolean {
  const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1];
  if (pattern === undefined) return false;
  const parts = pattern.split("*").map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`));
  const bare = parts.length === 2 && pattern.endsWith(" *");
  return new RegExp(bare ? `^${parts[0]?.slice(0, -1)}(?: .*)?$` : `^${parts.join(".*")}$`).test(command);
}

type Settings = Pick<typeof template, "hooks"> & {
  readonly permissions: { readonly deny: readonly string[]; readonly ask: readonly string[] };
};
type Hook = Settings["hooks"]["PreToolUse"][number]["hooks"][number];

const ROOT = join(import.meta.dirname, "../../..");

/** The hooks that see a shell command before it runs. */
function bashHooks({ hooks }: Settings): readonly Hook[] {
  return hooks.PreToolUse.filter(({ matcher }) => matcher === "Bash").flatMap((group) => group.hooks);
}

/**
 * Exit code 2 stops the command, and Claude reads what stderr says:
 * https://code.claude.com/docs/en/hooks ("Exit code 2 behavior per event").
 */
function runHook(hook: Hook, command: string): { readonly status: number | null; readonly said: string } {
  const args = hook.args.map((arg) => arg.replace(/^\$\{CLAUDE_PROJECT_DIR\}/, ROOT));
  const input = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
  const { status, stderr } = spawnSync(hook.command, args, { input, encoding: "utf8" });
  return { status, said: stderr.trim() };
}

/** A hook that stops a command comes before every rule, and deny rules before ask rules, whatever their order. */
function decide(settings: Settings, command: string): "deny" | "ask" | "neither" {
  const ran = bashHooks(settings)
    .filter((hook) => matches(hook.if, command))
    .map((hook) => runHook(hook, command));
  // Any other code is a hook that broke, and then the command runs.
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

  it("lists each Read exception after a relative rule it can carve from", () => {
    // A `!` rule reads its pattern as relative and carves only from relative rules listed
    // before it: https://code.claude.com/docs/en/permissions ("Special characters and `!` negation").
    const reads = template.permissions.deny.filter((rule) => rule.startsWith("Read("));
    for (const [index, rule] of reads.entries()) {
      if (!rule.startsWith("Read(!")) continue;
      expect(rule).not.toMatch(/^Read\(!(?:\/|~)/);
      expect(reads.slice(0, index).some((before) => !/^Read\((?:!|\/|~)/.test(before))).toBe(true);
    }
  });

  it.each([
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
  ])("asks before %j", (command) => {
    expect(decide(template, command)).toBe("ask");
  });

  it.each([
    "git push --tags",
    "git push origin --tags",
    "git push origin main --follow-tags",
    "git -C . push --tags",
    "git -C ../other push origin main --tags",
    "git -C ../other push --follow-tags",
    "git push origin HEAD:refs/tags/v2.0.0",
    "git push origin v0.4.0",
    "git push origin tag v1.2.3",
    "npm publish",
    "npm publish --access public",
    "pnpm publish",
    "pnpm --filter coding-kit publish --no-git-checks",
    "pnpm -r publish",
    "git reset --hard",
    "git reset --hard origin/main",
    "git -C ../other reset --hard HEAD~1",
    "git clean -fd",
    "git clean -xdf",
    "git clean -d --force",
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
    "gh pr merge 12 --admin",
  ])("denies %j", (command) => {
    expect(decide(template, command)).toBe("deny");
  });

  // Each one sits next to a command above.
  it.each([
    "git push",
    "git push -u origin fix/first-tags",
    "git push --force-with-lease",
    "git push --force-with-lease origin feature",
    "git push origin feature --force-with-lease --force-if-includes",
    "git tag --list v0.*",
    "git fetch --tags",
    "npm pack --dry-run",
    "npm view coding-kit version",
    "pnpm --filter coding-kit build",
    "git reset --soft HEAD~1",
    "git reset HEAD src/a.ts",
    "git clean -nd",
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
    "git commit -m 'fix: git restore src/a.ts'",
    "git worktree remove ../my-feature",
    "git worktree remove ../fix-force",
    "git -C ../main worktree remove ../old",
    "git -C ../main push origin fix/first-tags",
    "git stash list",
    "git stash push -u -m wip",
    "git branch -d merged",
    "gh pr view 12",
    "terraform plan",
    "kubectl get pods",
  ])("leaves %j alone", (command) => {
    expect(decide(template, command)).toBe("neither");
  });

  // Claude Code runs the hook when any part of a command matches, and when it can't tell the parts apart:
  // https://code.claude.com/docs/en/hooks ("How `if` patterns match Bash commands").
  it.each([
    ["git add . && git restore src/a.ts", 2],
    ["git restore --staged src/a.ts; git restore src/b.ts", 2],
    ["GIT_TRACE=1 git restore src/a.ts", 2],
    ["cd web\ngit restore src/a.ts", 2],
    ["echo $(git restore src/a.ts)", 2],
    ["git restore -S -W src/a.ts", 2],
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
    ['echo "$(git restore src/a.ts)"', 2],
  ])("reads each part of %j", (command, status) => {
    expect(bashHooks(template).map((hook) => runHook(hook, command).status)).toStrictEqual([status]);
  });

  it("says what to do in place of a git restore that it stops", () => {
    expect(bashHooks(template).map((hook) => runHook(hook, "git restore src/a.ts").said)).toStrictEqual([
      "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.",
    ]);
  });

  it("stops this repository's Go module and Blood kit tags, and no branch or path beside them", () => {
    expect(decide(repo, "git push origin kits/go/analyzers/v0.4.0")).toBe("deny");
    expect(decide(repo, "git push origin kits/blood/v0.4.0")).toBe("deny");
    expect(decide(repo, "git push -u origin fix/kits-go")).toBe("neither");
    expect(decide(repo, "git add kits/go/README.md")).toBe("neither");
  });

  // `.gitignore` hides what else is in `.claude/`. A hook that a clone doesn't have fails, and then the command runs.
  it("runs only hooks that are in git", () => {
    const files = bashHooks(repo).flatMap((hook) =>
      hook.args.map((arg) => arg.replace(/^\$\{CLAUDE_PROJECT_DIR\}\//, "")),
    );
    expect(files).toStrictEqual([".claude/hooks/git-restore.ts"]);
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
