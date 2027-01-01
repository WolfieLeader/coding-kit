# Roadmap

`coding-kit` gives coding agents paved paths to build software to a high standard and gives people deterministic proof that the result holds.

## Design principles

- **Native-first, zero monolithic runner.** Each ecosystem uses its own tools and fast, diff-aware verification (`.github/scripts/verify.ts` + Turborepo for TypeScript; parallel `Makefile` for Go). The only compiled Go binary is the [Go analyzers](kits/go/analyzers/README.md) (`go tool coding-kit`, `go/analysis` passes). TypeScript stays on the native tools and doesn't depend on Vite+; for a project that uses it, `coding-kit/vite-plus` gives the same Oxlint and Oxfmt configs as the `lint` and `fmt` of its `vite.config.ts`.
- **Hybrid distribution.** Heavy, composable rule matrices (TypeScript, HTML, CSS) ship as one npm package (`coding-kit`) using peer version ranges — never rigid exact-patch lock-in — with `extends` support for monorepos and project-local plugins. Templates, scripts, hooks, infra configs, and skills are visible, copy-and-adapt files owned by each repository.
- **Atlas first.** An [atlas](atlases/README.md) records verifiable facts with sources. Kits cite the atlas and decide every upstream rule explicitly with a reason; completeness tests fail when a tool adds or drops a rule.
- **Newest stable release.** Target the newest stable release of each language, runtime, and framework (`tsrs` 7.1.0 stable; only `drizzle-orm` 1.0.0-rc.6 remains an approved RC). Both root and consumer `pnpm-workspace.yaml` enforce `minimumReleaseAge: 1440` (1 day) + `minimumReleaseAgeStrict: true` with explicit dated `minimumReleaseAgeExclude` entries when needed.
- **One pick per job.** Every kit chooses one tool or library per job, bans alternatives with actionable messages, and lets projects record narrowed exceptions with a written reason.
- **Inverted pyramid of constraints.** Enforce in types and architecture first, then linters and custom rules, then tests and formal/runtime checks, and prose last.

## Locked v1 scope

Everything in v1 is built to completion, tested by fixtures, and used directly in real projects before adding more frameworks or languages.

