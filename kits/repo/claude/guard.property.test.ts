import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import repo from "../../../.claude/settings.json" with { type: "json" };
import { commandsOf, judge } from "./hooks/git-restore.mts";
import { matches } from "./permission-rules.ts";
import template from "./settings.json" with { type: "json" };

/**
 * What the guard promises, each as a property: **however a command is spelled, the guard says what the command does.**
 *
 * A generator makes a command from words, so it knows the right answer. Then it spells the words in the ways that people and
 * agents do: options in any order, quotes, git's own options, a runner in front, a shell around it. Nothing here runs a
 * generated command: the guard only reads it. To add a mistake, add its words to a list below, and no spelling of it.
 */
type Words = readonly string[];
type Next = () => number;

/** The same numbers for the same seed, so a failure comes back. */
function mulberry32(seed: number): Next {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function pick<T>(items: readonly T[], next: Next): T {
  const item = items[Math.floor(next() * items.length)];
  if (item === undefined) throw new RangeError("nothing to pick from");
  return item;
}

/** Some of the items, in any order. */
function some<T>(items: readonly T[], next: Next): readonly T[] {
  return items.filter(() => next() < 0.3).toSorted(() => next() - 0.5);
}

// --- What a command does ---

/** A command in parts: each option with its value, and the names. Programs read options anywhere among the names. */
type Deed = {
  readonly start: Words;
  /** What makes it harmful, or looks as if it did. */
  readonly options?: readonly Words[];
  /** More options, which change nothing about the answer. */
  readonly others?: readonly Words[];
  readonly names?: Words;
  readonly files?: Words;
};

/** `git` with `options` and with some of the `others`. In a name or an option, a space stands between two words. */
function git(command: string, options: string, names = "", others = "", files?: string): Deed {
  const words = (text: string): Words => text.split(" ").filter(Boolean);
  // `-o~ci.skip` is an option and its value, as two words.
  const groups = (text: string): readonly Words[] => words(text).map((option) => option.split("~"));
  const given = { start: ["git", command], options: groups(options), others: groups(others), names: words(names) };
  return files === undefined ? given : { ...given, files: words(files) };
}

const PUSH = "-u -q --progress --set-upstream -o~ci.skip --push-option~fast --push-option=x --force-with-lease";
const COMMIT = "-a -q -s --amend -m~--force -m~x --message~--hard --author~a --date=now -uno --no-edit";
const CONFIG =
  "--local --global --system --worktree --file~.git/config -f~.git/config -zf~x -flocal --type~path -t~path --comment~--list";
const OVER = "--no-progress -q --quiet";

/** Of package managers. Their values are words that can stand for something else. */
const PACKAGE_OPTIONS = [
  ["--registry", "https://r.example.com"],
  ["--access", "public"],
  ["--otp", "123456"],
].concat([["--tag", "test"], ["--filter", "test"], ["-C", "add"], ["--silent"], ["--provenance"]]);

/** Each way to make `gh api` send something. */
const API_WRITES = [["-X", "POST"], ["-XDELETE"], ["--method=patch"], ["-f", "ref=x"]].concat([
  ["-F", "draft=false"],
  ["--input", "a.json"],
]);
const apiWrites = (endpoint: string): readonly Deed[] =>
  API_WRITES.map((write) => ({
    start: ["gh", "api"],
    options: [write],
    others: [["-H", "Accept: x"], ["--jq", ".id"], ["-i"]],
    names: [endpoint],
  }));

/** Other names than `signoff` alone, and other programs that start it. */
const SIGNOFFS = ["make signoff-e2e", "pnpm signoff-e2e", "pnpm run signoff/e2e", "./scripts/signoff-e2e.sh qa"]
  .concat([
    "gmake signoff",
    "gmake -C ../app -s signoff",
    "just signoff",
    "just lint signoff",
    "just -f a web::signoff",
  ])
  .concat(["task signoff", "task -d ../app lint signoff:e2e", "mise run signoff", "mise r -f signoff e2e"])
  .concat(["mise signoff", "mise tasks run signoff", "mise watch signoff", "mise run lint ::: signoff"])
  .concat(["turbo run signoff", "turbo run lint web#signoff", "turbo signoff --filter web", "turbo watch signoff"])
  .concat(["vp run signoff", "vp run -w signoff", "vp run -t web#signoff", "vpr signoff"])
  .concat([
    "tsx watch scripts/signoff.ts",
    "npx tsx watch scripts/signoff.ts",
    "pnpm exec tsx watch scripts/signoff.ts",
  ])
  .concat([
    "tsx watch --clear-screen=false --ignore a.ts scripts/signoff.ts",
    "tsx --tsconfig a.json scripts/signoff.ts",
  ])
  .concat(["node --experimental-strip-types scripts/signoff.ts", "node --watch-path src scripts/signoff.ts e2e"])
  .concat(["node scripts/signoff.ts --check", "node --check scripts/a.ts && node scripts/signoff.ts"])
  // With `--run`, Node ignores `--check`.
  .concat(["node --run signoff --check", "node --check --run=signoff"]);

const DENIED: Readonly<Record<string, readonly Deed[]>> = {
  "a forced push": [
    ...["-f", "--force", "-uf", "-fu", "-qf", "--mirror", "--mir"].map((force) =>
      git("push", force, "origin main", PUSH),
    ),
    ...["+main", "+HEAD:main", "main +fix/a"].map((ref) => git("push", "", `origin ${ref}`, PUSH)),
    git("push", "--force-with-lease --force", "origin main", PUSH),
    git("push", "", "", PUSH, "origin +main"),
    // What `git push` runs, without the repository's `pre-push`.
    ...["-f", "--force", "--mirror"].map((force) => git("send-pack", force, "origin main", "-q --thin --atomic")),
    git("send-pack", "", "origin +main", "-q --thin --atomic"),
  ],
  "a pushed release tag": [
    ...["--tags", "--tag", "--follow-tags", "--follow"].map((tags) => git("push", tags, "origin main", PUSH)),
    ...["v0.4.0", "v2.0.0", "v3", "v1.2", "1.2.3", "api/v1.2.3", "kits/go/analyzers/v0.4.0", "web@1.2.3", "v1.0.0-rc.1"]
      .concat(["tag nightly", "refs/tags/nightly", "tags/nightly", "HEAD:refs/tags/nightly", ":refs/tags/nightly"])
      .concat(["main v0.4.0", ":v1.0.0", "HEAD:refs/heads/main api/v0.4.0", "v$VERSION"])
      .map((ref) => git("push", "", `origin ${ref}`, PUSH)),
    git("push", "--delete", "origin v1.0.0", "-q"),
    git("push", "-d", "origin v1.0.0", "-q"),
    ...["v0.4.0", "refs/tags/nightly"].map((ref) => git("send-pack", "", `origin ${ref}`, "-q --thin")),
  ],
  "a skipped hook": [
    ...["--no-verify", "--no-verif", "-n", "-an", "-nm~x", "-anm~x"].map((skip) => git("commit", skip, "", COMMIT)),
    ...["--no-verify", "-n"].map((skip) => git("am", skip, "a.mbox", "-3 -q -C~1 --whitespace~fix")),
    git("merge", "--no-verify", "main", "-q --no-ff -m~x -s~ort -X~ours --no-edit"),
    git("pull", "--no-verify", "origin main", "-q --rebase --depth~1 -j --recurse-submodules"),
    git("rebase", "--no-verify", "main", "-i -q --onto~x --autostash -s~ort"),
    git("push", "--no-verify", "origin main", PUSH),
    git("ci", "--no-verify", "", "-m~x -q"),
  ],
  "a setting that turns the hooks off": [
    ...["core.hooksPath", "core.hookspath", "include.path", "includeIf.gitdir:/a.path"].flatMap((key) => [
      git("config", "", `${key} /dev/null`, `${CONFIG} --add --replace-all`),
      git("config", "", `set ${key} x`, `${CONFIG} --append`),
      ...["--unset", "--unset-all"].map((unset) => git("config", unset, key, CONFIG)),
      git("config", "", `unset ${key}`, `${CONFIG} --all`),
      ...["-c", "--config"].map((option) =>
        git("clone", `${option}~${key}=x`, "https://example.com/a.git", "-q --depth~1"),
      ),
      { start: ["git", "-c", `${key}=x`, "commit"], others: [["-m", "x"]] },
      { start: ["git", `--config-env=${key}=X`, "status"] },
    ]),
    ...["core", "include", "includeIf.gitdir:/"].flatMap((section) => [
      git("config", "--remove-section", section, "--local"),
      git("config", "--rename-section", `harmless ${section}`, "--local"),
      git("config", "", `rename-section harmless ${section}`, "--local"),
    ]),
  ],
  "changes thrown away": [
    ...["--hard", "--har", "--h", "--merge"].flatMap((hard) =>
      ["", "HEAD~1"].map((to) => git("reset", hard, to, "-q")),
    ),
    ...["-f", "-fd", "-xdf", "-dfx", "--force", "--forc"].map((force) => git("clean", force, "src", "-d -q -x -e~a")),
    ...["-f", "-rf", "-fr", "--force", "-rf --dry-run --no-dry-run"].map((force) =>
      git("rm", force, "src/a.ts", "-r -q"),
    ),
    ...["drop", "clear", "drop stash@{1}"].map((name) => git("stash", "", name, "-q")),
    ...["-f", "-qf", "--force", "--discard-changes", "--discard"].map((force) =>
      git("switch", force, "main", `${OVER} -c~new`),
    ),
    ...["-f", "-qf", "--force", "--forc"].map((force) => git("checkout", force, "main", `${OVER} -b~new --detach`)),
    ...["", "HEAD", "origin/main"].map((from) => git("checkout", "", from, "-q", "src/a.ts")),
    ...["src/*.ts", ":/", ":(glob)src/**"].map((name) => git("checkout", "", name, "-q")),
    ...[
      "",
      "-W",
      "--worktree",
      "-SW",
      "-S -W",
      "--staged --worktree",
      "--staged --no-staged",
      "--staged --w",
      "--staged --work",
      "--no-worktree --worktree --staged",
      "-sStaging",
      "-s~main",
      "--source~-S",
    ].map((options) => git("restore", options, "src/a.ts", "-q --progress")),
  ],
  // The tools that the guard never heard of hold it to the rule, and not to a list of its own.
  "a published package": [
    ...[
      "npm",
      "pnpm",
      "pnpm -r",
      "pnpm recursive",
      "pnpm run",
      "npm run",
      "bun",
      "yarn",
      "yarn npm",
      "deno",
      "uv",
      "poetry",
    ]
      .concat(["cargo", "cargo +nightly", "cargo --config a.toml", "cargo ws", "cargo workspaces", "cargo release"])
      .concat(["changeset", "lerna", "corepack pnpm", "npm exec --", "yarn workspace web npm", "pnpm -w", "npm -w web"])
      // The value of an option is no command, also when a command or a file has that name.
      .concat(["npm -w packages/docs", "npm -w docs", "pnpm --loglevel info", "pnpm --pnpmfile .pnpmfile.cjs"])
      .concat(["cargo --target-dir t", "npm --script-shell sh --userconfig test", "yarn --mutex network"])
      .map((line) => ({ start: line.split(" "), others: PACKAGE_OPTIONS, names: ["publish"] })),
    ...["pnpm exec", "pnpm dlx", "pnpm", "npx", "bunx", "yarn dlx", "npm x --"].flatMap((runner) =>
      ["lerna", "nx release", "jsr", "@changesets/cli", "npm@11", "turbo run", "acme-ship", "@acme/ship@2.1.0"].map(
        (tool) => ({ start: runner.split(" "), others: PACKAGE_OPTIONS, names: [...tool.split(" "), "publish"] }),
      ),
    ),
    ...["--dry-run=false", "--dry-run false", "--no-dry-run", "--dry-run --no-dry-run"].map((real) => ({
      start: ["npm", "publish"],
      options: [real.split(" ")],
    })),
    // These have no such option.
    ...["changeset", "lerna", "vsce", "@vscode/vsce"].map((tool) => ({
      start: ["npx", tool, "publish"],
      options: [["--dry-run"]],
    })),
    // Yarn 1 takes an option that it doesn't know, and publishes. Only `yarn npm publish` has this one.
    ...["yarn", "yarnpkg", "corepack yarn", "npx yarn@1", "yarn workspace web", "yarn workspaces run", "yarn run"]
      .concat(["yarn --cwd web", "yarn --mutex network", "yarn --silent", "npx --loglevel info yarn@1.22.22"])
      .map((line) => ({ start: line.split(" "), options: [["--dry-run"]], names: ["publish"] })),
    { start: ["npx", "--loglevel", "lerna", "publish"], options: [["--dry-run"]] },
    ...["twine upload dist/a.whl", "python -m twine upload dist/a.whl", "uvx twine upload -r pypi dist/a.whl"]
      .concat(["dotnet nuget push a.nupkg --source x", "nuget push a.nupkg"])
      .map((line) => ({ start: line.split(" ") })),
  ],
  "a release or a run made with gh": [
    ...["create", "new", "upload", "edit", "delete", "delete-asset"].flatMap((action) => [
      {
        start: ["gh", "release", action],
        others: [
          ["-R", "o/r"],
          ["--notes", "x"],
        ],
        names: ["v0.5.0"],
      },
      { start: ["gh", "-R", "o/r", "release", action], names: ["v0.5.0"] },
      { start: ["gh", "release", "--repo", "o/r", action], names: ["v0.5.0"] },
    ]),
    {
      start: ["gh", "workflow", "run"],
      others: [
        ["--ref", "main"],
        ["-R", "o/r"],
      ],
      names: ["publish.yml"],
    },
    { start: ["gh", "workflow", "-R", "o/r", "run"], names: ["publish.yml"] },
    { start: ["gh", "pr", "merge"], options: [["--admin"]], others: [["--squash"]], names: ["12"] },
    ...["repos/o/r/git/refs", "/repos/o/r/git/refs/tags/v1", "repos/{owner}/{repo}/releases", "repos/$REPO/releases/12"]
      .concat([
        "repos/o/r/dispatches",
        "repos/o/r/actions/workflows/a.yml/dispatches",
        "repos/o/r/git/refs%2Ftags%2Fv1",
      ])
      .concat(["repos/$REPO/$WHAT", "repos/$OWNER/$REPO/git/$WHAT", "https://api.github.com/repos/o/r/releases"])
      .concat(["repositories/123/dispatches", "repositories/$ID/releases", "repos/$OWNER/web/git/$WHAT"])
      .concat(["https://ghe.example.com/api/v3/repos/o/r/dispatches", "https://$HOST/api/v3/repositories/1/git/refs"])
      .flatMap(apiWrites),
  ],
  "a commit signed off": [
    ...["repos/o/r/statuses/abc", "/repos/$REPO/statuses/$SHA", "repos/$OWNER/$NAME/statuses/$SHA"]
      .concat(["repos/{owner}/{repo}/statuses/{sha}", "repositories/123/statuses/$SHA", "repos/o/r/%73tatuses/abc"])
      .concat([
        "repos/o/r/check-runs",
        "repos/$REPO/check-runs/12",
        "https://ghe.example.com/api/v3/repos/o/r/check-runs",
      ])
      .flatMap(apiWrites),
    ...["signoff", "signoff create -f", "-R o/r signoff", "alias set signoff x", "alias set --clobber so signoff"].map(
      (rest) => ({ start: ["gh", ...rest.split(" ")] }),
    ),
    { start: ["gh", "alias", "set", "so"], names: ["!scripts/signoff.sh e2e"] },
    ...["pnpm", "pnpm run", "pnpm -r run", "pnpm -w", "npm run", "npm run-script", "npm -w web run", "yarn", "yarn run"]
      .concat(["yarn workspace web", "bun", "bun run", "deno task", "corepack pnpm run", "npx", "pnpm exec"])
      .flatMap((line) =>
        ["signoff", "signoff:e2e"].map((name) => ({
          start: line.split(" "),
          others: PACKAGE_OPTIONS,
          names: [name],
        })),
      ),
    ...["node", "node --watch", "node --", "npx tsx", "bun", "bun run", "deno run -A"].flatMap((line) =>
      ["scripts/signoff.ts", "../app/scripts/signoff.mts"].map((name) => ({
        start: line.split(" "),
        names: [name, "qa"],
      })),
    ),
    {
      start: ["node"],
      others: [["--no-warnings"], ["--import", "./a.mjs"], ["-r", "./a.cjs"], ["--env-file=a"]],
      names: ["scripts/signoff.ts"],
    },
    ...["--run signoff", "--run=signoff", "--run signoff:e2e"].map((run) => ({ start: ["node", ...run.split(" ")] })),
    ...["sh", "bash -x", "bash -euo pipefail", "zsh"].map((shell) => ({
      start: shell.split(" "),
      names: ["scripts/signoff.sh", "qa"],
    })),
    { start: ["make"], others: [["-C", "../app"], ["-s"], ["CI=1"]], names: ["signoff"] },
  ],
  "an extension of gh that changes or runs": ["extension", "extensions", "ext"].flatMap((group) =>
    ["install o/gh-x", "exec x", "upgrade --all", "remove x"].map((rest) => ({
      start: ["gh", group, ...rest.split(" ")],
    })),
  ),
  "a broad process kill": [
    ...["server", "-f my-app", "-9 node", "-TERM -u me x"].flatMap((args) =>
      ["pkill", "killall"].map((program) => ({ start: [program, ...args.split(" ")] })),
    ),
    ...["-1", "0"].flatMap((target) =>
      ["", "-9", "-TERM", "-s KILL", "-n 9", "--signal=TERM", "--signal TERM", "--", "-9 --", "-9 123"].map(
        (signal) => ({ start: ["kill", ...signal.split(" ").filter(Boolean), target] }),
      ),
    ),
  ],
};

const ASKED: Readonly<Record<string, readonly Deed[]>> = {
  "a deleted branch": [
    "-D",
    "-Dq",
    "-rD",
    "-df",
    "-fd",
    "-d -f",
    "-f -d",
    "--delete --force",
    "-d --force",
    "--del -f",
  ].map((options) => git("branch", options, "old", "-q")),
  "a deleted worktree": ["--force", "-f", "-ff", "-f -f", "--forc"].map((force) =>
    git("worktree", force, "remove ../old"),
  ),
  "a merged pull request": [
    { start: ["gh", "pr", "merge"], others: [["--squash"], ["-R", "o/r"], ["--auto"]], names: ["12"] },
    { start: ["gh", "pr", "-R", "o/r", "merge"], names: ["12"] },
    ...["repos/o/r/pulls/12/merge", "/repos/$REPO/pulls/$N/merge", "repositories/123/pulls/12/merge"].flatMap(
      (endpoint) =>
        [["-X", "PUT"], ["--method=put"]].map((write) => ({
          start: ["gh", "api"],
          options: [write],
          others: [
            ["-f", "merge_method=squash"],
            ["-H", "Accept: x"],
          ],
          names: [endpoint],
        })),
    ),
  ],
};

/** Each of these stands beside something above, and does no harm. */
const PASSED: readonly Deed[] = [
  ...["main", "fix/first-tags", "release/v1.2", "v1.x", "docs/v0.4-notes", "HEAD:release/v1.2.3", "fix/a+b", "tag"]
    .concat(["HEAD:refs/heads/release/v1.2.3", "main:main", ":old", "$BRANCH", "kits/go/x"])
    .map((ref) =>
      git(
        "push",
        "",
        `origin ${ref}`,
        `${PUSH} -n --dry-run --no-tags --no-mirror --force-if-includes -o~+tag -of -uo~+tag`,
      ),
    ),
  git("commit", "", "", `${COMMIT} -v --verbose --verify`),
  git("commit", "", "", "-q -m~x", "--no-verify"),
  git("merge", "", "main", "-n --no-verify-signatures -m~--no-verify"),
  git("rebase", "", "main", "-n -i -x~make"),
  ...["core.hooksPath", "core.hookspath", "include.path", "includeIf.gitdir:/a.path"].flatMap((key) => [
    ...["--get", "--get-all", "--get-regexp"].map((get) => git("config", get, key, "--show-origin --global")),
    git("config", "", `get ${key}`, "--show-origin --global --all"),
    git("config", "", key, "--local -t~path"),
    git("config", "", `user.name ${key}`, "--local"),
  ]),
  ...["--list", "-l"].map((list) => git("config", list, "", "--show-origin --local")),
  git("config", "", "include.pathology x", "--local"),
  git("config", "", "myinclude.path x", "--local"),
  git("config", "--rename-section", "include.old harmless", "--local"),
  git("clone", "-c~core.autocrlf=false", "https://example.com/a.git", "-q"),
  ...["", "--soft", "--keep", "--mixed"].map((soft) => git("reset", soft, "HEAD~1", "-q")),
  git("reset", "", "", "-q", "--hard"),
  git("reset", "", "HEAD src/hard.ts", "-q"),
  git("clean", "-n", "src", "-d -x -ef -e~-f --exclude~--force"),
  git("clean", "-nd", "", "-q", "-f"),
  git("rm", "", "src/a.ts", "-r -q --cached"),
  git("rm", "--cached -f", "src/a.ts", "-r -q"),
  ...["-rf --dry-run", "-rf -n", "-rfn", "-f --dry"].map((dry) => git("rm", dry, "src/a.ts", "-q")),
  git("send-pack", "", "origin main", "-q --thin --atomic -n --dry-run --force-with-lease"),
  ...["", "list", "show", "push", "pop", "apply"].map((command) =>
    git("stash", "", command, command === "push" ? "-u -m~drop" : ""),
  ),
  git("switch", "", "main", "-q --detach"),
  ...["-c~fix/-f", "-C~fix/new", "-cf", "--create~force"].map((create) => git("switch", create, "", "-q --no-track")),
  ...["-b~fix/new", "-B~fix/-f", "-bf", "--detach"].map((create) => git("checkout", create, "", "-q")),
  ...[
    "-S",
    "--staged",
    "--st",
    "-qS",
    "-S -s~main",
    "-S -sHEAD",
    "--worktree --no-worktree --staged",
    "--no-staged -S",
  ].map((staged) => git("restore", staged, "src/a.ts src/WS-W.ts", "-q")),
  ...["merged", "fix/force-Delete", "fix-f", "feat/Dark"].map((name) => git("branch", "-d", name, "-q")),
  ...["*-f", "fix-D*"].map((name) => git("branch", "--list", name)),
  git("branch", "--force", "main origin/main", "-q"),
  git("branch", "-m", "old-D new", "-q"),
  git("worktree", "", "remove ../fix-force"),
  git("worktree", "--force", "add ../new"),
  git("log", "--grep~pkill", "", "-1 --oneline --grep~--no-verify --grep=--hard", "push"),
  git("tag", "--list", "v0.*"),
  git("fetch", "--tags", "", "-q"),
  git("grep", "", "includeIf"),
  git("submodule", "", "foreach git status"),
  // A `Signed-off-by` line is a promise about a license, and no status.
  ...["commit", "rebase", "cherry-pick", "am", "format-patch"].map((command) =>
    git(command, "--signoff", "main", "-q"),
  ),
  git("switch", "", "feat/signoff", "-q"),
  git("add", "", "scripts/signoff.ts scripts/signoff.sh"),
  git("bisect", "", "run pnpm test"),
  ...[
    "pnpm test publish",
    "pnpm --filter web test publish.test.ts",
    "pnpm vitest run publish",
    "pnpm add publish-utils",
  ]
    .concat([
      "npm run publish:docs",
      "pnpm run publish:docs",
      "cargo test publish",
      "npm publish --dry-run",
      "npm view web",
    ])
    .concat([
      "cargo publish --dry-run --locked",
      "pnpm -r publish --dry-run",
      "npm publish --help",
      "uv sync",
      "uv build",
    ])
    .concat(["twine check dist/a.whl", "dotnet nuget list source", "dotnet publish -c Release", "bun test publish"])
    .concat([
      "gh release list",
      "gh release view v1",
      "gh release download v1",
      "gh release create --help",
      "gh run watch 12",
    ])
    .concat(["gh workflow list", "gh workflow view publish.yml", "gh pr view 12", "gh pr checks 12"])
    .concat(
      ["repos/o/r", "repos/$REPO", "repos/$OWNER/$NAME", "repos/{owner}/{repo}", "repositories/123"]
        .concat(["https://ghe.example.com/api/v3/repos/$REPO"])
        .flatMap((repository) =>
          ["issues/$N/comments", "issues/$N/labels", "pulls/$N/comments/$ID/replies", "pulls/$N/requested_reviewers"]
            .concat(["commits/$SHA/comments", "contents/$FILE", "git/blobs"])
            .map((rest) => `gh api ${repository}/${rest} -f body=x`),
        ),
    )
    .concat([
      "pnpm --filter publish build",
      "yarn workspace publish build",
      "cargo build -p publish",
      "npm help publish",
    ])
    .concat([
      "npm publish --dry-run true",
      "npm --dry-run publish",
      "npx @acme/cli publish --dry-run",
      "pnpm exec nx release publish --dry-run",
    ])
    .concat(["npm publish --access public --dry-run", "yarn npm publish --dry-run", "yarn dlx jsr publish --dry-run"])
    .concat(["yarn workspace web npm publish --dry-run", "yarn workspaces foreach -A npm publish --dry-run"])
    .concat(["yarn --silent npm publish --dry-run", "yarn workspaces foreach -pv npm publish --dry-run"])
    .concat(["npx eslint publish", "npx prettier --write publish", "npx --yes prettier publish", "pnpm oxlint publish"])
    .concat(["uv run ruff check publish", "uv run --no-sync ruff check publish", "uv run --frozen mypy publish"])
    .concat(["npm run -w publish build", "npm -w publish run build", "pnpm -w test publish", "pnpm -r test publish"])
    .concat(["pnpm --silent test publish", "cargo --locked test publish", "pnpm run -r test publish"])
    .concat(["npm i -D nuget push", "uv add twine upload", "pnpm add twine upload", "npm --silent install nuget push"])
    .concat(["npx vitest@4 run publish", "npm run build -- publish", "bun run src/cli.ts publish", "pnpm why publish"])
    .concat(["cargo nextest run publish", "uv run pytest publish", "npm start -- publish", "find . -name pkill -print"])
    .concat(["gh api repos/o/r/releases", "gh api repos/o/r/git/refs -X GET -f per_page=1", "gh api user -f x=y"])
    .concat([
      "gh api repos/o/r/releases/generate-notes -f tag_name=v1",
      "gh api repos/$REPO/issues/1/comments -f body=x",
    ])
    .concat(["gh api repos/o/r/pulls/12/merge", 'gh api repos/o/r/releases --jq .[]|select(.tag_name=="v1").id'])
    .concat(["gh api repos/o/r/contents/pulls/12/merge -X PUT", "git push origin kits/go/validate"])
    .concat(["gh api repos/o/r/contents/docs/dispatches.md -X PUT", "gh api repos/o/releases/issues -f title=x"])
    .concat(["gh api repos/$OWNER/$REPO/pulls/1 -X PATCH -f state=closed", "gh api repos/$REPO/git/blobs -f content=x"])
    .concat(["kill --signal 0 123", "kill --signal=TERM 42", "grep pkill README.md", "rg killall src/"])
    .concat(["kill 123", "kill -9 123", "kill $pid", "kill -0 $pid", "kill -s 0 123", "kill -n 0 123", "kill -1 123"])
    .concat([
      "kill -l",
      "kill -s INT 42",
      "kill -- -123",
      "ls -l /usr/bin/pkill",
      "pgrep -fl server",
      "tmux kill-server",
    ])
    .concat(["docker exec web pkill nginx", "docker kill web", "which pkill", "command -v pkill", "man pkill"])
    // To read, copy, check and test the script is work like any other.
    .concat(["rg signoff", "cat scripts/signoff.sh", "cp verify/signoff.ts scripts/signoff.ts", "command -v signoff"])
    .concat([
      "chmod +x scripts/signoff.sh",
      "pnpm oxlint scripts/signoff.ts",
      "pnpm vitest run scripts/signoff.test.ts",
    ])
    .concat([
      "pnpm test signoff",
      "npm run test -- signoff",
      "node scripts/seed.ts signoff",
      "sh scripts/seed.sh signoff",
    ])
    // A program that gets its name reads it, and `--check` runs nothing.
    .concat(["node scripts/check-unicode.ts scripts/signoff.ts", "node --check scripts/signoff.ts"])
    .concat(["node -c scripts/signoff.ts", "tsx watch scripts/dev.ts scripts/signoff.ts"])
    .concat(["pnpm vitest run scripts/signoff-e2e.test.ts", "node --test scripts/signoff.spec.ts"])
    .concat(["./scripts/signoff.test.ts", "make docs/signoff-e2e.md", "deno task test signoff"])
    .concat(["just --show signoff", "just -f signoff/justfile build", "task -d signoff build", "task test -- signoff"])
    .concat(["turbo run build --filter signoff", "turbo run test -- signoff", "turbo ls signoff"])
    .concat(["mise run test signoff", "mise use signoff", "vp run test signoff", "vp run -F signoff build"])
    .concat(["pnpm --filter signoff build", "npm -w signoff run build", "yarn workspace signoff build"])
    .concat(["pnpm add signoff", "sudo -u signoff ls", "make -C signoff build", "node --run verify"])
    .concat(["gh run list --workflow signoff.yml", "gh -R o/r pr create --title signoff", "gh alias list"])
    .concat(["gh extension list", "gh ext search signoff", "gh api repos/o/r/commits/abc/status"])
    .concat(["gh api repos/o/r/commits/abc/check-runs", "gh api repos/o/r/deployments/1/statuses"])
    .map((line) => ({ start: line.split(" ") })),
];

// --- How it is spelled ---

/** The words of a deed, with its options anywhere among its names, and some options more. */
function wordsOf({ start, options = [], others = [], names = [], files }: Deed, next: Next): Words {
  const rest = names.map((name) => [name]);
  // The order of the names counts, and that of the options that were asked for: the last of `-S --no-staged` wins.
  let least = 0;
  for (const option of options) {
    const at = least + Math.floor(next() * (rest.length + 1 - least));
    rest.splice(at, 0, [...option]);
    least = at + 1;
  }
  for (const other of some(others, next)) rest.splice(Math.floor(next() * (rest.length + 1)), 0, [...other]);
  return [...start, ...rest.flat(), ...(files === undefined ? [] : ["--", ...files])];
}

const GIT_OPTIONS = [["-C", "../w"], ["-C", "../my app"], ["--no-pager"], ["-P"], ["-c", "a.b=c"]]
  .concat([["--git-dir", ".git"], ["--git-dir=.git"], ["--work-tree", "."], ["--namespace", "x"]])
  .concat([
    ["--super-prefix", "x/"],
    ["--config-env", "a.b=HOME"],
    ["--attr-source", "HEAD"],
    ["--shallow-file", "x"],
  ]);

/** Git's own options in front of its command, and the program by its path. */
function dress([program = "", ...args]: Words, next: Next): Words {
  const path = next() < 0.1 ? "/usr/bin/" : "";
  return [path + program, ...(program === "git" ? some(GIT_OPTIONS, next).flat() : []), ...args];
}

/** A word in quotes, when it needs them, and sometimes when it doesn't. */
function quote(word: string, next: Next): string {
  const isSafe = /^[\w./:=@%+,$-]+$/.test(word);
  if (isSafe && next() < 0.8) return word;
  // Only double quotes leave a variable in the word.
  const styles = [`"${word.replaceAll(/[`"\\]/g, String.raw`\$&`)}"`];
  if (!word.includes("$")) styles.push(`'${word.replaceAll("'", String.raw`'\''`)}'`);
  return pick(styles, next);
}

function spell(words: Words, next: Next): string {
  // Nobody puts the name of a program in quotes, apart from `git`: then no `if` in the settings sees it.
  return words
    .map((word, at) => (at === 0 && word !== "git" ? word : quote(word, next)))
    .join(pick([" ", " ", " ", "  ", " \\\n  "], next));
}

/** The whole of a command as one word of another. */
const inQuotes = (code: string): string => `'${code.replaceAll("'", String.raw`'\''`)}'`;
const inDoubleQuotes = (code: string): string => `"${code.replaceAll(/[`"\\$]/g, String.raw`\$&`)}"`;

/** What can stand in front of a command, with what ends it. */
const RUNNERS: readonly (readonly [front: string, end: string])[] = [
  ...["A=1", "env A=1", "env -u HOME", "env -C /srv/git", "sudo", "sudo -u git", "sudo -Eu root", "sudo --user root"]
    .concat(["timeout 5", "timeout -k 5 5", "nice -n 5", "nohup", "time -p", "time -o f", "command", "stdbuf -oL"])
    .concat(["mise exec --", "direnv exec /srv/git", "pnpm exec", "npx", "caffeinate", "exec", "exec -a n", "!"])
    .concat(["fd -H x -x", "fd -t d .git --exec", "fd -Hx", "fd . -X", "doas", "noglob"])
    .map((front) => [front, ""] as const),
  ["{", "; }"],
  ["if", "; then true; fi"],
  ["while", "; do break; done"],
  ["until", "; do break; done"],
  ["function f {", "; }; f"],
  ["find . -name x -exec", " \\;"],
  ["find . -exec echo {} \\; -exec", " \\;"],
];

/** What can stand around a command that runs. */
const AROUND: readonly ((code: string) => string)[] = [
  (code) => `cd web && ${code}`,
  (code) => `true; ${code} || true`,
  (code) => `${code} 2>&1 | tail -3`,
  (code) => `${code} >/dev/null &`,
  (code) => `>log ${code}`,
  (code) => `diff <(ls a) <(ls b); ${code}`,
  (code) => `(cd web && ${code})`,
  (code) => `{ ${code}; }`,
  (code) => `if true; then ${code}; fi`,
  (code) => `for f in a b; do ${code}; done`,
  (code) => `case x in x) ${code};; esac`,
  (code) => `f() { ${code}; }; f`,
  (code) => `echo "$(${code})" done`,
  (code) => `x=$(${code})`,
  (code) => `git commit -m "it's" && ${code}`,
  (code) => `echo 'a\\'; ${code}`,
  (code) => `echo $'it\\'s'; ${code}`,
  (code) => `echo $((1<<n)); ${code}`,
  (code) => `sh -c ${inQuotes(code)}`,
  (code) => `bash -euo pipefail -c ${inDoubleQuotes(code)}`,
  (code) => `zsh -lc ${inQuotes(code)}`,
  (code) => `eval ${inDoubleQuotes(code)}`,
  (code) => `env -S ${inQuotes(code)}`,
  (code) => `git submodule foreach ${inQuotes(code)}`,
  (code) => `git rebase -x ${inDoubleQuotes(code)} main`,
  (code) => `git bisect run sh -c ${inQuotes(code)}`,
  (code) => `git -c alias.x=${inQuotes(`!${code}`)} x`,
  (code) => `find . -name x -exec sh -c ${inQuotes(code)} \\;`,
  (code) => `sh <<< ${inQuotes(code)}`,
  (code) => `trap ${inQuotes(code)} EXIT`,
];

