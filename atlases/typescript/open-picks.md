# HTTP server and HTTP client

Facts for two choices of the TypeScript kit, which [ROADMAP.md](../../ROADMAP.md) has made since:

- (a) HTTP server: Hono, or Effect's HTTP server.
- (b) HTTP client: `fetch`, axios, or Effect's HTTP client; on React Native, Expo's `fetch` or Nitro Fetch.

Data as of 2026-12-13. Sources: the npm registry, the npm downloads API, `gh api`, the OSV API, the bundlephobia API, and the pages linked in each row. Pages without a git pin were read on 2026-12-13.

## Method

- **Version and date:** npm `dist-tags.latest` and `time[<version>]` from `https://registry.npmjs.org/<package>`.
- **Downloads:** `https://api.npmjs.org/downloads/point/last-week/<package>`, for the week 2026-12-06 to 2026-12-12.
- **npm maintainers:** the length of the `maintainers` array in the registry document.
- **Commit concentration (bus factor):** GitHub `GET /repos/{owner}/{repo}/stats/contributors` on the default branch. It counts commits in the 52 weeks before 2026-12-13 and excludes accounts ending in `[bot]` and `effect-bot`. "Authors to 50%" is the smallest number of authors whose commits make up half of the total. An account named `claude` appears in several repositories; it is counted as GitHub reports it.
- **Advisories:** `POST https://api.osv.dev/v1/query` with `{"package":{"name":<package>,"ecosystem":"npm"}}`, run on 2026-12-13. The count covers every entry that affects any version of the package. Years come from the `published` field, and severity from `database_specific.severity` (the GitHub rating).
- **Bundle size:** bundlephobia `https://bundlephobia.com/api/size?package=<package>@<version>`. It bundles the package's main entry with all exports and no tree shaking, then reports minified bytes and minified+gzip bytes. Effect's figures come from Effect's own CI bundle report (Rollup, minified, gzip), as stated in each row.

## Summary

