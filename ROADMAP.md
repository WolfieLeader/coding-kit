# Roadmap

`coding-kit` gives coding agents paved paths to build software to a high standard and gives people deterministic proof that the result holds.

## Design principles

- **Native-first, zero monolithic runner.** Each ecosystem uses its own tools and fast, diff-aware verification (`.github/scripts/verify.ts` + Turborepo for TypeScript; parallel `Makefile` for Go). The only compiled Go binary is the [Go analyzers](kits/go/analyzers/README.md) (`go tool coding-kit`, `go/analysis` passes).
- **Hybrid distribution.** Heavy, composable rule matrices (TypeScript, HTML, CSS) ship as one npm package (`coding-kit`) using peer version ranges — never rigid exact-patch lock-in — with `extends` support for monorepos and project-local plugins. Templates, scripts, hooks, infra configs, and skills are visible, copy-and-adapt files owned by each repository.
- **Atlas first.** An [atlas](atlases/README.md) records verifiable facts with sources. Kits cite the atlas and decide every upstream rule explicitly with a reason; completeness tests fail when a tool adds or drops a rule.
- **Newest stable release.** Target the newest stable release of each language, runtime, and framework (`tsrs` 7.1.0 stable; only `drizzle-orm` 1.0.0-rc.6 remains an approved RC). Both root and consumer `pnpm-workspace.yaml` enforce `minimumReleaseAge: 1440` (1 day) + `minimumReleaseAgeStrict: true` with explicit dated `minimumReleaseAgeExclude` entries when needed.
- **One pick per job.** Every kit chooses one tool or library per job, bans alternatives with actionable messages, and lets projects record narrowed exceptions with a written reason.
- **Inverted pyramid of constraints.** Enforce in types and architecture first, then linters and custom rules, then tests and formal/runtime checks, and prose last.

## Locked v1 scope

Everything in v1 is built to completion, tested by fixtures, and used directly in real projects before adding more frameworks or languages.

