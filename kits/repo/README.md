# Repo kit

What every repository gets, whatever its stack: the agent instructions and permissions, the diff-aware verifier and its guards, the git hooks that run it, and the pinned CLI installers.

What the scanners report on real code is in [atlases/security-tools/](../../atlases/security-tools/README.md), and how teams set up their agents in [atlases/agent-sdlc/](../../atlases/agent-sdlc/README.md).

Templates marked **CI-tested** below execute directly in this repository's `pnpm verify --full`. This repository runs the hooks it ships: `.githooks` links to [`githooks/`](githooks/).

## Contents

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`AGENTS.md`](AGENTS.md) | Lint/docs | What the code can't show an agent: commands, one way per job and why, how to work, what to ask first | `AGENTS.md` |
| [`REVIEW.md`](REVIEW.md) | Lint/docs | What a reviewer looks at, what the checks already cover, and the risks you accepted | `REVIEW.md` |
| [`CLAUDE.md`](CLAUDE.md) | Lint/docs | Single-line `@AGENTS.md` pointer keeping one canonical instruction file | `CLAUDE.md` |
| [`claude/settings.json`](claude/settings.json) | CI-tested (`settings.test.ts`) | Claude Code settings: deny reads of secret files (including `.pypirc` and `.cargo/credentials*`), `--no-verify`, `gh pr merge --admin`, pushed release tags (`v0.*` and `v1.*`, also of a Go module in a folder, such as `api/v0.4.0`; add your own), a release or a tag made with `gh release create` or `gh api`, manual workflow dispatches (`gh workflow run`, `gh api *dispatches*`), direct registry publishes (`npm`/`pnpm`/`uv`/`cargo publish`, `twine upload`), git settings that skip the hooks (`-c core.hooksPath`, `-c include.path`, `GIT_CONFIG_*=`), force pushes (`--force-with-lease` stays open), and git commands that throw work away (`reset --hard`, `clean -f`, `checkout --`, `switch -f`, `restore --worktree`, `stash drop`; `restore --staged` stays open), all with `git -C <folder>` too, and broad process kills (`pkill`, `killall`, `kill -1`, `kill 0`; single-PID `kill "$pid"` and `kill -0 "$pid"` stay open); ask before merges, `worktree remove --force`, `terraform`/`kubectl`/`helm` changes, and edits of the settings, `.claude/hooks/` and `.githooks/` (skills stay open); empty commit and PR attribution. The rules read the command as typed. For force pushes and lost work, the hook below also stops other spellings, such as `git -c a.b=c push -uf`. `git -c push.default=current push --tags` and `sh -c "git push --tags"` get past both: protect `main` and your release tags on the server too | `.claude/settings.json` |
| [`claude/hooks/git-restore.mts`](claude/hooks/git-restore.mts) | CI-tested (`settings.test.ts`) | Hook that `settings.json` runs before commands with `git`, `pkill`, `killall`, or `kill` in them. It stops broad process kills (`pkill`, `killall`, `kill -1`, `kill 0`, even when chained after `&&`/`;` or wrapped in `env`/`nice`/`timeout`/`xargs`/`sudo`; single-PID `kill "$pid"`, `kill -0 "$pid"`, and text arguments like `grep pkill` pass), a forced push (`--force`, `+main`), `reset --hard`, `clean -f`, `switch -f` or `--discard-changes`, `stash drop` and `clear`, and a `git config` that changes `include.path` or `includeIf.*.path`; `git config --get include.path` passes. It also stops a `git restore` or `git checkout` that throws away changes, such as `git restore src/a.ts`, `git checkout HEAD src/a.ts` or `git checkout main -f`, and lets `git restore --staged` and `git checkout main` pass. In a merge, `git checkout --ours src/a.ts` and `git restore --theirs src/a.ts` pass for files that are named one by one, without `--`, which a deny rule stops, and that still are as git wrote the conflict: also in a rebase or a cherry-pick (Git 2.40 or later), but not once you edited the file, or when `git checkout -m` or `git stash pop` made the conflict. A deny rule can't tell them apart. Copy it with `settings.json`: from Claude Code v2.1.295 on, a hook that is missing or fails stops the command too, here every one with `git` or `kill` in it. It can't see a command inside `sh -c "…"`, `env -S "…"` or `bash <<'EOF'`, a variable, an alias or a script, or what `xargs git checkout` and `git checkout "$name"` get, which could be a branch. It needs Node, as `verify.ts` does. Add `.claude/hooks/*.mts` to `include` in your `tsconfig.json`, or Oxlint reports its types | `.claude/hooks/git-restore.mts` |
| [`verify/verify.ts`](verify/verify.ts) | CI-tested (`verify.test.ts`) | Zero-dependency Node 26 diff-aware verifier (`--full`, `--fast`, `--part`, `--quiet`, `NODE_COMPILE_CACHE`, `TURBO_SCM_BASE`, locked-disable scan, `buf format`, `buf lint` and `buf breaking` when `buf.yaml` exists) | `scripts/verify.ts` |
| [`verify/suite-lock.ts`](verify/suite-lock.ts) | CI-tested (`suite-lock.test.ts`) | A lock file that lets one repository at a time run its heavy checks on a computer, says who has it while another waits, and takes over only from a process that is gone, also when a new one got its number. A run inside another waits half as long. `SUITE_LOCK_DIR` moves the file, for tests that must not touch the real one | `scripts/suite-lock.ts` |
| [`verify/code-shape.ts`](verify/code-shape.ts) | CI-tested (`code-shape.test.ts`) | Ratcheting non-test file-size ceiling guard (`warn > 800`, `fail > 1,500`; ceilings only drop) | `scripts/code-shape.ts` |
| [`verify/check-dist.ts`](verify/check-dist.ts) | CI-tested (`check-dist.test.ts`) | Production bundle leak guard failing builds if dev-only or secret markers reach `dist/`, or when it holds no file. A marker is part of a string, since a minifier renames variables | `scripts/check-dist.ts` |
| [`verify/check-unicode.ts`](verify/check-unicode.ts) | CI-tested (`check-unicode.test.ts` + repo scan) | Trojan Source BiDi, zero-width, and Unicode Tag block scanner across tracked files and their names, or the files you name. It refuses an option it doesn't know and a name that is no file | `scripts/check-unicode.ts` |
| [`verify/check-deps.ts`](verify/check-deps.ts) | CI-tested (`check-deps.test.ts`) | Exotic/wildcard/`latest` ban for direct dependencies and pnpm catalogs, which it reads in `pnpm-lock.yaml`, and singleton lockfile duplicate check (`cargo-deny` equivalent) | `scripts/check-deps.ts` |
| [`verify/profile-typecheck.ts`](verify/profile-typecheck.ts) | CI-tested (`profile-typecheck.test.ts`) | `tsrs`/`tsc --extendedDiagnostics` time, memory, and instantiation budget gate | `scripts/profile-typecheck.ts` |
| [`verify/check-peer-ranges.ts`](verify/check-peer-ranges.ts) | CI-tested (`check-peer-ranges.test.ts`) | Ensures `peerDependencies` ranges stay satisfied by tested `devDependencies` | `scripts/check-peer-ranges.ts` |
| [`verify/check-mcp.ts`](verify/check-mcp.ts) | CI-tested (`rules.test.ts`, `check-mcp.test.ts`) | Refuses an MCP server in `.mcp.json`, or in the files you name, that runs an npm, Python or Go package with no exact version, a container with no full version, date, commit or digest in its tag (`:1-alpine` moves), or a remote address with no https | `scripts/check-mcp.ts` |
| [`verify/check-diff-integrity.ts`](verify/check-diff-integrity.ts) | CI-tested (`check-diff-integrity.test.ts`) | Stops a strict compiler option turned off with no reason and an Oxlint baseline that grows, and lists for the reviewer what else a branch takes away: tests, assertions, new skips, switches of a mock that nothing sets any more, and files that decide what passes, changed or renamed: linter settings, hooks, workflows, and what agents and reviewers are told. `verify.ts` runs it, and CI adds the list to the job summary | `scripts/check-diff-integrity.ts` |
| [`betterleaks.toml`](betterleaks.toml) | CI-tested (this repository's `.betterleaks.toml` links to it) | Secret scan policy: provider tokens and private keys fail anywhere; generic passwords, keys and credential URLs fail outside tests, fixtures, docs, `.example` and compose files | `.betterleaks.toml` |
| [`githooks/commit-msg`](githooks/commit-msg) | CI-tested (`hooks.test.ts`), `shellcheck` + `shfmt` | POSIX `sh` hook enforcing feature branches (only the first commit of a new repository may land on `main`), Conventional Commits, and no AI attribution | `.githooks/commit-msg` |
| [`githooks/pre-push`](githooks/pre-push) | CI-tested (`hooks.test.ts`), `shellcheck` + `shfmt` | Reads the ref you push. For HEAD and its ancestors it needs a clean tracked tree and runs the checks. A branch on top of HEAD, such as the next one of a stack, passes with a notice that the checks don't read its newest commits. A tag or branch for a commit that the remote has passes without checks, and any other ref is refused. POSIX `sh` hook blocking direct `main` pushes (but not the one that creates `main` on a remote with no branch), messages `commit-msg` refuses (`git commit -n` skips it), local-path/private-term leaks (in merge commits too), and failing checks: `node --run verify`, or `make verify` without a `package.json`, which needs `.PHONY: verify` beside a file or folder of that name. A push that only deletes branches runs none. The checks run without the variables that tell git which repository a hook is about, so a test that runs git can't change yours | `.githooks/pre-push` |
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

4. Make a person approve changes to the files that decide what passes. In `.github/CODEOWNERS`, give an owner to `/scripts/`, `/.github/`, `/.githooks/`, `/.claude/`, `tsconfig*.json`, `oxlint*` and `.golangci.yml`, and require code owner review in the branch rules. Require the CI check there too, with nobody on the bypass list: [the skill](../../skills/coding-kit/SKILL.md#4-verify-script-hooks-and-pinned-tools) says why, and what to do when you work alone.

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

## Copied checks

The verifier detects `scripts/check-migrations.sh`, `scripts/check-workflows.ts`, `scripts/check-docker.ts`, `scripts/check-terraform.ts` and `scripts/check-deps.ts`. Terraform is the default engine. Set `TF_ENGINE=tofu` for OpenTofu. To pass arguments to one, set `CHECK_MIGRATIONS_ARGS`, `CHECK_WORKFLOWS_ARGS`, `CHECK_DOCKER_ARGS`, `CHECK_TERRAFORM_ARGS` or `CHECK_DEPS_ARGS`, separated by spaces. The migration check needs `squawk`. Put `zizmor.yml` at the root. With `scripts/check-workflows.ts`, that script decides which `zizmor` findings count. Without it, those of medium severity and up do. An empty CI diff runs checks and unit tests. Failures print together in step order and the first failure sets the exit code.

`auditDiff` includes `.e2e.ts` and `.e2e.tsx`. Extend the defaults with the second argument, for example `{ test: /^cases\//, config: /^policy\// }`.

## Optional friction reports

Opt in locally if repeated tool problems cost time. At the end of a task, offer zero to two short complaints, each with the command or step, expected result and actual obstacle. Skip the section when nothing stood out. Reporting is voluntary and sends no telemetry.

Keep notes local. Only on request, anonymize them and search open issues labeled `friction` before posting. Add evidence to the existing issue or file one per new cause. Once at least three distinct issues are open, a maintainer can request a single triage pass. Group duplicates, fix small independent papercuts with regression tests and leave guards, security, releases and architecture for maintainer decisions. Nothing runs or posts automatically.
