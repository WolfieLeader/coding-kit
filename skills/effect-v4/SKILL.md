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
| Boundary validation | Zod 4.6+ (`.validate()`, `z.compile()` on Node) | Parse at HTTP/queue/env edges, return typed domain values (`z.compile()` uses `new Function()`, so use it only on Node/build-time, never Cloudflare Workers without `unsafe-eval`) |
| Database & SQL | Drizzle ORM `1.0.0-rc.6` (PG 18/19, D1, SQLite/Turso) | Wrap Drizzle queries inside `Effect.tryPromise` with typed `Data.TaggedError` |
| HTTP server | Hono 5 | Run `Effect.runPromiseExit` **once** at the route boundary (`templates/setups/hono-service.ts`) |
| Domain orchestration | **Effect 4** | Typed errors, `.pipe()` flat pipelines, `Effect.all({ ... })` keyed concurrency, retries, timeouts, scoped resources, DI (`Layer`) |
| Outbound HTTP | Effect `HttpClient` or hardened `fetch` (`templates/ts/http-client.ts`) | Per-attempt `AbortSignal.timeout`, `redirect: "manual"`, correlation IDs |

## Branch Chooser (Read Only What You Need)

- **Defining errors, services, layers, or bridging Drizzle/Zod into Effect:** read [`references/errors-and-services.md`](references/errors-and-services.md).
- **Writing Hono route bridges, outbound HTTP calls, retries, or deterministic tests:** read [`references/http-and-testing.md`](references/http-and-testing.md).

## Non-Negotiable Invariants (Enforced by `coding-kit` + `@effect/tsgo`)

1. **Always type the error channel:** use `Data.TaggedError("Name")<{ ... }>` — never `Effect.fail(new Error(...))`, never plain strings, and never `Effect.promise` for I/O that can reject.
2. **Wrap every unsafe throwing call in `Effect.try` / `Effect.tryPromise`:** never `throw` inside `Effect.gen` or callbacks; wrap `JSON.parse`, `new URL`, `decodeURIComponent`, crypto/codec calls, and SDK/DB I/O with `Effect.try({ try: ..., catch: ... })` or `Effect.tryPromise({ try: ..., catch: ... })` (`coding-kit/no-unguarded-throwing-builtin`).
3. **Flatten nested transformations with `.pipe()` / `pipe(...)`:** avoid deeply nested `Effect.map(Effect.flatMap(...))` pyramids; chain linear stages with `.pipe(...)` (`coding-kit/effect-pipe`).
4. **Use keyed structured concurrency (`Effect.all`) with a numeric cap:** inside Effect modules, never call `Promise.all` / `Promise.allSettled` / `Promise.race` (enforced by `coding-kit/effect-error-channel`) — use `Effect.all({ user, billing }, { concurrency: 4 })` for structured fiber interruption, typed error unions, and bounded backpressure. Outside Effect (plain async loaders/scripts/tests), use `Promise.all([...])` — do **not** call `Promise.allKeyed` yet (TypeScript 7.1 types it under `--lib esnext`, but Node 26 returns `undefined` at runtime, so `coding-kit` bans it).
5. **Never discard an Effect inside `Effect.gen`:** every Effect statement must be `yield*`ed or returned; never `return Effect.fail(...)` inside `Effect.gen` (use `return yield*`).
6. **Run once at the edge:** `Effect.runPromise` / `Effect.runPromiseExit` belongs only in entrypoints (Hono middleware, queue consumers, CLI `main`, tests) — never nested inside another `Effect.gen` or service method.
7. **Preserve structured logging:** pass plain objects through `redactLogData` (`templates/ts/effect-logger.ts`) so secrets never reach `Effect.log*`.
