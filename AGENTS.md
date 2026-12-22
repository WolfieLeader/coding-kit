# AGENTS.md

This repository is public (`WolfieLeader/coding-kit`, npm package `coding-kit`). Keep all code, comments, fixtures, docs, commit messages, and PR text self-contained and free of private project names, internal references, ticket IDs, handles, or workstation paths.

`CLAUDE.md` delegates here via `@AGENTS.md`; keep `AGENTS.md` the single source of truth so all coding agents and humans follow the exact same standard.

## Goal & Craft Bar

Make `coding-kit` a zero-slop, paved-path enforcement framework and toolkit whose goal is **trust**: humans and coding agents work freely, and every merge ships production-grade, fast, secure, maintainable software worth copying.

- **Aim high, never hallucinate:** think from first principles and refuse "good enough" — ship complete features cleanly, optimize real hot paths aggressively, and turn every fixed bug into a regression, fixture, or property test.
- **Core values:** correctness, optimization, simplicity (KISS, YAGNI), scale, maintenance, readability, longevity, sharpening, paved-path enforcement, feedback/reinforcement loops, efficiency, security, and best practices in every dimension.
- **Keep diffs small and simple:** zero slop, zero over-engineering, zero annoying friction — add no speculative wrappers, abstractions, or defensive checks beyond what the task needs; validate at system boundaries and trust internal guarantees.
- **Challenge premises, not just lines:** every review of a plan or diff also critiques the premises it rests on — zero sycophancy, zero hand-waving.
- **Never rely on memory for a library, API, tool, or CLI:** check the installed code (lockfile or `PATH`) or current official docs and cite `file:line` or URL; check both when behavior surprises you or they may conflict (installed code decides what runs).
- **Strongest layer first & 3-part check rubric:** push every invariant onto **types & module boundaries → linter / custom AST rule → automated / property / MBT / formal tests → prose**. Never add a disable, cast, or skip when the cause or rule can be fixed. Every check must pass all three bars:
  1. Catches a real bug, security hole, leak, unfinished work, or broken tool contract.
  2. Acting on it is nearly always right (low false-positive rate on real codebases).
  3. Not redundant with an existing compiler, linter, or test check (extend an existing check before adding a new one).
- **Reproduce first, verify once, stop churning:** prove red before green (every bug repro and every new check/rule/guard/model must be seen to fail before it passes). Verify your own change works end to end once so reviewers never babysit, then move on. If cycling on failed variations of the same fix, stop churning and present what you tried, the evidence, and your leading hypotheses.
- **Fresh-context review on risky logic:** have a fresh-context reviewer critique risky plans and diffs (auth, security, guards, publish/CI, migrations, infra) when adding unverified logic on that path; skip for reverts, docs, or code already tested end to end. Fix, contest with evidence, or escalate every finding.
- **Fast, clean, non-blocking execution:** keep Oxlint rules fast (`createOnce` + sound `before()` fast-skip, zero per-file `RegExp` compilation, no AST walks on irrelevant files), keep agent permission rules few enough that they never bottleneck multi-agent workflows, keep `main` worth copying, and stop any background process/container/browser you start (never kill processes you didn't start).
- **Feedback loop (reinforcement learning):** when a fix repeats an earlier mistake (`git log`) or a consumer hits a false positive or universal rule gap, turn it into an anonymized red-first check/fixture (via the feedback steps of `skills/coding-kit/SKILL.md`) so every repo improves together. Keep `atlases/` strictly dated facts — opinions and decisions belong in `kits/typescript/coding-kit/` and `kits/`.

## Map

| Path | Owns |
| --- | --- |
| `README.md`, `ROADMAP.md` | Purpose, architecture, locked v1 scope, toolchain picks |
| `kits/` | One folder per stack: its decisions, configs and templates, fixtures, completeness tests, and each package it publishes. `kits/go` holds the Go analyzers module (`kits/go/analyzers`, run as `go tool coding-kit`) and the `validate` module (`kits/go/validate`); `kits/typescript/coding-kit` is the `coding-kit` npm package with TypeScript + HTML/CSS configs, tsconfigs and 89 custom Oxlint rules; `kits/repo` is what every repository gets (`AGENTS.md`, `CLAUDE.md`, Claude Code `settings.json`, `verify.ts`, git hooks, and the pinned, checksum-verified CLI installers in `kits/repo/tools/`); then SQL, GitHub Actions, Docker, Kubernetes, and Terraform. Python and Rust get `kits/python/` and `kits/rust/`. |
| `corpus/` | Every report the TypeScript and Go rules make on 15 pinned public repositories, with labels, and each rule's score |
| `invariants/` | Each rule that two kits share, in plain words, with the cases that both must agree on |
| `atlases/` | Facts-only, dated research catalogs (no decisions) |
| `skills/`, `.agents/skills`, `agents/` | The one `coding-kit` skill (`.agents/skills -> ../skills` for multi-harness discovery) and read-only fresh-context reviewer agents |
| `.github/scripts/verify.ts`, `.github/scripts/check-skills.ts` | Diff-aware (`pnpm verify`) & full (`pnpm verify --full`) verification and skill security/frontmatter validation |
| `.githooks/` | A link to `kits/repo/githooks/`, so the repo runs the hooks it ships: `commit-msg` (Conventional Commits, no AI trailers, no `main`) and `pre-push` (each outgoing message again, private-name scan, verify) |
| `SKILLS.md` | How to install the `coding-kit` skill, the recommended external skills, the catalog and the vetting checklist |

## Commands

- `pnpm verify` — fast, diff-aware offline checks on changed files. Run after every edit.
- `pnpm verify --full` — full offline suite across docs, shell, workflows, packages, and Go tests.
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
