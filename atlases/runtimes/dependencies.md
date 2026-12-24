# Dependencies per runtime

How Hono 5, zod 4.6, Drizzle 1.0 (`drizzle-orm/postgres`), the Valkey and Redis clients, TanStack Start, Router and Query, and Vite 8 behave on Node 26, Bun 1.5 (`bun run`), a `bun compile` executable, Cloudflare Workers and browser bundles: the entry point, the settings that change behaviour, connection rules, what breaks, and measured differences. Checked on 2026-12-20.

This page does not repeat [built-ins.md](built-ins.md) and [measurements.md](measurements.md) (Node against Bun for startup and HTTP throughput, Workers limits), [../bun](../bun/README.md) (Drizzle decode modes and Hono routers in AOT executables, zod and Effect Schema prebuilds) or [../typescript/effect-stack.md](../typescript/effect-stack.md) (Hono against Effect HTTP defaults). Effect, Valibot, ArkType and TypeBox are covered in [../typescript](../typescript/README.md).

## Snapshot

- Date: 2026-12-20. Versions read with `npm view <pkg> version time --json` on 2026-12-20.
- Installed and read (pnpm, `minimumReleaseAge: 1440`, build scripts not run): `hono` 5.0.3 (published 2026-12-14), `@hono/node-server` 2.1.13 (2026-12-15), `@hono/bun` 1.0.2 (2026-12-14), `@hono/cloudflare-workers` 1.0.1 (2026-10-08), `zod` 4.6.7 (2026-10-12), `drizzle-orm` 1.0.0-rc.6 (npm tag `rc`, 2026-11-20; `latest` is 0.45.4), `@valkey/valkey-glide` 2.7.0, `redis` 6.4.0 (`@redis/client` 6.4.0), `@upstash/redis` 1.41.1 (2026-11-24), `@tanstack/react-start` 1.170.1 (2026-12-05; resolves `@tanstack/start-server-core` 1.169.46), `@tanstack/react-router` 1.171.0, `@tanstack/react-query` 5.108.9, `vite` 8.4.4 (2026-12-15), `wrangler` 4.176.0 (with `workerd` 1.20261216.1, `miniflare` 5.20261216.0).
- Runtimes run: Node 26.15.0; Bun 1.5.0 (darwin-arm64); `workerd` 1.20261216.1 through `wrangler dev` (local, not hosted Workers).
- Docs read: hono.dev pages from `honojs/website` at commit `044888451a1e`; Node 26.15.0 `doc/api/http.md`; Bun `docs/` and `packages/bun-types/serve.d.ts` at tag `bun-v1.5.0`; developers.cloudflare.com pages fetched as Markdown on 2026-12-20; TanStack Router repository docs at tag `@tanstack/react-start@1.170.1`; the GitHub Advisory Database through `gh api /advisories`.

## Method

