---
name: effect-v4
description: Write idiomatic Effect 4 TypeScript (core runtime, tagged errors, Context.Service/Layer DI, HttpClient, and managed boundaries) alongside React 19, TanStack Start, Zod 4, Drizzle, and Hono without drifting into v3 APIs or Effect-branded UI/SQL/Schema ecosystems.
license: MIT
---

# Effect 4 Architecture & Branch Chooser

Use Effect 4 as the **backend orchestration and typed-error runtime** — NOT as a replacement for React 19, TanStack Start, Zod 4, Drizzle, or Hono.

## Boundary Split (Do Not Mix)

| Layer | Standard Tool | Role of Effect 4 |
| --- | --- | --- |
| UI & routing | React 19 + TanStack Start + TanStack Query | None (plain React + Query hooks) |
| Boundary validation | Zod 4 | Parse at HTTP/queue/env edges, return typed domain values |
| Database & SQL | Drizzle ORM (PostgreSQL 18 / SQLite) | Wrap Drizzle queries inside `Effect.tryPromise` with typed `Data.TaggedError` |
| HTTP server | Hono | Run `Effect.runPromiseExit` **once** at the route boundary (`templates/setups/hono-service.ts`) |
| Domain orchestration | **Effect 4** | Typed errors, retries, timeouts, scoped resources, structured concurrency, DI (`Layer`) |
| Outbound HTTP | Effect `HttpClient` or hardened `fetch` (`templates/ts/http-client.ts`) | Per-attempt `AbortSignal.timeout`, `redirect: "manual"`, correlation IDs |

## Branch Chooser (Read Only What You Need)

- **Defining errors, services, layers, or bridging Drizzle/Zod into Effect:** read [`references/errors-and-services.md`](references/errors-and-services.md).
- **Writing Hono route bridges, outbound HTTP calls, retries, or deterministic tests:** read [`references/http-and-testing.md`](references/http-and-testing.md).

## Non-Negotiable Invariants (Enforced by `coding-kit` + `@effect/tsgo`)

1. **Always type the error channel:** use `Data.TaggedError("Name")<{ ... }>` — never `Effect.fail(new Error(...))`, never plain strings, and never `Effect.promise` for I/O that can reject.
2. **Never `throw` inside `Effect.gen` or callbacks:** return `yield* Effect.fail(...)` or wrap throwing sync/async calls in `Effect.try` / `Effect.tryPromise`.
3. **Never discard an Effect inside `Effect.gen`:** every Effect statement must be `yield*`ed or returned; never `return Effect.fail(...)` inside `Effect.gen` (use `return yield*`).
4. **Run once at the edge:** `Effect.runPromise` / `Effect.runPromiseExit` belongs only in entrypoints (Hono middleware, queue consumers, CLI `main`, tests) — never nested inside another `Effect.gen` or service method.
5. **Preserve structured logging:** pass plain objects through `redactLogData` (`templates/ts/effect-logger.ts`) so secrets never reach `Effect.log*`.
