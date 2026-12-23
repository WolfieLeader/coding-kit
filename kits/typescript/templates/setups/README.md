# Recommended Stack Setups

Copy-and-adapt golden-path starters matching [`kits/typescript/coding-kit/STACK.md`](../../coding-kit/STACK.md) and [`kits/go/STACK.md`](../../../go/STACK.md).

Every TypeScript file here compiles cleanly under strict TypeScript 7 (`tsrs --noEmit`) with zero hidden assumptions.

Drizzle 1.0 is a release candidate, so name it: `pnpm add drizzle-orm@rc` and `pnpm add -D drizzle-kit@rc`. Without `@rc` you get 0.45, which has no `drizzle-orm/postgres`.

| File | Stack piece | Highlights |
| --- | --- | --- |
| [`docker-compose.dev.yml`](docker-compose.dev.yml) | PostgreSQL 19 + Valkey 9.2 | Loopback-only ports (`127.0.0.1`), UTC timezone, healthchecks, `noeviction` vs `allkeys-lru` notes |
| [`drizzle.config.ts`](drizzle.config.ts) | Drizzle Kit 1.0 + `squawk` | PostgreSQL schema/migration layout + non-transactional `CONCURRENTLY` guidance |
| [`db.ts`](db.ts) | Drizzle 1.0 PostgreSQL pool | Explicit TLS (`verify-full` outside local dev), bounded `idleTimeoutMillis` & `connectTimeout`, Hyperdrive note |
| [`hono-service.ts`](hono-service.ts) | Hono 5 + Effect 4 bridge | Security headers, request timeout, structured error mapping, `/healthz` + `/readyz` that answers 503 at its time limit, Effect 4 service adapter |
| [`tanstack-start.ts`](tanstack-start.ts) | TanStack Start + Query + React 19 | Vite 8 plugin ordering with React Compiler & Tailwind 4, SSR `QueryClient` defaults |
| [`valkey.ts`](valkey.ts) | Valkey (`@valkey/valkey-glide` / `redis` v6) | Bounded request timeout, key-prefix isolation, fail-open cache helper, graceful shutdown hook |
| [`queues.ts`](queues.ts) | `pg-boss` / BullMQ 6 / Cloudflare Queues | Fenced-lease + durable-completion idempotent handler that throws until the job is done, so the broker delivers it again, and per-message Cloudflare Queue batch processor |
| [`auth.ts`](auth.ts) | `scrypt` / `crypto.argon2` + `jose` v6 | Dynamic-`maxmem` OWASP `scrypt`, constant-time comparison, and strict `jose` `jwtVerify` contract |
| [`env.tpl`](env.tpl) | Blind secret injection (`op://`) | Safe-to-commit secret reference template for `op run` / `2password env run` so agents never read `.env` values |
| [`kits/go/templates/service/main.go.tmpl`](../../../go/templates/service/main.go.tmpl) | Go 1.27 service | `net/http` `ServeMux`, explicit `slog`, `signal.NotifyContext` drain that lets running requests finish, bounded HTTP timeouts, `pgxpool` + `valkey-go` hooks |

> **Observability / OTLP:** Use the official `@opentelemetry/exporter-trace-otlp-http` package (pointed at `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318` for local `motel`) rather than maintaining a custom OTLP JSON encoder.