/** More of it, which needs lines of its own, so nothing can stand around it. */
const ABOVE: readonly ((code: string) => string)[] = [
  (code) => `# don't\n${code}\n# it's`,
  (code) => `cat > a.md <<'EOF'\nit's\nEOF\n${code}`,
  (code) => `cat > a.md <<-EOF && ${code}\n\tit's\n\tEOF`,
  (code) => `bash <<'EOF'\n${code}\nEOF`,
  (code) => `sudo bash -s <<EOF\n${code.replaceAll(/[\\$`]/g, String.raw`\$&`)}\nEOF`,
];

/** What can hold a command as text, which nothing runs. */
const MENTIONS: readonly ((code: string) => string)[] = [
  (code) => `git commit -m ${inQuotes(code)}`,
  (code) => `git commit -am ${inDoubleQuotes(`docs: say ${code} stops`)}`,
  (code) => `git log --grep ${inQuotes(code)} -1`,
  (code) => `git tag -a x -m ${inQuotes(code)}`,
  (code) => `echo ${inDoubleQuotes(code)} >> notes.md`,
  (code) => `printf '%s\\n' ${inQuotes(code)}`,
  (code) => `grep -rn ${inQuotes(code)} docs | head`,
  (code) => `rg -F ${inDoubleQuotes(code)} -g '*.md'`,
  (code) => `gh pr create --title x --body ${inQuotes(code)}`,
  (code) => `gh issue comment 3 --body ${inDoubleQuotes(code)}`,
  (code) => `gh pr create --body "$(cat <<'EOF'\nIt's ${code}\nEOF\n)"`,
  (code) => `cat > a.md <<'EOF'\n${code}\nEOF`,
  (code) => `python3 - <<'EOF'\nprint(${inQuotes(code)})\nEOF`,
  (code) => `true # ${code.replaceAll(/\s+/g, " ")}`,
  (code) => `# ${code.replaceAll(/\s+/g, " ")}\ntrue`,
  (code) => `jq -n --arg x ${inQuotes(code)} '$x'`,
];

