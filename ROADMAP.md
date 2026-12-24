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
| **TypeScript (`coding-kit` npm package)** | Node 26, Bun 1.5, Cloudflare Workers, TypeScript 7 (`tsrs`), Oxlint, Oxfmt, Vitest 5, Knip, React 19 (+ React Compiler), TanStack Start / Router / Query, Next.js 16, Astro 7, Effect 4, Zod 4, Hono, Drizzle ORM | `runtime`: `node`, `bun`, `bun-compile`, `cloudflare-workers`, `browser`, `universal`. `style`: `effect` (recommended), `plain`. `frontend`: `react`, `effect-ui`. `framework`: `tanstack-start`, `nextjs`, `astro`. `server`: `hono`, `effect-server`. `schema`: `zod`, `effect-schema`, `valibot`, `arktype`, `typebox`, `none`. `kind`: `service`, `library` (`tsdown` + `publint` + `attw`), `cli`. 100 custom Oxlint rules (`coding-kit/plugin`) + `eslint-plugin-regexp`. | [typescript](atlases/typescript/README.md), [picks](atlases/picks/README.md) |
| **HTML & CSS (`coding-kit` npm package)** | Stylelint 18, `stylelint-plugin-use-baseline`, `html-validate`, Oxfmt, Tailwind CSS 4 | `base` (Baseline target), `tailwind`, `logical` (RTL/flow-relative), motion/UI static checks. | [html-css](atlases/html-css/README.md), [ui-ux](atlases/ui-ux/README.md) |
| **Go** | Go 1.27, `golangci-lint` 2.16, Go analyzers | Roles: `service`, `library`, `cli`. 38 `go/analysis` passes, parallel `Makefile`, architecture & route test templates. | [go-lint](atlases/go-lint/README.md) |
| **SQL** | PostgreSQL 18 / 19, `squawk`, `sqlc`, `goose`, Drizzle | Decided `squawk` rules, migration immutability & runner checks, DB invariant SQL templates (`utc`, `roles`, `query-plans`). | [sql](atlases/sql/README.md) |
| **GitHub Actions** | `actionlint`, `zizmor` | Decided audits, `zizmor.yml`, reusable CI templates, `check-workflows.ts` for pin parity, job timeouts and the update bot. | [github-actions](atlases/github-actions/README.md) |
| **Docker** | `hadolint` (+ ShellCheck), BuildKit, Compose Spec | Decided rules, copyable `.hadolint.yaml`, `check-docker.ts` for pins, users, UTC, `.dockerignore` and Compose security, distroless Dockerfile templates. | [docker](atlases/docker/README.md) |
| **Kubernetes** | Kubernetes 1.38, Helm 4, `kubeconform`, `kube-linter`, Pod Security Admission | Decided checks, Pod Security restricted, Helm values & drain test templates. | [kubernetes](atlases/kubernetes/README.md) |
| **Terraform** | OpenTofu 1.13 / Terraform 1.17, TFLint 0.66 (`aws`, `google`, `azurerm`) | Decided rules, copyable `tflint/*.hcl`, `check-terraform.ts` for lock files, pins, state locking and secrets. | [terraform](atlases/terraform/README.md) |
| **Blood** *(experimental)* | Blood 0.0.19 | A Blood package: 33 checks for what the compiler and linter accept, in SQL, attacks and secrets, and a comparison for rewrites. Every `blood lint` rule decided, pinned installer. Blood is a pre-alpha, so the kit stays thin and moves with each release. | [blood](atlases/craft-orgs/blood.md), [ports](atlases/craft-orgs/blood-ports.md) |
| **Agent settings & Tools** | [`kits/repo/claude/settings.json`](kits/repo/claude/settings.json), `kits/repo/tools/tools.tsv` | Claude Code permission rules (secret reads, release tags, publishing, force pushes and git commands that throw work away denied; merges and deploys ask first; attribution off); checksum-verified macOS & Ubuntu CLI installers (`rg`, `fd`, `jq`, `yq`, `ast-grep`, `gh`, `betterleaks`, `osv-scanner`, `typos`, `lychee`, `rumdl`, `scc`, `shellcheck`, `shfmt`). | [cli-tools](atlases/cli-tools/README.md) |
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
| 0.4.0 | Attacks. The kits name 58 of 68 attack samples in TypeScript, 48 of 57 in Go and 35 of 44 in Blood, up from 34, 32 and 15. The [Blood kit](kits/blood/README.md). A tested page and a severity for every check. Tests to copy for what only the running app knows. One version for the npm package, the Go analyzers, `validate` and Blood | Nine of the 71 attacks are left that no kit names, and each depends on what the app allows | done |
| 0.5 | A measured answer to "does the kit help?": the same tasks with nothing, with the instructions only, with the checks only, and with both. Hidden tests decide | The result is published, whatever it says | next |
| 1.0 | A production repository runs the kit, and a check that tells when a copied config has drifted | An upgrade there needs no hand edits, and no rule is off without a reason | later |

