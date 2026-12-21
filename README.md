<div align="center">
<img src="./assets/coding-kit-banner.svg" align="center" alt="coding-kit banner" />

<br/><br/>

<p>Opinionated paved paths, deterministic checks, and copy-and-adapt scaffolding for humans and coding agents.<br/>
Strongest layer first. Native tooling. Zero monolithic wrappers.</p>

<p align="center">
  <a href="https://opensource.org/licenses/MIT" rel="nofollow"><img src="https://img.shields.io/github/license/WolfieLeader/coding-kit?color=DC343B" alt="License"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/v/coding-kit?label=npm%20coding-kit&color=0078D4" alt="npm version"></a>
  <a href="https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-go" rel="nofollow"><img src="https://img.shields.io/github/v/release/WolfieLeader/coding-kit?filter=coding-kit-go%40*&display_name=release&label=go%20module&color=00ADD8" alt="Go module version"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/dt/coding-kit.svg?color=03C03C" alt="npm downloads"></a>
  <a href="https://github.com/WolfieLeader/coding-kit" rel="nofollow"><img src="https://img.shields.io/github/stars/WolfieLeader/coding-kit" alt="stars"></a>
</p>

<p align="center">
  <a href="./typescript/coding-kit/README.md"><img alt="TypeScript" src="https://img.shields.io/badge/typescript-2563EB?style=for-the-badge&logoColor=white"></a>
  <a href="./go/README.md"><img alt="Go" src="https://img.shields.io/badge/go-00ADD8?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/sql/README.md"><img alt="SQL" src="https://img.shields.io/badge/sql-336791?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/github-actions/README.md"><img alt="Actions" src="https://img.shields.io/badge/github--actions-2088FF?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/docker/README.md"><img alt="Docker" src="https://img.shields.io/badge/docker-2496ED?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/kubernetes/README.md"><img alt="Kubernetes" src="https://img.shields.io/badge/kubernetes-326CE5?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/terraform/README.md"><img alt="Terraform" src="https://img.shields.io/badge/terraform-7B42BC?style=for-the-badge&logoColor=white"></a>
  <a href="./templates/README.md"><img alt="templates" src="https://img.shields.io/badge/templates-059669?style=for-the-badge&logoColor=white"></a>
  <a href="./skills/README.md"><img alt="skills" src="https://img.shields.io/badge/skills-D97706?style=for-the-badge&logoColor=white"></a>
  <a href="./agents/README.md"><img alt="agents" src="https://img.shields.io/badge/reviewers-7C3AED?style=for-the-badge&logoColor=white"></a>
</p>

</div>

## Kits 🧰

