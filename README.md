<div align="center">
<img src="./assets/coding-kit-banner.svg" align="center" alt="coding-kit banner" />

<br/><br/>

<p>Opinionated paved paths, deterministic checks, and copy-and-adapt scaffolding for humans and coding agents.<br/>
Strongest layer first. Native tooling. Zero monolithic wrappers.</p>

<p align="center">
  <a href="https://opensource.org/licenses/MIT" rel="nofollow"><img src="https://img.shields.io/github/license/WolfieLeader/coding-kit?color=DC343B" alt="License"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/v/coding-kit?color=0078D4" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/dt/coding-kit.svg?color=03C03C" alt="npm downloads"></a>
  <a href="https://github.com/WolfieLeader/coding-kit" rel="nofollow"><img src="https://img.shields.io/github/stars/WolfieLeader/coding-kit" alt="stars"></a>
</p>

<p align="center">
  <a href="./packages/coding-kit/README.md"><img alt="coding-kit" src="https://img.shields.io/badge/coding--kit-2563EB?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/go/README.md"><img alt="Go" src="https://img.shields.io/badge/go-00ADD8?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/sql/README.md"><img alt="SQL" src="https://img.shields.io/badge/sql-336791?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/github-actions/README.md"><img alt="Actions" src="https://img.shields.io/badge/github--actions-2088FF?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/docker/README.md"><img alt="Docker" src="https://img.shields.io/badge/docker-2496ED?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/kubernetes/README.md"><img alt="Kubernetes" src="https://img.shields.io/badge/kubernetes-326CE5?style=for-the-badge&logoColor=white"></a>
  <a href="./kits/terraform/README.md"><img alt="Terraform" src="https://img.shields.io/badge/terraform-7B42BC?style=for-the-badge&logoColor=white"></a>
  <a href="./guard/README.md"><img alt="agent-guard" src="https://img.shields.io/badge/agent--guard-DC2626?style=for-the-badge&logoColor=white"></a>
  <a href="./templates/README.md"><img alt="templates" src="https://img.shields.io/badge/templates-059669?style=for-the-badge&logoColor=white"></a>
  <a href="./skills/README.md"><img alt="skills" src="https://img.shields.io/badge/skills-D97706?style=for-the-badge&logoColor=white"></a>
  <a href="./agents/README.md"><img alt="agents" src="https://img.shields.io/badge/reviewers-7C3AED?style=for-the-badge&logoColor=white"></a>
</p>

</div>

## Philosophy ✨

`coding-kit` enforces every invariant on the **strongest layer that holds it**:

1. **Types & architecture** — strict TypeScript 7 (`tsrs`), Go 1.27 packages, deep modules, single config/error boundaries
2. **Linters & custom AST rules** — 822 upstream Oxlint rules explicitly decided across 13 plugins (67 Vue/Next.js deferred) and completeness-tested, plus 82 custom Oxlint rules and 20 custom Go analyzers
3. **Automated tests & formal checks** — unit, fixture, consumer E2E, property-based (`fast-check`), and TLA+ models (`tla-ts`)
4. **Prose last** — lean `AGENTS.md`, focused size-checked skills, and read-only fresh-context reviewers only for judgment calls tools cannot check

Every ecosystem uses its **native tools directly** — no monolithic wrapper CLI, no hidden codegen, and no lock-in.

## What's Inside 📦

### TypeScript, HTML & CSS — `coding-kit` npm package 🟦

<a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/v/coding-kit?color=0078D4" alt="npm version"></a>
<a href="https://www.npmjs.com/package/coding-kit" rel="nofollow"><img src="https://img.shields.io/npm/dt/coding-kit.svg?color=03C03C" alt="npm downloads"></a>

One modular ESM package with **3 clean exports** (`"coding-kit"`, `"coding-kit/plugin"`, `"coding-kit/tsconfig/*"`) and peer version ranges.

- **100% explicit rule coverage** — dynamically tested against 822 decided Oxlint rules (889 total with deferred framework plugins), 158 `@effect/tsgo` diagnostics (wired via `coding-kit/tsconfig/effect.json` + `effect-tsgo tsrs`), 154 Stylelint rules, 101 `html-validate` rules, and 13 `eslint-plugin-regexp` rules
- **82 custom Oxlint AST rules** — zero runtime dependencies, self-contained and vendorable if you prefer owning rules locally
- **Reason-enforced overrides** — `defineCodingKitConfig()` enforces `override({ files, rules, reason })` and serializes exceptions to `settings["coding-kit"].exceptions` for `checkEffectiveConfig` (`oxlint --print-config`)
- **One stack, named keys** — `runtime`, `style` (`"effect"` or `"plain"`), `frontend`, `framework`, `server`, `schema` and `kind`; the kit bans every second way, per package in a monorepo, plus typed `paths`
- **All companion configs included** — `oxfmtConfig`, `stylelintConfig` (Baseline, Tailwind 4, logical RTL, motion), `htmlValidateConfig`, `knipConfig`, and composable `tsconfig` bases (including `effect.json`)

