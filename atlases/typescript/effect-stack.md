# Effect 4.2.1 stack: modules, runtimes, HTTP, UI, monorepos

What each part of Effect 4.2.1 does, where it runs, how its HTTP server and client compare with Hono and `fetch`, what `effect/ui` is, and what changes in a monorepo. Facts only, dated 2026-12-20. The HTTP server was run on Node 26, Bun 1.5 and local `workerd` ([Measured](#measured)); the rest was read from code, docs and manifests.

- **Effect source:** tag `effect@4.2.1`, commit `97bb35b0d030a3423dd7ddb3517adfe7a1e4592b`. All `@effect/*` packages in that tree are 4.2.1. `@effect/tsgo` lives in a separate repo; the kit has 0.78.0 installed, and 0.79.0 is the latest on npm.
- **Hono:** `hono@5.0.3` (npm `latest`), git tag `v5.0.3`, commit `046600606d8022e313104beba4afcc04a25ec2d3`. Also `@hono/node-server@2.1.13` and `@hono/zod-validator@0.9.1`.
- **npm release dates for `effect`:** 4.0.0 on 2026-10-01, 4.1.0 on 2026-10-29, 4.2.0 on 2026-12-02, 4.2.1 on 2026-12-06 (`npm view effect time`). The repository field is `Effect-TS/effect`, directory `packages/effect`.
- **Installed code checked:** `effect@4.2.1` in the kit's `node_modules`. In a scratch folder, installed with `--ignore-scripts`: `@effect/platform-{node,bun,browser,cloudflare}` and `@effect/vitest`, all 4.2.1. The `@stability` tags in the installed `dist/*.d.ts` match the tagged source (17 modules spot-checked).
- **Kit citations:** `src/...:line` in `kits/typescript/coding-kit` at kit commit `c22e0fc`.
- **Method:** code, docs and manifests were read. Sections 1 to 6 are traced, not run. The [Measured](#measured) section was run.

What the stability tags mean, per [MIGRATION.md#L46-L51](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/MIGRATION.md#L46-L51):

| Tag | Promise |
| --- | --- |
| `stable` (or no tag) | Strict semver. |
| `unstable` | New features in patches; breaking changes in minors. |
| `experimental` | Breaking changes in patches. |

Modules in packages other than `effect` are all `unstable` for now. Effect's CHANGELOG says that `effect/ui` "may receive breaking changes in patch releases" ([CHANGELOG.md#L242](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/CHANGELOG.md#L242)).

---

## 1. Module catalog (`effect` 4.2.1)

`effect` has **no runtime dependencies**. Its only `sideEffects` entry is `SchemaJITCompiler/enable` ([package.json#L28-L31](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/package.json#L28-L31)). The installed `package.json` agrees, and the `exports` map has 56 keys.

The "Module stability" column comes from the first `@stability` tag in each public module file's header (found with `rg`; `internal/` and `index.ts` excluded).

| Import | Job | Module stability | Runtimes / needs | Builds code from strings | Kit pick for the same job today | Cite |
| --- | --- | --- | --- | --- | --- | --- |
| `effect` root (Effect, Layer, Context, Schema, DateTime, Config, Redacted, Logger, Schedule, Stream…) | Core | 121 stable, 23 unstable, 6 experimental. Stable: `Schema`, `Effect`, `Layer`, `DateTime`, `Config`, `Redacted`. Unstable: `FileSystem`, `Path`, `Terminal`, `Stdio`. | Any runtime. Uses `process.getBuiltinModule("node:async_hooks").AsyncResource` only if it exists. On Workers, where timers can throw at module load, the scheduler falls back to a microtask. | No | `effect` layer; `dates` = DateTime; `logging` = Effect.log | [effect.ts#L525-L531](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/internal/effect.ts#L525-L531), [Scheduler.ts#L165-L190](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Scheduler.ts#L165-L190), kit `src/oxlint/picks.ts:203`, `:211` |
| `Schema` from `"effect"` | Validation and codecs | stable | Any runtime | Uses the interpreter. The JIT runs only after `import "effect/schema/SchemaJITCompiler/enable"`. | **schema = zod 4.6.6+**. The kit bans only the v3 package `@effect/schema`. | kit `picks.ts:5-35`, `layers.ts:95-98`; [enable.ts#L1-L13](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/schema/SchemaJITCompiler/enable.ts#L1-L13) |
| `effect/schema` (SchemaAOTCompiler, SchemaJITCompiler, SchemaCompiler, Model, VariantSchema) | Decoder compilers; model variants | 8 unstable | Any runtime | `SchemaJITCompiler` calls `globalThis.Function("ast","R","resolve",source)`. It probes support first and falls back to the interpreter when blocked. `SchemaAOTCompiler` emits static modules. | The kit bans `SchemaJITCompiler` in `workers` and `bunCompile`, and ships `coding-kit effect-prebuild`. | [SchemaJITCompiler.ts#L20-L49](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/schema/SchemaJITCompiler.ts#L20-L49), [SchemaAOTCompiler.ts#L1-L7](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/schema/SchemaAOTCompiler.ts#L1-L7), kit `layers.ts:4-9` |
| `effect/http` (HttpClient, FetchHttpClient, HttpRouter, HttpServer, HttpMiddleware…) | HTTP client and server | 33 unstable; `withCircuitBreaker` and related are experimental | Client: any runtime, via `FetchHttpClient.layer`. Server: a platform package (Node, Bun), or `HttpRouter.toWebHandler` (Workers). | No | **http-client = Effect HttpClient or fetch**; **http-server = Hono 5** | kit `picks.ts:79-104`; [HttpRouter.ts#L1480-L1535](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L1480-L1535) |
| `effect/http-api` (HttpApi, HttpApiBuilder, HttpApiClient, OpenApi, HttpApiScalar, HttpApiSwagger) | Schema-typed API, generated client, OpenAPI 3.1 | 14 unstable | Same as `effect/http` | Server path: no. The Swagger and Scalar layers embed browser JS as strings, loaded lazily. The Swagger string contains `new Function("return this")`, which runs only in the browser. | http-server = Hono 5 | §4 |
| `effect/ui`, `ui/html`, `ui/kit`, `ui/testing` | Elm-style UI: renderer, router, SSR, hydration, headless components | All experimental (123 of 123 public files) | Browser. SSR output is a Web handler. The Vite plugins run in Node at build and dev time. | No | **react / tanstack-start / bundler (Vite 8)** | §5 |
| `effect/sql` | SQL client, migrator, models | 10 unstable | Drivers are separate packages. `@effect/sql-pg` imports `node:net` and `node:tls` and has no `pg` dependency. Others: `@effect/sql-d1`, `@effect/sql-sqlite-do`, … | No | **sql = Drizzle 1.0 rc**. The kit bans the v3 `@effect/sql`. | kit `picks.ts:37`, `layers.ts:120-123`; [PgClient.ts#L1-L6](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/sql/pg/src/PgClient.ts#L1-L6) |
| `effect/rpc` | RPC over HTTP, sockets or workers | 13 unstable | Any runtime, per transport | No | — | header tags |
| `effect/cli` | CLI apps | 14 unstable | Node or Bun; reads `process.cwd()` and `process.platform` | No | — (the `cli` role has no pick) | [Prompt.ts#L673](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cli/Prompt.ts#L673) |
| `effect/cluster`, `effect/workflow` | Durable entities and workflows | 40 and 8 unstable | Node or Bun (SQL plus sockets), or Workers Durable Objects through `@effect/platform-cloudflare` | No | — | [README.md#L1-L5](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/cloudflare/README.md#L1-L5) |
| `effect/ai`, `effect/chat` | LLM clients, MCP, chat bots | ai: 24 unstable, 5 experimental. chat: 11 unstable | HttpClient plus the `@effect/ai-*` and `@effect/chat-*` provider packages | No | — | header tags |
| `effect/crypto` | Digest, Mac, Signature, Kdf, Password (PHC strings) | 13 unstable | WebCrypto layers run anywhere. Argon2id needs `NodeCrypto.layerKdf` (Node 24.7+, Bun 1.4); WebCrypto has no Argon2. | No | **passwords = `@node-rs/argon2`** | [Kdf.ts#L10-L16](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/crypto/Kdf.ts#L10-L16), [Password.ts#L20-L22](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/crypto/Password.ts#L20-L22), kit `picks.ts:194` |
| `effect/jose` | JWK, JWKS, JWS, JWE, JWT with Schema-typed claims | 6 unstable | Any runtime, through `effect/crypto` WebCrypto | No | **jose = `jose` v6** | [index.ts#L1-L18](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/jose/index.ts#L1-L18), kit `picks.ts:186` |
| `effect/observability` | OTLP traces, logs and metrics; Prometheus | 9 unstable | Any runtime, through HttpClient | No | logging = Effect.log. The kit allow-lists this module by default. | kit `src/oxlint/effect-diagnostics.ts:9` |
| `effect/persistence` | KeyValueStore, PersistedQueue, caches | 8 unstable, 1 experimental | Layers for memory, FileSystem, SQL and Web Storage. No Cloudflare KV layer in 4.2.1. | No (`redis.eval` runs Lua on the Redis server) | valkey (partly) | [KeyValueStore.ts#L376](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/persistence/KeyValueStore.ts#L376), [PersistedQueue.ts#L834](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/persistence/PersistedQueue.ts#L834) |
| `effect/encoding` | Base64, Hex, CSV, YAML, TOML, XML, Zip, Tar, SSE… | 4 stable, 11 unstable, 2 experimental | Any runtime | No | — | header tags |
| `effect/reactivity` | Invalidation keys behind Atom and queries | 8 unstable | Any runtime | No | react-data = TanStack Query (closest job) | header tags |
| `effect/process` | Child processes | 3 unstable | Node or Bun, through a platform `ChildProcessSpawner` | No | — | [NodeServices.ts#L42-L49](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeServices.ts#L42-L49) |
| `effect/socket`, `effect/net`, `effect/workers` | WebSocket and TCP; DNS and IP; worker threads | socket: 2 unstable, 1 experimental. net: 3 unstable, 3 experimental. workers: 5 unstable | The global WebSocket layer runs anywhere. Servers, DNS and workers need a platform package. | No | — | [Socket.ts#L880](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/socket/Socket.ts#L880) |
| `effect/testing` | TestClock, TestConsole, TestSchema | 1 stable, 3 unstable | `TestSchema` imports `node:assert` | No | **test-runner = Vitest**, plus `@effect/vitest` (peer `vitest >=5 <6`) | [TestSchema.ts#L17](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/testing/TestSchema.ts#L17) |
| `effect/eventlog`, `effect/devtools`, `effect/graphql`, `effect/protobuf` | Event sourcing; devtools; GraphQL client; protobuf | eventlog and devtools: unstable. graphql: 7 experimental. protobuf: 5 experimental (since 4.1.5) | Any runtime | No | — | header tags |

### Kit gates vs actual tags (Says / Actually)

| Kit says | Actually | Cite |
| --- | --- | --- |
| `unstableApiUsage` guards "experimental Effect 4 modules … such as `effect/ui`". | `effect/ui` is tagged `experimental`. Effect's language service reports experimental APIs under a separate rule, `experimentalApiUsage`, and the kit turns that rule off. So no diagnostic flags `effect/ui` today. `effect/sql` is `unstable`, so it is flagged unless allow-listed. | kit `effect-diagnostics.ts:136-138`, `:528-531`; `@effect/tsgo` 0.78.0 `README.md:94,114,423-424` |
| The `effect` layer is "paired with Zod 4". | No rule bans `Schema` from `"effect"`. Only the v3 package `@effect/schema` is banned. | kit `layers.ts:92-98`, `picks.ts:20` |
| `duplicatePackage`: two versions "give two copies of each service tag and type, which do not match each other". | At runtime, Effect 4 keys services and the Effect protocol by strings. Context and Metric code explicitly accept values "from other copies of effect". Whether the types match: not determined. See §6. | kit `effect-diagnostics.ts:80-83`; [Context.ts#L593](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Context.ts#L593), [core.ts#L32-L57](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/internal/core.ts#L32-L57) |
| `HTTPAPI.md` (Effect's own doc) says to use `HttpApiBuilder.toWebHandler`. | `HttpApiBuilder` has no such export. The example on the same page uses `HttpRouter.toWebHandler`. | [HTTPAPI.md#L4139](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/HTTPAPI.md#L4139), [#L4170](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/HTTPAPI.md#L4170); [HttpApiBuilder.ts#L71](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiBuilder.ts#L71) |

---

## 2. Per-runtime platform matrix (4.2.1)

| Package | Provides | Dependencies and peers | Runtime APIs | Module stability | Cite |
| --- | --- | --- | --- | --- | --- |
| `@effect/platform-node` | `NodeRuntime.runMain` (interrupts on SIGINT and SIGTERM); `NodeHttpServer.layer(createServer, opts)` (http, http2, upgrades); `NodeHttpClient` (`layerUndici`, `layerNodeHttp`, fetch re-export); `NodeServices.layer` (FileSystem, Path, Stdio, Terminal, ChildProcessSpawner); also Socket, SocketServer, Worker, Crypto (`layerKdf`), Dns, Redis, Multipart, ClusterHttp | Deps: `undici ^8.14.0` and `@effect/platform-node-shared` (which pulls `ws ^8.23.1`). Peers: `effect ^4.2.1` and **`redis >=5.1.0 <7.0.0`, not marked optional**. A pnpm install therefore pulled in `redis@6.4.0` plus 4 `@redis/*` packages. | `node:http`, `node:https`, `node:http2`, `ws`, `undici` | 132 unstable, 12 experimental tags | [package.json#L68-L75](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/package.json#L68-L75), [NodeRuntime.ts#L59-L60](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node-shared/src/NodeRuntime.ts#L59-L60), [NodeHttpServer.ts#L897-L909](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpServer.ts#L897-L909) |
| Node requirement | Node.js 22.19 or newer. WebSocket clients use the global `WebSocket`. | — | — | — | [README.md#L11-L13](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/README.md#L11-L13) |
| `@effect/platform-bun` | `BunRuntime.runMain` (the node-shared one); `BunHttpServer.layer` over `Bun.serve`; `BunHttpClient` (FetchHttpClient plus `layerOptions` for `unix`, `tls`, `proxy`); `BunServices.layer`; Worker; Redis (`import("bun")`); Socket; Crypto; Dns | Dep: `@effect/platform-node-shared`. FileSystem, Path, Stdio, ChildProcessSpawner, Socket and Crypto are the shared Node-API code. | `Bun.serve`, Bun Redis, `node:*` | 89 unstable, 19 experimental | [BunHttpServer.ts#L204-L210](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunHttpServer.ts#L204-L210), [BunHttpClient.ts#L1-L21](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunHttpClient.ts#L1-L21), [BunServices.ts#L42-L49](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunServices.ts#L42-L49) |
| `@effect/platform-browser` | `BrowserRuntime.runMain`; `BrowserHttpClient` (fetch re-export plus `layerXMLHttpRequest`); `BrowserKeyValueStore` (localStorage, sessionStorage, IndexedDB); IndexedDb query builder; Worker; Socket; Clipboard; Geolocation; Permissions; Crypto | Peer `effect` only; no deps | DOM, XHR, Web Storage, IndexedDB | 133 unstable | [BrowserHttpClient.ts#L1-L16](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/browser/src/BrowserHttpClient.ts#L1-L16), [BrowserKeyValueStore.ts#L27](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/browser/src/BrowserKeyValueStore.ts#L27) |
| `@effect/platform-cloudflare` | **Not an HTTP adapter.** Effect Cluster on Durable Objects (4 DO classes), `CloudflareWorkflowEngine`, `CloudflarePersistedQueue`, `CloudflareTracer`, plus an Alchemy deploy helper | Deps: `@cloudflare/workers-types ^5.20261128.1` and `@effect/sql-sqlite-do`. Optional peer: `@alchemy.run/cloudflare >=2.0.0-beta.85 <3`. The README says "This package is experimental", and its install line uses the `@rc` tags. | `cloudflare:workers`, Durable Object storage | 54 experimental | [README.md#L1-L11](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/cloudflare/README.md#L1-L11), [package.json#L65-L77](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/cloudflare/package.json#L65-L77) |
| HTTP on Workers (no platform package needed) | `HttpRouter.toWebHandler(layer)` returns `{ handler, ready, dispose }`. Build it **at module scope**. For shared fibers, provide `new Scheduler.MixedScheduler("sync")`. Read bindings from `env` in `cloudflare:workers`. | `effect` only | Web `Request` and `Response` | unstable | [HttpRouter.ts#L1480-L1535](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L1480-L1535), [Scheduler.ts#L207-L216](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Scheduler.ts#L207-L216) |
| Workers `nodejs_compat` | Core does not require it: `AsyncResource` is looked up optionally. **`CloudflareTracer` requires** `AsyncLocalStorage` through `process.getBuiltinModule`, so it needs `nodejs_compat` or `compatibility_date >= 2026-08-04`. Effect's own workerd test of `toWebHandler` uses `nodejs_compat` with a compatibility date of 2026-09-11. | — | — | — | [effect.ts#L525-L531](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/internal/effect.ts#L525-L531), [README.md#L567](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/cloudflare/README.md#L567), [Workerd.test.ts#L29-L30](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/test/ai/McpServer/Workerd.test.ts#L29-L30) |
| Effect CI runtimes | Node 26.12.1 (default), Node 24 (platform-node), **Bun 1.4.5**. There is no Bun 1.5 job, and `bun build --compile` is not mentioned anywhere in packages or ai-docs. | — | — | — | [action.yaml#L31](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/.github/actions/setup/action.yaml#L31), [check.yml#L204-L262](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/.github/workflows/check.yml#L204-L262) |

### Answer by runtime

| Runtime | Packages | Serve | Call HTTP | Run | Notes |
| --- | --- | --- | --- | --- | --- |
| **Node 26** | `effect` + `@effect/platform-node` | `NodeHttpServer.layer(createServer, { port })` | `FetchHttpClient.layer` or `NodeHttpClient.layerUndici` | `Layer.launch(…).pipe(NodeRuntime.runMain)` | Pulls in `undici`, `ws` and (as a peer) `redis`. See [10_basics.ts#L50-L58](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/51_http-server/10_basics.ts#L50-L58) |
| **Bun 1.5** | `effect` + `@effect/platform-bun` | `BunHttpServer.layer({ port })` over `Bun.serve` | `BunHttpClient` or `FetchHttpClient.layer` | `BunRuntime.runMain` | `BunHttpServer` sets Bun's `idleTimeout` to **0** (off) by default (§4). **In a `bun compile` executable:** the only string-built code in `effect` is the opt-in Schema JIT. The router served correctly with `--disallow-code-generation-from-strings=strict` ([Measured](#measured)); Effect's CI runs Bun 1.4.5. |
| **Workers** | `effect` only. Add `@effect/platform-cloudflare` for Cluster, Durable Objects, Workflows or the Tracer, and `@effect/sql-d1` for D1. | `const app = HttpRouter.toWebHandler(layer)` at module scope, then `export default { fetch: (r) => app.handler(r) }` | `FetchHttpClient.layer` | none (a handler) | Run: the router served correctly with `nodejs_compat` and `nodejs_compat_v2` both off ([Measured](#measured)). `CloudflareTracer` needs `nodejs_compat`, or a compatibility date of 2026-08-04 or later. |
| **Browser** | `effect` + `@effect/platform-browser` | — | `FetchHttpClient.layer` or `BrowserHttpClient.layerXMLHttpRequest` | `BrowserRuntime.runMain` | Trace headers are on by default, so a CORS preflight fails unless the target allows `b3` and `traceparent`. Turn them off with `HttpClient.TracerPropagationEnabled` ([FetchHttpClient.ts#L238-L241](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/FetchHttpClient.ts#L238-L241)). |

---

## 3. HttpClient

| Point | Effect `HttpClient` 4.2.1 | Plain `fetch` + `AbortSignal.timeout` | Cite |
| --- | --- | --- | --- |
| Layers per runtime | `FetchHttpClient.layer` runs anywhere. Node: `NodeHttpClient.layerUndici` and `layerNodeHttp`. Bun: `BunHttpClient.layerOptions`. Browser: `layerXMLHttpRequest`. | Global | [FetchHttpClient.ts#L257](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/FetchHttpClient.ts#L257), [NodeHttpClient.ts#L554](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpClient.ts#L554), [#L1034](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpClient.ts#L1034) |
| Default timeout | **None.** `HttpClient.timeout(d)` (since 4.1.0) interrupts the request and fails with a `TransportError` whose cause is a `TimeoutError`. It covers getting the response, not body reads made later. Applied before `retryTransient`, each attempt gets its own budget; after, it bounds the whole loop. `NodeHttpClient` (undici) sets `headersTimeout` to 1 h and `bodyTimeout` to 0 on every request. | You set it per call. Browsers have no default. Node's fetch uses undici, whose `Client` defaults are 300 s for headers and 300 s for body (undici 8.14.1, `lib/dispatcher/client.js:320-321`; the undici version bundled in Node 26 was not checked). | [HttpClient.ts#L1095-L1155](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L1095-L1155), [NodeHttpClient.ts#L221-L222](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpClient.ts#L221-L222) |
| Redirects | With the fetch client, `fetch` follows redirects itself, capped at 20 (undici `lib/web/fetch/index.js:1304`). `HttpClient.followRedirects(n)` (default 10) needs `redirect: "manual"`. On a cross-origin hop it drops `authorization`, `proxy-authorization`, `cookie` and `baggage`. | `redirect: "follow"`, capped at 20; credentials headers are handled per the Fetch spec | [HttpClient.ts#L2175-L2195](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L2175-L2195) |
| Retries | **None by default.** `retry(schedule)`, or `retryTransient`, which retries transport errors, timeouts and statuses 408, 429, 500, 502, 503 and 504, and honors `Retry-After` (`retryAfterAtMost` caps the wait). Also `withCircuitBreaker` (experimental) and `withRateLimiter`. | None | [HttpClient.ts#L978-L999](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L978-L999), [#L2701-L2707](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L2701-L2707), [#L1314](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L1314), [#L1687](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L1687) |
| Non-2xx | Not a failure unless you add `filterStatusOk` or `filterStatus` | Not a failure (`response.ok`) | [HttpClient.ts#L630](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L630) |
| Typed responses | `HttpClientResponse.schemaBodyJson(schema)` and `schemaJson` take an Effect `Schema.Constraint`, **not** a Standard Schema; nothing in `Schema.ts` accepts a zod schema | `await res.json()` and parse by hand | [HttpIncomingMessage.ts#L80-L96](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpIncomingMessage.ts#L80-L96), [HttpClientResponse.ts#L161](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClientResponse.ts#L161) |
| Body size cap | `HttpIncomingMessage.MaxBodySize` defaults to `undefined`. It is read by the Node incoming message and by the Node and Bun servers. `FetchHttpClient.ts` never references it (`rg`). | None | [HttpIncomingMessage.ts#L142-L145](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpIncomingMessage.ts#L142-L145), [NodeHttpIncomingMessage.ts#L153](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpIncomingMessage.ts#L153) |
| Tracing | Adds `traceparent` and `b3` headers and a client span by default | None | [HttpClient.ts#L2342-L2344](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpClient.ts#L2342-L2344) |
| Pattern in Effect's docs | `mapRequest(prependUrl)`, then `filterStatusOk`, `retryTransient` and `schemaBodyJson`, with `FetchHttpClient.layer` provided | — | [10_basics.ts#L29-L96](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/50_http-client/10_basics.ts#L29-L96) |

---

## 4. HTTP server: Effect 4.2.1 vs Hono 5.0.3


### What you write

| Runtime | Effect | Hono |
| --- | --- | --- |
| Node | `HttpApiBuilder.layer(Api).pipe(Layer.provide(Groups), HttpRouter.serve, Layer.provide(NodeHttpServer.layer(createServer, { port })))`, then `Layer.launch(...).pipe(NodeRuntime.runMain)` ([HTTPAPI.md#L72-L82](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/HTTPAPI.md#L72-L82)) | `serve({ fetch: app.fetch, port })` from `@hono/node-server`, which wraps `node:http` `createServer` (`@hono/node-server/dist/index.mjs:1369-1387`; https://hono.dev/docs/getting-started/nodejs) |
| Bun | Swap in `BunHttpServer.layer({ port })` ([BunHttpServer.ts#L1-L15](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunHttpServer.ts#L1-L15)) | `export default app` (https://hono.dev/docs/getting-started/bun) |
| Workers | `HttpRouter.toWebHandler(...)` at module scope, with the sync-scheduler recipe ([HttpRouter.ts#L1482-L1599](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L1482-L1599)). An HttpApi also needs `HttpServer.layerServices`, which brings a no-op FileSystem ([HTTPAPI.md#L4143-L4196](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/HTTPAPI.md#L4143-L4196), [HttpServer.ts#L307-L318](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServer.ts#L307-L318)). | `export default app` (https://hono.dev/docs/getting-started/cloudflare-workers) |

### Security-relevant defaults

| Concern | Effect 4.2.1 | Hono 5.0.3 |
| --- | --- | --- |
| Request body limit | **None by default.** `MaxBodySize` is `undefined` and the body is read uncapped. Once you set it, an oversized body gets an empty 413 ([HttpServerRequest.ts#L667-L672](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServerRequest.ts#L667-L672), [HttpServerError.ts#L110](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServerError.ts#L110)). | **None by default.** `bodyLimit({ maxSize })` is opt-in and returns 413 (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/body-limit/index.ts#L50`). |
| Multipart | `MaxFieldSize` defaults to 10 MiB. Parts, file size and total size are unset ([Multipart.ts#L473-L476](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/Multipart.ts#L473-L476), [#L895-L927](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/Multipart.ts#L895-L927)). | Only `bodyLimit`; anything more is not determined. |
| Decompression | Opt-in `HttpMiddleware.decompression`. It caps the decompressed size at `maxDecompressedSize`, else `MaxBodySize`, else 10 MiB, and returns 415 for unknown codings ([HttpMiddleware.ts#L995-L1040](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L995-L1040)). | Not determined; none found in `dist/middleware`. |
| Node server timeouts | Not set, so Node's defaults apply: `requestTimeout` 300 s, `headersTimeout` 60 s, `keepAliveTimeout` 5 s. Graceful shutdown waits 20 s ([NodeHttpServer.ts#L159-L182](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpServer.ts#L159-L182), [#L225-L230](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpServer.ts#L225-L230)). | Not set either (`@hono/node-server/dist/index.mjs:1376`). |
| Bun idle timeout | **Set to 0 (off) by default.** Bun's own default is 10 s. Effect's docs say servers exposed directly should set it or sit behind a proxy ([BunHttpServer.ts#L142-L159](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunHttpServer.ts#L142-L159), [#L209](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/bun/src/BunHttpServer.ts#L209)). | Bun's 10 s default applies (https://bun.com/docs/runtime/http/server#idletimeout). |
| Per-request timeout | No middleware; you add `Effect` or `Stream` timeouts yourself. | Opt-in `timeout(ms)`, which returns 504 (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/timeout/index.ts#L12`, `#L38`). |
| Unhandled error or defect | **Empty 500**, with no message or stack. A `SchemaError` becomes an empty 400; an unknown route an empty 404 ([HttpServerError.ts#L304-L382](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServerError.ts#L304-L382), [HttpServerRespondable.ts#L89-L98](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServerRespondable.ts#L89-L98)). | 500 with the text `Internal Server Error`, plus `console.error(err)`. `HTTPException` sends its `message` as the body (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/hono-base.ts#L31-L42`, `https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/http-exception.ts#L66-L76`). |
| Validation error body | HttpApi decode failure: **empty 400**. Opt-in `layerProblemDetails()` adds issue details only with `includeDetails: true` ([HttpApiError.ts#L720-L760](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiError.ts#L720-L760), [HttpApiMiddleware.ts#L578-L603](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiMiddleware.ts#L578-L603)). | `@hono/zod-validator` returns `c.json(result, 400)`, the full `safeParse` result with its issues (`@hono/zod-validator/dist/index.mjs:20`). Core `validator` puts the parser's `e.message` in the 400 body for bad FormData (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/validator/validator.ts#L107-L108`). |
| CORS | Opt-in `HttpMiddleware.cors()`. Defaults: `*`, common methods, requested headers echoed back, no credentials ([HttpMiddleware.ts#L591-L640](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L591-L640)). | Opt-in `cors()`. Defaults: `*`, methods including QUERY, requested headers echoed back (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/cors/index.ts#L65-L67`). |
| Secure headers | **No equivalent** (grep finds nothing in `http` or `http-api`). | Opt-in `secureHeaders()`, which turns on HSTS, XFO, nosniff, CORP/COOP and Referrer-Policy (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/secure-headers/secure-headers.ts#L110-L116`). |
| CSRF | **No equivalent** (no `csrf` or `sec-fetch` code). | Opt-in `csrf()`: allows only same-origin `Origin` or `Sec-Fetch-Site`, else 403 (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/csrf/index.ts#L96-L146`). |
| Request logging | **On by default** in `serve` and `toWebHandler`; `disableLogger` turns it off. Logs method, URL without query or hash, and status. Params marked redacted are masked ([HttpRouter.ts#L1455-L1457](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L1455-L1457), [#L1584-L1587](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L1584-L1587), [HttpMiddleware.ts#L220-L262](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L220-L262)). | **Off by default.** Opt-in `logger()` logs the path **including the query string** (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/middleware/logger/index.ts#L65-L69`). |
| Header redaction | `Headers.CurrentRedactedNames`: `authorization`, `cookie`, `set-cookie`, `x-api-key` ([Headers.ts#L503-L512](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/Headers.ts#L503-L512)) | n/a (the logger logs no headers) |
| Path normalisation | On by default: trailing slash ignored, duplicate slashes collapsed, **case-insensitive**, `maxParamLength` 100, `;` ends the path. `FindMyWay.strictConfig` turns this off. The docs warn that the router can resolve a path differently from what a proxy authorised ([FindMyWay.ts#L32-L151](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/FindMyWay.ts#L32-L151)). | Strict by default (`strict ?? true`). Case-sensitivity: not determined (`https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/hono-base.ts#L181`). |
| Effect-only built-ins | `HttpMiddleware.rateLimit`, `xForwardedHeaders` with trusted proxies, `compression` ([HttpMiddleware.ts#L507](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L507), [#L779](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L779), [#L900](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpMiddleware.ts#L900)) | `ip-restriction`, `jwt`, `bearer-auth`, `basic-auth` (`dist/middleware/`) |

### HttpApi vs the Hono ecosystem

| Feature | Effect (first-party, inside `effect`) | Hono |
| --- | --- | --- |
| Typed client | `HttpApiClient.make(api)`, which runs on `HttpClient` ([HttpApiClient.ts#L653-L661](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiClient.ts#L653-L661)) | `hc<AppType>()` from core `hono/client` |
| OpenAPI | `OpenApi.fromApi` (3.1.0); `HttpApiBuilder.layer(api, { openapiPath })` serves it ([OpenApi.ts#L312-L347](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/OpenApi.ts#L312-L347)) | Not in core: `@hono/zod-openapi@1.6.4` (honojs/middleware) or the third-party `hono-openapi@1.6.1` |
| Docs UI | `HttpApiSwagger` (1.98 MB string) and `HttpApiScalar` (5.12 MB string), loaded lazily with `import()` when the layer is built; `HttpApiScalar.layerCdn` uses jsDelivr instead ([HttpApiScalar.ts#L215-L262](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiScalar.ts#L215-L262)) | `@hono/swagger-ui`, `@scalar/hono-api-reference` |
| Auth | `HttpApiSecurity.bearer`, `basic`, `apiKey`. `securitySetCookie` defaults to `secure: true` and `httpOnly: true` ([HttpApiBuilder.ts#L627-L647](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http-api/HttpApiBuilder.ts#L627-L647)) | Core `jwt`, `jwk`, `bearer-auth`, `basic-auth` |

### Strings built into code, stability, dependencies

| Item | Fact | Cite |
| --- | --- | --- |
| Effect server path | No `new Function`, `eval(` or `Function(` call, apart from the browser bundles noted above | grep of `src/http` and `src/http-api` |
| Hono 5.0.3 | None in `hono/dist` or `@hono/node-server/dist`. `RegExpRouter` builds `RegExp` objects, which are not code. | grep of the installed dist; https://nodejs.org/api/cli.html#--disallow-code-generation-from-strings |
| Stability | `effect/http`, `effect/http-api`, `NodeHttpServer` and `BunHttpServer` are all `unstable`. Hono has no stability tags; `hono` 5.0.3 is npm `latest`, needs Node >=22.12 and is ESM only. | [index.ts#L1-L4](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/index.ts#L1-L4) |
| Dependencies | `effect`: none. `hono`: none. `@hono/node-server`: none. Node server stack: `undici` and `ws` (and the `redis` peer). | §2 |
| Router | Effect: `FindMyWay`, a radix tree ported from find-my-way. Hono: `SmartRouter` over `[RegExpRouter, TrieRouter]`. | [FindMyWay.ts#L1-L30](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/FindMyWay.ts#L1-L30), `https://github.com/honojs/hono/blob/046600606d8022e313104beba4afcc04a25ec2d3/src/hono.ts#L26-L33` |

---

## 5. effect/ui (shipped in 4.2.0)

| Topic | Fact | Cite |
| --- | --- | --- |
| Maturity | All 123 public `src/ui` files are `@stability experimental`; so are the host packages. It first shipped in **4.2.0** (2026-12-02), "moved here from the Effect-TS/ui repository". `effect@4.1.7` exports no `./ui`. | [CHANGELOG.md#L430-L441](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/CHANGELOG.md#L430-L441), [#L242](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/CHANGELOG.md#L242), `npm view effect@4.1.7 exports` |
| Model | Elm-style: Schema props, a Model, messages, pure `init`/`update`/`view`. Effects run as Commands, Subscriptions and mounts. Apps are wired with Layers. | [LLMS.md#L436-L457](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/LLMS.md#L436-L457), [Component.ts#L1-L17](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/Component.ts#L1-L17) |
| No JSX | Views use builders (`h.form.on(...).children(...)`). `grep -i jsx` over `src/ui` finds nothing. | [LLMS.md#L55-L94](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/90_ui/01_basics/LLMS.md#L55-L94) |
| Rendering | "Virtual DOM bounded by components": a message re-runs only its component's view. Children re-render when props change (shallow compare). The `Host` is pluggable (DOM, test, native, terminal). | [Renderer.ts#L1-L22](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/Renderer.ts#L1-L22) |
| State | Per-component Model; `UiAtom.share` exposes shared Effect `Atom` state | [UiAtom.ts#L1-L9](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/UiAtom.ts#L1-L9) |
| Router | Typed routes; `Router.memory`, `Router.static` (SSR), `BrowserRouter.layer` and `layerHash` | [Router.ts#L1-L11](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/Router.ts#L1-L11) |
| SSR | `HtmlServer.renderToHtml` waits until in-flight work settles (or a budget runs out), then serialises once; no streaming is documented. `HtmlHydrate.hydrate` adopts the server's nodes. `HtmlServerHttp` serves pages through `HttpRouter`. | [HtmlServer.ts#L1-L18](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServer.ts#L1-L18), [HtmlHydrate.ts#L1-L4](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlHydrate.ts#L1-L4) |
| Build | Vite only for the `HtmlServerVite` and `MarkdownVite` plugins, which import `node:*`. `effect` has no Vite dependency. The examples pin `vite ^8.4.0`. Production output exports a `handler` from `HttpRouter.toWebHandler`. | [HtmlServerVite.ts#L1-L40](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServerVite.ts#L1-L40), [#L150-L156](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServerVite.ts#L150-L156), [#L370-L377](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServerVite.ts#L370-L377), [package.json#L17](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/examples/ui/counter/package.json#L17) |
| Workers and Bun | Workers: documented recipe `WRANGLER_BUILD_CONDITIONS=workerd,worker,browser,production`. `vite build` imports the server entry in Node, so a Workers entry must also import in Node. Bun: `--conditions=production`. No Workers UI example or test exists. | [HtmlServerVite.ts#L62-L90](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServerVite.ts#L62-L90) |
| `ui/kit` | 57 headless, unstyled components (Dialog, Select, Combobox, Menu, Tabs, Toast, DatePicker, VirtualList…). They own ARIA, ids and focus. The docs describe some behaviour "as in Base UI"; whether code was ported is not determined. | [index.ts#L1-L14](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/kit/index.ts#L1-L14), [Dialog.ts#L1-L30](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/kit/Dialog.ts#L1-L30) |
| Testing | `ui/testing`: `Story` (update), `Scene` (view), `Play` (on `TestHost`, no DOM); runner-agnostic. `ui/html/testing`: `HtmlLocator` queries by role and accessible name; `ssr` helpers; `BrowserCase`. Effect's own suite: Vitest with happy-dom, plus Playwright Chromium. | [LLMS.md#L1-L26](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/90_ui/10_testing/LLMS.md#L1-L26), [HtmlLocator.ts#L1-L6](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/testing/HtmlLocator.ts#L1-L6) |
| React interop | No React API. Embedding goes through `BrowserHost.defineElement`, which publishes a custom element. `@effect/atom-react` provides Atom hooks for React, not effect/ui. | [60_publishing-web-components.ts#L1-L20](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/90_ui/07_browser/60_publishing-web-components.ts#L1-L20), [Hooks.ts#L187-L499](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/atom/react/src/Hooks.ts#L187-L499) |
| Sibling packages | `@effect/ui-native` (React Native vocabulary and a Fabric host, without React; peer `vite ^8`), `@effect/ui-opentui` (terminal), `@effect/ui-devtools` | [package.json#L6](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/ui/native/package.json#L6) |
| XSS and CSP | Text and attributes are escaped by default. `javascript:` and `vbscript:` URLs are dropped. Markdown is CommonMark without raw HTML. CSP nonce is supported. No `new Function` or `eval`. Traced, not run: in the browser, `.prop("innerHTML", s)` assigns raw HTML. | [server.ts#L105-L120](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/internal/server.ts#L105-L120), [Html.ts#L67-L77](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/Html.ts#L67-L77), [dom.ts#L1012-L1023](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/internal/dom.ts#L1012-L1023) |
| Size and browsers | No size numbers or browser baseline are stated. CI compares UI bundle size on each PR. | [check.yml#L142-L157](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/.github/workflows/check.yml#L142-L157) |
| tsconfig | Needs `strict` and `exactOptionalPropertyTypes` | [LLMS.md#L11-L13](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/ai-docs/src/90_ui/01_basics/LLMS.md#L11-L13) |

---

## 6. Monorepos

| Topic | Fact | Cite |
| --- | --- | --- |
| Version lockstep | All packages "are released together with synchronized versions". The `@effect/*` packages "must be bumped to matching v4 versions alongside `effect`". | [README.md#L58](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/README.md#L58), [MIGRATION.md#L38](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/MIGRATION.md#L38) |
| Peer ranges | Platform packages declare `effect: ^4.2.1`, so a newer 4.x `effect` satisfies a 4.2.1 platform package | `npm view @effect/platform-node@4.2.1 peerDependencies` |
| Catalogs | pnpm's `catalog:` protocol pins one range in `pnpm-workspace.yaml` for every workspace package. Effect's own repo does not use catalogs. | https://github.com/pnpm/pnpm.io/blob/c5a55df1900e40db69d377efa85826c23915f2a7/docs/catalogs.md#L10-L31 |
| Two copies: runtime protocol | Protocol keys are strings (`~effect/Effect/evaluate`, …), and Context looks services up by string key. Context code reads fields "for contexts from other copies of effect"; Metric falls back for "a metric from another copy". `Redactable` uses `Symbol.for`. `Schema.Class` checks `instanceof` **or** a string `~effect/Schema/Class/<id>`. | [core.ts#L32-L62](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/internal/core.ts#L32-L62), [Context.ts#L593](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Context.ts#L593), [Metric.ts#L2085](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Metric.ts#L2085), [Redactable.ts#L27-L29](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Redactable.ts#L27-L29), [Schema.ts#L17454-L17472](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Schema.ts#L17454-L17472) |
| Two copies: per-copy state | The Schema compiler registry is module-level (`WeakMap` plus `let compiler`), so a JIT `enable` or an AOT-generated module installs only into the copy it imports. `Version.setCurrentVersion` "applies to this copy". | [compilerRegistry.ts#L33-L34](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/internal/schema/compilerRegistry.ts#L33-L34), [Version.ts#L25-L33](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Version.ts#L25-L33) |
| Two copies: effect/ui SSR | In a workspace, Vite bundles a linked `effect`. The app and a component library can then load separate copies, and the library's views fail to render on the server. Fix: list each component library in `ssr.noExternal`. | [HtmlServerVite.ts#L92-L100](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ui/html/HtmlServerVite.ts#L92-L100) |
| Two copies: types | Not determined (nothing was compiled with two copies) | — |
| Duplicate detection | The `@effect/tsgo` rule `duplicatePackage` (TS377051) warns on multiple versions of an Effect package; `allowedDuplicatedPackages` exempts names. The kit makes it an error in the `effect` layer. | `@effect/tsgo` 0.78.0 `docs/rules/duplicate-package.md:1-15`, `schema.json:3201-3203`; kit `effect-diagnostics.ts:80-83` |
| Stability gates per path | `unstableApiUsage` and `experimentalApiUsage` take allow-lists (`allowedUnstableApis`, `allowedExperimentalApis`) by module subtree or `module#export`. Scoped `overrides` can carry their own allow-lists. | `@effect/tsgo` 0.78.0 `README.md:384-386,423-432`, `schema.json:3450-3470` |
| Shared schemas across picks | Zod 4 schemas implement `~standard` natively (a getter). Effect Schema does **not** carry `~standard` by default: `Schema.toStandardSchemaV1(schema)` (stable) adds it, and `toStandardJSONSchemaV1` adds JSON Schema. Effect has no API that **consumes** a Standard Schema. HttpApi, `schemaBodyJson` and `jose` claims accept only Effect Schemas. | zod 4.6.7 `v4/core/schemas.js:123-127`; [Schema.ts#L1397-L1419](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Schema.ts#L1397-L1419), [StandardSchema.ts#L1-L5](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/StandardSchema.ts#L1-L5) |
| Direction this allows | A shared package of Effect Schemas can feed zod-pick apps through any Standard Schema consumer. A shared package of zod schemas cannot feed Effect HttpApi, HttpClient decoders or Jwt. | same |
| Effect's own layout | Root `tsconfig.json` uses project references to every package. The base config sets `composite`, `incremental`, `NodeNext`, `erasableSyntaxOnly` and `exactOptionalPropertyTypes`, and loads the `@effect/language-service` plugin with `unstableApiUsage` and `experimentalApiUsage` off. | [tsconfig.json#L1-L10](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/tsconfig.json#L1-L10), [tsconfig.base.json#L1-L45](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/tsconfig.base.json#L1-L45) |
| Kit today | Either one root config with `scopes` plus `paths`, or one `oxlint.config.ts` per workspace package. Layers apply per scope; picks are global. | kit `README.md:76-93`, `:146-161` |

---

## Measured

Run on 2026-12-20 on an Apple M5 Pro (18 cores, macOS 27.0.1) that was shared with other work: the 1-minute load average was 3 to 14 during the load runs, so the ranges below are wide. Node 26.15.0; Bun 1.5.0 (`1.5.0+9749a871a`, from npm `@oven/bun-darwin-aarch64@1.5.0`); `wrangler` 4.176.0 with `workerd` 1.20261216.1. Packages: `effect`, `@effect/platform-node` and `@effect/platform-bun` 4.2.1; `hono` 5.0.3; `@hono/node-server` 2.1.13; `zod` 4.6.7.

Both apps serve the same three routes: `GET /health`, `GET /json` (about 1 KB) and `POST /validate` (a 4-field object). Hono validates with zod's `safeParse`. Effect uses `HttpRouter` with `HttpServerRequest.schemaBodyJson` and an Effect Schema with the same checks and zod's email pattern, served with `disableLogger: true` unless a row says otherwise. Effect Schema ran on its interpreter; `effect-prebuild` was not used. Source: [Reproduce](#reproduce).

### It runs

| Where | Result |
| --- | --- |
| Node 26, `bun run`, and `bun compile --disallow-code-generation-from-strings=strict` | Both apps returned byte-identical `/json` bodies and the same `/validate` answers for a valid and an invalid body. The compiled executables were 69.7 MB (Effect) and 56.2 MB (Hono). |
| Local `workerd`, `HttpRouter.toWebHandler` at module scope | The same responses with a compatibility date of 2026-12-20, and with `no_nodejs_compat` plus `no_nodejs_compat_v2`, where `typeof process` and `typeof Buffer` were `"undefined"`. |
| Local `workerd`, `no_nodejs_compat` alone | `process` and `Buffer` stayed defined: the 2026-12-20 date also turns on `nodejs_compat_v2`, which has its own off flag ([compatibility-date.capnp L241-L244, L467-L470](https://github.com/cloudflare/workerd/blob/v1.20261216.1/src/workerd/io/compatibility-date.capnp#L241-L244)). |

### Start to listening

`hyperfine 2.0.0 -N`, 3 warm-ups and 30 runs; each server exits once it listens. Median wall time and median peak memory.

| | Hono | Effect |
| --- | ---: | ---: |
| Node 26, bundled with `bun build --target=node` | 36.6 ms, 68.7 MiB | 47.1 ms, 76.9 MiB |
| Node 26, TypeScript source (type stripping, unbundled) | 67.1 ms, 96.9 MiB | 213.9 ms, 150.7 MiB |
| `bun run` | 18.9 ms, 33.5 MiB | 77.0 ms, 73.7 MiB |
| `bun compile`, strict | 8.5 ms, 16.4 MiB | 12.2 ms, 26.9 MiB |

### Throughput

`bombardier` 1.2.6: 50 connections, a 3 s warm-up, then 8 s per route; 3 rounds with the start order rotated. Median requests a second over the 3 rounds, with the range, and the server's resident memory after the route. No request failed.

| | `GET /json` Hono | `GET /json` Effect | `POST /validate` Hono | `POST /validate` Effect |
| --- | ---: | ---: | ---: | ---: |
| Node 26, bundled | 146,172 (85,063–146,662), 105 MiB | 129,961 (116,191–130,345), 110 MiB | 111,221 (106,461–117,675), 118 MiB | 98,790 (97,946–100,758), 126 MiB |
| `bun run` | 187,607 (171,211–189,587), 48 MiB | 142,930 (126,693–168,656), 105 MiB | 171,892 (170,513–171,936), 62 MiB | 105,612 (26,065–120,830), 126 MiB |
| `bun compile`, strict | 177,009 (113,886–189,761), 26 MiB | 161,845 (152,756–164,383), 36 MiB | 155,704 (135,161–167,837), 31 MiB | 104,250 (74,711–110,253), 39 MiB |
| `bun run`, Effect with its default request logger (stdout to `/dev/null`) | — | 88,567 (88,300–92,175), 132 MiB | — | 70,950 (43,622–71,746), 137 MiB |

### Reproduce

<details>
<summary>Source and scripts</summary>

The scripts below are as run, with `B` and `BOMB` set to local copies of Bun 1.5.0 and bombardier. `package.json` dependencies: `"effect": "4.2.1"`, `"@effect/platform-node": "4.2.1"`, `"@effect/platform-bun": "4.2.1"`, `"hono": "5.0.3"`, `"@hono/node-server": "2.1.13"`, `"zod": "4.6.7"`. Builds: `bun compile src/<name>.ts --outfile out/<name>-strict --disallow-code-generation-from-strings=strict` for `hono-bun` and `effect-bun`, and `bun build src/<name>.ts --target=node --format=esm --outfile out/<name>.mjs` for `hono-node` and `effect-node`.

`src/effect-app.ts`:

```ts
// The same routes with Effect's HttpRouter and Effect Schema. The email pattern is zod 4.6.7's (v4/core/regexes.js).
import { Effect, Layer, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

const email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
const NewUser = Schema.Struct({
  name: Name,
  email: Schema.String.check(Schema.isPattern(email)),
  age: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 150 })),
  tags: Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20))).check(Schema.isMaxLength(10)),
});
const payload = { items: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `item ${i}`, price: i * 1.5, tags: ["a", "b"], active: i % 2 === 0 })) };

export const Routes = Layer.mergeAll(
  HttpRouter.add("GET", "/health", () => Effect.sync(() => HttpServerResponse.jsonUnsafe({ ok: true }))),
  HttpRouter.add("GET", "/json", () => Effect.sync(() => HttpServerResponse.jsonUnsafe(payload))),
  HttpRouter.add(
    "POST",
    "/validate",
    HttpServerRequest.schemaBodyJson(NewUser).pipe(
      Effect.isSuccess,
      Effect.map((ok) => HttpServerResponse.jsonUnsafe({ ok })),
    ),
  ),
);
```

`src/effect-bun.ts`:

```ts
import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { Routes } from "./effect-app.ts";

const disableLogger = process.env.EFFECT_LOGGER !== "1";

const Main = HttpRouter.serve(Routes, { disableLogger, disableListenLog: true }).pipe(
  Layer.provide(BunHttpServer.layer({ port: Number(process.env.PORT ?? 3000) })),
);
if (process.env.EXIT_ON_LISTEN === "1") {
  Effect.runFork(Effect.scoped(Effect.andThen(Layer.build(Main), Effect.sync(() => process.exit(0)))));
} else {
  BunRuntime.runMain(Layer.launch(Main));
}
```

`src/effect-node.ts`:

```ts
import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { Routes } from "./effect-app.ts";

const disableLogger = process.env.EFFECT_LOGGER !== "1";

const Main = HttpRouter.serve(Routes, { disableLogger, disableListenLog: true }).pipe(
  Layer.provide(NodeHttpServer.layer(createServer, { port: Number(process.env.PORT ?? 3000) })),
);
if (process.env.EXIT_ON_LISTEN === "1") {
  Effect.runFork(Effect.scoped(Effect.andThen(Layer.build(Main), Effect.sync(() => process.exit(0)))));
} else {
  NodeRuntime.runMain(Layer.launch(Main));
}
```

`src/effect-worker.ts`:

```ts
import { HttpRouter } from "effect/http";
import { Routes } from "./effect-app.ts";

const app = HttpRouter.toWebHandler(Routes, { disableLogger: true });
const probe = () => new Response(`${typeof Reflect.get(globalThis, "process")} ${typeof Reflect.get(globalThis, "Buffer")}`);
export default { fetch: (request: Request) => (new URL(request.url).pathname === "/probe" ? probe() : app.handler(request)) };
```

`src/hono-app.ts`:

```ts
// Same Hono app as atlases/runtimes/measurements.md: a health route, a ~1 KB JSON response, and zod validation.
import { Hono } from "hono";
import { z } from "zod";

const NewUser = z.object({ name: z.string().min(1).max(100), email: z.email(), age: z.int().min(0).max(150), tags: z.array(z.string().min(1).max(20)).max(10) });
const payload = { items: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `item ${i}`, price: i * 1.5, tags: ["a", "b"], active: i % 2 === 0 })) };

export const app = new Hono();
app.get("/health", (c) => c.json({ ok: true }));
app.get("/json", (c) => c.json(payload));
app.post("/validate", async (c) => c.json({ ok: NewUser.safeParse(await c.req.json()).success }));
```

`src/hono-bun.ts`:

```ts
import { app } from "./hono-app.ts";

Bun.serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });
if (process.env.EXIT_ON_LISTEN === "1") process.exit(0);
```

`src/hono-node.ts`:

```ts
import { serve } from "@hono/node-server";
import { app } from "./hono-app.ts";

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, () => {
  if (process.env.EXIT_ON_LISTEN === "1") process.exit(0);
});
```

Startup:

```sh
EXIT_ON_LISTEN=1 PORT=38321 hyperfine -N --warmup 3 --runs 30 \
  -n "hono node" "node src/hono-node.ts" -n "effect node" "node src/effect-node.ts" \
  -n "hono bun run" "bun src/hono-bun.ts" -n "effect bun run" "bun src/effect-bun.ts" \
  -n "hono compiled" "out/hono-bun-strict" -n "effect compiled" "out/effect-bun-strict"
EXIT_ON_LISTEN=1 PORT=38322 hyperfine -N --warmup 3 --runs 30 \
  -n "hono node bundled" "node out/hono-node.mjs" -n "effect node bundled" "node out/effect-node.mjs"
```

Workers: `wrangler dev` with `{ "main": "src/effect-worker.ts", "compatibility_date": "2026-12-20" }`, then again with `"compatibility_flags": ["no_nodejs_compat", "no_nodejs_compat_v2"]`.

`run-http.sh` (run as `run-http.sh 3`):

```bash
#!/bin/bash
# Usage: run-http.sh <rounds>. Same load as atlases/runtimes/measurements.md: 50 connections, 3 s warm-up, 8 s per route.
set -euo pipefail
cd "$(dirname "$0")"
B=bun
BOMB=bombardier
export PORT=38330
: > http.jsonl
body='{"name":"ada","email":"ada@example.com","age":36,"tags":["a","b"]}'
variants=(hono-node effect-node hono-bunrun effect-bunrun hono-compiled effect-compiled effect-bunrun-logger)
n=${#variants[@]}
for round in $(seq 1 "$1"); do
  for i in $(seq 0 $((n - 1))); do
    v=${variants[$(( (i + round) % n ))]}
    case $v in
      hono-node) node out/hono-node.mjs & ;;
      effect-node) node out/effect-node.mjs & ;;
      hono-bunrun) "$B" src/hono-bun.ts & ;;
      effect-bunrun) "$B" src/effect-bun.ts & ;;
      hono-compiled) out/hono-bun-strict & ;;
      effect-compiled) out/effect-bun-strict & ;;
      effect-bunrun-logger) EFFECT_LOGGER=1 "$B" src/effect-bun.ts > /dev/null & ;;
    esac
    pid=$!; trap 'kill $pid 2>/dev/null || true' EXIT
    curl --silent --retry 30 --retry-all-errors --retry-delay 0 --max-time 1 "http://127.0.0.1:$PORT/health" > /dev/null
    "$BOMB" -c 50 -d 3s -p r "http://127.0.0.1:$PORT/json" > /dev/null
    for route in json validate; do
      if [ "$route" = validate ]; then
        out=$("$BOMB" -c 50 -d 8s -l -o json -p r -m POST -H 'content-type: application/json' -b "$body" "http://127.0.0.1:$PORT/validate")
      else
        out=$("$BOMB" -c 50 -d 8s -l -o json -p r "http://127.0.0.1:$PORT/json")
      fi
      rss=$(ps -o rss= -p "$pid" | tr -d ' ')
      echo "$out" | python3 -c "import json,sys; d=json.load(sys.stdin)['result']; print(json.dumps({'v':'$v','route':'$route','round':$round,'rps':d['rps']['mean'],'p50':d['latency']['percentiles']['50'],'p99':d['latency']['percentiles']['99'],'ok':d['req2xx'],'other':d['req1xx']+d['req3xx']+d['req4xx']+d['req5xx']+d['others'],'rss_kib':int('$rss'),'load':float('$(sysctl -n vm.loadavg | cut -d" " -f2)')}))" >> http.jsonl
    done
    kill "$pid"; wait "$pid" 2>/dev/null || true
  done
done
```

</details>

## Not determined

- Effect modules other than the HTTP router and Schema inside a `bun compile` executable, and on hosted Workers.
- Whether TypeScript types still match when two `effect` copies are in one program.
- The undici version bundled in Node 26's `fetch`, and so its exact default timeouts.
- Bun's default `maxRequestBodySize`; Hono's case-sensitivity; Hono's multipart caps and decompression.
- Whether any effect/ui SSR has been run on Workers or Bun; bundle size in KB; browser baseline.
- Effect website docs on monorepos. `effect.website/llms.txt` returned an HTML page, so the site was not read.
- `HttpApi` (the schema-typed layer over the router) was not run; the trial used `HttpRouter` with `HttpServerRequest.schemaBodyJson`.