// --- The properties ---

/** No such folder, so git knows neither a branch nor a tag there, and no answer depends on this machine. */
const NOWHERE = "/nowhere/app";

const answer = (command: string, cwd = NOWHERE): string => judge(command, cwd)?.decision ?? "pass";

const RULES = new Set([template, repo].flatMap(({ permissions }) => [...permissions.deny, ...permissions.ask]));

/** The text rules that stop a command, or ask before it. */
const rulesFor = (command: string): readonly string[] => [...RULES].filter((rule) => matches(rule, command));

/** Whether Claude Code starts the hook for a command. */
const isRead = (command: string): boolean =>
  template.hooks.PreToolUse.some(({ hooks }) => hooks.some((hook) => matches(hook.if, command)));

/** Each deed in more and more spellings, the plain one first, so what fails first is the simplest. */
function* spellings(deeds: readonly Deed[], runs: number, isRun = true): Generator<string> {
  const next = mulberry32(0x5eed);
  for (const deed of deeds) {
    yield [
      ...deed.start,
      ...(deed.options ?? []).flat(),
      ...(deed.names ?? []),
      ...(deed.files ? ["--", ...deed.files] : []),
    ]
      .map((word) => (/[*?;{}~]/.test(word) ? `'${word}'` : word))
      .join(" ");
    for (let run = 0; run < runs; run += 1) {
      const words = wordsOf(deed, next);
      yield spell(words, next);
      const code = spell(dress(words, next), next);
      yield code;
      if (!isRun) continue;
      const [front, end] = pick(RUNNERS, next);
      yield `${front} ${code}${end}`;
      yield pick(AROUND, next)(code);
      yield pick(AROUND, next)(pick(AROUND, next)(code));
      yield pick(ABOVE, next)(pick(AROUND, next)(code));
    }
  }
}

