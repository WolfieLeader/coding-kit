# AGENTS.md

This repository is public (`WolfieLeader/coding-kit`, npm package `coding-kit`). Keep all code, comments, fixtures, docs, commit messages, and PR text self-contained and free of private project names, internal references, ticket IDs, handles, or workstation paths.

`CLAUDE.md` points here, so every agent and person reads one file.

## Goal

**Trust:** people and agents work freely, and what they ship holds. Each kit gives a paved path, and the checks that hold it.

- **Priorities:** correctness, optimization, simplicity (KISS, YAGNI), scale, maintenance, readability, longevity, sharpening, paved-path enforcement, feedback loops, efficiency and security.
- **Scope:** do what was asked, all of it. List other work at the end, and don't do it unasked.
- **The strongest layer first:** a type or a module boundary, then a lint rule, then a test, then prose. When a check blocks you, fix the cause or the rule. A disable, a cast or a skip gets copied.
- **A check earns its place** when all three hold:
  1. It catches a real bug, security hole, leak, unfinished work, or broken tool contract.
  2. Acting on its report is nearly always right. [`corpus/`](corpus/README.md) measures that on public code.
  3. No compiler, linter or test catches it already. Extend an existing check before you add one.
- **An exemption needs proof in the code at hand:** the value, the body or the typed declaration that makes a report wrong, in the same function, file or (where the compiler resolves types) package. A variable name, a comment, a base-class name or an unproved call elsewhere proves nothing, and the next bug hides behind it. Keep the proof small and direct; if an exemption needs guesswork or sprawling heuristics, delete it: a false report costs a minute, and a hidden bug ships. Explicit known lock call shapes (such as `withLock`, `redlock.using` or `mutex.runExclusive`) and the shared word lists pinned in `invariants/` are the only exceptions.
- **Red before green, once:** see each new check, rule, guard and bug test fail one time before it passes. One that never failed may check nothing. The [proof budget](#proof-budget) says when to stop.
- **Look it up:** read the installed code or its current docs, and cite `file:line` or a URL. The rules here copy how other tools behave, and that changes between versions.
- **Rules run on every file that a user has.** Use `createOnce` with a sound `before()` that leaves files out early, and compile no `RegExp` per file.
- **The same mistake again** (search `git log`), or a false report from a user, becomes a case first and then a fix. The `coding-kit` skill has the [feedback steps](skills/coding-kit/SKILL.md).
- **New logic for auth, security, guards, publishing or migrations** gets a reviewer that didn't write it. One round: fix each finding, or answer it with evidence. Reverts and docs need none.
- **Atlases hold dated facts.** Decisions and opinions belong in `kits/`.

## Proof budget

Do what the row says, once, and **stop**. When a file changes after that, run again only what checks that file.

| Change | Proof |
| --- | --- |
| Docs, config, workflow | Its static check: `lychee` and `typos`, `actionlint` and `zizmor`, or lint |
| Bug or feature | One failing test or bad fixture, seen to fail before the fix. The tests of the files you touch while you work, then `pnpm verify` |
| Auth, security, guards, publishing, migrations, a new or changed rule | A bad and a good fixture, their test, the [corpus](corpus/README.md) for a rule, `pnpm verify`, and one review by someone who didn't write it |

- **No mutation runs:** don't break existing lines one by one to see which test fails, and write no script that does.
- **A failure that isn't yours:** name it in one line and go on. Don't clone the repository again to get around it.
- **More than this** only when asked, or for a bug that is hard to reproduce.

## Map

What the folders don't show:

- **Links:** `.githooks`, `.betterleaks.toml` and `.claude/hooks` lead into `kits/repo/`, so an edit there also changes what this repository runs. `.agents/skills` and `.claude/skills` lead to `skills/`; Claude Code reads only the second.
- **Releases:** the npm package `kits/typescript/coding-kit`, with 103 custom Oxlint rules, the Go modules `kits/go/analyzers` and `kits/go/validate`, the Blood package `kits/blood`, the PyPI package `kits/python/analyzers`, the crate `kits/rust/analyzers`, the NuGet package `kits/csharp/analyzers`, and the programs `kits/swift/analyzers` and `kits/kotlin/analyzers` each have their own. People copy the rest from a commit.
- **Shared rules:** a rule that two or more kits have needs its cases in `invariants/`, where TypeScript, Go, Python, Rust and Blood must agree.

## Commands

- `pnpm verify` — fast, diff-aware offline checks on changed files. Run it when a change is done; the pre-push hook runs it again.
- `pnpm verify --full` — full offline suite across docs, shell, workflows, packages, and Go tests. It fails when the tests reach less than 90% of the npm package, the Go, Python or Rust analyzers, or `validate`. That says which lines ran, not that a test checks them. CI runs all of it, so you needn't.
- `pnpm verify --full --part=<name>` — one part of the full suite. CI runs every part (`VERIFY_PARTS` in `.github/scripts/verify.ts`) on a runner of its own, and `Check` passes when all did. A new step lands in `repo`.
- `sh kits/repo/tools/check.sh` — verify `kits/repo/tools/tools.tsv`, `kits/repo/tools/Brewfile`, `kits/repo/tools/macos.sh`, and the Go, Python and Rust pins agree.
- `node corpus/run.ts typescript` (or `go`, `python`, `rust`) — after changing a rule: rerun it on public code, then read and label the change in `corpus/reports/`.
- `node invariants/check.ts [name...]` — after changing a rule that two kits share: write the case first, and watch it fail.
- `KIT_ONLINE=1 go test ./...` — online checks (Go proxy pick verification, `govulncheck`, online audits).
- In `kits/go`: `go run ./cmd/render` — regenerate `profiles/`, `LINTERS.md`, `STACK.md`, and generated fixtures after changing YAML sources.
- In `kits/python`: `go run ./cmd/render` — regenerate `profiles/` and the generated part of the starter's `pyproject.toml`. `sh kits/python/test-app.sh` runs the starter with its real packages.

## Rules

- **No hand-editing generated files:** edit YAML sources and run `go run ./cmd/render` in `kits/go`, `kits/python`, `kits/rust`, `kits/swift`, `kits/kotlin` or `kits/csharp`.
- **Exact tool parity:** keep `kits/go/decisions.yaml` and `kits/repo/tools/tools.tsv` pinned to the same Go and `golangci-lint` releases (`sh kits/repo/tools/check.sh` fails otherwise); `kits/go/checks.yaml` lists the checks that release has. `kits/python/decisions.yaml` holds the same pins for Python's tools, and `sh kits/python/rules.sh` lists the rules of a new release. `kits/rust/decisions.yaml` holds the pins for Rust and its Cargo tools, and `kits/swift`, `kits/kotlin` and `kits/csharp` each have a `decisions.yaml` that their Go tests compare with `tools.tsv`.
- **Worktrees:** reuse a worktree when possible. Remove a clean, merged worktree you created once done.
- **Commits:** Conventional Commits, never on `main`, no AI/tool attribution lines.
- **Releases:** a maintainer runs a workflow by hand on `main` (`workflow_dispatch`), and it creates the tag and the GitHub Release. `publish.yml` publishes the npm package at the version in its `package.json` (`vX.Y.Z`), `release-go.yml` releases the Go module you choose, such as `kits/go/analyzers/v0.4.0`, at the first version in its changelog unless you name one, `release-blood.yml` releases the Blood kit at the version in `package.blood` (`kits/blood/vX.Y.Z`, titled `coding-kit-blood@vX.Y.Z`), `release-python.yml` publishes `coding-kit` to PyPI at the version in `pyproject.toml` (`kits/python/analyzers/vX.Y.Z`, titled `coding-kit-python@vX.Y.Z`), `release-rust.yml` publishes `coding-kit` to crates.io at the version in `Cargo.toml` (`kits/rust/analyzers/vX.Y.Z`, titled `coding-kit-rust@vX.Y.Z`), and `release-csharp.yml` publishes `coding-kit` to NuGet at the version in `CodingKit.Analyzers.csproj` (`kits/csharp/analyzers/vX.Y.Z`, titled `coding-kit-csharp@vX.Y.Z`). Two have no registry, so the GitHub Release holds what they build, with a `SHA256SUMS`: `release-swift.yml` at the version in `CLI.swift` (`kits/swift/analyzers/vX.Y.Z`, titled `coding-kit-swift@vX.Y.Z`), and `release-kotlin.yml` at the version in `build.gradle.kts` (`kits/kotlin/analyzers/vX.Y.Z`, titled `coding-kit-kotlin@vX.Y.Z`). Each needs a `## X.Y.Z` section in its `CHANGELOG.md`, and refuses a version that is already released. When `release` fails after a registry took the version, the comment at the top of its workflow says how a maintainer finishes it. The comments of `release-python.yml`, `release-rust.yml` and `release-csharp.yml` also list what a maintainer sets up once: PyPI takes a pending publisher and NuGet a policy that allows new packages, but crates.io needs a first publish by hand before it can trust the workflow. After the first release by `release-rust.yml`, turn on `Trusted Publishing only` in the crate's settings on crates.io, so that an API token can't publish it.
- **What may publish:** a merge to `main` never releases. Only a workflow that starts on `workflow_dispatch` alone, with `if: github.ref == 'refs/heads/main'` on every job, may publish (`.github/scripts/release-workflows.test.ts`), so each registry has its own workflow like that, with OIDC Trusted Publishing. A run from another branch uses that branch's copy of the file, so the `npm`, `pypi`, `crates-io` and `nuget` environments must let only `main` deploy. The `release-tags` ruleset lets a release create its tag, and nobody without a bypass can move or delete one. It doesn't restrict who creates a tag, so for Go and Blood, where the tag is the release, and for Swift and Kotlin, where the GitHub Release is, write access is release access. Before a second person gets write access, restore the `creation` rule and let a GitHub App of its own on the bypass list create the tags.
- **Agent permissions:** `.claude/settings.json` (a superset of `kits/repo/claude/settings.json`) denies secret reads, `--no-verify`, release tags, publishing, starting a workflow by hand (`gh workflow run` and the `dispatches` API), force pushes, git commands that throw work away, a signoff other than `pnpm signoff` alone (`gh signoff`, `signoff.ts`, or a write to `statuses` or `check-runs`), `gh extension install`, `exec`, `upgrade` and `remove`, and broad process kills (`pkill`, `killall`, `kill -1`, `kill 0`), and asks before a merge or a deploy. `pnpm signoff` (in repositories that adopt local signoff; this repository keeps GitHub Actions CI required) needs an open pull request, and a branch that leaves the verifier, the signoff script, the hooks, these settings and the CI checks as they are: for any other, a person runs `pnpm signoff --allow-verifier-change`. When a rule denies or asks, take the safe path instead of rewording around it.
- **Every harness:** never read secret files (`.env`, keys, credentials) or edit `.git/` with any tool; Codex has no permission rules here, only its sandbox.