```bash
pnpm add -D coding-kit oxlint oxfmt tsrs eslint-plugin-regexp
```

[View package docs](./packages/coding-kit/README.md) · [View recommended TS stack](./packages/coding-kit/STACK.md)

---

### Language & Infrastructure Kits 🛠️

Visible, copy-and-adapt rule matrices, fixture proofs, configs, and scripts backed by 15 dated research [atlases](./atlases/README.md).

| Kit | Stack | What it ships |
| --- | --- | --- |
| [**Go**](./kits/go/README.md) | Go 1.27, `golangci-lint` 2.16, [`kit-vet`](./kits/go/analyzers/README.md) | `service`, `library`, and `cli` profiles, 20 standalone `go/analysis` passes (`kits/go/analyzers`), parallel `Makefile`, route & architecture test templates |
| [**SQL**](./kits/sql/README.md) | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Every `squawk` rule decided, POSIX migration immutability checker, DB invariant SQL templates (`utc`, `roles`, `query-plans`) |
| [**GitHub Actions**](./kits/github-actions/README.md) | `actionlint`, `zizmor` | Every audit decided, copyable `zizmor.yml`, cross-workflow SHA/version pin-parity checker |
| [**Docker**](./kits/docker/README.md) *(experimental)* | `hadolint`, ShellCheck, BuildKit, Compose | Decided rules, distroless Go & Node Dockerfile templates + `.dockerignore` |
| [**Kubernetes**](./kits/kubernetes/README.md) *(experimental)* | Kubernetes 1.37, Helm 4, `kubeconform`, `kube-linter` | Pod Security restricted checks, Helm values & graceful drain test templates |
| [**Terraform**](./kits/terraform/README.md) *(experimental)* | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, `.tflint.hcl`, lock/pin/state-locking guards |

---

### Agent Seatbelt, Templates, Skills & Reviewers 🤖

| Path | Purpose |
| --- | --- |
| [**`guard/`**](./guard/README.md) | Standalone `agent-guard` Go module (1 dep: `mvdan.cc/sh/v3`) — AST shell-hook seatbelt for Claude Code, Codex, Antigravity, OpenCode, Pi & OMP |
| [**`templates/`**](./templates/README.md) | Copyable lean `AGENTS.md`, diff-aware `verify.ts`, `.githooks/`, feature-map verification CLI, TLA+ & property-test starters, tested TS runtime helpers, and SHA-pinned OIDC CI workflows |
| [**`skills/`**](./skills/README.md) | 16 `agentskills.io`-compliant skills (auto-discovered via `.agents/skills` across Claude Code, Codex, Antigravity, OpenCode, Pi & OMP — see [`skills/README.md`](./skills/README.md)), validated by [`scripts/check-skills.ts`](./scripts/check-skills.ts) |
| [**`agents/`**](./agents/README.md) | 5 read-only fresh-context reviewer agents (`security-auditor`, `data-integrity-reviewer`, `invariant-reviewer`, `plan-reviewer`, `code-reviewer`) |
| [**`tools/`**](./tools/README.md) | Pinned, SHA-256 verified CLI installers for macOS (`macos.sh` / `Brewfile`) and Ubuntu (`ubuntu.sh` / `tools.tsv`) |
| [**`atlases/`**](./atlases/README.md) | 15 dated, facts-only research catalogs (zero decisions) that every kit cites |

## Quick Start 🚀

### TypeScript / HTML / CSS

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

Run Effect type-aware diagnostics with `pnpm exec effect-tsgo tsrs --noEmit` (or plain `pnpm exec tsrs --noEmit` without Effect).

### Go

```bash
cp kits/go/profiles/service.golangci.yml .golangci.yml
go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/kit-vet@latest
```

### Agent Guard & CLI Tools

```bash
go install github.com/WolfieLeader/coding-kit/guard/cmd/agent-guard@latest
sh tools/macos.sh   # or: sh tools/ubuntu.sh
```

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