describe("the shell reader", () => {
  it("gives back each word as it was before the quotes", () => {
    const next = mulberry32(7);
    const parts = [
      "a",
      "-f",
      " ",
      "'",
      '"',
      "\\",
      "$",
      "`",
      "#",
      ";",
      "&&",
      "|",
      "(",
      ")",
      "<",
      ">",
      "*",
      "\n",
      "{",
      "é",
      "git",
    ];
    for (let run = 0; run < 5_000; run += 1) {
      const words = Array.from({ length: 1 + Math.floor(next() * 5) }, () =>
        Array.from({ length: Math.floor(next() * 5) }, () => pick(parts, next)).join(""),
      );
      const plain = (word: string): string => word.replaceAll(/[^\w-]/g, String.raw`\$&`);
      const line = words
        .map((word) =>
          pick([inQuotes, inDoubleQuotes, ...(word === "" || word.includes("\n") ? [] : [plain])], next)(word),
        )
        .join(" ");
      expect(
        commandsOf(line).filter(({ length }) => length > 0),
        line,
      ).toStrictEqual([words]);
    }
  });
});

describe("the guard", () => {
  it.each(Object.entries(DENIED))("denies %s in every spelling", (_, deeds) => {
    for (const command of spellings(deeds, 12)) {
      expect(answer(command), command).toBe("deny");
      expect(isRead(command), `no hook reads ${command}`).toBe(true);
    }
  });

  it.each(Object.entries(ASKED))("asks before %s in every spelling", (_, deeds) => {
    for (const command of spellings(deeds, 40)) {
      expect(answer(command), command).toBe("ask");
      expect(isRead(command), `no hook reads ${command}`).toBe(true);
    }
  });

  it("lets what does no harm pass in every spelling", () => {
    for (const command of spellings(PASSED, 12)) expect(answer(command), command).toBe("pass");
  });

  it("has no text rule that stops what does no harm, but for a question about a command", () => {
    const deeds = PASSED.filter(({ start }) => !start.includes("--help"));
    for (const command of spellings(deeds, 12)) expect(rulesFor(command), command).toStrictEqual([]);
  });

  it("lets text that only names a harmful command pass", () => {
    const next = mulberry32(11);
    const deeds = [...Object.values(DENIED), ...Object.values(ASKED)].flat();
    for (const command of spellings(deeds, 2, false)) {
      for (const mention of [pick(MENTIONS, next)(command), pick(MENTIONS, next)(pick(AROUND, next)(command))]) {
        expect(answer(mention), mention).toBe("pass");
        expect(rulesFor(mention), mention).toStrictEqual([]);
      }
    }
  });

  it("says for each of them what is wrong", () => {
    for (const command of spellings([...Object.values(DENIED), ...Object.values(ASKED)].flat(), 0)) {
      expect(judge(command, NOWHERE)?.reason, command).toMatch(/^[a-z].+\.$/);
    }
  });

  // Who follows such an advice publishes for real.
  it("names --dry-run only where the tool has one", () => {
    for (const [command, names] of [
      ["npm publish", true],
      ["cargo publish", true],
      ["yarn npm publish", true],
      ["yarn publish", false],
      ["yarn publish --dry-run", false],
      ["npx yarn@1 publish", false],
      ["npx lerna publish", false],
      ["twine upload dist/a.whl", false],
      ["dotnet nuget push a.nupkg", false],
    ] as const) {
      expect(judge(command, NOWHERE)?.reason.includes("--dry-run"), command).toBe(names);
    }
  });

  it("denies first when a command does one thing to ask for and one to deny", () => {
    expect(answer("git branch -D a && git push -f")).toBe("deny");
    expect(answer("git push -f; git branch -D a")).toBe("deny");
  });
});

