# TypeScript templates

Copy-and-adapt TypeScript scaffolding for strict TypeScript (Node 26 + `tsrs`): runtime helpers, tests, formal models, runtime verification and stack starters.

Every template is self-contained and dependency-free at runtime, except the two files in `testing/effect/`, which test an `effect` app (`ui-ssr.test.ts` also needs `happy-dom`). Templates marked **CI-tested** below execute directly in this repository's `pnpm verify --full`; templates marked **Scaffold** are typechecked/linted in CI and run once copied into a target app with its runtime services or browser/mobile stack. The verifier, hooks and agent files every repository gets are in [`kits/repo/`](../../repo/README.md); the workflows are in [`kits/github-actions/templates/`](../../github-actions/README.md#workflow-templates).

## Contents

| Template | Verification | Purpose | Copy To |
| --- | --- | --- | --- |
| [`dev/local.ts`](dev/local.ts) | CI-tested (`local.test.ts`) | Deterministic worktree port allocator (skips Fetch-blocked `10080`), Compose project hash, dry-run GC, PID ownership check | `scripts/local.ts` |
| [`evals/decoy-harness.ts`](evals/decoy-harness.ts) | CI-tested (`decoy-harness.test.ts`) | 3-variant (`buggy` / `clean` / `decoy`) verification harness measuring recall and decoy false-positive rate | `scripts/decoy-harness.ts` |
| [`pnpm-workspace.yaml`](pnpm-workspace.yaml) | Scaffold | Hardened pnpm v11+ workspace defaults (`minimumReleaseAge` that fails on metadata without publish times, `blockExoticSubdeps`, `allowBuilds: {}`, `no-downgrade`) and links the kit's agent skill by name | `pnpm-workspace.yaml` |
| [`verification/feature-map.ts`](verification/feature-map.ts) | Typechecked | Typed feature-to-probe catalog for HTTP, CLI, and headless browser self-verification | `scripts/feature-map.ts` |
| [`verification/verify-cli.ts`](verification/verify-cli.ts) | CI-tested (`verify-cli.test.ts`) | Zero-dependency probe runner writing deterministic proof artifacts and `summary.json` | `scripts/verify-cli.ts` |
| [`formal/StateMachine.tla`](formal/StateMachine.tla) | CI-tested (`tla-ts`) | TLA+ spec modeling a bounded idempotent request/claim lifecycle | `specs/StateMachine.tla` |
| [`formal/StateMachine.cfg`](formal/StateMachine.cfg) | CI-tested (`tla-ts`) | TLC configuration checking safety invariants, monotonicity, and sticky terminal states | `specs/StateMachine.cfg` |
| [`formal/lease-lock.tla.ts`](formal/lease-lock.tla.ts) | CI-tested (`tla-ts`) | TypeScript-native `tla-ts` spec modeling lease TTL expiry, competing workers, and monotonic fencing tokens | `specs/lease-lock.tla.ts` |
| [`formal/idempotent-queue.tla.ts`](formal/idempotent-queue.tla.ts) | CI-tested (`tla-ts`) | TypeScript-native `tla-ts` spec verifying `queues.ts` durable fenced completion under crashes and lease expiry | `specs/idempotent-queue.tla.ts` |
| [`formal/verify-tla.ts`](formal/verify-tla.ts) | CI-tested (`verify-tla.test.ts` + live `tla-ts`) | Node 26 `tla-ts` (`*.tla.ts`/`*.tla`, fails on skipped functions) & Java TLC runner | `scripts/verify-tla.ts` |
| [`formal/property.test.ts`](formal/property.test.ts) | CI-tested | Seeded PRNG Vitest property-test starter (round-trip, idempotency, state-machine safety) | `tests/property.test.ts` |
| [`ts/`](ts/) | CI-tested (`ts/tests/`) | 11 strict TS runtime helpers (including agent-safe CLI, retry HTTP client, `ProcessScope`, and `effect-logger.ts`) + unit tests | `src/runtime/` |
| [`testing/`](testing/vitest.config.ts) | Mixed (unit guards + CLS evaluator unit-tested; Playwright/`e2e`/`tear` scaffolds) | Vitest 5 (`shuffle: true`), W3C max-session-window CLS evaluator (`<= 0.001`), workflow/ARM64/shared-DB guards, no-network setup, authz tests, Playwright, `e2e`, `@anomaly/tear` MBT | `vitest.config.ts`, `playwright.config.ts`, `e2e.config.ts`, `tests/` |
| [`testing/route-walk.ts`](testing/route-walk.ts) | CI-tested (`route-walk.test.ts`) | Knocks on every route of a Hono app: 401 without a session unless it is on the reviewed public list, 403 to another site's write, 413 over the body limit, no shared cache, page headers, no debug page | `tests/route-walk.ts` |
| [`testing/abuse.ts`](testing/abuse.ts) | CI-tested (`abuse.test.ts`) | What no linter can see: another customer's record, one password after another, an answer that says who has an account, a negative amount, and twenty requests at once for one coupon | `tests/abuse.ts` |
| [`testing/effect/body-limit.test.ts`](testing/effect/body-limit.test.ts) | CI-tested | `effect/http` body limit wired with `Layer.provideMerge` (`Layer.provide` is silently ignored): `limit + 1` bytes → `413`, `limit` bytes → `200` | `tests/body-limit.test.ts` |
| [`testing/effect/ui-ssr.test.ts`](testing/effect/ui-ssr.test.ts) | CI-tested (`happy-dom`) | `effect/ui` page through `ssr()`, failing with `SsrError` on hydration mismatches that are silent in production | `tests/ssr.test.ts` |
| [`setups/`](setups/README.md) | Typechecked (`queues.ts` & `auth.ts` CI-tested; DB/Valkey/Hono/TanStack scaffolds) | Recommended stack starters: PG 19 + Valkey 9 compose, Drizzle TLS pool, Hono + Effect bridge, TanStack Start + Query, Valkey cache, fenced queues, auth/JWT, `op://` `env.tpl` | repo root / `src/` |