### How 0.5 measures

- **Enough tasks:** to see a difference of 10 points takes about 120 to 200 tasks. Fewer would measure luck.
- **Tasks in chains,** where a later one builds on the earlier code: a paved path pays off on the second change, not on the first.
- **Hidden tests decide,** and not the kit's own checks. A person reads a sample of their verdicts first.
- **The same limits** of time, money and tools in each arm, written down before the first run.
- **The five [reviewers](agents/README.md)** get diffs with a bug, without one, and with something that only looks like one.

### After 1.0

- Language kits for Python and Rust. Each starts with three specs from `invariants/`, and grows from there.
- More values for `framework` (Vue, Nuxt, Svelte, SvelteKit, SolidJS, Expo, NitroUI) and `runtime` (`convex`), then Swift and Kotlin.

## Open work

What the kits are known to miss, worst first in each group. An item starts with a failing case, and leaves this list in the change that closes it.

### Attacks

The nine attacks that no kit names depend on what the app allows. Seven have a test to copy. A GraphQL query that is too deep, and instructions hidden in text for a model, have none. The [bench](atlases/application-security/bench.md) has the result of every sample.

- [ ] 🟠 **Gin, a middleware that answers 401 and doesn't stop the request.** `c.JSON(401, …)` and `return` end only that middleware, so the handler still runs: with no session, a `DELETE` answered 401 and deleted the user (Gin 1.12.0). Report a `gin.HandlerFunc` given to `Use`, or to a route before its last handler, that writes a status of 400 or more with no `Abort`. The last handler, and a write after `c.Next()`, are fine.
- [ ] **Tokens anyone issued:** `jwtVerify` (`jose`) with no `issuer`, `audience` or `algorithms`, and `golang-jwt` with no `WithIssuer`, `WithAudience` or `WithValidMethods`. Reading `kid` before choosing a key is fine.
- [ ] **SQL text that a function in another file builds:** a taint rule in `opengrep/`, from a request to a query.
- [ ] **Pages:** a content security policy with `'unsafe-inline'` or `'unsafe-eval'` for scripts, `serveStatic({ root: "." })`, and a secret in Vite's `define`.
- [ ] **Two helpers to copy,** `safeUrl` and `resolveInside`, so that the reports on redirects and paths can name a way out.
- [ ] **Two tests to copy:** `rls.sql` (every table with a tenant column has row-level security, and a second tenant sees nothing), and a GraphQL query that is too deep.
- [ ] **A function that takes a session and never uses it** while it reads by ID. Try it on the corpus first.
- [ ] **Blood:** a test without an assertion.

### Mistakes that shouldn't compile

A checker that follows values has to guess. A type doesn't, and one yes-or-no question beside it holds what goes around the type. SQL in Go has both: `query.SQL` and `-sqltext.strict`.

- [ ] **SQL in TypeScript:** Drizzle's `` sql`...` `` binds its values, so refuse `sql.raw` and a query that is a plain string.
- [ ] **Files:** `os.Root` in Go, which can't leave its folder, and a rule against `os.Open` with a name from outside.
- [ ] **HTML:** a type that only the sanitizer makes.
- [ ] **Redirects:** a type that only a check of the path makes.
- [ ] **Secrets:** a type that prints as `[redacted]`, in Go too.
- [ ] **Outbound calls:** one client that knows its hosts.

### Slow habits

One of 14 samples is reported: text joined with `+` in a loop, in Go.

- [ ] **A query for each row,** in a loop over a parameter or over the rows of another query. A fixed list of three is fine.
- [ ] **A list with no end:** `db.select().from(accounts)` in a handler, with no `LIMIT` and no condition on a unique column.
- [ ] **A pattern compiled for each line:** `new RegExp(…)` or `regexp.MustCompile` in a loop.
- [ ] **Corpus first,** because with ten items all three are fine: everything at once (`Promise.all(urls.map(fetch))`, a goroutine per item), waits that don't need each other, and a search inside a search.

### Shapes that existing rules miss

**TypeScript**