- **Hono 5.0.0 shipped on 2026-12-08** ([release](https://github.com/honojs/hono/releases/tag/v5.0.0)). It is ESM only, needs Node `>=22.12.0`, and moves the runtime adapters into `@hono/*` packages. The 4.x line continues as 4.13.26 (npm tag `latest-4`).
- **Effect's HTTP server is at `effect/http`, not `effect/unstable/http`.** The `unstable` path segment was dropped in 4.0.0-rc.118 and the old paths were removed. Every `effect/http` and `effect/http-api` module is labelled `@stability unstable`: "breaking changes in minor releases" ([MIGRATION.md L40-67](https://github.com/Effect-TS/effect/blob/effect@4.2.1/MIGRATION.md#L40-L67)).
- **Downloads, week of 2026-12-06:**

  | Package | Downloads |
  | --- | ---: |
  | `axios` | 156,448,129 |
  | `hono` | 125,741,338 |
  | `effect` (the whole library) | 60,598,546 |
  | `expo` | 18,515,969 |
  | `react-native-nitro-fetch` | 334,305 |

- **Commit concentration:** in hono, axios, Nitro Fetch and Effect's language tooling, one author wrote more than half of the last year's commits. The Effect monorepo reaches half with two authors, and Expo with eight.
- **OSV entries published in 2026:**

  | Package | Entries in 2026 | HIGH | Other |
  | --- | ---: | ---: | --- |
  | axios | 48 | 20 | plus one malware entry for versions 1.14.1 and 0.30.4 ([MAL-2026-2307](https://osv.dev/vulnerability/MAL-2026-2307), 2026-03-31) |
  | hono | 49 | 5 | |
  | undici, the engine behind Node's `fetch` | 40 | 16 | |
  | effect | 3 | 2 | |
  | react-native-nitro-fetch | 0 | 0 | |

## (a) HTTP server

### Where Effect's HTTP server lives in Effect 4.x

- Module paths in `effect@4.2.1`:
  - `effect/http`: `HttpServer`, `HttpRouter`, `HttpServerRequest`, `HttpServerResponse`, `HttpMiddleware`, `HttpEffect`, plus the client modules.
  - `effect/http-api`: `HttpApi`, `HttpApiBuilder`, `HttpApiEndpoint`, `HttpApiError`, `OpenApi`, `HttpApiSwagger`, `HttpApiScalar`.

  Both are listed in the package's `exports` map (`"./http": "./dist/http/index.js"`).
- The path change, in the `effect` changelog at [CHANGELOG.md L3096](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/CHANGELOG.md?plain=1#L3096), 4.0.0-rc.118, PR #8354: "Move unstable modules from `effect/unstable/*` to `effect/*` and remove the old export paths. Drop the `unstable` segment from imports. These APIs remain `@stability unstable`."
- The meaning of the labels ([MIGRATION.md L46-51](https://github.com/Effect-TS/effect/blob/effect@4.2.1/MIGRATION.md#L46-L51)): "`@stability unstable` means an API may receive new features in patch releases and breaking changes in minor releases. `@stability experimental` means it may receive new features and breaking changes across patch versions. `@stability stable` and APIs without a stability tag follow strict semver."
  - The same file also says: "Modules in packages other than `effect` are currently `@stability unstable`."
  - It lists the unstable modules: "`ai`, `cli`, `cluster`, `devtools`, `eventlog`, `http`, `http-api`, `jsonschema`, `observability`, `persistence`, `process`, `reactivity`, `rpc`, `schema`, `socket`, `sql`, `workflow`, `workers`."
- LTS: the package README states "Effect 4.x is a long-term support (LTS) release, with at least three years of bug and security fixes" ([README](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/README.md)).

### Side by side

| Fact | Hono | Effect HTTP server (`effect/http`, `effect/http-api`) |
| --- | --- | --- |
| Latest version | `hono` 5.0.2, 2026-12-12. 5.0.0 on 2026-12-08. 4.x line: 4.13.26, 2026-12-12. | `effect` 4.2.1, 2026-12-06. 4.0.0 on 2026-10-01, 4.1.0 on 2026-10-29, 4.2.0 on 2026-12-02. `@effect/platform-node` and `@effect/platform-bun` 4.2.1. |
| License | MIT | MIT |
| npm maintainers | 1 | 2 |
| GitHub stars | 33,461 (honojs/hono) | 17,942 (Effect-TS/effect, the whole monorepo) |
| Commit concentration, 52 weeks | 516 commits by 35 authors. The top author wrote 313 (61%), so 1 author covers 50%. | 4,608 commits by 371 authors. The top author wrote 1,979 (43%), and 2 authors cover 50%. |
| Downloads, week of 2026-12-06 | `hono` 125,741,338; `@hono/node-server` 114,985,739 | `effect` 60,598,546 (the whole library, not only HTTP); `@effect/platform-node` 6,920,954; `@effect/platform-bun` 3,045,228 |
| API stability labels | Semver major 5. In 5.0.0, `defineHandler()` "is experimental. The API might change." and "Signals are experimental in v5" ([release notes](https://github.com/honojs/hono/releases/tag/v5.0.0)). | Every module in `effect/http` and `effect/http-api` is `@stability unstable` (see above). |
| Node 26 | `hono` 5.0.2 `engines`: `node >=22.12.0`. The Node adapter is `@hono/node-server` 2.1.11 (`engines` `>=20`, peer `hono ^4 \|\| ^5.0.0-0`). | README: "Node.js 22.19 or newer". `@effect/platform-node` 4.2.1 `engines` `>=22.19.0`. Its `NodeHttpServer` module depends on `undici ^8.14.0`. |
| Cloudflare Workers | [README L21](https://github.com/honojs/hono/blob/v5.0.2/README.md?plain=1#L21) lists Cloudflare Workers first; the example is `export default app`. Workers helpers moved from `hono/cloudflare-workers` to `@hono/cloudflare-workers` in 5.0.0. | `HttpRouter.toWebHandler` returns a `Request`-to-`Response` handler ([HttpRouter.ts L1535](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpRouter.ts#L1535); used by the `http-router.ts` bundle fixture). `@effect/platform-cloudflare` 4.2.1 runs Effect Cluster on Durable Objects; its README says "This package is experimental. Its APIs may change in patch releases." |
| Bun | Listed in README L21; `@hono/bun` in v5. | `@effect/platform-bun` 4.2.1 (`BunHttpServer`). |
| React Native | Not applicable (server). | Not applicable (server). |
| Errors | `HTTPException(status, { message \| res, cause })` from `hono/http-exception`, handled in `app.onError` ([docs](https://hono.dev/docs/api/exception)). In 5.0.0: "A value that is not an `Error`, thrown from a handler or middleware, now goes to `onError`", and "`c.req.json()` returns `unknown` instead of `any`." | Handler failures travel in the Effect error channel. `HttpApiEndpoint` carries an `error` schema set, and `HttpApiError` classes carry an `httpApiStatus` (400, 401, 403, ...) ([HttpApiError.ts](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http-api/HttpApiError.ts)). |
| Validation | `hono/validator`. In 5.0.0, `defineHandler()` options "accept a Standard Schema", with 400 for an invalid request and 500 for an invalid response. `@hono/zod-openapi` 1.6.4 (5,667,247/week) and `@hono/standard-validator` 0.4.1 (3,826,814/week). | Effect `Schema` (in `effect`). OpenAPI comes from the `OpenApi`, `HttpApiSwagger` and `HttpApiScalar` modules of `effect/http-api`. |
| Request timeouts | `hono/timeout` middleware ([docs](https://hono.dev/docs/middleware/builtin/timeout)). | `HttpMiddleware` exports at 4.2.1: `make`, `withLoggerDisabled`, `TracerDisabledWhen`, `layerTracerDisabledForUrls`, `SpanNameGenerator`, `TracerHeaderFilter`, `logger`, `isTracerDisabledUnsafe`, `tracer`, `baggage`, `xForwardedHeaders`, `searchParamsParser`, `cors`, `rateLimit`, `compression`, `decompression`. None of them is a timeout middleware. |
| OpenTelemetry | `@hono/otel` 1.4.1 (2026-11-26, 1,086,957/week). It is middleware (`httpInstrumentationMiddleware`) used with the OpenTelemetry Node SDK ([README](https://github.com/honojs/middleware/blob/49b931c7f143e24c5879ae9ab8cf8f613999d0fc/packages/otel/README.md)). | `HttpMiddleware.tracer` is built in. `effect/observability` has OTLP exporter modules (`Otlp`, `OtlpTracer`, `OtlpMetrics`, `OtlpLogger`), all `@stability unstable`. `@effect/opentelemetry` 4.2.1 has 2,590,421 downloads a week. `CloudflareTracer` in `@effect/platform-cloudflare` records Effect spans through the Workers custom spans API ([CloudflareTracer.ts L1-25](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/platform/cloudflare/src/CloudflareTracer.ts#L1-L25)). |
| Bundle size | bundlephobia: `hono@5.0.2` 19,121 B minified, 7,716 B gzip; `hono@4.13.26` 20,329 B and 8,186 B. 5.0.0 release notes: install size 0.71 MB, against 1.32 MB for v4.13.23. Size claims: README L43, "The `hono/tiny` preset is under 12kB"; [docs](https://hono.dev/docs/), "under 14KB when minified". | Effect CI bundle report: the `http-router.ts` fixture (one `HttpRouter` with two routes and `toWebHandler`) is 39.75 KB, measured "with Rollup, minification, and gzip" ([bundle tool README](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/tools/bundle/README.md); [PR #11805 comment](https://github.com/Effect-TS/effect/pull/11805), 2026-12-10). |
| Agent tooling | Hono CLI 1.0 (`hono request`, `hono routes`, `hono snapshot`, `hono diff`) and honojs/skills (`hono`, `hono-jsx`, `hono-void`). Every `create-hono` 0.20 template has an `AGENTS.md`. Release notes: without Hono CLI, "the agent started a dev server in 15 of 15 runs"; with it, "0 of 15 runs". | The `effect` package ships `AGENTS.md` (byte-identical to its `CLAUDE.md`, 22,033 bytes) and `ai-docs/` with `50_http-client` and `51_http-server` sections (npm tarball 4.2.1). |

### Published benchmarks

| Source | What was measured | Result | Methodology caveats |
| --- | --- | --- | --- |
| [hono.dev benchmarks](https://hono.dev/docs/concepts/benchmarks) | Router micro-benchmarks on Node and Bun (shown as screenshots). A Workers handler benchmark on an "Apple MacBook Pro, 32 GiB, M1 Pro". A Deno benchmark with `bombardier --fasthttp -d 10s -c 100`. | Workers: "Hono x 402,820 ops/sec ±4.78%" against itty-router 212,598, sunder 297,036 and worktop 197,345. Deno: Hono 136,112 req/s. | The page opens with "Benchmarks are only benchmarks, but they are important to us." The Deno table uses Hono "3.0.0" on "Deno v1.22.0". Effect is not included. |
| `bun-http-framework-benchmark` on GitHub, commit `165ac1360c8bb95ca2e032a58ac224194cb8bacd` (2026-11-09), `README.md` L56, L116-158 and `package.json`. The repository is under a personal account, so this file gives no URL. | Average req/s over four tests (ping, query, JSON body, video stream). Targets are minified with `Bun.build`. 28 rows. | Average req/s and bundle size: hono on Bun 168,302.713 (rank 6), 20.5 KB. Effect on Bun 115,801.143 (rank 15), 241.4 KB. hono on Node 92,002.783 (rank 20), 52.0 KB. Effect on Node 84,345.538 (rank 21), 325.9 KB. | The README says "I highly recommended testing this benchmark on your machine yourself as performance in likely to vary between machine." It names "Effect HTTP v4 beta", but `package.json` at the same commit pins `effect` 4.1.2 and `hono` `^4.13.17` (the v4 line). The only machine detail is a `uname` line (Linux, x86_64). The repository belongs to the account listed as `author` of the `elysia` npm package, and Elysia is one of the benchmarked frameworks. |

### Security advisories (OSV, queried 2026-12-13)

| Package | Entries | Published in 2026 | HIGH in 2026 | Examples |
| --- | ---: | ---: | ---: | --- |
| `hono` | 57 | 49 | 5 | [GHSA-88fw-hqm2-52qc](https://github.com/advisories/GHSA-88fw-hqm2-52qc), HIGH, 2026-06-16: "CORS Middleware reflects any Origin with credentials when `origin` defaults to the wildcard". Five MODERATE/LOW entries on 2026-11-12 (RegExpRouter wildcard middleware skip, `validator('form')` skip, `mount()` middleware bypass, `csrf()` and `text/ping`, `css` helper escaping). |
| `@hono/node-server` | 9 | 7 | 1 | [GHSA-wc8c-qw6v-h7f6](https://github.com/advisories/GHSA-wc8c-qw6v-h7f6), HIGH, 2026-03-04: authorization bypass for protected static paths through encoded slashes. |
| `effect` | 3 | 3 | 2 | [GHSA-38f7-945m-qr2g](https://github.com/advisories/GHSA-38f7-945m-qr2g), HIGH: `AsyncLocalStorage` context lost under concurrent load with RPC, fixed in 3.20.0. [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), HIGH: ReDoS in `Schema.TemplateLiteral`, fixed in 3.22.1. [GHSA-chp3-j5qr-2vfr](https://github.com/advisories/GHSA-chp3-j5qr-2vfr), MODERATE: cookie attribute injection in `@effect/platform` `makeCookie()`. |
| `@effect/platform-node` | 0 | 0 | 0 | |

### Adopters

| Project | Who and where | Source |
| --- | --- | --- |
| Hono | The "Who is using Hono?" table names cdnjs (API server), Cloudflare D1 and Cloudflare Workers KV ("internal API server"), Unkey, Clerk (all on Workers), OpenStatus (Bun), Deno Benchmarks, BaseAI, and PostHog ("Hono is used for the MCP server"). | [hono.dev/docs](https://hono.dev/docs/) |
| Effect HTTP server | OpenCode's server imports `HttpEffect`, `HttpRouter` and `UrlParams` from `effect/http` and `HttpApiBuilder` from `effect/http-api` (L56-57). Its workspace catalog pins `effect` 4.1.0 and also lists `hono` 4.13.13. | [anomalyco/opencode @b89c7e1 packages/server/src/routes.ts](https://github.com/anomalyco/opencode/blob/b89c7e13489e180d5b257608b36788efea99193b/packages/server/src/routes.ts#L56-L57) |
| Effect (whole library) | The homepage strip "In production at" shows logos with alt text Cloudflare and T3. Talks are listed from OpenCode, MasterClass and OpenRouter. | [effect.website](https://effect.website/) |

### Lint rules that exist

| Tool | For | Version (date) | Downloads/week | Rules |
| --- | --- | --- | ---: | --- |
| `eslint-plugin-hono` (third party) | Hono | 1.4.0 (2026-11-21) | 1,913 | 15, among them `param-name-mismatch`, `no-duplicate-routes`, `no-multiple-next`, `no-unused-context-response`, `prefer-http-exception` and `no-process-env` ([registry README](https://registry.npmjs.org/eslint-plugin-hono)). |
| `@effect/tsgo` (Effect-TS) | Effect | 0.78.0 (2026-12-13) | 3,206,935 | 158 diagnostics. Two concern stability labels: `unstableApiUsage`, "Warns when using an API marked @stability unstable", and `experimentalApiUsage`. Also exposed as Oxlint rules `effecttsgo/*`. See [layers.md](layers.md#effect-42). |
| `oxlint-plugin-effect` (third party, Oxlint JS plugin) | Effect | 0.32.4 (2026-11-17) | 82,165 | 73 rules, such as `effect/noTryCatch`, `effect/noUnboundedRetry` and `effect/noUnboundedConcurrency` ([registry README](https://registry.npmjs.org/oxlint-plugin-effect)). |

## (b) HTTP client: `fetch`, axios and Effect's HTTP client

| Fact | `fetch` | axios | Effect `HttpClient` (`effect/http`) |
| --- | --- | --- | --- |
| Version | Built into the runtime. Node v26.15.0 bundles undici 8.14.1 ([src/undici_version.h](https://github.com/nodejs/node/blob/v26.15.0/src/undici_version.h)). | 1.22.0, 2026-12-02. The `v0x` line is at 0.36.0, published the same day. | `effect` 4.2.1, 2026-12-06 |
| License | Node and undici: MIT | MIT | MIT |
| Maintainers and concentration | nodejs/undici: 647 commits by 50 authors in 52 weeks; 2 authors cover 50%. | npm maintainers: 1. 502 commits by 30 authors; the top author wrote 408 (81%), so 1 author covers 50%. | See the Effect column in (a). |
| Downloads/week | n/a (built in) | 156,448,129. `axios-retry`: 12,348,744. | `effect` 60,598,546 (whole library) |
| Stability | Node `globals.md`: `fetch` is "No longer experimental" since v21.0.0, under the file's "Stability: 2 - Stable" ([globals.md](https://github.com/nodejs/node/blob/v26.15.0/doc/api/globals.md)). | 1.x. The README marks `CancelToken` and the concurrency helpers "(deprecated)". | `@stability unstable` |
| Node 26 | Global `fetch` (undici 8.14.1) | `http` adapter. README: "Make [http](https://nodejs.org/api/http.html) requests from Node.js." | `FetchHttpClient`, or `NodeHttpClient` and `Undici` from `@effect/platform-node` (dependency `undici ^8.14.0`) |
| Cloudflare Workers | Runtime `fetch` | The README names no Workers support. The fetch adapter, added in v1.7.0, is used "when the `xhr` and `http` adapters are not available in the build or not supported by the environment" ([README L2483-2485](https://github.com/axios/axios/blob/v1.22.0/README.md?plain=1#L2483-L2485)). | `FetchHttpClient` (uses `globalThis.fetch`) |
| Bun | Runtime `fetch` | README gives `bun add axios`. On HTTP/2 it says: "Axios relies on Node.js APIs, so HTTP/2 works in supported Node.js versions but may not work in other environments such as Bun or Deno." (L2583) | `@effect/platform-bun` `BunHttpClient`, or `FetchHttpClient` |
| React Native | RN global `fetch`. In Expo SDK 56 and later it is `expo/fetch` (see below). | `xhr` adapter. The README has React Native `FormData` notes (L848, L1839). | `FetchHttpClient`. The `Fetch` reference "Defaults to `globalThis.fetch`" and can be replaced ([FetchHttpClient.ts L24-36](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/FetchHttpClient.ts#L24-L36)). |
| Errors | MDN: "A `fetch()` promise only rejects when the request fails, for example, because of a badly-formed request URL or a network error. A `fetch()` promise *does not* reject if the server responds with HTTP status codes that indicate errors". Listed exceptions: `AbortError` `DOMException` and `TypeError` ([MDN fetch](https://developer.mozilla.org/en-US/docs/Web/API/Window/fetch)). | `AxiosError` with a `code`: `ERR_BAD_OPTION_VALUE`, `ERR_BAD_OPTION`, `ERR_NOT_SUPPORT`, `ERR_DEPRECATED`, `ERR_INVALID_URL`, `ECONNABORTED`, `ERR_CANCELED`, `ETIMEDOUT`, `ECONNREFUSED`, `ERR_NETWORK`, `ERR_FR_TOO_MANY_REDIRECTS`, `ERR_BAD_RESPONSE`, `ERR_BAD_REQUEST` and `ERR_FORM_DATA_DEPTH_EXCEEDED` ([README "Error types", L1478-1509](https://github.com/axios/axios/blob/v1.22.0/README.md?plain=1#L1478-L1509)). | `HttpClientError` with a `reason` of `TransportError`, `EncodeError`, `InvalidUrlError`, `StatusCodeError`, `DecodeError` or `EmptyBodyError`, typed in the error channel ([HttpClientError.ts L40-455](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpClientError.ts#L40-L455)). `HttpClient.filterStatusOk`, "Filters responses that return a 2xx status code", adds `HttpClientError` to the error type ([HttpClient.ts L623-630](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpClient.ts#L623-L630)). |
| Timeouts and abort | `signal` in `RequestInit`. `AbortSignal.timeout()` "aborts with a `TimeoutError` `DOMException` on timeout" ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)). | `timeout` (default `0`, no timeout) and `signal`. "For Axios timeout errors, the `http` and `xhr` adapters reject with `ECONNABORTED` by default. … The `fetch` adapter uses `ETIMEDOUT` regardless of this setting." (L1586) | `HttpClient.timeout`, since 4.1.0 ([HttpClient.ts L1155](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpClient.ts#L1155)). |
| Retries | `RequestInit` has no retry member ([MDN RequestInit](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit)). | The README at v1.22.0 has no match for "retry". Third-party `axios-retry` 4.5.0 was last published 2024-08-02. | `HttpClient.retry` and `HttpClient.retryTransient` ([L999](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpClient.ts#L999)): "A `Retry-After` header on a transient response, or on the response of a status code error, sets the minimum delay before the next attempt." |
| OpenTelemetry | Node: `@opentelemetry/instrumentation-undici` 0.36.1, "automatic instrumentation for `undici` and Node.js global `fetch`". Workers: `CloudflareTracer` describes "the spans the runtime creates for `fetch` and binding calls". | Node: `@opentelemetry/instrumentation-http` 0.302.0 instruments `http`/`https`, which the Node adapter uses. | A client span by default. `TracerPropagationEnabled`: "the client writes the compact B3 `b3` header and the W3C `traceparent` header. The default is on." ([L2323-2342](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/http/HttpClient.ts#L2323-L2342)) |
| Bundle size | 0 (built in) | bundlephobia `axios@1.22.0`: 59,105 B minified, 21,778 B gzip, 3 dependencies | Effect CI: the `http-client.ts` fixture (`FetchHttpClient` and one GET) is 29.09 KB with Rollup, minification and gzip ([PR #11805 comment](https://github.com/Effect-TS/effect/pull/11805), 2026-12-10) |
| Security notes | undici: 55 OSV entries, 40 in 2026, 16 HIGH in 2026 (for example [GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx), "TLS certificate validation bypass via dropped tls options in Agent", 2026-10-27). | 55 OSV advisories, 48 in 2026, 20 HIGH in 2026. Malware: [MAL-2026-2307](https://osv.dev/vulnerability/MAL-2026-2307), versions 1.14.1 and 0.30.4, published 2026-03-31: "The npm package "axios" was compromised and a malicious dependency was added called "plain-crypto-js". The malicious code appears to install a remote access trojan." README: "By default `maxContentLength` and `maxBodyLength` are `-1` (unlimited)." | No OSV entry names the HTTP client. `effect` has 3 entries in total (see (a)). |

### Published benchmarks

| Source | Result | Methodology caveats |
| --- | --- | --- |
| [undici README v8.14.1, L22-45](https://github.com/nodejs/undici/blob/v8.14.1/README.md?plain=1#L22-L45) | HTTP/1.1: `undici - fetch` 5,438.50 req/s, `axios` 5,448.08 req/s, `node-fetch` 4,711.86 req/s, `undici - request` 16,850.87 req/s. | "a simple getting data example using 50 TCP connections with a pipelining depth of 10 running on Node 24.14.1". The benchmark is published by the undici project. Effect's client is not included. |

## (b) React Native: Expo `fetch` and Nitro Fetch

| Fact | Expo `fetch` (`expo/fetch`) | Nitro Fetch (`react-native-nitro-fetch`) |
| --- | --- | --- |
| Version | Ships in `expo` 58.1.3 (2026-12-12; `next` 59.0.1) | 1.11.0, 2026-11-20 (GitHub release v1.11.0). The repository was created 2025-09-03. |
| License | MIT | MIT |
| Maintainers and concentration | npm maintainers: 14. expo/expo: 8,424 commits by 192 authors in 52 weeks; 8 authors cover 50%. 54,078 stars. | npm maintainers: 2. 275 commits by 33 authors; the top author wrote 210 (76%), so 1 author covers 50%. 1,042 stars. Built by Margelo (README). |
| Downloads/week | `expo` 18,515,969 | 334,305. Peer `react-native-nitro-modules`: 4,291,300. |
| What it is | "`expo/fetch` provides a [WinterCG-compliant Fetch API](https://fetch.spec.whatwg.org/) that works consistently across web and mobile environments" ([Expo SDK docs](https://docs.expo.dev/versions/latest/sdk/expo/), sdk-58 source). | "a general purpose network fetching library for React Native. It can be used as a drop-in replacement for the built-in `fetch(...)` method". It uses Cronet on Android and URLSession on iOS, with HTTP/1, HTTP/2 and HTTP/3 over QUIC, Brotli and a disk cache ([README @28a1efd](https://github.com/margelo/react-native-nitro-fetch/blob/28a1efd860e59ab56f76ad7d9d657fb7787d28d8/README.md)). |
| Default status | "On Android and iOS, `expo/fetch` is also installed as the global `fetch`." It can be turned off with `EXPO_PUBLIC_USE_RN_FETCH=1`. The changelog entry "Use `expo/fetch` as default fetch." sits under 56.0.0-preview.0, 2026-05-05 ([CHANGELOG L716-721 @31facdf](https://github.com/expo/expo/blob/31facdf11325957f355f83c33b911112c0894a43/packages/expo/CHANGELOG.md?plain=1#L716-L721)). | Opt in. Import it at each call site, or assign it to `globalThis.fetch` ("Global Replace" docs). It also provides an `XMLHttpRequest` bridge for axios and SuperAgent. |
| Platforms | Docs frontmatter for the `expo` package: android, ios, tvos, web, expo-go | Android and iOS (native code). Peers: `react-native-nitro-modules >=0.37.1` (0.37.2 is the latest, a 0.x line), `react-native-worklets >=0.8.0`. |
| Streaming | `resp.body.getReader()` (docs example) | `stream: true` returns a `ReadableStream` body |
| Timeouts and abort | `AbortSignal`. The changelog records a fix where "aborting via an `AbortSignal` now rejects the in-flight read with an `AbortError` instead of hanging forever". | `AbortController`. `init.timeoutMs` "fails the request after that many milliseconds without receiving data" and "does nothing with `stream: true`" ([docs/api.md L10-12](https://github.com/margelo/react-native-nitro-fetch/blob/28a1efd860e59ab56f76ad7d9d657fb7787d28d8/docs/api.md?plain=1#L10-L12)). |
| Retries | No match for "retry" on the docs page | No match for "retry" in the README |
| Observability | Requests are reported to the React Native DevTools Network panel on Android and iOS (changelog, PRs #53029 and #52867). No OpenTelemetry integration found. | The agent skill covers `NetworkInspector` and "native tracing". No OpenTelemetry integration found. |
| Bundle size | Part of `expo` | bundlephobia `react-native-nitro-fetch@1.11.0`: 2,723 B minified, 1,116 B gzip (JavaScript only; native code not counted) |
| Benchmarks | None published on the docs page | "around **15–25% faster** than the built-in `fetch` (release build, idle, Wi-Fi)". 10 runs: median 190 ms built-in against 148 ms Nitro ([benchmarks.mdx](https://github.com/margelo/react-native-nitro-fetch/blob/28a1efd860e59ab56f76ad7d9d657fb7787d28d8/docs-website/content/docs/benchmarks.mdx)). Caveats from the page: "Android, Samsung F14, release build, device idle on Wi-Fi"; "14 public endpoints, alternating order, stall-corrected"; "Numbers are device-, network-, and time-specific." The comparison baseline is React Native's built-in `fetch`, not `expo/fetch`. |
| Security advisories (OSV) | `expo`: 2 entries, from 2022 and 2023. None concerns `expo/fetch`. | 0 |
| Agent tooling | The docs page starts with an `AgentInstructions` block ("Run `npx @expo/agent-cli docs:sync`") | A `nitro-fetch` agent skill, with a Claude Code plugin marketplace entry ([skills.mdx](https://github.com/margelo/react-native-nitro-fetch/blob/28a1efd860e59ab56f76ad7d9d657fb7787d28d8/docs-website/content/docs/skills.mdx)) |
| Adopters | Every Expo SDK 56+ app on Android and iOS that keeps the default | No adopter list in the README or docs |

## Coverage limits

- Commit concentration counts only default-branch commits as GitHub's statistics endpoint reports them. Work on other branches and co-authored commits are not counted.
- bundlephobia sizes include every export of the main entry. A tree-shaken application bundle can be smaller. Effect's CI numbers are for specific fixtures and are not comparable with bundlephobia figures.
- OSV counts depend on how each advisory lists its package names. Advisories for `@effect/platform` (the v3 package) are not counted under `effect`.
- No published benchmark compares Effect's HTTP client with `fetch` or axios, and none compares `expo/fetch` with Nitro Fetch.
- Adopter lists are self-published by each project, except the OpenCode entry, which was read from source.