## Runtime Helpers (`ts/`)

| File | Responsibility | Test |
| --- | --- | --- |
| [`ts/env.ts`](ts/env.ts) | Fail-fast startup env parser (`requireString`, `optionalString`, `requireInt`, `requireUrl`) | [`ts/tests/env.test.ts`](ts/tests/env.test.ts) |
| [`ts/errors.ts`](ts/errors.ts) | `Result<T, E>` helpers and `AppError` with HTTP status mapping and safe public payloads | [`ts/tests/errors.test.ts`](ts/tests/errors.test.ts) |
| [`ts/logger.ts`](ts/logger.ts) | Structured JSON logger with recursive redaction of secrets, tokens, cookies, and API keys by their key; personal data is yours to leave out | [`ts/tests/logger.test.ts`](ts/tests/logger.test.ts) |
| [`ts/lifecycle.ts`](ts/lifecycle.ts) | Graceful `SIGINT`/`SIGTERM` coordinator with LIFO hooks and bounded drain timeout; your `onComplete` ends the process | [`ts/tests/lifecycle.test.ts`](ts/tests/lifecycle.test.ts) |
| [`ts/ids.ts`](ts/ids.ts) | Prefixed opaque external ID generator and validator backed by `crypto.getRandomValues` | [`ts/tests/ids.test.ts`](ts/tests/ids.test.ts) |
| [`ts/client-ip.ts`](ts/client-ip.ts) | Right-to-left trusted-proxy `X-Forwarded-For` parser using `node:net` `isIP` | [`ts/tests/client-ip.test.ts`](ts/tests/client-ip.test.ts) |
| [`ts/respond.ts`](ts/respond.ts) | JSON HTTP response helper setting `Cache-Control: no-store` on sensitive payloads and errors, with 204 for `undefined` | [`ts/tests/respond.test.ts`](ts/tests/respond.test.ts) |
| [`ts/effect-logger.ts`](ts/effect-logger.ts) | Plain-object secret-key redaction wrapper for `Effect.log` / `Logger.consoleJson` | [`ts/tests/effect-logger.test.ts`](ts/tests/effect-logger.test.ts) |
| [`ts/cli.ts`](ts/cli.ts) | Agent-safe CLI parser (`--json`, `--dry-run`/`--apply`, exit codes, bounded lines, JSONL undo journal) | [`ts/tests/cli.test.ts`](ts/tests/cli.test.ts) |
| [`ts/http-client.ts`](ts/http-client.ts) | Retrying `fetch` client (`x-client-request-id`, reads + `429` only, `redirect: "manual"`, header redaction) | [`ts/tests/http-client.test.ts`](ts/tests/http-client.test.ts) |
| [`ts/subprocess.ts`](ts/subprocess.ts) | `ProcessScope` enrolled subprocess manager with automatic `SIGINT`/`SIGTERM` cleanup, grandchildren included, and `shell: false` | [`ts/tests/subprocess.test.ts`](ts/tests/subprocess.test.ts) |

## Adopt

Copy the files you want from the tables above, and fix the relative imports of those you move apart. If you copied `verification/`, fill in `scripts/feature-map.ts`.

They pass the kit's lint and its [`tsconfig/node.json`](../coding-kit/README.md#typescript-bases-coding-kittsconfig), and `pnpm verify` holds them to both. Three files do what the kit allows in one place only, so name their place in `oxlint.config.ts`:

```ts
paths: {
  config: ["src/config.ts", "src/runtime/env.ts"], // reads process.env
  schemaBoundary: ["src/runtime/errors.ts", "src/http.ts"], // type predicates; src/http.ts is setups/hono-service.ts
},
```
