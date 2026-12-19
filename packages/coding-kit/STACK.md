# The TypeScript Stack

Opinionated paved paths for TypeScript projects across **Node 26**, **Cloudflare Workers**, and **React 19** browsers. Every pick cites the dated facts in [atlases/picks/](../../atlases/picks/README.md) and [atlases/typescript/](../../atlases/typescript/README.md).

**One rule:** pick one tool per job per workspace package so humans and coding agents never maintain two error models, two query builders, or two caches side by side. High-signal bans are enforced mechanically by [`coding-kit`](README.md) ([`src/oxlint/picks.ts`](src/oxlint/picks.ts) and [`src/oxlint/layers.ts`](src/oxlint/layers.ts)).

## Core Toolchain & Runtime

| Job | Recommended Pick | Refused / Banned | Why |
| --- | --- | --- | --- |
| **Runtime** | Node 26 LTS (`>=26.15.0`) or Cloudflare Workers (`workerd` `>=2026-12-01`) | Legacy Node `<26` | Native `Temporal`, `crypto.argon2`, `crypto.randomUUIDv7()`, `--env-file`, native TypeScript stripping, and Workers `nodejs_compat` on by default |
| **Type checker** | `tsrs` (TypeScript 7 in Rust); `@effect/tsgo` in Effect packages | Legacy TypeScript 6 and older | Sub-second strict checking (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`) |
| **Linter & Formatter** | `oxlint` (type-aware) + `coding-kit/plugin` + `eslint-plugin-regexp` · `oxfmt` | ESLint, typescript-eslint, Biome, Prettier | One fast Rust linter/formatter with 100% explicit rule decisions |
| **Dead code** | `knip` (`knipConfig()`) | Ad-hoc unused-export scripts | Whole-graph unused file, export, and dependency detection |
| **Packages & Monorepo** | `pnpm` (supply-chain hardened: 1-day `minimumReleaseAge: 1440`, `blockExoticSubdeps: true`, `trustPolicy: no-downgrade`, `strictDepBuilds: true`, hash-pinned `packageManager`) + Turborepo | npm/Yarn lockfiles, Nx, Lerna | Deterministic lockfile policies and cached task graphs ([`templates/pnpm-workspace.yaml`](../../templates/pnpm-workspace.yaml)) |
| **Library bundling** | `tsdown` + `publint --strict` + `@arethetypeswrong/cli` | Unchecked dual builds | ESM-only output verified for exports and declaration resolution |

## Application Style, HTTP & Frontend

| Job | Recommended Pick | Optional / Alternative | Banned | Notes |
| --- | --- | --- | --- | --- |
| **Program style** | **Effect 4** (single TypeScript application architecture: typed errors, services/layers, fibers, `Schedule`, `Scope`, `TestClock`, `HttpClient`; paired with React 19, TanStack Start/Query, Zod 4, Drizzle 1.0, and Hono 5 — not Effect UI, Effect Schema, Effect SQL, or Effect HTTP Server) | — | Effect v3 (`@effect/schema`, `@effect/platform`), `fp-ts`, `neverthrow`, `ts-results` | Effect rules activate automatically on files importing `"effect"` or `"effect/*"`; allow Effect subdirs explicitly via `allowedUnstableApis` (`effect/http`, `effect/observability`, …) |
| **HTTP server** | **Hono 5** (recommended default) | — | `express`, `fastify`, `koa`, `@hapi/hapi`, `restify`, `@nestjs/*` | Hono 5 is ESM-only and runs on both Node 26 and Workers; use Hono at the edge and Effect inside service workflows |
| **HTTP client** | Effect **`HttpClient`** (`effect/http`) · Built-in **`fetch`** + `AbortSignal.timeout` + `redirect: "manual"` outside Effect | — | `axios`, `node-fetch`, `got`, `ky`, `undici`, `superagent` | Enforced by `@effect/tsgo` `globalFetchInEffect` and `coding-kit/require-fetch-deadline`; avoids `axios` supply-chain risk |
| **Validation** | **Zod 4** (`zod/mini` in browser bundles) | — | `yup`, `joi`, `valibot`, `arktype`, `ajv`, `class-validator` | One schema language across server, browser, and Effect boundaries |
| **UI & Rendering** | **React 19** + React Compiler 1.0 | — | `forwardRef`, `createElement`, `prop-types` | React Compiler eliminates manual `useMemo`/`useCallback` churn |
| **Full-stack Framework** | **TanStack Start** (recommended) + TanStack Router | Plain Vite + React for pure SPAs | `react-router`, `wouter`, `react-helmet` | Type-safe routes, server functions, SSR on Node or Workers |
| **Server state** | **TanStack Query** (`@tanstack/react-query`) | React state for local UI | `swr`, `zustand`, `jotai`, `redux`, `@reduxjs/toolkit` | SSR cache hydration via TanStack Start |
| **Forms** | React 19 form actions (`<form action>`, `useActionState`) + `zod/mini` | — | `react-hook-form`, `formik`, `@conform-to/react` | Built into React 19; avoids `react-hook-form` malware incident (`MAL-2026-2853`) |
| **Styling & HTML** | **Tailwind CSS 4** + Stylelint 18 (Baseline + logical RTL + motion) + `html-validate` | — | Viewport zoom locks (`coding-kit/no-zoom-lock`) | Configured via `stylelintConfig()` and `htmlValidateConfig()` |
| **HTML sanitizing** | `dompurify` (browser) | — | `sanitize-html`, `isomorphic-dompurify` | Call from one dedicated sanitizer module |
| **Bundler** | **Vite 8** | — | `webpack`, `parcel`, `@rsbuild/core`, `@rspack/core` | Required by TanStack Start and React Compiler |

## Data, Cache, Queues & Messaging

| Job | Recommended Pick | Fallback / Runtime Variant | Banned / Avoid | Key Operational Notes |
| --- | --- | --- | --- | --- |
| **Database** | **PostgreSQL 18** (moving to **19** as managed providers GA) | — | — | Always store `timestamptz`, enforce UTC & least-privilege roles ([`kits/sql/`](../../kits/sql/README.md)) |
| **SQL ORM / Driver** | **Drizzle ORM 1.0** (`drizzle-orm/postgres`) | `drizzle-orm/node-postgres` (`pg`) when behind Cloudflare Hyperdrive (via an explicit `override()`) | `prisma`, `typeorm`, `sequelize`, `knex`, `kysely` | Always set explicit TLS + `idleTimeoutMillis`; guarded by `coding-kit/drizzle-write-needs-where`, `coding-kit/drizzle-no-outer-db-in-tx`, `coding-kit/drizzle-sql-traps`, `coding-kit/require-select-columns`, and `coding-kit/no-raw-sql-sinks` |
| **Migrations** | `drizzle-kit` + **`squawk`** | **`goose`** when `CREATE INDEX CONCURRENTLY` or non-transactional SQL is required | Editing applied migrations | Drizzle 1.0 runs pending migrations in one transaction; use [`kits/sql/scripts/check-migrations.sh`](../../kits/sql/scripts/check-migrations.sh) |
| **Cache (Valkey 9.2)** | **`@valkey/valkey-glide`** on Node 26 (official Valkey, Apache-2.0, RESP3) | **`redis`** v6 when Sentinel is required · **`@upstash/redis/cloudflare`** or Cloudflare KV/DO on Workers | **`ioredis`** (best-effort maintenance) | Valkey stays BSD-3-Clause (unlike Redis 8 RSALv2/SSPLv1/AGPLv3) |
| **Job queues** | **`pg-boss`** on Node (PG-backed, ESM-only, zero extra broker) · **Cloudflare Queues** on Workers | **BullMQ 6** on Node when Valkey-backed queues, priorities, or rich rate limits are needed (also supports PG) | — | Both `pg-boss` and BullMQ 6 are allowed and at-least-once — always make job handlers idempotent |
| **Messaging / Streaming** | **`@platformatic/kafka`** (Kafka 4.x KRaft, pure ESM, Node 26) or **`@nats-io/*`** (NATS JetStream) | — | **`kafkajs`** (dead since 2023), **`nats`** (deprecated unscoped package) | Avoid Redpanda Community Edition (binary-only 50-core cap since 26.3.1) |
| **Durable workflows** | **Cloudflare Workflows** (Workers) · **Temporal** (Node / Go, MIT) | — | — | Keep step inputs/outputs small and every step idempotent |
| **Object storage** | S3-compatible (**Cloudflare R2** or **AWS S3**) | — | MinIO server (archived/unmaintained) | Use presigned URLs from Node/Go when needed (R2 binding cannot sign presigned URLs directly) |

## Security, Identity, Logging & Primitives

| Job | Recommended Pick | Notes / Banned |
| --- | --- | --- |
| **JWT / JOSE** | **`jose`** v6 (0 deps, ESM, Node + Workers + browser) | Bans `jsonwebtoken` |
| **Password hashing** | Node 26 native **`crypto.argon2`** (or `@node-rs/argon2` for PHC strings) | Bans `bcrypt` & `bcryptjs` (72-byte truncation); on Workers, delegate auth or use WebCrypto PBKDF2 within Worker limits |
| **IDs** | Node 26 **`crypto.randomUUIDv7()`** (sortable) / `crypto.randomUUID()` (v4) | Bans `Math.random` globally |
| **Dates & time** | Native **`Temporal`** (Node 26 & Workers `>=2026-12-01`) or Effect `DateTime` | Bans `moment` globally; `coding-kit/no-local-date-string` refuses timezone-less ISO strings |
| **Structured logging** | **`Effect.log`** (`Logger.consoleJson` + [`templates/ts/effect-logger.ts`](../../templates/ts/effect-logger.ts) key redaction), **`pino`** (Node), or JSON `console` + Workers Logs OTLP (Workers) | Bans `winston`; `coding-kit/structured-logs` enforces structured fields + static messages; `Logger.consoleJson` redacts `Redacted.make()` values only, so wrap plain objects |
| **Config & env** | Single startup config module parsed with Zod / Effect `Config` | `coding-kit/env-only-in-config` blocks `process.env` / `import.meta.env` elsewhere |
| **Money** | Integer minor units (`bigint`) or **`dinero.js`** v2 | Never IEEE-754 `number` floats for currency |
| **CLI parsing** | Node `util.parseArgs` (simple) or **`commander`** v15 (ESM) | — |

## Testing, E2E & Verification Pyramid

| Layer | Tooling | Starter Template |
| --- | --- | --- |
| **Unit & Integration** | **Vitest 5** + **`@cloudflare/vitest-plugin`** (bans deprecated `@cloudflare/vitest-pool-workers`) + **`testcontainers`** 12 (real PG 18 & Valkey) + **`msw`** 3 (ESM) | [`templates/testing/vitest.config.ts`](../../templates/testing/vitest.config.ts) |
| **Architecture boundaries** | Plain Vitest import-graph test (domain/infra/slice enforcement) + ratcheting file-size & dist-leak guards | [`templates/testing/architecture.test.ts`](../../templates/testing/architecture.test.ts), [`templates/verify/code-shape.ts`](../../templates/verify/code-shape.ts), [`templates/verify/check-dist.ts`](../../templates/verify/check-dist.ts) |
| **Security & Authz invariants** | Matrix tests for unauthenticated / wrong-role / cross-tenant / `Cache-Control: no-store` | [`templates/testing/security.test.ts`](../../templates/testing/security.test.ts) |
| **Component & Browser E2E** | **`@vitest/browser-playwright`** (component) + **Playwright 1.66** (`@playwright/test`, Chromium + **WebKit/Mobile Safari** + Mobile Chrome, headless, traces on failure, zero `waitForTimeout`) | [`templates/testing/playwright.config.ts`](../../templates/testing/playwright.config.ts) |
| **Hybrid / Agentic & Mobile E2E** | **`e2e`** (`@e2e-dev/web` + `@e2e-dev/mobile`, combining exact locators with `agent.act` and `--strict-cache` zero-LLM replay for `agent.act` — keep `agent.assert` out of zero-LLM CI runs; fast unified alternative or companion to **Maestro** for iOS/Android) | [`templates/testing/e2e.config.ts`](../../templates/testing/e2e.config.ts) |
| **Deterministic Simulation & MBT** | **`@anomaly/tear`** (`@anomaly/tear/mbt` real-app action sequences with `--plant-bug` / `--fixed` + portable replay tokens; `@anomaly/tear/pbt` or **`fast-check`** 4 for pure properties) + **TLA+** (`tlc`) | [`templates/testing/tear-model.ts`](../../templates/testing/tear-model.ts), [`templates/formal/`](../../templates/formal/property.test.ts) |
| **Perf, Telemetry & Trace QA** | **`@hona/strobe`** (statistical PR CPU/memory verdicts with `--require-verdict` / `--noworse`), **`motel`** (local OTLP + SQLite runtime spans), **`unbox-ai`** (bounded read-only AI trace explorer) | [`atlases/craft-orgs/cross-cutting-patterns.md`](../../atlases/craft-orgs/cross-cutting-patterns.md) |
| **Runtime self-verification** | Feature-map CLI probes (HTTP, CLI, headless browser) + 4-question test value gate | [`templates/verification/`](../../templates/verification/verify-cli.ts), [`skills/writing-tests/SKILL.md`](../../skills/writing-tests/SKILL.md) |

## Systems-Grade TypeScript Patterns

Practices adapted from Rust, Blood, and high-craft TypeScript codebases ([`atlases/craft-orgs/`](../../atlases/craft-orgs/README.md)):

- **Zero unchecked boundary casts:** parse untrusted JSON into `unknown` and validate with Zod / Effect `Schema` (enforced by `coding-kit/no-json-parse-cast`).
- **Explicit capabilities over ambient globals:** pass `Clock`, `Rng`, `Fs`, and `HttpClient` explicitly (or via Effect `Context.Service` layers) so domain tests run deterministically with zero temp dirs or wall-clock sleeps.
- **Impossible states unrepresentable:** model lifecycle phases as discriminated unions rather than loose booleans and nullable fields; rely on exhaustive `switch` checks.
- **Scoped resource cleanup:** prefer `using` / `await using` (`Symbol.dispose` / `Symbol.asyncDispose`) for locks, file handles, and child processes, backed by [`templates/ts/lifecycle.ts`](../../templates/ts/lifecycle.ts).
- **Retry & HTTP client hygiene:** send a stable `x-client-request-id` UUID across retries; retry only reads and explicit `429` (`Retry-After` + jittered backoff); never auto-retry non-idempotent writes or streams after output begins; redact auth headers and omit secret bodies in debug logs.

## Copyable Setups

Start from verified, copy-and-adapt templates instead of hand-rolling boilerplate:

- **Local infra (PG 18 + Valkey 9.2):** [`templates/setups/docker-compose.dev.yml`](../../templates/setups/docker-compose.dev.yml)
- **Drizzle + PG 18 TLS bounded pool:** [`templates/setups/drizzle.config.ts`](../../templates/setups/drizzle.config.ts), [`templates/setups/db.ts`](../../templates/setups/db.ts)
- **Hono 5 (+ optional Effect) service:** [`templates/setups/hono-service.ts`](../../templates/setups/hono-service.ts)
- **TanStack Start + Query + React 19:** [`templates/setups/tanstack-start.ts`](../../templates/setups/tanstack-start.ts)
- **Valkey client wrapper:** [`templates/setups/valkey.ts`](../../templates/setups/valkey.ts)
- **Go 1.27 service starter:** [`kits/go/templates/service/main.go.tmpl`](../../kits/go/templates/service/main.go.tmpl)

For the Go equivalent of this document, see [`kits/go/STACK.md`](../../kits/go/STACK.md).