- Read the installed `dist/` code of each package; citations are `package/path:line`.
- Ran four probes on an Apple M5 Pro (18 cores, macOS 27), with Postgres 18.7 (`postgres:18.7-alpine`) and Valkey 9.0 (`valkey/valkey:9.0-alpine`) in local containers. The load generator, the server and both containers shared the machine; the 1-minute load average is given per run. Source under [Reproduce](#reproduce).
  1. `workerd`: Drizzle `/postgres` and `redis` v6 clients made at module scope against per request; `process.env` read at module scope.
  2. Bun: a Hono `streamSSE` stream that is quiet for 16 s, under `Bun.serve` defaults, `idleTimeout: 30`, and `server.timeout(req, 0)`; the same on Node.
  3. Upstash: a fake REST endpoint that answers after 1 s, called with a static and a per-call `AbortSignal.timeout(300)`.
  4. Load: Hono + Drizzle `/postgres` against real Postgres on Node 26, `bun run`, `bun compile`, and `bun compile --disallow-code-generation-from-strings`; Drizzle `/postgres` against `drizzle-orm/bun-sql` under `bun run`; 100,000 GETs through GLIDE, `redis` v6 and `Bun.RedisClient`.

## Findings

| Count | What was found |
| ---: | --- |
| 2nd request | A Drizzle `/postgres` pool or `redis` v6 client made at module scope on `workerd` failed the second request with "Cannot perform I/O on behalf of a different request". The third Drizzle request succeeded; the third Redis request hung until the runtime cancelled it. Clients made per request passed every time. |
| 12.1 s | When `Bun.serve` cut a Hono SSE stream that went quiet for 16 s under its default `idleTimeout` of 10 s. `curl` got the first event and exit code 18 (partial transfer). `idleTimeout: 30` or `server.timeout(req, 0)` delivered both events; Node delivered both with no setting. |
| 1 ms | Time for every Upstash command to fail after a static `signal: AbortSignal.timeout(300)` fired once. With auto-pipelining (default on) each call threw `TypeError: res.map is not a function`; with it off, `get` and `set … nx` resolved to `null`. `signal: () => AbortSignal.timeout(300)` threw `TimeoutError` per call. |
| 1.17x | More requests a second for a 50-row Drizzle `/postgres` page in a `bun compile` executable built with `--disallow-code-generation-from-strings` than in the default AOT build (23,512 against 20,068), against real Postgres. 1.73x Node 26 (13,622). |
| 1.0x | Drizzle `/postgres` against `drizzle-orm/bun-sql` under `bun run`: the same requests a second within run-to-run spread, for 1 row and for 50 rows. |
| 1.0x | GLIDE, `redis` v6 and `Bun.RedisClient` GET throughput on one connection, on Node and Bun: 296k–399k ops/s, with run-to-run spread larger than the gaps. |
| `false` | Drizzle `/postgres` TLS default: plaintext unless `ssl` is set (`connection.js:411`). `ssl: true` and `'require'` "encrypt without verifying" (`transport-node.js:6`). |
| 128 MiB | `Bun.serve`'s default `maxRequestBodySize` (`serve.d.ts`, tag `bun-v1.5.0`). Node's `http` server has no body cap; Workers cap request bodies by zone plan: 100 MB on Free and Pro. |
| 0 | Hono runtime adapters left inside `hono` 5: `hono/bun` and `hono/cloudflare-workers` moved to `@hono/bun` and `@hono/cloudflare-workers`. |

## Hono 5

Hono 5.0.0 was published on 2026-12-08; 73 stable `hono` releases and 38 `@hono/node-server` releases in 2026. `hono` is ESM only and needs Node 22.12+ (`hono/package.json` `engines`).

### Entry points

| Runtime | Entry | Source |
| --- | --- | --- |
| Node 26 | `serve({ fetch: app.fetch, port })` from `@hono/node-server`; it calls `node:http` `createServer` (or the `createServer` and `serverOptions` you pass, including `node:http2`) and returns the server, so "closing it is up to you" | `@hono/node-server/dist/index.mjs:1369-1394`; [nodejs.md L107-L109](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/getting-started/nodejs.md) |
| Bun, `bun compile` | `export default app`, or `export default { port, fetch: app.fetch, idleTimeout, maxRequestBodySize }`: "when Bun sees a file with a `default` export containing a `fetch` handler, it passes the export into `Bun.serve`" | [bun.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/getting-started/bun.md); [server.mdx "export default syntax"](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/server.mdx) |
| Workers | `export default app`, or `export default { fetch: app.fetch, scheduled }` in Module Worker mode | [cloudflare-workers.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/getting-started/cloudflare-workers.md) |

Helpers per runtime:

| Need | Node | Bun | Workers |
| --- | --- | --- | --- |
| Static files | `@hono/node-server/serve-static` (`root` is relative to `process.cwd()`) | `serveStatic` from `@hono/bun` | Workers Static Assets (`"assets": { "directory": "public" }`). `serveStatic` in `@hono/cloudflare-workers` is `@deprecated` and reads `__STATIC_CONTENT` KV (`dist/serve-static.js:4-12`) |
| Client IP | `@hono/node-server/conninfo` | `getConnInfo` from `@hono/bun` (calls `server.requestIP`) | `getConnInfo` from `@hono/cloudflare-workers` returns the `cf-connecting-ip` header (`dist/conninfo.js`) |
| Server object | `c.env.incoming` and `c.env.outgoing` (`HttpBindings`) | `getBunServer(c)` (`dist/server.js`) | `c.env` bindings, `c.executionCtx` |
| WebSockets | `upgradeWebSocket` from `@hono/node-server` with `ws` and `{ noServer: true }`; "`@hono/node-ws` is deprecated" | `upgradeWebSocket`, `websocket` from `@hono/bun` | `upgradeWebSocket` from `@hono/cloudflare-workers` |

- Migration guide: "The runtime adapters under `hono/<runtime>` are no longer bundled with `hono`." `hono/cloudflare-pages` "is removed without a replacement". `hono/adapter` (`env()`, `getRuntimeKey()`) stays ([migrating-to-v5.md L25-L50](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/guides/migrating-to-v5.md)). The installed `hono/package.json` `exports` has no `./bun` or `./cloudflare-workers`.
- `@hono/node-server` replaces the process's global `Request` and `Response` with its own classes unless `overrideGlobalObjects: false` (`dist/index.mjs:1054-1057`).

### Routers

- The `hono` preset (SmartRouter over RegExpRouter and TrieRouter) "is highly recommended for most use cases… ideal for long-life servers built with … Bun, or Node.js"; on Cloudflare Workers "this preset is suitable as well because the isolations persist for a certain amount of time after booting" ([presets.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/api/presets.md)). Measured costs of `hono/quick` and `hono/tiny` are in [../bun/dependencies.md](../bun/dependencies.md).
- Routes are case-sensitive: "Route matching is case-sensitive, but the file system may not be. On Windows and macOS, `/ADMIN/secret.txt` resolves to the same file as `/admin/secret.txt`… do not rely on [path-scoped middleware] to protect files under a static root" ([bun.md L125-L127](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/getting-started/bun.md), the same warning in nodejs.md). [../typescript/effect-stack.md](../typescript/effect-stack.md) lists Hono's case-sensitivity as not determined; this is the answer.

### Settings that change behaviour

| Setting | Node 26 (`@hono/node-server`) | Bun 1.5 (`Bun.serve`) | Workers |
| --- | --- | --- | --- |
| Idle and keep-alive | `keepAliveTimeout` 5,000 ms plus `keepAliveTimeoutBuffer` 1,000 ms; `headersTimeout` 60,000 ms; `requestTimeout` 300,000 ms (printed from `http.createServer()` on 26.15.0). `@hono/node-server` sets none of them (`index.mjs:1376`) | `idleTimeout` 10 s, max 255, `0` off. It covers "in-flight requests where your handler is still running but hasn't written any bytes" and streams: "If your stream goes quiet for longer than `idleTimeout`, Bun closes the connection mid-response". Behind a proxy, "set it above the keep-alive time the proxy uses… or to `0`" ([server.mdx L293-L316](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/server.mdx)). Per request: `server.timeout(req, 0)` | Managed by Cloudflare. "Duration of an HTTP request: No limit"; CPU 30 s by default on Paid |
| Request body | No cap in `node:http`; `requestTimeout` bounds the time | `maxRequestBodySize` "@default 1024 * 1024 * 128 // 128MB"; over it, "A request with a larger `Content-Length` gets a `413` before its handler runs" (`serve.d.ts`, tag `bun-v1.5.0`). Hono: a `bodyLimit` above 128 MiB never runs its `onError`, because Bun answers 413 first ([body-limit.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/middleware/builtin/body-limit.md)) | Zone plan: Free 100 MB, Pro 100 MB, Business 200 MB, Enterprise up to 5 GB; over it, 413 ([limits](https://developers.cloudflare.com/workers/platform/limits/)). Memory is 128 MB per isolate |
| Body buffering in Hono | `c.req.parseBody()` reads `request.arrayBuffer()` whole (`hono/dist/utils/body.js:17`); `bodyLimit` counts a streamed body (`middleware/body-limit/index.js:13-24`) | Same | Same; Cloudflare: "buffering an entire body with `await response.text()` or `await request.arrayBuffer()` will crash your Worker on large payloads" ([best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/)) |
| Compression | `hono/compress` (gzip, deflate through `CompressionStream`, threshold 1,024 bytes; `middleware/compress/index.js:4,24`) | Same | "the response body will be compressed automatically, so there is no need to use this middleware" ([compress.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/middleware/builtin/compress.md)) |
| Graceful shutdown | `server.close()` "closes all connections… which are not sending a request or waiting for a response" ([http.md](https://github.com/nodejs/node/blob/v26.15.0/doc/api/http.md#serverclosecallback)); `server[Symbol.asyncDispose]()` is stable since 24.2.0 | `server.stop()` "allows in-flight requests and WebSocket connections to complete" ([server.mdx L381](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/server.mdx)). With `export default app` there is no `server` to stop. A signal with no listener ends the process: "Neither event is emitted when the process is killed by a signal it has no listener for" ([os-signals.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/guides/process/os-signals.mdx)) | None: the platform drains. `ctx.waitUntil()` runs up to 30 s after the response |
| Production mode | — | Production unless `development: true`, `--hot` or `--watch` ([../bun/compile.md](../bun/compile.md)) | — |

- Node docs on `headersTimeout` and `requestTimeout`: "It must be set to a non-zero value (e.g. 120 seconds) to protect against potential Denial-of-Service attacks in case the server is deployed without a reverse proxy in front." `keepAliveTimeoutBuffer` (added 24.6.0) "helps reduce connection reset (`ECONNRESET`) errors" ([http.md](https://github.com/nodejs/node/blob/v26.15.0/doc/api/http.md#serverkeepalivetimeoutbuffer)).
- Measured (probe 2): Bun cut the quiet SSE stream at 12.1 s, inside Bun's stated "up to 4 seconds after its `idleTimeout`". TanStack Start's reference Bun server (`examples/react/start-bun/server.ts`, tag 1.170.1) calls `Bun.serve` with no `idleTimeout`.

### Security advisories tied to a runtime, 2025 and 2026

From the GitHub Advisory Database on 2026-12-20: 57 for `hono` and 7 for `@hono/node-server` since 2025-01-01. The installed 5.0.3 and 2.1.13 are past every patched version. The ones tied to a runtime or adapter:

| Advisory | Runtime | What |
| --- | --- | --- |
| GHSA-w332-q679-j88p (CVE-2026-24473) | Workers | "Arbitrary Key Read in Serve static Middleware (Cloudflare Workers Adapter)"; `hono` < 4.11.7 |
| GHSA-wc8c-qw6v-h7f6 (CVE-2026-29087, high), GHSA-92pp-h63x-v22m, GHSA-rmxm-3fg6-px4f | Node | `@hono/node-server` `serveStatic` bypasses: encoded slashes, repeated slashes, double decoding |
| GHSA-jpvv-r467-5p4w (CVE-2026-126210) | Node | "Backslash in the request path is parsed as a path separator, bypassing path-based access control at a reverse proxy"; fixed in 2.1.6 |
| GHSA-9mqv-5hh9-4cgg, GHSA-qv5m-9pm6-hqp3 | Node | WebSocket upgrade: memory leak on an aborted handshake; an unhandled `ECONNRESET` crashes the process |
| GHSA-wwfh-h76j-fc44, GHSA-frvp-7c67-39w9 | Windows | `serve-static` path traversal through `%5C` |
| GHSA-9vqf-7f2p-gf9v (CVE-2026-44456) | All | "`bodyLimit()` can be bypassed for chunked / unknown-length requests"; `hono` < 4.12.16 |
| GHSA-hvrm-45r6-mjfj, GHSA-f23p-vx2j-j53r | Long-lived servers and isolates | `hono/jsx` context and `memo()` shared across requests, "cross-user data disclosure" |

## zod 4.6

19 stable releases in 2026. Per runtime:

| Runtime | What zod does | Source |
| --- | --- | --- |
| Node 26, `bun run` | Object schemas generate a parser with `new Function` when the probe `new F("")` works | `zod/v4/core/util.js:218-234` |
| `bun compile` | The generated parser is interpreted; prebuilt parsers are 15x faster | [../bun/aot-trial.md](../bun/aot-trial.md) |
| Workers | The probe is skipped: `if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) return false;` | `util.js:224-226` |
| Browser | Under a strict CSP the probe still fires a report: "strict CSPs report the caught `new Function` as a `securitypolicyviolation` even though the throw is swallowed". `z.config({ jitless: true })` skips it | `util.js:219-222`; `core.d.ts:69-70` |

- Cloudflare's memory-limit page: "If your Worker uses Zod, use version 4.5.0 or later. Earlier versions use substantially more memory per schema" ([limits](https://developers.cloudflare.com/workers/platform/limits/#memory)).
- Advisory: GHSA-mrhx-c7xc-m3w5 (high, published 2026-10-01), "Zod can exhaust memory while validating oversized constrained collections".
- Hono 5's best-practices page now leads with `defineHandler()` from `hono/handler`, which takes any Standard Schema (zod included) per request target and rejects with 400 before the handler ([best-practices.md](https://github.com/honojs/website/blob/044888451a1e6010ee58ef4777ace9d690a34828/docs/guides/best-practices.md)).

## Drizzle 1.0 `drizzle-orm/postgres`

3 stable and 177 prerelease `drizzle-orm` versions in 2026; `latest` is still 0.45.4.

### Client per runtime

`drizzle-orm/postgres` re-exports `#postgres`, which `package.json` `imports` resolves by condition: `workerd` to `postgres/client/dist/cf.js`, `bun` and `node` to `postgres/client/dist/index.js`. There is no `default` condition.

| Runtime | Transport | Notes |
| --- | --- | --- |
| Node 26, Bun | `node:net` and `node:tls` (`transport-node.js`) | Unix socket through `path` |
| Workers | `connect()` from `cloudflare:sockets`, `secureTransport: "starttls"` when TLS is on (`cf.js:15-37`) | `channelBinding: 'require'` is refused: "the cloudflare:sockets Socket in workerd exposes no certificate API" (`cf.js:52`) |

### Settings that change behaviour

From `postgres/client/dist/types.d.ts` unless cited otherwise.

- `ssl?: boolean | 'require' | 'verify-ca' | 'verify-full' | 'disable' | tls.ConnectionOptions`. Default off: `ssl: config.ssl && config.ssl !== "disable" ? config.ssl : false` (`connection.js:411`). "'require'/true encrypt without verifying; 'verify-ca' verifies the chain but not the hostname; 'verify-full' verifies both" (`transport-node.js:6-7`); `true` sets `rejectUnauthorized: false` (`:14`). A URL with `sslmode=require` maps to `'require'` (`url.js:53-58`).
- `max` defaults to 10 (`pool.js:60`). `idleTimeoutMillis`: "0/omitted = never evict". `acquireTimeoutMillis` defaults to 30,000. `statementTimeout` and `idleInTransactionSessionTimeout` are sent in the startup packet. `txGuard` (default on) throws when the pool is used inside its own transaction, and "Requires AsyncLocalStorage".
- `prepare`: on by default, off when a transaction-mode pooler is detected. "Cloudflare Hyperdrive and Neki keep them too and need no detection: the defaults work through both."
- `decode` and `encode`: "'auto' (default) uses jit where eval is available, else interpreted"; `'jit'` "needs eval — Node/Bun"; `'jit'` on a no-eval runtime throws at client creation (`mapper.js:149-155`).

### Workers: one client per request, through Hyperdrive

- "TCP sockets cannot be created in global scope and shared across requests. You should always create TCP sockets within a handler" ([TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)).
- "Always use Hyperdrive when connecting to a remote PostgreSQL or MySQL database from a Worker… Create a new `Client` on each request. Hyperdrive manages the underlying pool, so client creation is fast" ([best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/)). Cloudflare's postgres.js example sets `max: 5` "due to Workers' limits on concurrent external connections" ([Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/)); each invocation may hold 6 connections waiting for headers ([limits](https://developers.cloudflare.com/workers/platform/limits/#simultaneous-open-connections)).
- Hyperdrive pools in transaction mode: session-level advisory locks are not supported, and wrapping many operations in one transaction to keep `SET` state "will affect the performance and scaling of Hyperdrive" ([connection pooling](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/)).
- Measured (probe 1, local `workerd` 1.20261216.1, `compatibility_date` 2026-12-15): a module-scope `drizzle(url)` passed request 1, failed request 2 with `DrizzleQueryError` caused by "Cannot perform I/O on behalf of a different request… (I/O type: Writable)", and passed request 3. A per-request `drizzle({ connection: { url, max: 1 } })` closed with `ctx.waitUntil(db.$client.end())` passed twice. `new Function` in the Worker threw `EvalError: Code generation from strings disallowed for this context`, so `decode: 'auto'` takes the interpreted path there.

### Measured against real Postgres (probe 4)

Hono + Drizzle `/postgres`, pool `max: 10`, a prepared `select … where id = $1` and a 50-row page; bombardier, 50 connections, 6 s per route after a 3 s warm-up, 3 rounds with rotating order. Medians of 3, load average 5–15 (the containers and the load generator shared the machine). No request failed.

| Route | Node 26 | `bun run` | `bun compile` | `bun compile` no eval |
| --- | ---: | ---: | ---: | ---: |
| `GET /user/42` (1 row), req/s | 41,747 | 45,331 | 46,034 | 46,028 |
| `GET /users` (50 rows), req/s | 13,622 | 19,440 | 20,068 | 23,512 |
| `GET /users` p50 | 3.50 ms | 2.41 ms | 2.31 ms | 1.94 ms |
| Memory after load | 184 MiB | 96 MiB | 53 MiB | 52 MiB |

- Ranges within each cell were within 6% (widest: `bun compile` `/users`, 18,436–20,345).
- `drizzle-orm/bun-sql` (Bun's built-in `SQL`) under `bun run`, same app: `/user/42` 44,076–46,083 against `/postgres` 40,703–45,366; `/users` 17,970–18,281 against 18,161–19,247. Its driver lists quirks: "`timestamp` in `string` mode loses microseconds", "Dates of sessions with a non-ISO `DateStyle` are read as `null`s", and `timestamptz` in `string` mode is unsupported (`bun-sql/postgres/driver.d.ts`).
- Advisory: GHSA-gpj5-g38j-94v9 (CVE-2026-39356, high), "SQL injection via improperly escaped SQL identifiers"; fixed in 0.45.2 and 1.0.0-beta.20.

## Valkey and Redis clients

| Client | Node 26 | Bun 1.5 | `bun compile` | Workers | Source |
| --- | --- | --- | --- | --- | --- |
| `@valkey/valkey-glide` 2.7.0 | Native add-on (Rust core, napi-rs); `engines.node >=20`; glibc 2.17+ or musl 1.2.3+ | Loads | Loads from the executable ([../bun/dependencies.md](../bun/dependencies.md)) | No: Workers run "only JavaScript and WebAssembly" | `package.json`; README L31-L45 |
| `redis` 6.4.0 | `node:net`, `node:tls`, `node:events` (`@redis/client/dist/lib/client/socket.js:6-10`); CommonJS | Works | Works | Works per request through `node:net` over `cloudflare:sockets` (probe 1) | Probe 1 |
| `@upstash/redis` 1.41.1 | HTTP (`fetch`); the root export is `nodejs.mjs` | Same | Same | `@upstash/redis/cloudflare` | `package.json` `exports` |
| `Bun.RedisClient` | — | Built in | Built in | — | [built-ins.md](built-ins.md) |

Defaults that change behaviour:

- **GLIDE:** `requestTimeout` "If not explicitly set, a default value of 250 milliseconds will be used"; `inflightRequestsLimit` defaults to 1,000 (`build-ts/BaseClient.d.ts:448-454`, `:505-512`).
- **`redis` v6:** "You **MUST** listen to `error` events. If a client doesn't have at least one `error` listener registered and an `error` occurs, that error will be thrown and the Node.js process will exit" (README L322-L323). `connectTimeout` 5,000 ms (`socket.js:47`); `socketTimeout` "`undefined` means no timeout"; `commandsQueueMaxLength` unset and `disableOfflineQueue` false, so commands queue while reconnecting (`client/index.d.ts:76-81`).
- **Upstash:** `automaticDeserialization` defaults to `true`: "a stored "123" comes back as the number 123, "true" as true". It retries network errors 5 times with `Math.exp(retryCount) * 50` ms backoff (`chunk-HJPPKKDO.mjs:142-147`), for every command. `enableAutoPipelining` defaults to `true` (`:5343`). Telemetry headers are on unless `enableTelemetry: false` or `UPSTASH_DISABLE_TELEMETRY` (`cloudflare.mjs:50`). `signal` is `AbortSignal | (() => AbortSignal)`; when a static signal is aborted, the client builds a fake `200` response with `result: null` instead of throwing (`chunk-HJPPKKDO.mjs:190-206`); probe 3 shows the effect.
- Measured (probe 1): a module-scope `redis` v6 client on `workerd` passed request 1, failed request 2 with the cross-request I/O error, and hung request 3 until "The Workers runtime canceled this request because it detected that your Worker's code had hung". Per request (connect, command, `ctx.waitUntil(client.close())`) passed.
- Measured (probe 4): 100,000 GETs of a 100-byte value, 100 in flight, one client, median of 5 batches, two passes in opposite order: GLIDE 295k–300k ops/s on both runtimes; `redis` v6 306k–371k on Node and 310k–399k on Bun; `Bun.RedisClient` 315k–326k. Load average 8–11.

## TanStack Start, Router and Query

273 stable `@tanstack/react-start` releases in 2026.

| Runtime | Build and entry | Source |
| --- | --- | --- |
| Workers | `@cloudflare/vite-plugin` with `cloudflare({ viteEnvironment: { name: 'ssr' } })`, `wrangler.jsonc` `"main": "@tanstack/react-start/server-entry"`. Deploy from the generated `.wrangler/deploy/config.json`; "Forcing Wrangler to read the source config bypasses that redirect" | [hosting.md](https://github.com/TanStack/router/blob/@tanstack/react-start@1.170.1/docs/start/framework/react/guide/hosting.md) |
| Node | `nitro/vite` plugin, then `node .output/server/index.mjs`; "still under active development" | Same |
| Bun | `nitro({ preset: 'bun' })`, or the reference `server.ts` over `Bun.serve` (no `idleTimeout` set) | Same |

- The hosting page's `wrangler.jsonc` example uses `"compatibility_date": "2025-09-02"`. Cloudflare: "Keep your compatibility date current"; `nodejs_compat` is on by default from 2026-08-04 ([best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/), [built-ins.md](built-ins.md)).
- In dev the Cloudflare plugin runs the Worker "inside a local `workerd` process, which closely matches the runtime APIs and behavior of deployed Workers" ([Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/)).
- Import protection is on by default: `*.server.*` files and `@tanstack/react-start/server` are denied in the client environment; violations are `'mock'` (warn) in dev and `'error'` in build ([import-protection.md](https://github.com/TanStack/router/blob/@tanstack/react-start@1.170.1/docs/start/framework/react/guide/import-protection.md)).
- Query: "Create the client inside `getRouter`, not at module scope. Start creates a router for each SSR request. A process-wide QueryClient could reuse one reader's cached data in another reader's HTML" ([tanstack-query.md](https://github.com/TanStack/router/blob/@tanstack/react-start@1.170.1/docs/start/framework/react/guide/tanstack-query.md)).
- Advisories: GHSA-qx66-fv34-fjm8 (critical, 2026-10-15), "Unauthenticated reflected XSS in TanStack Start server-function responses", fixed in `@tanstack/start-server-core` 1.169.39 (installed: 1.169.46); GHSA-g7cv-rxg3-hmpx (critical, 2026-05-12), "Malware in @tanstack/* packages exfiltrates cloud credentials, GitHub tokens, and SSH keys"; GHSA-9m65-766c-r333 (medium), server-function deserialization could invoke a sibling server function.

### Where TanStack's and Cloudflare's docs disagree

| Says | Actually |
| --- | --- |
| TanStack env guide: "On Cloudflare Workers… module-level `process.env.X` reads run before the env exists and evaluate to `undefined` even on the server" ([environment-variables.md L8](https://github.com/TanStack/router/blob/@tanstack/react-start@1.170.1/docs/start/framework/react/guide/environment-variables.md)) | Cloudflare: with `nodejs_compat`, `nodejs_compat_populate_process_env` is the default from 2025-04-01 and its own example reads `process.env.LOG_LEVEL` at module scope ([flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)). Probe 1 on `workerd`: a module-scope `process.env.PROBE_VAR` read returned the `vars` value. Cloudflare still warns that a client built at module scope from a secret keeps the old value after the secret changes ([bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/)) |

## Vite 8

56 stable releases in 2026.

- `build.target` default: "'baseline-widely-available' - transpile targeting browsers that are included in the Baseline Widely Available on 2026-01-01. (Chrome 111+, Edge 111+, Firefox 114+, Safari 16.4+)… Note this only handles syntax transformation and does not cover polyfills" (`vite/dist/node/index.d.ts:2907-2913`).
- Advisories: 24 for `vite` since 2025-01-01, most on the dev server's `server.fs` checks. GHSA-p4f5-76q4-ffq7 (critical, 2026-12-16), "Network-exposed development server permits remote code execution", affects 8.0–8.1.6, 8.2.0–8.2.4 and 8.3.0–8.3.6; 8.4.4 is outside every range.

## Workers code patterns Cloudflare states

From [Workers best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/), fetched 2026-12-20:

- "Do not store request-scoped state in global scope… This causes cross-request data leaks, stale state, and "Cannot perform I/O on behalf of a different request" errors."
- "Always await or waitUntil your Promises"; it recommends `@cloudflare/oxlint-config` for `typescript/no-floating-promises`. Destructuring `ctx` "loses the `this` binding and throws "Illegal invocation"".
- "Do not use passThroughOnException as error handling… it hides bugs."
- `@cloudflare/oxlint-config` 0.4.0 (2026-12-23) has no Workers-specific rules: it spreads `@nkzw/oxlint-config` and turns on `no-eval`, `typescript/no-floating-promises`, `typescript/unbound-method`, `typescript/no-unsafe-*` and others (`index.js:49-92`).

## Not determined

- Hosted Workers were not run. Probe 1 used local `workerd` through `wrangler dev`; Cloudflare documents the same cross-request error in production, but not whether a pooled socket fails on every second request there.
- Hyperdrive was not run: whether Drizzle `/postgres`'s pipelining, binary parameters and named prepared statements behave through it as the `prepare` doc comment says.
- Linux and the glibc container image: all timings are macOS on one machine shared with the containers and the load generator (load average 5–15).
- Node 26 with `--disallow-code-generation-from-strings`, and Node 26 SEA: not measured.
- Whether `Temporal` and other ES2026 globals are in Vite 8's baseline browsers. Vite transforms syntax only, so a browser bundle that uses them needs them from the browser or a polyfill; browser support was not checked.
- GLIDE on Bun: GLIDE's README does not state it as supported; it loaded and ran GETs in probe 4.
- `@upstash/redis` against a real Upstash endpoint: probe 3 used a fake endpoint that returns `{"result":"real"}`.

## Reproduce

<details>
<summary>Probe 1: workerd</summary>

`wrangler.jsonc`: `{ "name": "per-runtime-probe", "main": "src/worker.ts", "compatibility_date": "2026-12-15", "vars": { "PROBE_VAR": "from-vars" } }`

```ts
// src/worker.ts
import { Hono } from "hono";
import { drizzle } from "drizzle-orm/postgres";
import { sql } from "drizzle-orm";
import { createClient } from "redis";

const PG = "postgres://postgres:<password>@127.0.0.1:54329/postgres";
const VK = "redis://127.0.0.1:63799";
const moduleEnv = process.env.PROBE_VAR ?? "undefined";
const globalDb = drizzle(PG);
let globalRedis: ReturnType<typeof createClient> | undefined;

const app = new Hono();
app.get("/env", (c) => c.json({ moduleScope: moduleEnv, inHandler: process.env.PROBE_VAR ?? "undefined" }));
app.get("/pg-global", async (c) => c.json({ ok: true, r: await globalDb.execute(sql`select 1`) }));
app.get("/pg-local", async (c) => {
  const db = drizzle({ connection: { url: PG, max: 1 } });
  try { return c.json({ ok: true, r: await db.execute(sql`select 1`) }); }
  finally { c.executionCtx.waitUntil(db.$client.end()); }
});
app.get("/redis-local", async (c) => {
  const client = createClient({ url: VK }); client.on("error", () => {}); await client.connect();
  try { await client.set("k", "v"); return c.json({ ok: true, v: await client.get("k") }); }
  finally { c.executionCtx.waitUntil(client.close()); }
});
app.get("/redis-global", async (c) => {
  if (globalRedis === undefined) { globalRedis = createClient({ url: VK }); globalRedis.on("error", () => {}); await globalRedis.connect(); }
  return c.json({ ok: true, v: await globalRedis.get("k") });
});
app.onError((err, c) => c.json({ ok: false, error: String(err), cause: String((err as Error).cause ?? "") }, 500));
export default app;
```

```sh
wrangler dev --ip 127.0.0.1 --port 38787
for p in env pg-local pg-local pg-global pg-global pg-global redis-local redis-local redis-global redis-global redis-global; do curl -s --max-time 10 127.0.0.1:38787/$p; echo; done
```

</details>

<details>
<summary>Probe 2: Bun idle timeout on SSE</summary>

```ts
// sse.ts, run with MODE=default|idle30|timeout0 PORT=... bun sse.ts
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { getBunServer } from "@hono/bun";
const mode = process.env.MODE ?? "default";
const app = new Hono();
app.get("/sse", (c) => {
  if (mode === "timeout0") getBunServer(c)?.timeout(c.req.raw, 0);
  return streamSSE(c, async (s) => { await s.writeSSE({ data: "first" }); await s.sleep(16_000); await s.writeSSE({ data: "second" }); });
});
const port = Number(process.env.PORT);
export default mode === "idle30" ? { port, fetch: app.fetch, idleTimeout: 30 } : { port, fetch: app.fetch };
```

The Node variant serves the same route with `serve({ fetch: app.fetch, port })` from `@hono/node-server`. Client: `curl -s -N --max-time 25 http://127.0.0.1:$PORT/sse`.

</details>

<details>
<summary>Probe 3: Upstash static against per-call signal</summary>

A `node:http` server answers after 1 s with `{"result":"real"}`, or an array of them on `/pipeline`. Clients: `new Redis({ url, token, enableTelemetry: false })`, then the same with `signal: AbortSignal.timeout(300)`, with `signal: () => AbortSignal.timeout(300)`, and with a static signal plus `enableAutoPipelining: false`; each calls `get("k")`, then `get` again and `set("lock", "1", { nx: true })`. Run with `node upstash-signal.ts` (Node 26 type stripping).

</details>

<details>
<summary>Probe 4: load</summary>

```ts
// svc-app.ts
import { Hono } from "hono";
import { drizzle } from "drizzle-orm/postgres";
import { pgTable, integer, text, boolean, doublePrecision, timestamp, jsonb } from "drizzle-orm/pg-core";
import { eq, gt, sql } from "drizzle-orm";
const users = pgTable("users", {
  id: integer("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull(), age: integer("age").notNull(),
  active: boolean("active").notNull(), score: doublePrecision("score").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(), meta: jsonb("meta").notNull(),
});
const db = drizzle({ connection: { url: "postgres://postgres:<password>@127.0.0.1:54329/postgres", max: 10, ssl: false } });
const byId = db.select().from(users).where(eq(users.id, sql.placeholder("id"))).prepare("user_by_id");
const page = db.select().from(users).where(gt(users.id, sql.placeholder("after"))).orderBy(users.id).limit(50).prepare("users_page");
export const app = new Hono();
app.get("/health", (c) => c.json({ ok: true }));
app.get("/user/:id", async (c) => c.json((await byId.execute({ id: Number(c.req.param("id")) }))[0] ?? null));
app.get("/users", async (c) => c.json(await page.execute({ after: 100 })));
```

- Bun entry: `Bun.serve({ port, fetch: app.fetch, idleTimeout: 30 })`; Node entry: `serve({ fetch: app.fetch, port })`, run as `node svc-node.ts`.
- Builds: `bun compile svc-bun.ts --outfile out/svc-aot` and `bun compile svc-bun.ts --disallow-code-generation-from-strings --outfile out/svc-noeval` (65.3 MB each; "3 regular expressions in hono are compiled at run time").
- Seed: 1,000 rows through `generate_series`. Load: `bombardier -c 50 -d 3s` warm-up on `/user/42`, then `-d 6s -l -o json` per route; 3 rounds, order rotated.
- `bun-sql` variant: the same file with `drizzle-orm/bun-sql` and `tls: false`.
- KV: `kv.ts` runs 100,000 GETs, 100 in flight, and prints the median of 5 batches after one warm-up batch, for `CLIENT=glide|redis` on Node and Bun and `CLIENT=bun` on Bun.

</details>
