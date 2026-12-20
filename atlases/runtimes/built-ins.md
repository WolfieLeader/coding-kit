# Built-ins, security and limits

What Node 26, Bun 1.5 and Cloudflare Workers each ship with no package installed, how each one restricts code, and the limits a Workers deployment runs under. Checked on 2026-12-20.

- **Node:** 26.15.0, from the docs at [nodejs.org/docs/v26.15.0/api](https://nodejs.org/docs/v26.15.0/api/) and the [v26 changelog](https://github.com/nodejs/node/blob/v26.15.0/doc/changelogs/CHANGELOG_V26.md). Globals were checked on the installed binary.
- **Bun:** 1.5.0, from the `docs/` folder at tag [`bun-v1.5.0`](https://github.com/oven-sh/bun/tree/bun-v1.5.0/docs). Globals were checked on the darwin-arm64 binary.
- **Workers:** the pages on [developers.cloudflare.com](https://developers.cloudflare.com/workers/), fetched on 2026-12-20, and the `workerd` source at release `v1.20261217.1`. Cells assume a `compatibility_date` of 2026-12-20, which turns on `nodejs_compat` and Temporal.

## Engines and releases

| | Node 26 | Bun 1.5 | Workers |
| --- | --- | --- | --- |
| Engine | V8 14.6.202.34 | JavaScriptCore, "developed by Apple for Safari" ([runtime/index.mdx L10](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/index.mdx#L10)) | V8 isolates ([security model](https://developers.cloudflare.com/workers/reference/security-model/)) |
| Release | 26.15.0 | 1.5.0 | `workerd` 1.20261217.1, published 2026-12-18 |
| Support | Active LTS "Lithium"; maintenance from 2027-10-20; end of life 2029-04-30 ([nodejs/Release](https://github.com/nodejs/Release)) | None found: a search of the 1406 docs pages for `LTS`, `long-term support` and `support policy` matched only an install command | A `compatibility_date` pins behaviour; "The Workers runtime will support old compatibility dates forever" ([compatibility dates](https://developers.cloudflare.com/workers/configuration/compatibility-dates/)) |

## Built-ins

| Job | Node 26 | Bun 1.5 | Workers |
| --- | --- | --- | --- |
| Run TypeScript | Type stripping, on by default. Errors on enums, namespaces with runtime code and parameter properties; ignores `tsconfig.json` ([typescript](https://nodejs.org/docs/v26.15.0/api/typescript.html#type-stripping)) | Transpiles every file before running it, with no config ([runtime/index.mdx L27](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/index.mdx#L27)) | Wrangler bundles with esbuild before upload ([bundling](https://developers.cloudflare.com/workers/wrangler/bundling/)) |
| Type check | None: "no type checking is performed" | `bun check`: "the same errors as `tsc` from TypeScript 7.1" ([runtime/check.mdx L6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/check.mdx#L6)) | None. The docs pair `wrangler types` with `tsc` ([TypeScript](https://developers.cloudflare.com/workers/languages/typescript/)) |
| Test runner | `node:test`, stable. Coverage is 1 - Experimental ([test](https://nodejs.org/docs/v26.15.0/api/test.html)) | `bun test`, Jest-compatible; `"vitest"` is a built-in module ([test/writing-tests.mdx L493](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/test/writing-tests.mdx#L493)) | None built in. The `@cloudflare/vitest-plugin` package runs Vitest inside `workerd` ([Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)) |
| Package manager | npm 11.21.3. Corepack is no longer shipped, since 25.0.0 ([changelog](https://github.com/nodejs/node/blob/v26.15.0/doc/changelogs/CHANGELOG_V25.md#25.0.0)) | `bun install`, writes `bun.lock` ([pm/cli/install.mdx L39](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/pm/cli/install.mdx#L39)) | None. Wrangler bundles from `node_modules` |
| One executable | `node --build-sea`, 1.1 - Active development: one script plus an optional V8 code cache; no ahead-of-time compile ([SEA](https://nodejs.org/docs/v26.15.0/api/single-executable-applications.html)) | `bun compile`, short for `bun build --compile --aot` ([compiler/aot.mdx L76](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/compiler/aot.mdx#L76)) | Not on hosted Workers. Self-hosted `workerd compile` writes a binary |
| HTTP server | `node:http` and `node:http2`. No `fetch`-style `Request` to `Response` server | `Bun.serve` ([runtime/http/server.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/server.mdx)) | The `fetch` handler. `node:http` `createServer` runs through `httpServerHandler` ([node:http](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/)) |
| WebSocket server | None. The `WebSocket` client is stable ([globals](https://nodejs.org/docs/v26.15.0/api/globals.html#class-websocket)) | In `Bun.serve`, with publish and subscribe ([runtime/http/websockets.mdx L6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/http/websockets.mdx#L6)) | `WebSocketPair`; Durable Objects can sleep while idle with `ctx.acceptWebSocket()` ([WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)) |
| PostgreSQL, MySQL | None in the module index | `Bun.SQL`: PostgreSQL, MySQL, MariaDB and SQLite ([runtime/sql.mdx L3](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/sql.mdx#L3)) | TCP `connect()`, with Hyperdrive for pooling; the docs name `pg` and `mysql2` ([Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/)) |
| SQLite | `node:sqlite`, 1.2 - Release candidate ([sqlite](https://nodejs.org/docs/v26.15.0/api/sqlite.html)) | `bun:sqlite` ([runtime/sqlite.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/sqlite.mdx)) | D1, 10 GB per database on Paid; Durable Objects storage, 10 GB per object ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)) |
| Redis | None | `Bun.redis` ([runtime/redis.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/redis.mdx)) | None. The docs show Upstash's HTTP client ([Upstash](https://developers.cloudflare.com/workers/databases/third-party-integrations/upstash/)) |
| S3 storage | None | `Bun.s3`, for S3-compatible services ([runtime/s3.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/s3.mdx)) | R2 binding, with "extensions and semantic differences from the S3 API" ([R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)) |
| Password hashing | `crypto.argon2` (since 24.7.0), `scrypt`, `pbkdf2`. No bcrypt ([crypto](https://nodejs.org/docs/v26.15.0/api/crypto.html#cryptoargon2algorithm-parameters-callback)) | `Bun.password`: argon2id by default, or bcrypt; PHC strings for argon2 ([runtime/hashing.mdx L32-L46](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/hashing.mdx#L32-L46)). Also `crypto.argon2` | PBKDF2 and scrypt. "`argon2` and `argon2Sync` are not supported" ([node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/)). `workerd` caps PBKDF2 at 100,000 iterations ([limit-enforcer.h L28, L84-L92](https://github.com/cloudflare/workerd/blob/v1.20261217.1/src/workerd/io/limit-enforcer.h#L84-L92)) |
| Processes, shell | `node:child_process`. No shell of its own: the `shell` option runs `/bin/sh` | `Bun.spawn`, and `Bun.$` for shell scripts ([runtime/shell.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/shell.mdx)) | None. `node:child_process` is a "non-functional stub" ([Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)) |
| Native code | Node-API 10, stable. `node:ffi` is on by default since 26.9.0 and 1 - Experimental ([ffi](https://nodejs.org/docs/v26.15.0/api/ffi.html)) | Node-API: "most existing Node-API extensions work". `bun:ffi` is experimental: "Do not rely on it in production" ([runtime/ffi.mdx L7](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/ffi.mdx#L7)) | None: "only JavaScript and WebAssembly", and WebAssembly only as precompiled modules ([security model](https://developers.cloudflare.com/workers/reference/security-model/)) |
| Threads | `node:worker_threads`. The global Web `Worker` needs `--experimental-web-worker` | `Worker`, "still experimental" ([runtime/workers.mdx L7](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/workers.mdx#L7)) | None: "no access to concurrency (for example, multi-threading)" |
| Scheduled jobs | None in the module index | `Bun.cron` ([runtime/cron.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/cron.mdx)) | Cron Triggers: 5 per account on Free, 1,000 on Paid ([limits](https://developers.cloudflare.com/workers/platform/limits/)) |
| Reload on change | `--watch`, stable | `--watch` restarts the process; `--hot` reloads code in place ([runtime/watch-mode.mdx L8-L9](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/watch-mode.mdx#L8-L9)) | `wrangler dev` runs `workerd` locally and watches files |
| Env and secrets | `--env-file` and `process.loadEnvFile()`, stable | Reads `.env` files on its own ([runtime/environment-variables.mdx L6](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/environment-variables.mdx#L6)). `Bun.secrets` stores credentials in the OS keychain and is "new and experimental" | Bindings on `env`; `wrangler secret put` ([environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)) |
| Debugger | `--inspect` and `node inspect` | `--inspect`, over the WebKit Inspector Protocol | `wrangler dev`, then `D` for DevTools; `wrangler tail` for production logs |
| Node.js APIs | All of them | 45 module sections on its compatibility page: 28 fully implemented, 16 partly, 1 not (`node:sea`) ([runtime/nodejs-compat.mdx](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/nodejs-compat.mdx)) | 32 rows on its compatibility page: 25 supported, 7 partly, including `console`, `dns` and `tls` ([Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). On by default from compatibility date 2026-08-04 |
| `Temporal` | On by default since 26.0.0 | A global (`typeof Temporal` is `object`) | On by default from compatibility date 2026-12-01 ([flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)) |

## Security

| | Node 26 | Bun 1.5 | Workers |
| --- | --- | --- | --- |
| Permission model | `--permission`, stable. Grants for file reads and writes, network (since 25.0.0), child processes, workers, add-ons and FFI ([permissions](https://nodejs.org/docs/v26.15.0/api/permissions.html)) | None found: a search of the 1406 docs pages for `permission model`, `--allow-net`, `--allow-read` and `--allow-fs` matched nothing | "Cloudflare APIs define exactly what a Worker can and cannot do". "Workers does not allow any access to the local filesystem"; `node:fs` is an in-memory file system ([security model](https://developers.cloudflare.com/workers/reference/security-model/)) |
| Code from strings | Allowed. `--disallow-code-generation-from-strings` refuses `eval` and `new Function`, and "does not affect the Node.js `node:vm` module" ([cli](https://nodejs.org/docs/v26.15.0/api/cli.html#--disallow-code-generation-from-strings)) | Allowed. The same flag matches Node's; `=strict` refuses "Every way a string becomes code in the process" ([runtime/code-generation-from-strings.mdx L7-L10](https://github.com/oven-sh/bun/blob/bun-v1.5.0/docs/runtime/code-generation-from-strings.mdx#L7-L10)) | Always refused: `eval()`, `new Function`, `WebAssembly.compile` and `instantiate` with a buffer ([web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/)). `new Function` threw in `wrangler dev` 4.176.0 on its bundled `workerd` 1.20261216.1, on 2026-12-20 |
| Isolation | One process, full OS access unless `--permission` is set | One process, full OS access | V8 isolates, inside a process sandbox that uses Linux namespaces and `seccomp`. "Miniflare is not a hardened sandbox", and that applies to `wrangler dev` ([local development](https://developers.cloudflare.com/workers/local-development/)) |

## Workers limits

From [developers.cloudflare.com/workers/platform/limits](https://developers.cloudflare.com/workers/platform/limits/) on 2026-12-20. Paid starts at $5 a month ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)).

| Limit | Free | Paid |
| --- | --- | --- |
| CPU time per HTTP request | 10 ms | 5 min (default: 30 seconds) |
| Memory per isolate | 128 MB | 128 MB |
| Worker size, uncompressed | 64 MiB | 64 MiB |
| Startup: parse and run the global scope | 1 second | 1 second |
| Subrequests per request | 50 | 10,000 (up to 10M) |
| Connections waiting for headers at once | 6 | 6 |
| Environment variables | 64, 5 KB each | 128, 5 KB each |
| Requests | 100,000 a day | No limit |
| Duration of an HTTP request | No limit | No limit |
| `ctx.waitUntil` after the response | Up to 30 s | Up to 30 s |
| URL | 16 KB | 16 KB |
| Request and response headers | 128 KB in total | 128 KB in total |

## Not checked

- Whether hosted Workers enforce the 100,000-iteration PBKDF2 cap. It is `workerd`'s default, and no Cloudflare docs page states the production limit. Standalone `workerd` sets none ([single-tenant-policy.h L122-L124](https://github.com/cloudflare/workerd/blob/v1.20261217.1/src/workerd/server/factory/single-tenant-policy.h#L122-L124)).
- WebSocket connection limits on Workers, Hyperdrive's Free quota, and D1 per-query limits.
- Windows behaviour of any runtime.