- [ ] `no-tls-verify-off`: `rejectUnauthorized: isDev ? false : true`
- [ ] `no-plain-secret-compare`: `[KEY].includes(x)`, `switch (key)`, and names such as `otp` and `pin`
- [ ] `safe-redirect`: `c.body(null, 302, { Location: next })`
- [ ] `require-secure-cookie-flags`: `{ ...base }`, and `c.header("Set-Cookie", serialize(…))`
- [ ] `coding-kit.ssrf`: `Object.assign(url, { host })`. A check that refuses one host counts as a check
- [ ] `no-dropped-check`: AES-GCM with no `final()`, so a changed message is read as a real one
- [ ] `no-weak-crypto`: `sha256(secret + body)` as a signature, `randomBytes(8)` for a token, and a salt written in the code
- [ ] `hono-security-and-rpc`: `access-control-allow-origin` set by hand to the request's own origin, with credentials
- [ ] Rules on inline handlers miss a handler with a name, and `Effect.fn` generators

**Go**

- [ ] `txscope`: `r.debit(ctx)` that uses `r.pool`, and an explicit `pool.Begin`
- [ ] `secretequal`: an HMAC that a helper returns
- [ ] `origincheck`: the origin in one round of a loop, and the credentials in the next
- [ ] `boundedio`: `c.Request.Body` of Gin, `bufio.NewReader(r.Body)`, the `zlib` and deflate readers of `compress`, and `FormFile` without a limit
- [ ] False reports of `gosec`, which the kit runs: G407 on `NewGCMWithRandomNonce`, G703 after `filepath.IsLocal`, and G710 after a check of the host

**Blood**

- [ ] `sql-text`: `db.exec(text_for(name))` of `bsqlite`, where your own function puts the value into the text
- [ ] `sql-all-rows`: `tx.exec(sql.unsafe_raw("DELETE FROM users"))`

### Platform kits

First check whether `kube-linter`, TFLint, Trivy or `hadolint` has it. A rule enters only where nothing else reports the mistake.

- [ ] **Kubernetes, rights:** the RBAC verbs `bind`, `escalate` and `impersonate`, `nodes/proxy`, a binding to `cluster-admin`, and one to `system:unauthenticated`
- [ ] **Kubernetes, the rest:** a namespace with `pod-security.kubernetes.io/enforce: privileged`, and a values file outside the chart
- [ ] **Terraform:** a GitHub OIDC trust with a wildcard (`repo:acme/*`), a public bucket, and `0.0.0.0/0` to a database port
- [ ] **Docker:** `ports:` in Compose that open on every address, `cap_add: [SYS_ADMIN]`, and a byte order mark before `# syntax=`
- [ ] **SQL:** `CREATE POLICY … USING (true)`, `SECURITY DEFINER` without a fixed `search_path`, and `set_config(…, false)` for a tenant, which stays on a pooled connection

### Agent settings and supply chain

- [ ] **Dangerous git commands written another way:** `git -C . push --tags`, `git -c … push --force`, `git restore src/a.ts`, `git restore -SW src/a.ts` and `git checkout main -- src/a.ts` pass the patterns. A hook that parses the command holds this better than a longer list
- [ ] **No rule keeps an agent from editing** `.claude/` or `.githooks/`
- [ ] **How long to wait for a new release:** pnpm waits 1 day and Dependabot 7. Decide on one
- [ ] **What gets installed:** an unpinned server in `.mcp.json`, `curl … | bash`, and flags that turn a certificate check off
- [ ] **`check-deps.ts`:** `latest` in a catalog, and the `specifier:` lines of the lockfile. The copied `verify.ts` doesn't call it
- [ ] **Publishing:** a secret in the npm package that is about to go out, a secret given to a whole job instead of one step, and tests that run in the job that packs
- [ ] **A workflow in which an agent reads the text of an issue**
- [ ] **`check-unicode.ts`:** file names with U+200D, U+FE0F, U+180B or U+206A

### Proof

- [ ] **The attack samples in this repository,** so that a rule which stops reporting its sample fails the build
- [ ] **A table in each kit's README,** generated from them: each OWASP category, the rule or template that holds it, and "nothing yet" where that is true

## Done

- The facts-only [atlases](atlases/README.md), and the decisions, configs and tests of every kit in the table above.
- One release per artifact, each with its own changelog: the npm package (`vX.Y.Z`, the tag that Blood installs its kit from too), the Go analyzers (`kits/go/analyzers/vX.Y.Z`) and `validate` (`kits/go/validate/vX.Y.Z`).
- Pinned, checksum-verified installers for every tool ([`kits/repo/tools/`](kits/repo/tools/README.md)).
- Bun 1.5 as a runtime (`bun`, `bun-compile`), with rules for `bun compile` and prebuilt Zod parsers ([atlas](atlases/bun/README.md)).
