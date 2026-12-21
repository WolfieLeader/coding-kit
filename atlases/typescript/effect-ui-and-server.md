# Effect 4.2.1 UI and HTTP server in depth, and Effect per runtime

How `effect/ui` renders, hydrates and escapes; how Effect's HTTP server answers errors, limits bodies, shuts down and times out; and what Effect needs on each runtime. Facts only, dated 2026-12-20. Probes were run on Node 26; the rest was read from installed code and docs.

This page adds depth to [effect-stack.md](effect-stack.md), which covers the module catalog, the platform package per runtime, `HttpClient` defaults, the HTTP server against Hono 5.0.3 with measurements, a first pass on `effect/ui`, and monorepos. None of that is repeated here; "effect-stack §N" points to its sections.

- **Versions** (`npm view … time --json`, checked 2026-12-20): `effect` 4.2.1 (2026-12-06), `@effect/platform-node` and `@effect/platform-bun` 4.2.1 (2026-12-06); `@effect/tsgo` 0.79.0 (2026-12-19). 18 stable `effect` 4.x releases between 4.0.0 (2026-10-01) and 4.2.1 (2026-12-06).
- **Installed code read:** `effect@4.2.1`, which ships `src/` (cited below as `effect/src/...`), `AGENTS.md` and `ai-docs/`. In a scratch folder (pnpm, `minimumReleaseAge: 1440`, `--ignore-scripts`): `effect`, `@effect/platform-node` and `@effect/platform-bun`, all 4.2.1, with `undici@8.14.1`. Effect's `packages/effect/CHANGELOG.md` at tag `effect@4.2.1`, fetched with `gh api`.
- **Run on Node v26.15.0** (results marked **Observed**), each in a small probe script:
  - error responses, routing, body limits and logging through `HttpRouter.toWebHandler`;
  - the three ways to set `MaxBodySize`, on a web handler and on a real `NodeHttpServer` socket;
  - what `HtmlServer.renderToHtml` writes for hostile input;
  - Layer finalizers on SIGTERM, under `Effect.runFork` and under `NodeRuntime.runMain`;
  - GHSA-7589-6fvf-x4pw's input against v4.
- **Not run:** Bun (only Bun 1.3.14 was on the probe machine, not 1.5), `workerd`, browsers and hydration in a DOM. Those rows say "traced".
- **Other sources:** the `ai-docs/src/51_http-server` and `90_ui` guides in the installed `effect`; the GitHub advisory API (`gh api /advisories?ecosystem=npm&affects=effect`); <https://bun.com/docs/runtime/http/server> and <https://developers.cloudflare.com/workers/platform/limits/>.

---

## 1. Effect UI (`effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing`)

### What it is, and how its maintainers say to use it