| Area | v1 Targets | Layers / Contents | Atlas |
| --- | --- | --- | --- |
| **TypeScript (`coding-kit` npm package)** | Node 26, TypeScript 7 (`tsrs`), Oxlint, Oxfmt, Vitest 5, Knip, React 19 (+ React Compiler), TanStack Start / Router / Query, Effect 4, Zod 4, Hono, Drizzle ORM | Runtime: `node`, `workers`, `browser`. UI: `react`. Framework: `tanstack-start`. Style: `effect` (single style). Role: `service`, `web-app`, `library` (`tsdown` + `publint` + `attw`), `cli`. 100 custom Oxlint rules (`coding-kit/plugin`) + `eslint-plugin-regexp`. | [typescript](atlases/typescript/README.md), [picks](atlases/picks/README.md) |
| **HTML & CSS (`coding-kit` npm package)** | Stylelint 18, `stylelint-plugin-use-baseline`, `html-validate`, Oxfmt, Tailwind CSS 4 | `base` (Baseline target), `tailwind`, `logical` (RTL/flow-relative), motion/UI static checks. | [html-css](atlases/html-css/README.md), [ui-ux](atlases/ui-ux/README.md) |
| **Go** | Go 1.27, `golangci-lint` 2.16, Go analyzers | Roles: `service`, `library`, `cli`. 38 `go/analysis` passes, parallel `Makefile`, architecture & route test templates. | [go-lint](atlases/go-lint/README.md) |
| **SQL** | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Decided `squawk` rules, migration immutability & runner checks, DB invariant SQL templates (`utc`, `roles`, `query-plans`). | [sql](atlases/sql/README.md) |
| **GitHub Actions** | `actionlint`, `zizmor` | Decided audits, `zizmor.yml`, reusable CI templates, `check-workflows.ts` for pin parity, job timeouts and the update bot. | [github-actions](atlases/github-actions/README.md) |
| **Docker** | `hadolint` (+ ShellCheck), BuildKit, Compose Spec | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates. | [docker](atlases/docker/README.md) |
| **Kubernetes** | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter`, Pod Security Admission | Decided checks, Pod Security restricted, Helm values & drain test templates. | [kubernetes](atlases/kubernetes/README.md) |
| **Terraform** | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking and secrets. | [terraform](atlases/terraform/README.md) |
| **Blood** *(experimental)* | Blood 0.0.19 | A Blood package: 33 checks for what the compiler and linter accept, in SQL, attacks and secrets, and a comparison for rewrites. Every `blood lint` rule decided, pinned installer. Blood is a pre-alpha, so the kit stays thin and moves with each release. | [blood](atlases/craft-orgs/blood.md), [ports](atlases/craft-orgs/blood-ports.md) |
| **Agent settings & Tools** | [`kits/repo/claude/settings.json`](kits/repo/claude/settings.json), `kits/repo/tools/tools.tsv` | Claude Code permission rules (secret reads denied, destructive git and deploy commands ask first, attribution off); checksum-verified macOS & Ubuntu CLI installers (`rg`, `fd`, `jq`, `yq`, `ast-grep`, `gh`, `betterleaks`, `osv-scanner`, `typos`, `lychee`, `rumdl`, `scc`, `shellcheck`, `shfmt`). | [cli-tools](atlases/cli-tools/README.md) |
| **SDLC Templates, Skills & Reviewers** | `agentskills.io` spec, `SkillSpector` | Copyable lean `AGENTS.md`, diff-aware `.github/scripts/verify.ts`, `.githooks/`, feature-map verification CLI starter, TLA+ & property-test starters, tested TS runtime helpers, curated skills, fresh-context reviewer agents. | [agent-sdlc](atlases/agent-sdlc/README.md), [skills](atlases/skills/README.md) |

## TypeScript & HTML/CSS toolchain picks

| Job | Pick | Refused |
| --- | --- | --- |
| Lint | `oxlint` (type-aware via `tsrs-lint`) + `coding-kit/plugin` + `eslint-plugin-regexp` | ESLint, typescript-eslint, Biome, XO, TSLint, `oxlint-tsgolint` |
| Format | `oxfmt` (`rumdl` owns Markdown) | Prettier, Biome, dprint |
| Type check | `tsrs` (TypeScript 7 in Rust); `@effect/tsgo` in Effect projects | Legacy TypeScript 6 and older |
| Dead code | `knip` | Unused-export lint heuristics |
| Packages | `pnpm` (release age, trust policy, strict dep builds) | npm, Yarn, Bun lockfiles |
| Monorepo tasks | `pnpm` workspaces + Turborepo | Nx, Lerna, Rush |
| Library builds | `tsdown` + `publint` + `@arethetypeswrong/cli` | Unchecked dual builds |
| Schema | One per package (`schema`): `zod` 4.6.6+ (`zod/mini` in browser bundles), Effect `Schema`, Valibot, ArkType or TypeBox 1.x | Yup, Joi, superstruct, io-ts, runtypes, Ajv, class-validator |
| SQL & migrations | `drizzle-orm` 1.0 (`drizzle-orm/postgres` with TLS + bounded pool) + `squawk`; `goose` for Go / non-transactional SQL | Prisma, TypeORM, Sequelize, Knex, Kysely |
| HTTP server | One per package (`server`): Hono or Effect `HttpApi` | Express, Fastify, Koa, NestJS |
| HTTP client | Built-in `fetch` with `AbortSignal.timeout` (or Effect `HttpClient`) | Axios, got, node-fetch, ky, undici |
| Testing | Vitest 5 (+ Playwright for E2E) | Jest, Mocha, Ava, Tap |
| React data / forms / routing | TanStack Query, React 19 form actions, TanStack Router/Start, DOMPurify, Vite 8 | SWR, Redux, Zustand, react-hook-form, Formik, React Router, Webpack |

## Plan

Until 1.0 the kits get better, not wider: a new rule, framework or atlas enters only when it replaces something. Two exceptions came on 2026-12-23: the Blood kit, the day after the compiler came out, and the [application security atlas](atlases/application-security/README.md), which measures the existing rules against 71 attacks.

| Release | What it adds | Done when | State |
| --- | --- | --- | --- |
| 0.3.1 | Fewer false reports. [`corpus/`](corpus/README.md): the TypeScript and Go rules run on 15 pinned public repositories, and each report has a label. [`invariants/`](invariants/README.md): one spec per rule that two kits share. [Module boundaries](kits/typescript/coding-kit/README.md#module-boundaries) by the file an import reaches. A verifier that shows what a branch takes away, and says when it couldn't check. Quieter rules | Every rule that is noisy in the corpus is optional, or a [written reason](corpus/noisy.tsv) says why it stays on | done |
| 0.4 | A measured answer to "does the kit help?": the same tasks with nothing, with the instructions only, with the checks only, and with both. Hidden tests decide | The result is published, whatever it says | next |
| 1.0 | A production repository runs the kit, and a check that tells when a copied config has drifted | An upgrade there needs no hand edits, and no rule is off without a reason | later |

### How 0.4 measures

- **Enough tasks:** to see a difference of 10 points takes about 120 to 200 tasks. Fewer would measure luck.
- **Tasks in chains,** where a later one builds on the earlier code: a paved path pays off on the second change, not on the first.
- **Hidden tests decide,** and not the kit's own checks. A person reads a sample of their verdicts first.
- **The same limits** of time, money and tools in each arm, written down before the first run.
- **The five [reviewers](agents/README.md)** get diffs with a bug, without one, and with something that only looks like one.

### After 1.0

- Language kits for Python and Rust. Each starts with three specs from `invariants/`, and grows from there.
- More values for `framework` (Vue, Nuxt, Svelte, SvelteKit, SolidJS, Expo, NitroUI) and `runtime` (`convex`), then Swift and Kotlin.

## Done

- The facts-only [atlases](atlases/README.md), and the decisions, configs and tests of every kit in the table above.
- One release per artifact, each with its own changelog: the npm package (`vX.Y.Z`), the Go analyzers (`kits/go/analyzers/vX.Y.Z`) and `validate` (`kits/go/validate/vX.Y.Z`).
- Pinned, checksum-verified installers for every tool ([`kits/repo/tools/`](kits/repo/tools/README.md)).
- Bun 1.5 as a runtime (`bun`, `bun-compile`), with rules for `bun compile` and prebuilt Zod parsers ([atlas](atlases/bun/README.md)).