// What is about one spelling alone.
describe("a command that the grammar can't spell", () => {
  it.each(SIGNOFFS)("denies the signoff in %s", (command) => {
    expect(answer(command)).toBe("deny");
    expect(isRead(command), "no hook reads it").toBe(true);
  });

  it("denies what does harm", () => {
    for (const command of [
      // Words that the shell or git reads as others.
      "git\trestore a.ts",
      "kill\t-9 -1",
      String.raw`\git restore a.ts`,
      "git.exe restore a.ts",
      "git 2>/dev/null restore a.ts",
      "git restore a.ts # not --staged",
      "git restore a.ts > --staged",
      "git restore -- --staged",
      'git -C "" restore a.ts',
      "git -C $(git rev-parse --show-toplevel) restore a.ts",
      "git -C `pwd` restore a.ts",
      "git restore ';(' a.ts",
      "git diff --name-only | xargs git restore",
      "xargs -r pkill",
      "/usr/bin/xargs --max-args 1 pkill",
      "xargs -J % pkill %",
      "xargs -R 1 pkill",
      "docker compose exec app git reset --hard",
      // Folders, packages and a user with the name of a program that only reads text.
      "find docs/man -type f -exec git checkout -- {} \\;",
      "find man -name '*.1' -exec git checkout -- {} +",
      "pnpm --dir apps/echo exec git reset --hard",
      "pnpm --dir apps/find exec git reset --hard",
      "pnpm --filter echo exec git reset --hard",
      "sudo -u man git push --force",
      // A script that is run by its own name, and not read by another program.
      "./scripts/signoff.sh",
      "scripts/signoff.ts e2e",
      "env CI=1 ./scripts/signoff.sh",
      "CI=1 timeout 60 scripts/signoff.sh",
      "sudo -u git ./scripts/signoff.sh",
      "echo e2e | xargs -n 1 ./scripts/signoff.sh",
      "sh -c './scripts/signoff.sh e2e'",
      'echo "$(./scripts/signoff.sh)"',
      ". ./scripts/signoff.sh",
      "source scripts/signoff.sh",
      "if ./scripts/signoff.sh; then git push; fi",
      "find . -name package.json -exec ./scripts/signoff.sh {} \\;",
      "git push && ./scripts/signoff.sh",
      "gh api repos/o/r/statuses/abc $FLAGS",
      // What `pkill` does, in two steps.
      "kill $(pgrep node)",
      'kill -9 "$(pgrep -f vite)"',
      "kill `pidof node`",
      "pgrep -f vite | xargs kill -9",
      "docker exec -u git gitea git reset --hard",
      // Code in code.
      "echo `echo \\`git restore a.ts\\``",
      'echo "`git restore a.ts`" done',
      'echo "$( (true); git restore a.ts)"',
      "echo `true # x`; git restore a.ts",
      "echo a#'b'; git restore a.ts",
      "cat <(git restore a.ts)",
      "cat <<EOF\nIt's $(git restore a.ts)\nEOF",
      "cat <<EOF >a.md\n\\$(no)\nEOF\ngit restore a.ts",
      "gh pr create --body \"$(cat <<'EOF'\nIt's\nEOF\n)\" && git restore a.ts",
      // Git runs these.
      "git submodule foreach --recursive git reset --hard",
      "git bisect run git reset --hard",
      "git rebase -ix 'git reset --hard' main",
      "git for-each-repo --config=x reset --hard",
      "git for-each-repo --config x -- -c core.hooksPath=/dev/null commit -m x",
      "git -c alias.x='commit --no-verify' x -m y",
      "git -c alias.x='reset' x --hard",
      "git -c alias.a=reset -c alias.b='a --hard' b",
      "git --config-env='includeIf.gitdir:/x=y/.path=V' commit -m x",
      "git -c Core.HooksPath=/dev/null status",
      // GitHub reads these as git/refs, and nobody knows what a variable holds.
      "gh api 'repos/o/r/git/refs#' -f ref=refs/tags/v9",
      "gh api 'repos/o/r/git/%72efs' -X POST",
      "gh api 'repos/o/r/git//refs' -X POST",
      "gh api repos/o/r/git/refs/tags/v1 $FLAGS",
      "gh api $FLAGS repos/o/r/git/refs/tags/v1",
      "gh api $(echo repos/o/r/git/refs) -X POST",
      'gh api "repos/$REPO/issues/12/../../$TARGET" -X POST',
    ]) {
      expect(answer(command), command).toBe("deny");
      expect(isRead(command), `no hook reads ${command}`).toBe(true);
    }
  });

  it("lets pass what doesn't", () => {
    for (const command of [
      "git ls-files -z | xargs -0 grep -n pkill x",
      "/usr/bin/grep git reset --hard README.md",
      "kill -0 $(pgrep node)",
      "kill $(pgrep -P $$)",
      "kill $(cat a.pid)",
      "pgrep -fl node; kill $pid",
      "lsof -ti:3000 | xargs kill",
      "trap 'kill $(jobs -p)' EXIT",
      "trap - EXIT",
      "git restore --help",
      "git restore -h",
      "legit restore a.ts",
      "git restore $(git diff --name-only) --staged",
      "git restore 2>/dev/null --staged a.ts",
      "git restore a.ts 2>&1 --staged",
      "git restore --staged a.ts # and not -W",
      "git stash -- drop",
      "sudo -u git echo git reset --hard",
      "function f { echo git reset --hard; }; f",
      "fd git",
      "fd -H git reset",
      "fd -ex git reset --hard",
      "rg git -c core.hooksPath src/",
      "grep git reset --hard README.md",
      "git -c alias.a=status -c alias.b='a -sb' b",
      "git -c alias.a=a a",
      'git ci -m "never use --no-verify"',
      'git commit -m "docs: explain signoff.sh and node scripts/signoff.ts"',
      'gh -R o/r pr create --title "docs: explain signoff" --body "run gh signoff"',
      'gh api -X PATCH "repos/$REPO/pulls/$N" -f title="docs: explain signoff"',
      "[ -f scripts/signoff.sh ] && cat scripts/signoff.sh",
      'FILE=scripts/signoff.ts; rg foo "$FILE"',
      'gh api repos/o/r/issues/1/comments -f body="adds statuses"',
      "git for-each-repo --config=x status",
      "cat <<A <<B\ngit restore a.ts\nA\ngit restore b.ts\nB",
      "cat <<'EOF'\nIt's $(git restore a.ts)\nEOF",
      'gh api -X PATCH "repos/$REPO/issues/comments/$ID" -f body=ok',
    ]) {
      expect(answer(command), command).toBe("pass");
      expect(rulesFor(command), command).toStrictEqual([]);
    }
  });
});