| Topic | Fact | Cite |
| --- | --- | --- |
| Shape | A component is Schemas (`props`, `model`, `message`, `events`), a pure `init`/`update`/`view`, and I/O as `Command.Service`s provided by Layers. Views are builder chains (`h.form.on(...).children(...)`), not JSX. | `effect/ai-docs/src/90_ui/01_basics/LLMS.md:19-94` |
| Stated practices (verbatim) | "Messages are facts, verb first in the past tense." · "I/O goes in a `Command.Service`." · "The browser entry provides only platform Layers." · "A component provides its own domain Layers." | `01_basics/LLMS.md:32,41,88,84` |
| Data | "Fetched data stays in the query results, never in the Model." | `04_data/LLMS.md:3-4` |
| Subscriptions | "A Subscription's source is a service or the clock, never a captured global, which is what makes it testable." | `effect/src/ui/Subscription.ts:14-17` |
| Secrets | "Keep passwords as `Schema.Redacted` in the Model, messages and Command args." | `06_forms/LLMS.md:12`, `ai-docs/src/90_ui/06_forms/30_secret-fields.ts:4` |
| tsconfig | "Effect UI requires `strict` and `exactOptionalPropertyTypes`." | `01_basics/LLMS.md:11-13` |
| Testing | "Write mostly Stories and Scenes, and a few Plays." `Story` drives `update` with no runtime, `Scene` drives the real view on `TestHost` (no DOM), and `Play` mounts the tree. The examples use `@effect/vitest` plus `// @vitest-environment happy-dom`. | `10_testing/LLMS.md:1-5`; `10_testing/90_app.ts:6-9` |
| Production mode | "Start a production server with `NODE_ENV=production` so it skips the development checks." Only the `production` import condition drops their code from a bundle. `wrangler deploy` needs `WRANGLER_BUILD_CONDITIONS=workerd,worker,browser,production`. | `09_server/LLMS.md:7-9`; `effect/src/ui/html/HtmlServerVite.ts:62-75` |
| Stability | Every module is `@stability experimental`, and the changelog says such modules "may receive breaking changes in patch releases". Example: 4.2.1, a patch, renamed `Component.SharedOwner` to `Component.SharedProvider` and the `reads` key `owner` to `provider` (#11495). | CHANGELOG 4.2.1 (#11491, #11495) |
| Security fixes in one patch | 4.2.1 alone fixed `Html.style()` declaration injection (#11426), `javascript:` URLs in the Router (#11479), routes that generated cross-origin or path-escaping URLs (#11450), event attributes in `HtmlHead.link` (#11424) and `__proto__` handling in `evolve` (#11418). | CHANGELOG 4.2.1 |

### SSR and hydration

| Topic | Fact | Cite |
| --- | --- | --- |
| Render | `HtmlServer.renderToHtml` builds Layers and runs fetches until nothing is in flight or the `budget` runs out (default **500 ms** for the whole render), then serializes once. "No Command runs on the server." There is no streaming. | `effect/src/ui/html/HtmlServer.ts:1-18`, `:158-165`, `:237` |
| Routed apps | `HtmlServerHttp.layerHttp` adds a `GET *` route to `HttpRouter`. So an SSR'd Effect UI app is also an `effect/http` app, and its production output exports `handler` and `dispose` from `HttpRouter.toWebHandler`. | `HtmlServerHttp.ts:1-40`; `HtmlServerVite.ts:31-35` |
| What `HtmlServerViteDocument` is | A **types-only** module (`.d.ts`) for `virtual:effect/ui/document`. It renders nothing. Rendering is done by `HtmlServer` plus the `HtmlServerVite` plugin. | `effect/src/ui/html/HtmlServerViteDocument.d.ts:1-21`; `package.json:77-79` |
| State is public | "Read data is public: `state` includes every settled entry, including typed Failures and entries no view renders." **Observed:** a Model field `token: Schema.String` appears verbatim in the serialized state. A `Schema.Redacted` field makes the server send no state for that instance (a warning), and the client builds it fresh. | `HtmlServer.ts:197-200`; `effect/src/ui/internal/serialize.ts:201-208` |
| State escaping | `serializeState` escapes `<`, U+2028 and U+2029 as `\uXXXX`. **Observed:** `</script>` in a Model string became `\u003c/script>`. | `HtmlServer.ts` (`serializeState`) |
| Hydration mismatch | It is **not an error**. "Where an instance's view stops matching the server's nodes, the nodes before stay adopted and the rest is built fresh." No warning is documented for the production path. | `effect/src/ui/html/HtmlHydrate.ts:966-968` |
| Catching mismatches | `ssr()` from `effect/ui/html/testing` fails with `SsrError` when any of these happens: a Model isn't adopted or differs after re-encode; a server node is rebuilt; a marker is left; the heads differ; a shipped query entry doesn't round-trip; a hydrated entry is refetched inside the fetch-free window; the root crashes. | `effect/src/ui/html/testing/Ssr.ts:1-26` |
| Dev checks | Dev mode throws on view mistakes such as two siblings with one key, a slot placed twice, or a missing `fallback`. These checks are off under `NODE_ENV=production`. | `effect/src/ui/internal/devOn.ts:13-35`, `:159-169` |
| Two copies of `effect` | If Vite bundles a linked `effect` (as in a workspace), a component library loads its own copy: "the page renders without them and the server logs a view error". The fix is `ssr.noExternal`. | `HtmlServerVite.ts:92-100` |

### XSS: what is escaped, and where the raw-HTML sinks are

There is **no** API named like `unsafeHTML` or `dangerouslySetInnerHTML`. The sinks are generic builder methods.

| Input | Result | How known |
| --- | --- | --- |
| Text child `h.p.children(s)` | Escaped `& < >` | **Observed**; `effect/src/ui/html/internal/server.ts:106-110` |
| Attribute value `.attr("title", s)` | Escaped `& " < >` | **Observed**; `server.ts:113-127` |
| `href`/`src`/`action`/`formaction`/`xlink:href`/`data` with `javascript:` or `vbscript:` | Attribute dropped, including `" JaVaScRiPt:"` | **Observed**; `effect/src/ui/html/internal/url.ts:21-64`; `Html.ts:67-77` |
| `href="data:text/html,…"` | **Kept** (only `javascript:` and `vbscript:` are blocked) | **Observed**; `url.ts:21-24` |
| `.attr("onclick", s)` | **Written verbatim** on the server and with `setAttribute` in the browser. Head attributes filter `on*`; element attributes do not. | **Observed** (server); `dom.ts:922`, `headAttributes.ts:52` |
| `.attr("srcdoc", s)` on `h.iframe` | **Written.** The value is escaped, but the browser parses it as a full HTML document. | **Observed** |
| `.attr("style", s)` | Written. Effect's docs: "Values are not parsed: a semicolon can start another declaration. Do not pass untrusted input as a raw value." | **Observed**; `Html.ts:1148-1152` |
| `.prop("innerHTML", s)` / `outerHTML` | Not server-rendered. In the browser the host runs `element[name] = value`, so raw HTML goes into the DOM. | Traced: `effect/src/ui/html/internal/dom.ts:1013-1018`; `View.ts:1613-1625` |
| `h.el("script", s)` | **Written as executable inline script with raw text.** `h` leaves `script` and `style` out of its tag list, but the generic `h.el(tag)` builds any tag. A text that contains `</script` is emptied, so it cannot break out of the element. | **Observed**; `Html.ts:2041-2044`; `View.ts:2106-2110`; `server.ts:41-53,186-191` |
| Markdown | CommonMark without raw HTML | effect-stack §5 |
| CSP | Nonces through `HtmlServer.Nonce` or Vite `html.cspNonce`, including on the state script (#11448) | `HtmlServerVite.ts:15-17`; CHANGELOG 4.2.1 |

### Resource lifetimes

| Topic | Fact | Cite |
| --- | --- | --- |
| Mounts | A mount body runs in the mount's Scope. "A listener it adds with `Stream.callback` is removed when the element goes." Effect's own example registers with `Effect.acquireRelease(…, unsubscribe)`. A listener added with a bare `Effect.sync` is not released. | `effect/src/ui/Mount.ts:470-500` |
| Subscriptions | Diffed by key. When a key disappears its Scope closes. Listing one key twice fails the instance. | `Subscription.ts:1-12` |
| Remounts | In dev, a child that unmounts and mounts again in one flush reports `InterruptedByRemount` and names the Commands it stopped. | `effect/src/ui/internal/devOn.ts:220-260` |
| SSR | `renderToHtml` runs in its own Scope per request. Only query-watch Subscriptions run on the server. | `HtmlServer.ts:1-12`, `:154-156` |

---

## 2. Effect HTTP server (`effect/http`, `effect/http-api`)

### How Effect's own docs wire it

- **Walkthrough** (`effect/ai-docs/src/51_http-server/10_basics.ts:33-64`):
  - `HttpApiBuilder.layer(Api, { openapiPath })` with the group handler Layers, then `HttpRouter.serve(...)`.
  - That is provided with `NodeHttpServer.layer(createServer, { port })`, then `Layer.launch(...).pipe(NodeRuntime.runMain)`.
  - Or, for serverless: `HttpRouter.toWebHandler(AllRoutes.pipe(Layer.provide(HttpServer.layerServices)))`.
- **Stated practice (verbatim):** "Api definitions should **always** be seperate from the server implementation, so that they can be shared between the server and client without leaking server code into clients." (`10_basics.ts:12-15`)
- **Testing:** `HttpApiTest` runs the full pipeline in memory through a typed client, with no server and no SQL. Effect's own test note says the auth middleware must be given with `Layer.provideMerge`, "because the HTTP pipeline also resolves it when the routes are built" (`ai-docs/src/51_http-server/20_testing.ts:1-25`).

### Errors, routing and logs: observed through `toWebHandler` on Node 26

| Case | Response | Log line (default request logger) |
| --- | --- | --- |
| Handler defect, `Effect.die(new Error("SECRET…"))` | **500, empty body**, no content type | Full error **with stack**, at **INFO** level |
| `throw` inside `Effect.sync` | 500, empty body | Same, INFO |
| HttpApi endpoint fails with an undeclared error | 500, empty body | `SchemaError: Expected never`, INFO |
| HttpApi payload fails its schema, or bad JSON | 400, empty body | `HttpApiSchemaError` with the schema path, INFO |
| Unknown route | 404, empty body | `RouteNotFound`, INFO |
| `GET /case` and `GET /CASE//` against a route `/Case` | **200** (case-insensitive; slashes collapsed) | — |
| 50 MiB POST with no limit set | **200, read in full** | — |

- **The logger logs failures with `Effect.log`, which is INFO.** Successes are INFO too, so a log alert on `level >= error` never sees a 500 (`effect/src/http/HttpMiddleware.ts:220-262`, `:244`).
- **No message or stack goes to the client.** Hono answers the same defect with an `Internal Server Error` text body; its `HTTPException` path sends no stack either (effect-stack §4).

### Body size limit: one wiring is silently ignored

`HttpIncomingMessage.MaxBodySize` is a `Context.Reference` whose default is `undefined` (`effect/src/http/HttpIncomingMessage.ts:142-145`). The web-request reader and the Node and Bun readers enforce it with a 413 (`HttpServerRequest.ts:667-672`, `:822-848`). Nothing in `HttpRouter`, `HttpServer` or `HttpApiBuilder` exposes it as an option (`rg`). A streaming payload, `HttpApiSchema.StreamUint8Array`, "does not fall back to `MaxBodySize`" (`effect/src/http-api/HttpApiSchema.ts:449-453`).

Observed, sending 5 MiB with a 1 MB limit:

| How the limit was provided | `toWebHandler` | `HttpRouter.serve` + `NodeHttpServer` (real socket) |
| --- | --- | --- |
| `routes.pipe(Layer.provide(Layer.succeed(MaxBodySize, 1 MB)))` | **200, accepted** | **200, accepted** |
| `routes.pipe(Layer.provideMerge(…))` | 413 | 413 |
| `toWebHandler(app, { middleware: (e) => Effect.provideService(e, MaxBodySize, 1 MB) })` | 413 | not tried |

A Reference with a default raises no type error when it is missing, so the `Layer.provide` form compiles and does nothing.

### Other server defaults (traced)

| Topic | Fact | Cite |
| --- | --- | --- |
| Node timeouts | Effect sets none. Node's own apply: `requestTimeout` 300 s, `headersTimeout` 60 s, `keepAliveTimeout` 5 s, and socket `server.timeout` off. Effect's docs say to set them on `createServer({...})`. | `@effect/platform-node/src/NodeHttpServer.ts:156-182` |
| Graceful shutdown (Node) | When the scope closes: stop listening, wait up to `gracefulShutdownTimeout` (default **20 s**), then interrupt request fibers. WebSockets get close code 1001. While no handler is attached, requests get a 503 with `retry-after: 1`. | `NodeHttpServer.ts:105-131`, `:199-243` |
| Graceful shutdown (Bun) | `server.stop()`, with the same 20 s wait, then `stop(true)` | `@effect/platform-bun/src/BunHttpServer.ts:247-255` |
| Interruption on client abort | `HttpRouter` routes are interruptible by default (`uninterruptible ?? false`). A raw `HttpServer.serve`/`HttpEffect` app runs uninterruptibly, so a disconnect does not stop it. | `effect/src/http/HttpRouter.ts:203,269-272`; `HttpEffect.ts:47-50` |
| Proxy headers | `X-Forwarded-*` are ignored unless the transport peer is in `trustedProxies` (`xForwardedHeaders`). | `HttpMiddleware.ts:451-513` |
| Rate limit | `HttpMiddleware.rateLimit` (first published in 4.2.0; its doc comment says `@since 4.1.8`, a version npm never had). The caller supplies `key`, and the docs warn to prefix it per rule. | `HttpMiddleware.ts:740-790` |
| CORS | Defaults: `allowedOrigins: []` gives `*`. A predicate, or two or more origins, reflects the request `Origin`. With `credentials: true`, a predicate that accepts everything reflects any origin with credentials. | `HttpMiddleware.ts:591-640` |
| Cookies | `secure` and `httpOnly` are written only when passed; there are no secure defaults. `HttpApiBuilder.securitySetCookie` defaults both to `true`. | `effect/src/http/Cookies.ts:1062-1067`; effect-stack §4 |
| Header logging | Span header capture is opt-in. Captured `authorization`, `cookie`, `set-cookie` and `x-api-key` are redacted. | `HttpMiddleware.ts:195-211`; `Headers.ts` |
| OpenAPI | `HttpApiBuilder.layer(api, { openapiPath })` serves OpenAPI 3.1 with no auth. `HttpApiScalar.layer` is a 5.12 MB string; `layerCdn` loads it from jsDelivr instead. | effect-stack §4 |
| Workers | `toWebHandler` at module scope: "fibers started inside `fetch` capture that request's async context". | `HttpRouter.ts:1532-1583` |

### HTTP client: the one-hour header wait

- `NodeHttpClient.makeUndici` sets `headersTimeout: 60 * 60 * 1000` and `bodyTimeout: 0` on every request, with the comment "leave timeouts to Effect.timeout etc" (`@effect/platform-node/src/NodeHttpClient.ts:213-222`).
- No Node-side option can bound it:
  - `UndiciOptions` is spread first, so the two literals overwrite it (`:214-222`).
  - Agent options passed to `layerUndiciOptions({ headersTimeout })` lose too, because undici prefers the per-request value: `request.headersTimeout != null ? request.headersTimeout : client[kHeadersTimeout]` (`undici@8.14.1/lib/dispatcher/client-h1.js:1186`).
  - Effect's own docs say so: "`makeUndici` sets `headersTimeout` and `bodyTimeout` on every request, so timeouts given here are overridden. Use `Effect.timeout` instead." (`NodeHttpClient.ts:123-124`)
- `HttpClient.timeout(duration)` (since 4.1.0, `effect/src/http/HttpClient.ts:1446`) bounds it. Effect's docs on it:
  - It covers getting the response, not body reads made later. "Apply a separate timeout to body reads such as `response.json`" (`:1408-1413`).
  - Applied before `retryTransient`, it bounds each attempt (`:1401-1406`).

---

## 3. Effect per runtime

| | Node 26 | Bun 1.5 `bun run` | `bun compile` executable | Cloudflare Workers | Browser |
| --- | --- | --- | --- | --- | --- |
| Package | `@effect/platform-node` 4.2.1; `engines.node >=22.19.0` (`package.json:28-29`) | `@effect/platform-bun` 4.2.1 | Same as Bun | `effect` only; `@effect/platform-cloudflare` for Durable Objects, Workflows and Tracer (experimental) | `@effect/platform-browser` |
| Entry | `Layer.launch(server).pipe(NodeRuntime.runMain)` | `BunRuntime.runMain` (the shared Node runner) | Same | `const app = HttpRouter.toWebHandler(layer)` at module scope; `export default { fetch: (r) => app.handler(r) }` | `BrowserHost.mount(...)` or `HtmlHydrate.hydrate(...)` `.pipe(Layer.launch, Effect.runFork)` (`01_basics/LLMS.md:89-93`) |
| SIGTERM | `runMain` interrupts the main fiber on SIGINT and SIGTERM (`platform-node-shared/src/NodeRuntime.ts:60-78`). **Observed:** a Layer finalizer ran, exit 130. Under `Effect.runFork` it did **not** run, exit 143. | Same code (traced) | Same (traced) | No process; `dispose` exists, but Workers have no shutdown hook to call it | n/a |
| HTTP server | `NodeHttpServer.layer(createServer, opts)`; Effect's docs put Node timeouts on `createServer`; `gracefulShutdownTimeout` 20 s | `BunHttpServer.layer(opts)`. **`idleTimeout` defaults to 0 (off)** in Effect. Bun's own default is 10 s, max 255. Effect: "Directly exposed servers should set `idleTimeout` … or sit behind a proxy." The WebSocket inbound buffer is unbounded unless `highWaterMark` is set. (`BunHttpServer.ts:103-110,142-159,209`; bun.com docs `#idletimeout`) | Same | The body limit is per Cloudflare plan (Free 100 MB), and a 128 MB isolate cannot buffer that. `MaxBodySize` through the `toWebHandler` `middleware` option returned 413 (observed above). | — |
| Body limit | `MaxBodySize` through `provideMerge` or the `middleware` option is enforced (observed) | Same (traced: the Bun reader uses `MaxBodySize`) | Same | Same | — |
| HTTP client | `FetchHttpClient.layer` or `NodeHttpClient.layerUndici`; `HttpClient.timeout` bounds it, and the undici path waits up to 1 h otherwise | `FetchHttpClient` or `BunHttpClient`; `HttpClient.timeout` | Same | `FetchHttpClient.layer` | `FetchHttpClient.layer`; trace headers, on by default, break a CORS preflight unless turned off (effect-stack §2) |
| Logger | Default text logger. `Logger.layer([Logger.consoleJson])` gives JSON (`Logger.ts:1169,1235`). The request logger is on unless `disableLogger`. | Same | Same | Request logger on by default: one `console` line per request | — |
| Tracer | `effect/observability` OTLP over HttpClient | Same | Same | `CloudflareTracer` needs `nodejs_compat` or a compatibility date ≥ 2026-08-04 (effect-stack §2) | — |
| Scheduler | Default | Default | Default | Effect's recipe: `new Scheduler.MixedScheduler("sync")` for shared fibers (`HttpRouter.ts:1556-1578`) | Default |
| Schema decoders | The JIT runs. With `new Function` refused: interpreter 24 ms against 7.1 ms prebuilt by `coding-kit effect-prebuild`, per 100,000 records ([coding-kit README](../../kits/typescript/coding-kit/README.md), "Prebuilt Effect decoders") | The JIT runs | Built with `--disallow-code-generation-from-strings=strict`: interpreter 21 ms against 7.2 ms prebuilt (same source) | `SchemaJITCompiler` falls back to the interpreter where `new Function` is refused (effect-stack §1) | The JIT runs unless a CSP forbids `unsafe-eval` |
| Effect UI SSR | Built server: `NODE_ENV=production` (`HtmlServerVite.ts:73-75`) | `--conditions=production` | Not documented | `WRANGLER_BUILD_CONDITIONS=workerd,worker,browser,production`; the entry must also import in Node at build (`HtmlServerVite.ts:62-90`) | The `production` condition drops dev code |
| Measured speed | Not measured here | See `bun compile` | Effect programs ran 1.26x to 1.98x slower in the AOT executable than under `bun run`; `--no-aot` ran them at `bun run` speed ([../bun/dependencies.md](../bun/dependencies.md)) | Not measured | Not measured |
| Effect's own CI | Node 26.12.1 and 24 | **Bun 1.4.5**, not 1.5 | None | A `workerd` test of `toWebHandler` with `nodejs_compat` | Playwright Chromium for `ui` |

---

## 4. Security advisories, 2025 and 2026

From the GitHub advisory API on 2026-12-20.

| ID | Package, range | What | Status in 4.2.1 |
| --- | --- | --- | --- |
| GHSA-7589-6fvf-x4pw / CVE-2026-121707 (high, 2026-11-19) | `effect <= 3.22.0`, fixed 3.22.1 | ReDoS in `Schema.TemplateLiteral` with 2 or more `String` spans. The advisory lists "`HttpApi` request payloads and `@effect/rpc` payloads" as affected. | v4 still uses `STRING_PATTERN = "[\\s\\S]*?"` (`effect/src/SchemaAST.ts:5088`). **Observed:** the advisory's schema on 500, 1,000 and 2,000 `:` characters took 0.7, 0.0 and 0.0 ms, so it is not reproduced on 4.2.1. |
| GHSA-chp3-j5qr-2vfr / CVE-2026-115779 (medium, 2026-11-10) | `@effect/platform < 0.97.1`; `effect >= 4.0.0-beta.0 < 4.0.0-beta.103` | `;` in a cookie `name`, `domain` or `path` injects attributes | Fixed before 4.0.0 |
| GHSA-38f7-945m-qr2g / CVE-2026-32887 (high, 2026-03-20) | `effect < 3.20.0` | `MixedScheduler` drains fibers in another request's `AsyncLocalStorage` context under load | v3 only. v4's Workers doc warns about the same family ("fibers started inside `fetch` capture that request's async context"). Whether v4 on Node is affected: not determined. |

No advisories for `@effect/platform-node`, `@effect/platform-bun` or `@effect/rpc`.

## Not determined

- Hydration mismatches and `innerHTML` in a real DOM: traced, not run (happy-dom and Playwright were not installed).
- Whether `HttpApiBuilder` decoders pick up the AOT decoders that `coding-kit effect-prebuild` installs, given the compiler registry is per module copy (effect-stack §6). Not tested.
- Bun 1.5 behaviour of `BunHttpServer`, `BunRuntime.runMain` and `MaxBodySize`: traced only (Bun 1.3.14 on the probe machine; Effect's CI uses 1.4.5). Bun 1.5's own `maxRequestBodySize` default is in [../runtimes/dependencies.md](../runtimes/dependencies.md).
- Whether `toWebHandler` with `HttpApiScalar.layer` fits under the Workers script size limit after bundling the 5.12 MB string.
- Whether v4's `MixedScheduler` shows GHSA-38f7-945m-qr2g's `AsyncLocalStorage` contamination on Node.
