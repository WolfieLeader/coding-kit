# AGENTS.md

This repository is public (`WolfieLeader/coding-kit`, npm package `coding-kit`). Keep all code, comments, fixtures, docs, commit messages, and PR text self-contained and free of private project names, internal references, ticket IDs, handles, or workstation paths.

`CLAUDE.md` points here, so every agent and person reads one file.

## Goal

**Trust:** people and agents work freely, and what they ship holds. Each kit gives a paved path, and the checks that hold it.

- **Priorities:** correctness, optimization, simplicity (KISS, YAGNI), scale, maintenance, readability, longevity, sharpening, paved-path enforcement, feedback loops, efficiency and security.
- **The strongest layer first:** a type or a module boundary, then a lint rule, then a test, then prose. When a check blocks you, fix the cause or the rule. A disable, a cast or a skip gets copied.
- **A check earns its place** when all three hold:
  1. It catches a real bug, security hole, leak, unfinished work, or broken tool contract.
  2. Acting on its report is nearly always right. [`corpus/`](corpus/README.md) measures that on public code.
  3. No compiler, linter or test catches it already. Extend an existing check before you add one.
- **Red before green:** watch each new check, rule, guard and bug test fail before it passes. One that never failed may check nothing.
- **Look it up:** read the installed code or its current docs, and cite `file:line` or a URL. The rules here copy how other tools behave, and that changes between versions.
- **Rules run on every file that a user has.** Use `createOnce` with a sound `before()` that leaves files out early, and compile no `RegExp` per file.
- **The same mistake again** (search `git log`), or a false report from a user, becomes a case first and then a fix. The `coding-kit` skill has the [feedback steps](skills/coding-kit/SKILL.md).
- **New logic for auth, security, guards, publishing or migrations** gets a reviewer that didn't write it. Fix each finding, or answer it with evidence. Reverts and docs need none.
- **Atlases hold dated facts.** Decisions and opinions belong in `kits/`.

## Map

| Path | Owns |
| --- | --- |
| `README.md`, `ROADMAP.md` | Purpose, architecture, locked v1 scope, toolchain picks |
| `kits/` | One folder per stack: its decisions, configs and templates, fixtures, completeness tests, and each package it publishes. `kits/go` holds the Go analyzers module (`kits/go/analyzers`, run as `go tool coding-kit`) and the `validate` module (`kits/go/validate`); `kits/typescript/coding-kit` is the `coding-kit` npm package with TypeScript + HTML/CSS configs, tsconfigs and 100 custom Oxlint rules; `kits/repo` is what every repository gets (`AGENTS.md`, `CLAUDE.md`, Claude Code `settings.json`, `verify.ts`, git hooks, and the pinned, checksum-verified CLI installers in `kits/repo/tools/`); `kits/blood` checks Blood with a program written in Blood; then SQL, GitHub Actions, Docker, Kubernetes, and Terraform. Python and Rust get `kits/python/` and `kits/rust/`. |
| `internal/ruledocs/` | Reads the bad and good examples in a kit's `RULES.md` for the kit's Go tests |
| `corpus/` | Every report the TypeScript and Go rules make on 15 pinned public repositories, with labels, and each rule's score |
| `invariants/` | Each rule that two or more kits share, in plain words, with the cases that TypeScript, Go and Blood must agree on: bugs, attacks and speed |
| `atlases/` | Facts-only, dated research catalogs (no decisions) |
| `skills/`, `.agents/skills`, `.claude/skills`, `agents/` | The one `coding-kit` skill (`.agents/skills` and `.claude/skills` link to `skills/`; Claude Code reads only `.claude/skills`) and read-only fresh-context reviewer agents |
| `.github/scripts/verify.ts`, `.github/scripts/check-skills.ts` | Diff-aware (`pnpm verify`) & full (`pnpm verify --full`) verification and skill security/frontmatter validation |
| `.githooks/` | A link to `kits/repo/githooks/`, so the repo runs the hooks it ships: `commit-msg` (Conventional Commits, no AI trailers, no `main`) and `pre-push` (each outgoing message again, private-name scan, verify) |
| `SKILLS.md` | How to install the `coding-kit` skill, the recommended external skills, the catalog and the vetting checklist |

## Commands

- `pnpm verify` — fast, diff-aware offline checks on changed files. Run it when a change is done; the pre-push hook runs it again.
- `pnpm verify --full` — full offline suite across docs, shell, workflows, packages, and Go tests. It fails when the tests reach less than 90% of the npm package, the Go analyzers or `validate`. That says which lines ran, not that a test checks them: break the line and watch a test fail.
- `sh kits/repo/tools/check.sh` — verify `kits/repo/tools/tools.tsv`, `kits/repo/tools/Brewfile`, `kits/repo/tools/macos.sh`, and Go pins agree.
- `node corpus/run.ts typescript` (or `go`) — after changing a rule: rerun it on public code, then read and label the change in `corpus/reports/`.
- `node invariants/check.ts [name]` — after changing a rule that two kits share: write the case first, and watch it fail.
- `KIT_ONLINE=1 go test ./...` — online checks (Go proxy pick verification, `govulncheck`, online audits).
- In `kits/go`: `go run ./cmd/render` — regenerate `profiles/`, `LINTERS.md`, `STACK.md`, and generated fixtures after changing YAML sources.

## Rules

- **No hand-editing generated files:** edit YAML sources and run `go run ./cmd/render` in `kits/go`.
- **Exact tool parity:** keep `kits/go/decisions.yaml` and `kits/repo/tools/tools.tsv` pinned to the same Go and `golangci-lint` releases (`sh kits/repo/tools/check.sh` fails otherwise); `kits/go/checks.yaml` lists the checks that release has.
- **Commits:** Conventional Commits, never on `main`, no AI/tool attribution lines.
- **Releases:** a `vX.Y.Z` tag publishes the npm package (`publish.yml`) and a `kits/go/<module>/vX.Y.Z` tag releases that Go module, such as `kits/go/analyzers/v0.3.0` (`release-go.yml`); each needs a `## X.Y.Z` section in its `CHANGELOG.md`, and only maintainers push tags. A merge to `main` never releases: only a workflow that runs on a pushed tag alone may publish (`.github/scripts/release-workflows.test.ts`), so a new registry such as PyPI or crates.io gets its own tag workflow.
- **Agent permissions:** `.claude/settings.json` (a superset of `kits/repo/claude/settings.json`) denies secret reads and `--no-verify`, and asks before destructive git, merge and deploy commands. When a rule denies or asks, take the safe path instead of rewording around it.
- **Every harness:** never read secret files (`.env`, keys, credentials) or edit `.git/` with any tool; Codex has no permission rules here, only its sandbox.
