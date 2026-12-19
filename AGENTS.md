# AGENTS.md

This repository is public. Keep all code, comments, fixtures, docs, commit messages, and PR text self-contained and free of private project names or internal references.

## Map

| Path | Owns |
| --- | --- |
| `README.md`, `ROADMAP.md` | Purpose, architecture, locked v1 scope, toolchain picks |
| `packages/coding-kit/` | Modular `coding-kit` npm package (TypeScript + HTML/CSS configs, tsconfigs, 62 custom Oxlint rules) |
| `atlases/` | Facts-only, dated research catalogs (no decisions) |
| `kits/` | Go, SQL, GitHub Actions, Docker, Kubernetes, and Terraform rule decisions, completeness tests, fixtures, templates |
| `guard/` | Standalone `agent-guard` Go module (shell-hook seatbelt for Claude Code & Codex) |
| `tools/` | Pinned, checksum-verified CLI installers (`tools.tsv`, `Brewfile`, `macos.sh`, `ubuntu.sh`) |
| `templates/` | Copy-and-adapt scaffolding (`AGENTS.md`, `verify.ts`, `.githooks/`, feature-map verification, TLA+/property tests, TS helpers, CI workflows) |
| `skills/`, `agents/` | Curated `agentskills.io` skills and read-only fresh-context reviewer agents |
| `scripts/verify.ts`, `scripts/check-skills.ts` | Diff-aware (`pnpm verify`) & full (`pnpm verify --full`) verification and skill security/frontmatter validation |
| `.githooks/` | `commit-msg` (Conventional Commits, no AI trailers, no `main`) and `pre-push` (private-name scan, verify) |
| `SKILLS.md` | Curated external skills catalog and vetting checklist |

## Commands

- `pnpm verify` — fast, diff-aware offline checks on changed files. Run after every edit.
- `pnpm verify --full` — full offline suite across docs, shell, workflows, packages, and Go tests.
- `sh tools/check.sh` — verify `tools/tools.tsv`, `tools/Brewfile`, `tools/macos.sh`, and Go pins agree.
- `KIT_ONLINE=1 go test ./...` — online checks (Go proxy pick verification, `govulncheck`, online audits).
- In `kits/go`: `go run ./cmd/render` — regenerate `profiles/`, `LINTERS.md`, `STACK.md`, and generated fixtures after changing YAML sources.

## Rules

- **Strongest layer first:** enforce in types and architecture, then linter/custom rule, then tests, then prose. Never add a disable/skip comment when you can fix the cause or update a documented rule.
- **No hand-editing generated files:** edit YAML sources and run `go run ./cmd/render` in `kits/go`.
- **Exact tool parity:** keep `kits/go/decisions.yaml`, `kits/go/checks.yaml`, and `tools/tools.tsv` pinned to the same `golangci-lint` release.
- **Commits:** Conventional Commits, never on `main`, no AI/tool attribution lines.
- **Agent guard:** requires Claude Code v2.1.332+ (`onFailure: block` + `PreSkillShellCommand`). When `agent-guard` blocks a command, follow its guidance instead of rewording around it.
- **Codex note:** Codex `PreToolUse` hooks can match `Bash` and `apply_patch`, but non-exit-2 hook failures fail open and non-shell reads bypass hooks; never read secret files (`.env`, keys, credentials) or edit `.git/` with any tool.