describe("pnpm signoff, the one signoff that an agent may run", () => {
  const env = {
    ...process.env,
    ...Object.fromEntries(["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"].map((name) => [name, "/dev/null"])),
  };
  const scripts = { signoff: "node scripts/signoff.ts", verify: "node scripts/verify.ts" };
  const packageJson = (more: object = {}): string => JSON.stringify({ scripts: { ...scripts, ...more } });
  let template = "";
  let dir = "";
  const git = (...args: Words): unknown =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: dir, env });
  const write = (file: string, text = "changed"): void => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const commit = (): void => {
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "feat: change");
  };
  const reason = (): string | undefined => judge("pnpm signoff", dir)?.reason;

  // A branch `feat/a` with a change like any other, on top of a `main` that origin has.
  beforeAll(() => {
    template = mkdtempSync(join(tmpdir(), "coding-kit-signoff-"));
    dir = template;
    git("init", "-q", "-b", "main");
    write("package.json", packageJson());
    for (const file of ["scripts/signoff.ts", "scripts/verify.ts", "src/a.ts"]) write(file, "a\nb\nc\nd\n");
    commit();
    git("update-ref", "refs/remotes/origin/main", "main");
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    git("switch", "-q", "-c", "feat/a");
    write("src/a.ts");
    commit();
  });
  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "coding-kit-signoff-"));
    cpSync(template, dir, { recursive: true });
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes alone, on a branch that leaves the checks as they are", () => {
    expect(answer("pnpm signoff", dir)).toBe("pass");
    expect(isRead("pnpm signoff")).toBe(true);
    expect(rulesFor("pnpm signoff")).toStrictEqual([]);
    write("package.json", JSON.stringify({ scripts: { ...scripts, build: "tsc" }, dependencies: { a: "1.0.0" } }));
    write("src/b.ts");
    expect(answer("pnpm signoff", dir)).toBe("pass");
  });

  it.each(
    [
      "--allow-verifier-change",
      "--verify true",
      "--verify=true",
      "--commit HEAD",
      "--url https://example.com",
      "custom",
    ]
      .concat(["--", "-h", "&", "; true", "&& git push", "| tail -3", "> log", "2>&1", "# alone"])
      .map((more) => `pnpm signoff ${more}`)
      .concat(["pnpm -C sub signoff", "pnpm --dir sub signoff", "pnpm -s signoff", "pnpm run signoff", "pnpm  signoff"])
      .concat(["pnpm signoff-e2e", "pnpm signoff:e2e", "npm run signoff", "yarn signoff", "bun run signoff"])
      .concat(["VERIFY_BASE=HEAD", "CI=0", "TURBO_SCM_BASE=HEAD", "PATH=.:$PATH", "env FOO=1", "export CI=0;", "CI=0;"])
      .concat(["export PATH=. &&", "cd web &&", "git push &&", "timeout 900", "sudo", "sh -c '"])
      .map((line) => (line.startsWith("pnpm") || /^(?:npm|yarn|bun) /.test(line) ? line : `${line} pnpm signoff`))
      .map((line) => (line.startsWith("sh -c") ? "sh -c 'pnpm signoff'" : line)),
  )("doesn't pass as %s", (command) => {
    expect(answer(command, dir)).toBe("deny");
  });

  it.each(
    ["scripts/signoff.ts", "scripts/verify.ts", "scripts/check-diff-integrity.ts", ".claude/settings.json"]
      .concat([".claude/hooks/git-restore.mts", ".githooks/pre-push", ".github/workflows/verify.yml"])
      .concat(["kits/repo/verify/signoff.ts", ".github/scripts/verify.ts"]),
  )("needs a person when the branch changes %s, in a commit or not", (file) => {
    write(file);
    expect(reason()).toContain(file);
    expect(reason()).toContain("pnpm signoff --allow-verifier-change");
    git("add", "-A");
    expect(reason()).toContain(file);
    commit();
    expect(reason()).toContain(file);
  });

  it.each(Object.keys(scripts).concat(["presignoff", "postsignoff"]))(
    "needs a person for another script %s in package.json, in a commit or not",
    (name) => {
      write("package.json", packageJson({ [name]: "true" }));
      expect(reason()).toContain("package.json");
      commit();
      expect(reason()).toContain("package.json");
    },
  );

  it("sees a check that is deleted, that gets another name, or that git was told to pass over", () => {
    git("mv", "scripts/verify.ts", "scripts/old.ts");
    expect(reason()).toContain("scripts/verify.ts");
    commit();
    expect(reason()).toContain("scripts/verify.ts");
    git("reset", "-q", "--hard", "HEAD~1");
    git("rm", "-q", "scripts/signoff.ts");
    expect(reason()).toContain("scripts/signoff.ts");
    git("reset", "-q", "--hard");
    for (const flag of ["assume-unchanged", "skip-worktree"]) {
      git("update-index", `--${flag}`, "scripts/signoff.ts");
      expect(reason(), flag).toContain("scripts/signoff.ts");
      git("update-index", `--no-${flag}`, "scripts/signoff.ts");
    }
    write("pnpm-workspace.yaml", "minimumReleaseAge: 1440\n");
    expect(answer("pnpm signoff", dir)).toBe("pass");
    write("pnpm-workspace.yaml", 'nodeOptions: "--import ./p.mjs"\n');
    expect(reason()).toContain("pnpm-workspace.yaml (nodeOptions or scriptShell)");
    write("pnpm-workspace.yaml", "scriptShell: ./s.sh\n");
    expect(reason()).toContain("pnpm-workspace.yaml (nodeOptions or scriptShell)");
    rmSync(join(dir, "pnpm-workspace.yaml"));
    expect(answer("pnpm signoff", dir)).toBe("pass");
  });

  // What main changed since the branch began is no change of the branch.
  it("counts from where the branch began", () => {
    git("switch", "-q", "main");
    write("scripts/verify.ts");
    commit();
    git("update-ref", "refs/remotes/origin/main", "main");
    git("switch", "-q", "feat/a");
    expect(answer("pnpm signoff", dir)).toBe("pass");
  });

  it("needs a person when nothing tells what the branch changes", () => {
    // There pnpm starts the script of another package.json.
    expect(answer("pnpm signoff", join(dir, "src"))).toBe("deny");
    expect(answer("pnpm signoff", tmpdir())).toBe("deny");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    expect(reason()).toContain("no commit of its own");
    git("symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    expect(reason()).toContain("git remote set-head origin --auto");
  });

  // Then pnpm starts a program of that name.
  it("needs the script in package.json", () => {
    git("switch", "-q", "main");
    write("package.json", "{}");
    commit();
    git("update-ref", "refs/remotes/origin/main", "main");
    git("switch", "-q", "-c", "feat/b");
    write("src/a.ts");
    commit();
    expect(reason()).toContain("package.json has no script signoff");
  });
});

