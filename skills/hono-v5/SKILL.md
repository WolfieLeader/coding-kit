---
name: hono-v5
description: Hono v5 HTTP service engineering covering ESM runtime adapters, chained RPC typing, HTTPException handling, Zod 4.6 validation, and Effect v4 service bridging.
license: MIT
---

# Hono v5 Service Engineering

Use Hono v5 at the HTTP edge and Effect v4 inside service workflows.

## 1. Hono v5 Adapters & ESM

- Hono v5 is ESM-only and moved runtime adapters out of `hono/*` into standalone packages:
  - `@hono/node-server` (Node 26)
  - `@hono/cloudflare-workers` (Cloudflare Workers; `hono/cloudflare-pages` is removed)
  - `@hono/bun`, `@hono/deno`, `@hono/vercel`
- Keep `c.req.json()` untrusted (`unknown` in v5) — parse every request body, query, param, and header through Zod 4 (`zValidator` or `@hono/zod-openapi`).

## 2. End-to-End Typed RPC

- Chain route registrations on a single expression (`export const routes = app.get(...).post(...); export type AppType = typeof routes;`) so `hc<AppType>()` infers every route, input, and status code without type assertions.
- Never call `app.get(...)` and `app.post(...)` as separate disconnected statements when exporting `AppType` for RPC clients.

## 3. Error Handling, Security & Validation

- Every `app.onError((err, c) => ...)` handler MUST check `if (err instanceof HTTPException) return err.getResponse();` first; map all unexpected failures to a safe public error envelope (`Cache-Control: no-store`, never leaking `err.message`, SQL, or stack traces).
- Never combine `cors({ origin: "*", credentials: true })` — use an explicit origin allowlist.
- Use Zod 4.6 `.validate(x)` / `.validateAsync(x)` for boolean-only checks (zero `ZodIssue[]` allocation, type guard); use `.safeParse(x)` when you need the parsed value or structured field errors.
- Log `c.req.path` (never raw `c.req.url`, query strings, or `c.req.raw.headers`).

## 4. Bridging to Effect v4

- Keep Hono route handlers thin: validate input with Zod 4, decode auth context, run the Effect workflow against a request-scoped or startup `ManagedRuntime`, and map typed `Data.TaggedError` failures to explicit HTTP status codes.