| Area | v1 Targets | Layers / Contents | Atlas |
| --- | --- | --- | --- |
| **TypeScript (`coding-kit` npm package)** | Node 26, Bun 1.5, Cloudflare Workers, TypeScript 7 (`tsrs`), Oxlint, Oxfmt, Vitest 5, Knip, React 19 (+ React Compiler), TanStack Start / Router / Query, Next.js 16, Astro 7, Expo 58 / React Native 0.88, Vue 3 + Nuxt 4, Svelte 5 + SvelteKit 3, Effect 4, Zod 4, Hono, Drizzle ORM | `runtime`: `node`, `bun`, `bun-compile`, `cloudflare-workers`, `browser`, `react-native`, `universal`. `style`: `effect` (recommended), `plain`. `frontend`: `react`, `effect-ui`, `vue`, `svelte`. `framework`: `tanstack-start`, `nextjs`, `astro`, `nuxt`, `sveltekit`, `expo`. `nativeModules`: `expo`, `nitro`, `turbo`. `server`: `hono`, `effect-server`. `schema`: `zod`, `effect-schema`, `valibot`, `arktype`, `typebox`, `none`. `kind`: `service`, `library` (`tsdown` + `publint` + `attw`), `cli`. 103 custom Oxlint rules (`coding-kit/plugin`) + `eslint-plugin-regexp`. | [typescript](atlases/typescript/README.md), [picks](atlases/picks/README.md) |
| **HTML & CSS (`coding-kit` npm package)** | Stylelint 18, `stylelint-plugin-use-baseline`, `html-validate`, Oxfmt, Tailwind CSS 4 | `base` (Baseline target), `tailwind`, `logical` (RTL/flow-relative), motion/UI static checks. | [html-css](atlases/html-css/README.md), [ui-ux](atlases/ui-ux/README.md) |
| **Go** | Go 1.27, `golangci-lint` 2.16, Go analyzers | Roles: `service`, `library`, `cli`. 44 `go/analysis` passes, parallel `Makefile`, architecture & route test templates. | [go-lint](atlases/go-lint/README.md) |
| **Python** *(experimental)* | Python 3.15, uv 0.14, Ruff 0.17, ty 1.5, Opengrep 2.2 | Roles: `service`, `library`, `cli`. Every Ruff and ty rule decided, 8 Opengrep rules, Python analyzers (`coding-kit` on PyPI, 31 rules), parallel `Makefile`, module-boundary test, FastAPI starter, distroless Dockerfile. | [python](atlases/python/README.md) |
| **SQL** | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Decided `squawk` rules, migration immutability & runner checks, DB invariant SQL templates (`utc`, `roles`, `indexes`, `query-plans`). | [sql](atlases/sql/README.md) |
| **GitHub Actions** | `actionlint`, `zizmor` | Decided audits, `zizmor.yml`, reusable CI templates, `check-workflows.ts` for pin parity, job timeouts, the update bot, secrets of a whole job, agents that read public text, and downloads. | [github-actions](atlases/github-actions/README.md) |
| **Docker** | `hadolint` (+ ShellCheck), BuildKit, Compose Spec | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates. | [docker](atlases/docker/README.md) |
| **Kubernetes** | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter`, Pod Security Admission | Decided checks, Pod Security restricted, Helm values & drain test templates, also for values files outside a chart. | [kubernetes](atlases/kubernetes/README.md) |
| **Terraform** | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking, secrets, open database ports and public buckets. | [terraform](atlases/terraform/README.md) |
| **Blood** *(experimental)* | Blood 0.0.30 | A Blood package: 36 checks for what the compiler and linter accept, in SQL, attacks, pattern bindings and secrets, and a comparison for rewrites. Every `blood lint` rule decided, pinned installer. Blood is a pre-alpha, so the kit stays thin and moves with each release. | [blood](atlases/craft-orgs/blood.md), [ports](atlases/craft-orgs/blood-ports.md) |
| **Rust** | Rust 1.101.0 (Edition 2024), Clippy 0.1.101, `cargo-deny` 0.22.3, `cargo-nextest` 0.9.155, `cargo-llvm-cov` 0.9.4, `cargo-machete` 0.10.1, Opengrep 2.2.0 | Roles: `service`, `library`, `cli`. All 258 `rustc` and 841 Clippy lints decided, `deny.toml` & `clippy.toml` picks, 6 Opengrep security/reliability checks, Rust analyzers (`coding-kit` on crates.io, 34 rules), Axum service starter, distroless Dockerfile. | [rust](atlases/rust/README.md) |
| **Swift** *(experimental)* | Swift 6.4, SwiftLint 0.65.1, `swift format`, Opengrep 2.2.0 | Roles: `service`, `mobile`, `native-module`, `library`, `cli`. All 256 SwiftLint rules decided, 6 Opengrep checks, Swift analyzers (`coding-kit-swift` in a GitHub Release, 35 rules), `check-apple-config.ts`. | [swift](atlases/swift/README.md) |
| **Kotlin** *(experimental)* | Kotlin 2.5, JDK 25, Gradle 9.9.4, detekt 2.0.0-alpha.8, ktlint 2.0.0, Android Lint, Opengrep 2.2.0 | Roles: `service`, `mobile`, `native-module`, `library`, `cli`. All 238 detekt rules decided, 6 Opengrep checks, Kotlin analyzers (`coding-kit-kotlin` in a GitHub Release, 34 rules). | [kotlin](atlases/kotlin/README.md) |
| **C# and .NET** *(experimental)* | .NET 11, C# 15, NetAnalyzers 11.0.101, Meziantou 3.0.367 | Roles: `service`, `library`, `cli`. All 324 `CA*` and 245 `MA*` rules decided, Roslyn analyzers (`coding-kit` on NuGet, 35 rules), a service starter. | [csharp](atlases/csharp/README.md) |
| **Agent settings & Tools** | [`kits/repo/claude/settings.json`](kits/repo/claude/settings.json), `kits/repo/tools/tools.tsv` | Claude Code permission rules (secret reads, release tags, publishing, manual workflow runs, force pushes and git commands that throw work away denied; merges and deploys ask first; attribution off); checksum-verified macOS & Ubuntu CLI installers (`rg`, `fd`, `jq`, `yq`, `ast-grep`, `gh`, `betterleaks`, `osv-scanner`, `typos`, `lychee`, `rumdl`, `scc`, `shellcheck`, `shfmt`). | [cli-tools](atlases/cli-tools/README.md) |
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

Until 1.0 the kits get better, not wider: a new rule, framework or atlas enters only when it replaces something. The exceptions all came in December 2026:

- the Blood kit, the day after the compiler came out;
- the [application security atlas](atlases/application-security/README.md), which measures the existing rules against 71 attacks;
- the [Python](kits/python/README.md) and [Rust](kits/rust/README.md) kits, which moved into v1 from the list after 1.0;
- the [Swift](kits/swift/README.md), [Kotlin](kits/kotlin/README.md) and [C#](kits/csharp/README.md) kits, which came from that list too. They are experimental, and `0.6.0` is their first release. The TypeScript kit now covers React Native, Expo, Vue and Svelte as well.

No other language starts before 1.0. What is left for these three is under [open work](#swift-kotlin-and-c).

| Release | What it adds | Done when | State |
| --- | --- | --- | --- |
| 0.3.1 | Fewer false reports. [`corpus/`](corpus/README.md): the TypeScript and Go rules run on 15 pinned public repositories, and each report has a label. [`invariants/`](invariants/README.md): one spec per rule that two kits share. [Module boundaries](kits/typescript/coding-kit/README.md#module-boundaries) by the file an import reaches. A verifier that shows what a branch takes away, and says when it couldn't check. Quieter rules | Every rule that is noisy in the corpus is optional, or a [written reason](corpus/noisy.tsv) says why it stays on | done |
| 0.4.0 | Attacks. The kits name 58 of 68 attack samples in TypeScript, 48 of 57 in Go and 35 of 44 in Blood, up from 34, 32 and 15. The [Blood kit](kits/blood/README.md). A tested page and a severity for every check. Tests to copy for what only the running app knows. One version for the npm package, the Go analyzers, `validate` and Blood | Nine of the 71 attacks are left that no kit names, and each depends on what the app allows | done |
| 0.5.0 | Python and Rust. Analyzers with 30 rules each, on PyPI and crates.io. 38 [invariants](invariants/README.md) that up to five languages agree on, and a [corpus](corpus/README.md) of 29 repositories in four. Four more TypeScript rules and three more Go analyzers. One version for all six packages | Each package is released from `main` with its own notes | done |
| 0.6.0 | Swift, Kotlin and C#. Analyzers with 35, 34 and 35 rules: programs and a JAR in GitHub Releases, and a NuGet package. Four more Rust rules, two more Go analyzers and three more Blood checks. One version for all nine packages | Each package is released from `main` with its own notes | ready to release |
| 0.6.x | A measured answer to "does the kit help?": the same tasks with nothing, with the instructions only, with the checks only, and with both. Hidden tests decide | The result is published, whatever it says | next |
| 1.0 | A production repository runs the kit. [`check-drift.ts`](kits/repo/README.md#know-what-you-changed-in-a-copy), which tells when a copied config has drifted, is there | An upgrade there needs no hand edits, and no rule is off without a reason | later |

### How 0.6 measures

- **Enough tasks:** to see a difference of 10 points takes about 120 to 200 tasks. Fewer would measure luck.
- **Tasks in chains,** where a later one builds on the earlier code: a paved path pays off on the second change, not on the first.
- **Hidden tests decide,** and not the kit's own checks. A person reads a sample of their verdicts first.
- **The same limits** of time, money and tools in each arm, written down before the first run.
- **The five [reviewers](agents/README.md)** get diffs with a bug, without one, and with something that only looks like one.

### After 1.0

- More values for `framework` (SolidJS, NitroUI) and `runtime` (`convex`).

## Open work

What the kits are known to miss, worst first in each group. An item starts with a failing case, and leaves this list in the change that closes it.

### Attacks

The nine attacks that no kit names depend on what the app allows. Seven have a test to copy. A GraphQL query that is too deep, and instructions hidden in text for a model, have none. The [bench](atlases/application-security/bench.md) has the result of every sample.

- [ ] **A test to copy** for a GraphQL query that is too deep
- [ ] **A function that takes a session and never uses it** while it reads by ID. Try it on the corpus first.

### Swift, Kotlin and C\#

- [ ] **The [invariants](invariants/README.md):** their analyzers hold the same rules under the same names, and their own tests prove it. The shared cases don't run on them yet. Only the lists of header names are compared
- [ ] **The [corpus](corpus/README.md):** public repositories in the three languages, with labeled reports. Until then nobody knows how often a report is right

### Mistakes that shouldn't compile

A checker that follows values has to guess. A type doesn't, and one yes-or-no question beside it holds what goes around the type. SQL has both: `query.SQL` and `-sqltext.strict` in Go, `trustedTypes` and `requireStaticDriverText` in TypeScript. In Go so do files (`os.Root` and `osroot`), and a secret has a type that prints as `[redacted]`.

- [ ] **HTML:** a type that only the sanitizer makes.
- [ ] **Redirects:** a type that only a check of the path makes.
- [ ] **Outbound calls:** one client that knows its hosts.

### Slow habits

On 2026-12-24, one of 14 samples was reported: text joined with `+` in a loop, in Go. Three rules came later: `no-query-in-loop` in TypeScript, `queryloop` and `regexloop` in Go.

- [ ] **A list with no end:** `db.select().from(accounts)` in a handler, with no `LIMIT` and no condition on a unique column.
- [ ] **A pattern compiled for each line, in TypeScript:** `new RegExp(…)` in a loop. Go has `regexloop`
- [ ] **Corpus first,** because with ten items all three are fine: everything at once (`Promise.all(urls.map(fetch))`, a goroutine per item), waits that don't need each other, and a search inside a search.

### Shapes that existing rules miss

**TypeScript**

- [ ] `no-plain-secret-compare`: a secret in a name such as `pin`
- [ ] Rules on inline handlers miss a handler with a name, and `Effect.fn` generators

### Agent settings and supply chain

- [ ] **What gets installed, outside of workflows:** `curl … | bash` and `curl -k` in a script or a Dockerfile. In a workflow `unchecked-download` reports them
- [ ] **Publishing:** tests that run in the job that packs

### Proof

- [x] **The attack samples in this repository,** so that a rule which stops reporting its sample fails the build ([`invariants/attacks/`](invariants/attacks/README.md))
- [x] **A table in each kit's README,** generated from them: each OWASP category, the rule or template that holds it, and "nothing yet" where that is true ([`invariants/attacks/COVERAGE.md`](invariants/attacks/COVERAGE.md))

## Done

- The facts-only [atlases](atlases/README.md), and the decisions, configs and tests of every kit in the table above.
- One release per artifact, each with its own changelog: the npm package (`vX.Y.Z`), the Go analyzers (`kits/go/analyzers/vX.Y.Z`), `validate` (`kits/go/validate/vX.Y.Z`), the Blood kit (`kits/blood/vX.Y.Z`), the Python analyzers (`kits/python/analyzers/vX.Y.Z`), the Rust analyzers (`kits/rust/analyzers/vX.Y.Z`), and the Swift, Kotlin and C# analyzers (`kits/swift/analyzers/vX.Y.Z`, `kits/kotlin/analyzers/vX.Y.Z` and `kits/csharp/analyzers/vX.Y.Z`).
- Pinned, checksum-verified installers for every tool ([`kits/repo/tools/`](kits/repo/tools/README.md)).
- Bun 1.5 as a runtime (`bun`, `bun-compile`), with rules for `bun compile` and prebuilt Zod parsers ([atlas](atlases/bun/README.md)).