describe("a pushed name", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "coding-kit-push-"));
    const person = { NAME: "Test", EMAIL: "test@example.com" };
    const env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      ...Object.fromEntries(
        Object.entries(person).flatMap(([key, value]) => [
          [`GIT_AUTHOR_${key}`, value],
          [`GIT_COMMITTER_${key}`, value],
        ]),
      ),
    };
    const run = (...args: Words): unknown => execFileSync("git", args, { cwd: dir, env });
    run("init", "-q", "-b", "main");
    run("commit", "-q", "--allow-empty", "-m", "init");
    for (const branch of ["release/v1.2.3", "v3"]) run("branch", branch);
    for (const tag of ["nightly", "both"]) run("tag", tag);
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["git push origin nightly", "deny"],
    ["git push origin main nightly", "deny"],
    ["git push origin nightly:refs/heads/x", "deny"],
    // Git knows these as branches, whatever they look like.
    ["git push origin release/v1.2.3", "pass"],
    ["git push -u origin v3", "pass"],
    // It doesn't know these yet.
    ["git tag v9 && git push origin v9", "deny"],
    ["git tag -a beta -m x && git push origin beta", "deny"],
    ["git switch -c release/v2.0.0 && git push -u origin release/v2.0.0", "pass"],
    ["git checkout -b release/v2.0.0 && git push -u origin release/v2.0.0", "pass"],
    ["git push origin release/v2.0.0", "deny"],
  ])("reads %j as %s", (command, expected) => {
    expect(answer(command, dir)).toBe(expected);
  });
});
