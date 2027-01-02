# Repo kit

What every repository gets, whatever its stack: the agent instructions and permissions, the diff-aware verifier and its guards, the git hooks that run it, and the pinned CLI installers.

What the scanners report on real code is in [atlases/security-tools/](../../atlases/security-tools/README.md), and how teams set up their agents in [atlases/agent-sdlc/](../../atlases/agent-sdlc/README.md).

Templates marked **CI-tested** below execute directly in this repository's `pnpm verify --full`. This repository runs the hooks it ships: `.githooks` links to [`githooks/`](githooks/).

## Contents

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`AGENTS.md`](AGENTS.md) | Lint/docs | What the code can't show an agent: commands, one way per job and why, how to work, what to ask first | `AGENTS.md` |
| [`OWNERS.md`](OWNERS.md) | Lint/docs | Canonical owners table (`Concern \| Owner file \| Entry points`): extend the canonical owner, never mirror or duplicate locally | `OWNERS.md` |
| [`REVIEW.md`](REVIEW.md) | Lint/docs | What a reviewer looks at, what the checks already cover, the three-round review stop, and the risks you accepted | `REVIEW.md` |
| [`pull_request_template.md`](pull_request_template.md) | CI-tested (`check-pr.test.ts`) | Ten-second pull request brief: user impact, `coding-kit pr-stats` size bar and area table, hotspots, Before/After, Confidence/Risk, `Breaking:` tag, and exact-head checks | `.github/pull_request_template.md` |
| [`CLAUDE.md`](CLAUDE.md) | Lint/docs | Single-line `@AGENTS.md` pointer keeping one canonical instruction file | `CLAUDE.md` |
| [`claude/settings.json`](claude/settings.json) | CI-tested (`settings.test.ts`, `guard.property.test.ts`) | Claude Code settings. **Text rules** deny reads of secret files (including `.pypirc`, `.cargo/credentials*`, `.vault-token`, `kubeconfig`, `credentials.tfrc.json`, `*.jks`, `.claude/.credentials.json`, `.codex/auth.json` and `~/.aws/{sso,cli}/**`), `GIT_CONFIG_*=` in front of a command, and the plainest forms of a forced push, a pushed tag, `reset --hard`, `clean -f`, `stash drop`, a publish, `twine upload`, `nuget push`, `gh release`, `gh workflow run`, `pkill` and `killall`. They also deny a signoff (`gh signoff`, `node scripts/signoff.ts`, and `pnpm signoff` with anything behind it), `gh extension install`, `exec`, `upgrade` and `remove`, and the plain writes with `gh api` to `statuses` and `check-runs`. A call that only reads those passes. They ask before `git branch -D`, `git worktree remove --force`, `gh pr merge`, `gh repo delete`, `terraform`/`tofu`/`kubectl`/`helm`/`wrangler deploy`/`drizzle-kit push` changes, and edits of the settings, `.claude/hooks/`, `.githooks/`, and the signoff and verify scripts (skills stay open). **The hook below** decides the rest, since a text rule can't tell a command from a message about it. It needs Claude Code v2.1.314+, the first version whose `Bash` hooks also see the commands of the [`Monitor` tool](https://code.claude.com/docs/en/hooks#match-monitor-commands). `disableAllHooks: false` keeps the hook on for a person whose own settings turn hooks off. A `true` in `settings.local.json` or `--settings`, or an organization's [`allowManagedHooksOnly`](https://code.claude.com/docs/en/hooks), leaves only the text rules. Those know a tag of a module by its folder (`kits/*/v*.*.*`: put your own there), and miss a tag such as `v1.2.3`, a publish with other options than `--access`, and `git -C web push --force`. Commit and PR attribution is empty | `.claude/settings.json` |
| [`claude/hooks/git-restore.mts`](claude/hooks/git-restore.mts) | CI-tested (`guard.property.test.ts`, `settings.test.ts`) | Hook that `settings.json` runs before a command that names `git`, `gh`, `kill`, `publish`, `twine`, `nuget` or `signoff`. It reads the command once, as the shell does, and looks at each program in it: behind `sudo`, `env`, `timeout`, `xargs` or `find -exec`, and inside `sh -c "…"`, `$(…)`, `eval`, `trap`, `bash <<'EOF'`, a git alias, `git rebase -x` or `git submodule foreach`. **It stops** `--no-verify`, settings that turn the git hooks off (`core.hooksPath`, `include.path`), forced pushes (`git send-pack` too), pushed release tags (`v1.2.3`, `api/v0.4.0`, `web@1.2.3`, `--tags`, and any tag that the repository has; a branch such as `release/v1.2.3` passes once git knows it), registry publishes (`publish` behind any package tool, without a `--dry-run` that the tool knows: `yarn npm publish` has one, and `yarn publish` of Yarn 1 ignores it), `gh release` and `gh workflow run`, writes with `gh api` to refs, releases, dispatches, `statuses` and `check-runs`, a [signoff](#hybrid-ci-with-local-signoff) (`gh signoff`, and a script, task or target with a name such as `signoff` or `signoff-e2e`, behind `node`, `tsx`, `sh`, `make`, `just`, `task`, `mise`, `turbo`, `vp` or a package tool: only `pnpm signoff` as the whole command passes, on a branch that leaves the checks as they are), `gh extension install`, `exec`, `upgrade` and `remove`, git commands that throw work away, `pkill`, `killall`, `kill $(pgrep …)`, `kill -1` and `kill 0`, also in a `trap`: a group can hold more than your script started, and `kill $(jobs -p)` passes. **It asks** before `git branch -D`, `git worktree remove --force`, `gh pr merge` and the same merge through `gh api`. A message, a search or a file that only names such a command passes. In a merge, `git checkout --ours src/a.ts` and `git restore --theirs src/a.ts` pass for files named one by one that are still as git wrote the conflict: also in a rebase or cherry-pick (Git 2.40+), not once edited or from `git checkout -m` / `git stash pop`. **It can't see** what a variable, a script, a shell alias or a pipe into `sh` runs: protect `main` and your release tags on the server too. Copy it with `settings.json`, and add `.claude/hooks/*.mts` to `include` in your `tsconfig.json`, or Oxlint reports its types | `.claude/hooks/git-restore.mts` |
| [`verify/verify.ts`](verify/verify.ts) | CI-tested (`verify.test.ts`) | Zero-dependency Node 26 diff-aware verifier (`--full`, `--fast`, `--part`, `--quiet`, `NODE_COMPILE_CACHE`, `TURBO_SCM_BASE`, locked-disable scan, `buf format`, `buf lint` and `buf breaking` when `buf.yaml` exists) | `scripts/verify.ts` |
| [`verify/suite-lock.ts`](verify/suite-lock.ts) | CI-tested (`suite-lock.test.ts`) | A lock file for each user that lets one repository at a time run its heavy checks on a computer, says who has it while another waits, and takes over only from a process that is gone, also when a new one got its number. A run inside another waits half as long. `SUITE_LOCK_DIR` moves the file, for tests that must not touch the real one | `scripts/suite-lock.ts` |
| [`verify/code-shape.ts`](verify/code-shape.ts) | CI-tested (`code-shape.test.ts`) | Ratcheting non-test file-size (`warn > 800`, `fail > 1,500`) and folder-shape ceiling guard across all eight languages (excludes Rust inline `#[cfg(test)]`; ceilings only drop) | `scripts/code-shape.ts` |
| [`verify/check-public-hygiene.ts`](verify/check-public-hygiene.ts) | CI-tested (`check-public-hygiene.test.ts`) | Diff and commit-history scanner stopping local workstation paths, macOS `/var/folders/`, tailnet hosts (`*.ts.net` except `host.example.ts.net`), agent session IDs, and stray handoff files in public repositories | `scripts/check-public-hygiene.ts` |
| [`verify/check-expiry.ts`](verify/check-expiry.ts) | CI-tested (`check-expiry.test.ts`) | Fails CI after the date in a `compat: expires: YYYY-MM-DD` comment or a `REVIEW.md` `Accepted risks` `Until` cell, and reports malformed date attempts | `scripts/check-expiry.ts` |
| [`verify/check-feature-map.ts`](verify/check-feature-map.ts) | CI-tested (`check-feature-map.test.ts`) | Keeps `features.json` flags and settings in step with the code both ways (missing docs and dead flags), ignoring Rust `#[cfg(test)]` blocks | `scripts/check-feature-map.ts` |
| [`verify/check-pr.ts`](verify/check-pr.ts) | CI-tested (`check-pr.test.ts`) | Validates single-scope Conventional Commit PR titles, warns (or fails with `--strict-size`) above 500 non-test lines, and builds a `--release-brief` from column-0 `Breaking:` tags | `scripts/check-pr.ts` |
| [`verify/ratchet-diff.ts`](verify/ratchet-diff.ts) | CI-tested (`ratchet-diff.test.ts`) | Diff-based ratchet comparing suppressions, `TODO`/`FIXME`, optional overrides, or `--command` linter diagnostics on touched files against base (`3 -> 3` pass, `3 -> 4` fail, `--shadow` non-blocking trial) | `scripts/ratchet-diff.ts` |
| [`verify/signoff.ts`](verify/signoff.ts) | CI-tested (`signoff.test.ts`) | Runs `verify` with `CI=true` on the pushed HEAD of an open pull request, with no uncommitted changes and no files that git doesn't know, and posts the commit status `signoff` (or `signoff/<name>`) with `gh api` only when it passes. In a stack it needs the branch below to be signed off, or to have passed the CI check `Verify`, and compares with that branch. It refuses `main`, `master`, `production` and the default branch, and a branch that changes the checks themselves, unless a person passes `--allow-verifier-change`. Never for a git hook: [how to use it](#hybrid-ci-with-local-signoff) | `scripts/signoff.ts` |
| [`verify/check-dist.ts`](verify/check-dist.ts) | CI-tested (`check-dist.test.ts`) | Production bundle leak guard failing builds if dev-only or secret markers reach `dist/`, or when it holds no file. A marker is part of a string, since a minifier renames variables | `scripts/check-dist.ts` |
| [`verify/check-unicode.ts`](verify/check-unicode.ts) | CI-tested (`check-unicode.test.ts` + repo scan) | Trojan Source BiDi, zero-width, and Unicode Tag block scanner across tracked files and their names, or the files you name. It allows what emoji, flags and other scripts need, and stops one word of a name in two scripts. It refuses an option it doesn't know and a name that is no file | `scripts/check-unicode.ts` |
| [`verify/check-deps.ts`](verify/check-deps.ts) | CI-tested (`check-deps.test.ts`) | Exotic/wildcard/`latest` ban for direct dependencies, overrides and pnpm catalogs, which it reads in `pnpm-lock.yaml`, and singleton lockfile duplicate check (`cargo-deny` equivalent) | `scripts/check-deps.ts` |
| [`verify/profile-typecheck.ts`](verify/profile-typecheck.ts) | CI-tested (`profile-typecheck.test.ts`) | `tsrs`/`tsc --extendedDiagnostics` time, memory, and instantiation budget gate | `scripts/profile-typecheck.ts` |
| [`verify/check-peer-ranges.ts`](verify/check-peer-ranges.ts) | CI-tested (`check-peer-ranges.test.ts`) | Ensures `peerDependencies` ranges stay satisfied by tested `devDependencies` | `scripts/check-peer-ranges.ts` |
| [`verify/check-mcp.ts`](verify/check-mcp.ts) | CI-tested (`rules.test.ts`, `check-mcp.test.ts`) | Refuses an MCP server in `.mcp.json`, or in the files you name, that runs an npm, Python or Go package with no exact version, a container with no full version, date, commit or digest in its tag (`:1-alpine` moves), or a remote address with no https | `scripts/check-mcp.ts` |
| [`verify/check-diff-integrity.ts`](verify/check-diff-integrity.ts) | CI-tested (`check-diff-integrity.test.ts`) | Stops a strict compiler option turned off with no reason, an `html-validate` disable with none, and an Oxlint baseline that grows, and lists for the reviewer what else a branch takes away: tests, assertions, new skips, switches of a mock that nothing sets any more, and files that decide what passes, changed or renamed: linter settings, hooks, workflows, and what agents and reviewers are told. `verify.ts` runs it, with `--full` also where the main branch is missing: then it checks only what needs no comparison. CI adds the list to the job summary | `scripts/check-diff-integrity.ts` |
| [`verify/check-drift.ts`](verify/check-drift.ts) | CI-tested (`rules.test.ts`, `check-drift.test.ts`) | Holds each copied file that `.coding-kit.json` names to the original: an edit that no override names fails, and so does an override whose text is gone. With `--kit=<folder of coding-kit>` it also says which files the kit has changed since. [How to set it up](#know-what-you-changed-in-a-copy) | `scripts/check-drift.ts` |
| [`betterleaks.toml`](betterleaks.toml) | CI-tested (this repository's `.betterleaks.toml` links to it) | Secret scan policy: provider tokens and private keys fail anywhere; generic passwords, keys and credential URLs fail outside tests, fixtures, docs, `.example` and compose files | `.betterleaks.toml` |
| [`githooks/commit-msg`](githooks/commit-msg) | CI-tested (`hooks.test.ts`), `shellcheck` + `shfmt` | POSIX `sh` hook enforcing feature branches (only the first commit of a new repository may land on `main`), Conventional Commits, and no AI attribution | `.githooks/commit-msg` |
| [`githooks/pre-push`](githooks/pre-push) | CI-tested (`hooks.test.ts`), `shellcheck` + `shfmt` | Reads the ref you push. For HEAD and its ancestors it needs a clean tracked tree and runs the checks. A branch on top of HEAD, such as the next one of a stack, is refused, since the checks don't read its newest commits. `ALLOW_PUSH_AHEAD=1 git push` sends it with a notice. A tag or branch for a commit that the remote has passes without checks, and any other ref is refused. POSIX `sh` hook blocking direct `main` pushes (but not the one that creates `main` on a remote with no branch), messages `commit-msg` refuses (`git commit -n` skips it), local-path/private-term leaks (in merge commits too), and failing checks: `node --run verify`, or `make verify` without a `package.json`, which needs `.PHONY: verify` beside a file or folder of that name. A push that only deletes branches, or that has nothing to send, runs none. The checks run without the variables that tell git which repository a hook is about, so a test that runs git can't change yours | `.githooks/pre-push` |
| [`tools/`](tools/README.md) | `sh tools/check.sh` in CI | Pinned, SHA-256-verified installers for every tool the kits run, on macOS (`macos.sh`, `Brewfile`) and Ubuntu (`ubuntu.sh`), listed in `tools.tsv` | `tools/` |

## What it stops

[RULES.md](RULES.md) shows bad and good examples for each:

| Rule | Stops |
| --- | --- |
| [`commit-message`](RULES.md#commit-message) | A commit whose first line doesn't say what kind of change it is, or that names a tool as its author |
| [`locked-disable`](RULES.md#locked-disable) | A comment that turns off a locked rule, or all of them |
| [`strict-option`](RULES.md#strict-option) | A strict compiler option turned off with no reason |
| [`lint-baseline`](RULES.md#lint-baseline) | New violations in the list of old ones |
| [`exotic-spec`](RULES.md#exotic-spec) | A package from a branch, from a web address, or at `latest`, also one that another package brings |
| [`duplicate-singleton`](RULES.md#duplicate-singleton) | Two versions of React, Effect or Drizzle |
| [`invisible-character`](RULES.md#invisible-character) | A character that shows nothing or turns the text around |
| [`bundle-leak`](RULES.md#bundle-leak) | A word that must never be in a bundle |
| [`unpinned-mcp`](RULES.md#unpinned-mcp) | An MCP server that runs whatever was published last, or that answers in plain text |
| [`copied-file`](RULES.md#copied-file)                 | An edit of a copied file that nobody wrote down, and a note about one that is gone                  |

## Quick start

1. Copy the files you want from the table above into your repository and make the git hooks executable:

   ```sh
   chmod +x .githooks/commit-msg .githooks/pre-push
   git config core.hooksPath .githooks
   ```

2. Wire `package.json` scripts to the verifier. `pre-push` runs `node --run verify -- --quiet`, or `make verify` in a repository without a `package.json`:

   ```json
   {
     "scripts": {
       "prepare": "git config core.hooksPath .githooks || true",
       "verify": "node scripts/verify.ts",
       "verify:full": "node scripts/verify.ts --full"
     }
   }
   ```

3. Fill in `AGENTS.md` and `REVIEW.md` for your repository, and delete the lines that don't apply.

4. Make a person approve changes to the files that decide what passes. In `.github/CODEOWNERS`, give an owner to `/scripts/`, `/.github/`, `/.githooks/`, `/.claude/`, `/.coding-kit.json`, `tsconfig*.json`, `oxlint*` and `.golangci.yml`, and require code owner review in the branch rules. Require the CI check there too, with nobody on the bypass list: [the skill](../../skills/coding-kit/SKILL.md#4-verify-script-hooks-and-pinned-tools) says why, and what to do when you work alone.

## Many worktrees on one computer

Suites that run at once fill the caches and flood the system's file watcher with temp folders that come and go. On macOS, [people report](../../atlases/agent-sdlc/recurring-practices.md#oracles-review-and-economics) `fseventsd` at 24 GB with one core busy for days. Nobody has proved the cause, but most of the file events they traced were in temp folders.

- **Lower the load:** [`suite-lock.ts`](verify/suite-lock.ts) makes heavy suites take turns. Share one temp folder per suite or test file, and not one per test, and delete it at the end. `planWorktreeGc` in [`dev/local.ts`](../typescript/templates/dev/local.ts) lists the merged worktrees to remove, and keeps one with uncommitted changes or unpushed commits.
- **Clean worktrees safely:** run `git fetch --prune`, then check from outside the worktree, since `lsof` also lists your own shell in it:
  - `git -C <path> status --porcelain --ignored --untracked-files=normal` prints nothing but `!!` lines. Those are ignored files, such as a `.env`, and Git deletes them without asking.
  - `git -C <path> rev-list --count HEAD --not --remotes` prints `0`. A squash-merged branch whose remote branch is gone prints more, so a person decides.
  - `lsof +D <path>` prints no process.

  Then run `git worktree remove <path>`. `git worktree prune` forgets every worktree whose folder is missing, and the commits of a detached `HEAD` with it. So first run `git worktree repair <new path>` for a folder that moved, and `git worktree lock <path>` for one on a drive that isn't mounted.

- **Clean temp folders and idle caches:** check from outside that `lsof +D <dir>` shows no process, and run `chmod -R u+rwx <dir>` on read-only test fixtures before `rm -rf <dir>`. Clear a cache only when no build or test that uses the tool is running: `go clean -cache && go clean -modcache`, `pnpm store prune`, `npm cache clean --force` or `docker builder prune -af`. Read the free space from `df -h`, since on APFS `du` counts each clone of a file in full.
- **Recover without a reboot (macOS):** `sudo kill -TERM $(pgrep -x fseventsd)`, and the system starts it again. One report needed `kill -9` at 8.9 GB, and a restart can erase the event history. Then restart your editors and agents, since their file watching can stay dead.

## What a green `verify` proves

| A green run says | It doesn't say |
| --- | --- |
| The code compiles, and no rule that is on has a report | That each rule catches every case: they read code, and don't run it |
| The tests pass | That the tests check the right thing. Look at the deleted and changed ones under `look:` |
| No strict compiler option was set to `false` without a reason, and the list of suppressed violations didn't grow | That nobody changed a check, or took the line of an option out, which can mean that a config it extends has it. It lists both under `look:`, and a code owner approves them |
| No secret in a known format is in the commits of this branch. `--full` reads all of them | That a file you haven't committed has none, or that nobody saw one that was pushed: revoke it |
| The changed files hold. `--full` checks them all | That the change does what was asked. A reviewer decides that, with `verify-cli.ts` as proof |

On your computer, a check whose tool isn't installed prints `skip`. In CI and with `--full` it fails.

## Hybrid CI with local signoff

CI runs diff-aware `verify` on pull requests and `verify --full` on `main`, deploys, and releases. In a small team, a run on your own computer can be enough for a pull request: `pnpm signoff` runs the checks, and tells GitHub that they passed.

**What it runs** is `verify` with `CI=true`: the checks of the files that the branch changed, where a missing tool fails and isn't skipped. It fetches the branch that the pull request merges into, compares with its newest commit, and drops variables that make the checks read less (`SKIP_*`, `VERIFY_BASE`, `TURBO_SCM_BASE`). For the full suite, pass `--verify "pnpm verify --full"`. The status says which command passed, so everyone who can read the repository sees it: put no secret in it.

| Step | What has to pass | Who runs it |
| --- | --- | --- |
| A routine pull request | The commit status `signoff` | A person or an agent, with `pnpm signoff` |
| A pull request that changes the checks themselves | The commit status `signoff` | A person who read the change, with `pnpm signoff --allow-verifier-change` |
| A deploy or a release | `verify --full` on a clean Linux machine | GitHub Actions, as before |

1. Copy `verify/signoff.ts` to `scripts/`, and add `"signoff": "node scripts/signoff.ts"` to the scripts in `package.json`. It needs Node 26 and a `gh` that is logged in, and no extension of `gh`.
2. In the one ruleset of `main`, replace the required check `Verify` (the name of the job in [`verify.yml`](../github-actions/templates/verify.yml)) with `signoff`, from any source: in JSON, leave out `integration_id`. To go back, put `Verify` there again. It takes ten seconds. If your job has another name, such as `Check`, write that in `CI_CHECK` in `scripts/signoff.ts`, with the same capital letters.
3. Stop the CI job on pull requests, and keep it in the workflows that deploy and release.
4. Push, open the pull request, and run `pnpm signoff`. In a stack, start with the lowest branch. `pnpm signoff e2e --verify "pnpm test:e2e"` posts `signoff/e2e`, for a second required check. It refuses files that git doesn't know, since the checks may read them: commit them, or name your own scratch files in `.git/info/exclude`.

**What an agent may do.** [`settings.json`](claude/settings.json) and its hook let it run `pnpm signoff`, as the whole command. Everything else is for a person: an option, a variable in front, another command beside it, `gh signoff`, `node scripts/signoff.ts`, and a write to `statuses` or `check-runs`.

**Who changes the checks can't sign them off.** When a branch changes one of these, the hook stops an agent, and the script stops everyone without `--allow-verifier-change`:

- the check and signoff scripts in `scripts/` (such as `signoff.*`, `verify.*`, `suite-lock.*`, `code-shape.*`, `ratchet-diff.*`, `check-*`), plus `Makefile` and `GNUmakefile`;
- `.claude/settings.json`, `.claude/hooks/` and `.githooks/`;
- `.github/workflows/`, `.github/actions/`, `.github/scripts/` and `.github/rulesets/`;
- the scripts `signoff` and `verify` in the `package.json` at the top, also with `pre` or `post` in front, and `nodeOptions` or `scriptShell` in `pnpm-workspace.yaml`.

The script compares with the branch below, and the hook with the default branch. So in a stack, an agent can't sign off anything above a change of the checks until that one is merged. If your checks live somewhere else, add them to `GUARDED` in both files.

Never run it in `.githooks/pre-push`: each push would sign itself off. The hook also doesn't see a script that the agent writes, `curl` with your login, a local `origin/main` that was moved, or deliberate shell/pnpm indirection (such as `pnpm run "/^sign/"` or `x=signoff; pnpm $x`). For a hard limit, give agents a token without write access to commit statuses.

What `signoff` doesn't say:

- **That it works on another computer.** Your tools and ignored files were there too. The run before a deploy finds what that hides.
- **That it works once merged.** It reads your commit, and a `pull_request` run in CI reads the merge with `main`. Require branches to be up to date, if that matters to you. A merge queue makes commits of its own, so it still needs CI.
- **Who checked.** Everyone who can push can post the status.

Known limits:

- **A pull request into another long-lived branch,** such as `release/*`, counts as stacked on it. So after each merge, the top commit of that branch needs the status `signoff` or the check `Verify` too: run CI on each push to it, or check it out and sign it off.
- **When `origin` is a fork,** the status goes to the fork, and the repository that the pull request merges into doesn't see it. Sign off in a clone whose `origin` is that repository, or let CI check pull requests from forks.

## Know what you changed in a copy

`check-drift.ts` needs Git only for `--kit`, and no network.

1. List the files that should stay the kit's in `.coding-kit.json`. Leave out what you write yourself, such as `AGENTS.md`:

   ```json
   {
     "files": {
       ".hadolint.yaml": { "from": "kits/docker/.hadolint.yaml" },
       "scripts/check-docker.ts": { "from": "kits/docker/scripts/check-docker.ts" }
     }
   }
   ```

2. Add the commit and the hashes. It reads the kit at the commit that is checked out, not files you edited there:

   ```sh
   node scripts/check-drift.ts --kit=../coding-kit --record
   ```

3. For each edit it reports, undo it or add an [override](RULES.md#copied-file) with its reason. `kit` and `here` are text, and `here` has to be in the file once.
4. To upgrade, update your `coding-kit` checkout and run it with `--kit`. It names each file that changed, with the `git diff` to read. Merge that, then run step 2 again.

Name the files themselves, by their path below the root. A link, a folder or a path that leads out of the project is refused, and so is a `--kit` that is part of your own repository.

`verify.ts` runs the offline check. It also runs when only `.coding-kit.json` is left, and then it fails: to stop, remove both files. Give `.coding-kit.json` a code owner: an override is a decision about what passes.

## Copied checks

The verifier detects `scripts/check-migrations.sh`, `scripts/check-workflows.ts`, `scripts/check-docker.ts`, `scripts/check-terraform.ts`, `scripts/check-deps.ts`, `scripts/check-mcp.ts`, `scripts/code-shape.ts` and `scripts/check-drift.ts`. When Dockerfiles exist it also runs `hadolint` (requiring `scripts/check-docker.ts` alongside a `.hadolint.yaml` that turns off `DL3002`, `DL3006` or `DL3007`), and when Terraform/OpenTofu files exist it also runs `<engine> fmt` and `tflint` (skipped locally without `--full` when the binary is missing, required in CI and `--full`). Terraform is the default engine. Set `TF_ENGINE=tofu` for OpenTofu. To pass arguments to one, set `CHECK_MIGRATIONS_ARGS`, `CHECK_WORKFLOWS_ARGS`, `CHECK_DOCKER_ARGS`, `CHECK_TERRAFORM_ARGS`, `CHECK_DEPS_ARGS`, `CHECK_MCP_ARGS`, `CHECK_SHAPE_ARGS` or `CHECK_DRIFT_ARGS`, separated by spaces. A `--target` in `CHECK_DOCKER_ARGS` applies to the Dockerfiles that have that stage, the others are checked without it, and it fails when none has it. The migration check needs `squawk`. Put `zizmor.yml` (or `.github/zizmor.yml`) at the root. With `scripts/check-workflows.ts`, that script decides which `zizmor` findings count. Without it, those of medium severity and up do. An empty CI diff runs checks and unit tests. Failures print together in step order and the first failure sets the exit code.

`auditDiff` includes `.e2e.ts` and `.e2e.tsx`. Extend the defaults with the second argument, for example `{ test: /^cases\//, config: /^policy\// }`.

## Optional friction reports

Opt in locally if repeated tool problems cost time. At the end of a task, offer zero to two short complaints, each with the command or step, expected result and actual obstacle. Skip the section when nothing stood out. Reporting is voluntary and sends no telemetry.

Keep notes local. Only on request, anonymize them and search open issues labeled `friction` before posting. Add evidence to the existing issue or file one per new cause. Once at least three distinct issues are open, a maintainer can request a single triage pass. Group duplicates, fix small independent papercuts with regression tests and leave guards, security, releases and architecture for maintainer decisions. Nothing runs or posts automatically.
