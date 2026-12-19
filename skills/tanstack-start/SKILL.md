---
name: tanstack-start
description: TanStack Start v1, TanStack Router, and TanStack Query v5 engineering covering server-function validation, route option ordering, SSR cache isolation, and thrown route responses.
license: MIT
---

# TanStack Start v1 & Query v5

## 1. Server Functions (`createServerFn`)

- Validate every server function that reads `data` with `.validator(zodSchema)` before `.handler(...)` (Start v1 stabilized `.validator(...)`, replacing pre-1.0 `.inputValidator(...)`).
- Never trust client-supplied user IDs, roles, or tenant IDs in `data` — derive identity strictly from verified server session context.
- Keep server-only secrets, DB drivers, and internal adapters strictly inside server modules / `core/` boundaries.

## 2. Route Definitions & Control Flow

- Always order TanStack Router options in inference order:
  `params` -> `validateSearch` -> `search` -> `beforeLoad` -> `loaderDeps` -> `context` -> `loader`.
- Always `throw redirect({ to: ... })` and `throw notFound()` (never bare-discard them, and prefer `throw` over `return` so TypeScript narrows subsequent code).
- Validate search params with Zod 4 (`zod/mini` in client bundles) inside `validateSearch`.

## 3. SSR `QueryClient` Isolation & Query v5

- **Never** instantiate `new QueryClient()` at module scope on the server — a module-level client leaks authenticated query cache across SSR requests! Create one `QueryClient` per request in `getRouter()` / `router.tsx`, and keep a stable instance via `useState(() => new QueryClient())` or router context on the client.
- Always return a concrete value (never `undefined`/`void`) from `queryFn` and pass `signal` through to `fetch` so cancelled navigations abort in-flight requests cleanly.
- Prefetch critical route data via `context.queryClient.ensureQueryData(...)` inside route `loader`s so SSR HTML hydrates without client waterfalls.
