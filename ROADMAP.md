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
| **TypeScript (`coding-kit` npm package)** | Node 26, TypeScript 7 (`tsrs`), Oxlint, Oxfmt, Vitest 5, Knip, React 19 (+ React Compiler), TanStack Start / Router / Query, Effect 4, Zod 4, Hono, Drizzle ORM | Runtime: `node`, `workers`, `browser`. UI: `react`. Framework: `tanstack-start`. Style: `effect` (single style). Role: `service`, `web-app`, `library` (`tsdown` + `publint` + `attw`), `cli`. Custom Oxlint plugin (`coding-kit/plugin`) + `eslint-plugin-regexp`. | [typescript](atlases/typescript/README.md), [picks](atlases/picks/README.md) |
| **HTML & CSS (`coding-kit` npm package)** | Stylelint 18, `stylelint-plugin-use-baseline`, `html-validate`, Oxfmt, Tailwind CSS 4 | `base` (Baseline target), `tailwind`, `logical` (RTL/flow-relative), motion/UI static checks. | [html-css](atlases/html-css/README.md), [ui-ux](atlases/ui-ux/README.md) |
| **Go** | Go 1.27, `golangci-lint` 2.16, Go analyzers | Roles: `service`, `library`, `cli`. 26 `go/analysis` passes, parallel `Makefile`, architecture & route test templates. | [go-lint](atlases/go-lint/README.md) |
| **SQL** | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Decided `squawk` rules, migration immutability & runner checks, DB invariant SQL templates (`utc`, `roles`, `query-plans`). | [sql](atlases/sql/README.md) |
| **GitHub Actions** | `actionlint`, `zizmor` | Decided audits, `zizmor.yml`, reusable CI templates, `check-workflows.ts` for pin parity, job timeouts and the update bot. | [github-actions](atlases/github-actions/README.md) |
| **Docker** | `hadolint` (+ ShellCheck), BuildKit, Compose Spec | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates. | [docker](atlases/docker/README.md) |
| **Kubernetes** | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter`, Pod Security Admission | Decided checks, Pod Security restricted, Helm values & drain test templates. | [kubernetes](atlases/kubernetes/README.md) |
| **Terraform** | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking and secrets. | [terraform](atlases/terraform/README.md) |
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

## Status

| Milestone | State |
| --- | --- |
| All 17 facts-only atlases (`atlases/`) | done |
| Go kit (`golangci-lint` profiles, Go analyzers with 26 `go/analysis` passes, fixtures) | done |
| Per-artifact releases: npm `coding-kit` (`vX.Y.Z`) and the Go analyzers (`kits/go/analyzers/vX.Y.Z`) and `validate` (`kits/go/validate/vX.Y.Z`), each with its own changelog | done |
| Checksum-verified `kits/repo/tools/` | done |
| [`corpus/`](corpus/README.md): the TypeScript and Go rules run on 15 pinned public repositories in CI, with labeled reports and a score for each rule | in progress |
| Retire the `agent-guard` hook for tested Claude Code permission rules (`kits/repo/claude/settings.json`) | done |
| SQL, Docker, Kubernetes, Terraform, GitHub Actions rule decisions & fixtures | done |
| Foundation & repo-owned `.github/scripts/verify.ts` + `.githooks/` | done |
| [`kits/typescript/coding-kit`](kits/typescript/coding-kit/README.md) npm package (composable TS + HTML/CSS configs + 89 custom Oxlint rules) | done |
| Bun 1.5 runtime: `bun` and `bun-compile` runtimes and `tsconfig/bun.json`; `bun compile` rules and prebuilt zod parsers ([atlas](atlases/bun/README.md)) | in progress |
| Retire `kits/cmd/kit`, isolate the Go analyzers module, decouple infra kits | done |
| Copyable SDLC templates in each kit ([`kits/repo/`](kits/repo/README.md), [`kits/typescript/templates/`](kits/typescript/templates/README.md)), the [`coding-kit` skill](skills/coding-kit/SKILL.md) with [recommended external skills](SKILLS.md), fresh-context [`agents/`](agents/README.md) + consumer proof | done |

## Later (explicitly deferred out of v1)

Not started until v1 is complete and proven in daily production use:

- Additional `framework` values: `astro` next, then Vue, Nuxt, Svelte, SvelteKit, SolidJS, Expo (React Native), NitroUI.
- Additional `runtime` values: `convex`.
- Additional language kits: Rust, Python, Swift, Kotlin.
- Additional atlases: serverless/workers deep dive, cloud SDKs.