A kit holds the decisions for one language or platform: every rule of its tools on or off with a reason, one pick per job, and fixtures that prove both. It plugs into the tools you already run and wraps none of them. [How a kit decides](./kits/README.md#how-a-kit-decides).

| Kit | Stack | What it ships | Get it |
| --- | --- | --- | --- |
| [**TypeScript, HTML & CSS**](./typescript/coding-kit/README.md) | TypeScript 7 (`tsrs`), Oxlint, oxfmt, Stylelint, `html-validate` | 843 decided Oxlint rules, 88 custom Oxlint rules, `tsconfig` bases, Stylelint, `html-validate` and Knip configs | npm package `coding-kit` |
| [**Go**](./go/README.md) | Go 1.27, `golangci-lint` 2.16 | `service`, `library` and `cli` profiles; [Go analyzers](./go/vet/README.md) (`go tool coding-kit`) with 26 `go/analysis` passes (24 custom Go analyzers, 2 upstream); [`validate`](./go/validate/README.md) for typed, checked JSON bodies; route and architecture test templates | Go modules `go/vet` and `validate`, plus a copied profile |
| [**SQL**](./kits/sql/README.md) | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Every `squawk` rule decided, migration immutability check, database invariant templates (`utc`, `roles`, `query-plans`) | Copy |
| [**GitHub Actions**](./kits/github-actions/README.md) | `actionlint`, `zizmor` | Every audit decided, `zizmor.yml`, `check-workflows.ts` for pin parity, job timeouts and the update bot | Copy |
| [**Docker**](./kits/docker/README.md) *(experimental)* | `hadolint`, ShellCheck, BuildKit, Compose | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates | Copy |
| [**Kubernetes**](./kits/kubernetes/README.md) *(experimental)* | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter` | Pod Security restricted checks, Helm values and graceful-drain test templates | Copy |
| [**Terraform**](./kits/terraform/README.md) *(experimental)* | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking and secrets | Copy |
| **Python** *(planned)* | — | — | — |
| **Rust** *(planned)* | — | — | — |

## Quick Start 🚀

### TypeScript, HTML & CSS

```bash
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
```

```typescript
// oxlint.config.ts
import { defineCodingKitConfig } from "coding-kit";

export default defineCodingKitConfig({
  runtime: ["cloudflare-workers"],
  style: "effect",
  server: "hono",
  paths: {
    config: ["src/config.ts"],
  },
});
```

```json
// tsconfig.json
{
  "extends": [
    "coding-kit/tsconfig/base.json",
    "coding-kit/tsconfig/node.json",
    "coding-kit/tsconfig/effect.json"
  ],
  "include": ["src/**/*.ts", "src/**/*.tsx"]
}
```

Run Effect type-aware diagnostics with `pnpm exec effect-tsgo tsrs --noEmit` (or plain `pnpm exec tsrs --noEmit` without Effect). [Package docs](./typescript/coding-kit/README.md) · [Recommended stack](./typescript/coding-kit/STACK.md)

### Go

```bash
cp go/profiles/service.golangci.yml .golangci.yml
go get -tool github.com/WolfieLeader/coding-kit/go/vet/cmd/coding-kit@latest
go tool coding-kit ./...
```

[Kit docs](./go/README.md) · [Recommended stack](./go/STACK.md)

### SQL, GitHub Actions, Docker, Kubernetes & Terraform

Copy the kit's files into your repository and run its tools directly:

| Kit | First check | All steps |
| --- | --- | --- |
| SQL | `sh scripts/check-migrations.sh migrations` | [Quick start](./kits/sql/README.md#quick-start) |
| GitHub Actions | `zizmor --offline --config zizmor.yml --persona=auditor --no-ignores --strict-collection .github` | [Quick start](./kits/github-actions/README.md#quick-start) |
| Docker | `hadolint --config .hadolint.yaml Dockerfile` | [Quick start](./kits/docker/README.md#quick-start) |
| Kubernetes | `helm lint --strict deploy/chart` | [Quick start](./kits/kubernetes/README.md#quick-start) |
| Terraform | `tofu fmt -check -recursive -diff` | [Quick start](./kits/terraform/README.md#quick-start) |

### Agent Settings & CLI Tools

```bash
mkdir -p .claude && cp templates/claude/settings.json .claude/settings.json
sh tools/macos.sh   # or: sh tools/ubuntu.sh
```

## Releases 🏷️

Each released artifact has its own tag, changelog and workflow. The workflow refuses a tag whose commit is not on `main` or whose changelog has no `## X.Y.Z` section.

| Artifact | Tag | Published to | Changelog |
| --- | --- | --- | --- |
| `coding-kit` (npm) | `vX.Y.Z` | npm, with provenance ([`publish.yml`](./.github/workflows/publish.yml)) | [CHANGELOG.md](./typescript/coding-kit/CHANGELOG.md) |
| Go analyzers (`go/vet` module) | `go/vet/vX.Y.Z` | proxy.golang.org ([`release-go.yml`](./.github/workflows/release-go.yml)) | [CHANGELOG.md](./go/vet/CHANGELOG.md) |
| `validate` (Go module) | `go/validate/vX.Y.Z` | proxy.golang.org ([`release-go.yml`](./.github/workflows/release-go.yml)) | [CHANGELOG.md](./go/validate/CHANGELOG.md) |

The copy-and-adapt kits, templates and skills ship no package: copy them from a tagged commit. Python and Rust kits will release the same way, to PyPI and crates.io.

## Shared Tooling 🤖

| Path | Purpose |
| --- | --- |
| [**`templates/`**](./templates/README.md) | Copyable lean `AGENTS.md`, tested Claude Code `settings.json` (secret reads denied, destructive commands ask first), diff-aware `verify.ts`, `.githooks/`, feature-map verification CLI, TLA+ & property-test starters, tested TS runtime helpers, and SHA-pinned OIDC CI workflows |
| [**`skills/`**](./skills/README.md) | 16 `agentskills.io`-compliant skills (auto-discovered via `.agents/skills` across Claude Code, Codex, Antigravity, OpenCode, Pi & OMP), validated by [`scripts/check-skills.ts`](./scripts/check-skills.ts) |
| [**`agents/`**](./agents/README.md) | 5 read-only fresh-context reviewer agents (`security-auditor`, `data-integrity-reviewer`, `invariant-reviewer`, `plan-reviewer`, `code-reviewer`) |
| [**`tools/`**](./tools/README.md) | Pinned, SHA-256 verified CLI installers for macOS (`macos.sh` / `Brewfile`) and Ubuntu (`ubuntu.sh` / `tools.tsv`) |
| [**`atlases/`**](./atlases/README.md) | 17 dated, facts-only research catalogs (zero decisions) that every kit cites |

## Philosophy ✨

`coding-kit` enforces every invariant on the **strongest layer that holds it**:

1. **Types & architecture** — strict TypeScript 7 (`tsrs`), Go 1.27 packages, deep modules, single config/error boundaries
2. **Linters & custom AST rules** — 843 upstream Oxlint rules explicitly decided across 14 plugins (46 Vue deferred) and completeness-tested, plus 88 custom Oxlint rules and 24 custom Go analyzers
3. **Automated tests & formal checks** — unit, fixture, consumer E2E, property-based (`fast-check`), and TLA+ models (`tla-ts`)
4. **Prose last** — lean `AGENTS.md`, focused size-checked skills, and read-only fresh-context reviewers only for judgment calls tools cannot check

Every ecosystem uses its **native tools directly** — no monolithic wrapper CLI, no hidden codegen, and no lock-in.

## Verification ⚒️

Run the diff-aware offline verifier after edits, or `--full` for the complete CI suite:

```bash
pnpm verify         # fast diff-aware checks on changed files
pnpm verify --full  # full offline suite across docs, shell, workflows, packages, and Go modules
```

See [ROADMAP.md](./ROADMAP.md) for the locked v1 scope and toolchain picks, [SKILLS.md](./SKILLS.md) for vetted external skills, and [AGENTS.md](./AGENTS.md) for repo rules.

## Contributions 🤝

- Open an [issue](https://github.com/WolfieLeader/coding-kit/issues) or feature request
- Submit a PR to improve a kit, rule, template, or atlas
- Star the repo if you find it useful

**Help improve `coding-kit` from adopting repos (optional, zero telemetry):** `coding-kit` bundles [`skills/kit-feedback/SKILL.md`](./skills/kit-feedback/SKILL.md) and [`skills/adopt-coding-kit/SKILL.md`](./skills/adopt-coding-kit/SKILL.md) in its npm package (`skills/`). Add this line to your `AGENTS.md` so agents flag false positives or missed checks for maintainer review:

```markdown
- When `coding-kit` reports a false positive or misses a universal bug/check, strip all private names, paths, and secrets and draft an anonymized issue or red-first PR for `WolfieLeader/coding-kit` (ask a maintainer before posting); consult `WolfieLeader/coding-kit/atlases/` when auditing checks or skills.
```

<div align="center">
<br/>

**⚒️ Crafted carefully by [WolfieLeader](https://github.com/WolfieLeader)**

*This project is licensed under the [MIT License](https://opensource.org/licenses/MIT).*

***Thank you!***

</div>
