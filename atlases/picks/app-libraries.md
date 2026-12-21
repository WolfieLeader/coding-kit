# Application libraries: one per job

Facts for choosing one library per job in the TypeScript kit's first slice: Node 26, Cloudflare Workers, and React 19 in the browser, with Effect 4.2 as an optional style layer. Each job starts with what the platforms provide built in, then lists the candidates.

Already decided and not covered: Zod 4.6 (`zod/mini` in browser bundles), Drizzle ORM 1.0, oxlint, oxfmt, TypeScript 7, and pnpm with Turborepo. The Go kit's stack is in [kits/go/README.md](../../kits/go/README.md); Go facts appear where a job has a Go side.

Data as of 2026-12-14. Sources: the npm registry, the npm downloads API, the OSV API, the bundlephobia API, `gh api`, proxy.golang.org, and the pinned pages below. Short names used in this file:

| Short name | Source |
| --- | --- |
| NODE | [nodejs/node at v26.15.0](https://github.com/nodejs/node/tree/v26.15.0) (2026-12-09, 'Lithium' LTS). Local checks ran on Node 26.13.1 (V8 14.6.202.34, OpenSSL 3.5.9). |
| CFD | [cloudflare/cloudflare-docs at fdfea8b](https://github.com/cloudflare/cloudflare-docs/tree/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content), paths under `src/content/` |
| WORKERD | [cloudflare/workerd at v1.20261211.1](https://github.com/cloudflare/workerd/tree/v1.20261211.1) |
| BCD | `@mdn/browser-compat-data` 8.1.13 (2026-12-10) |
| WF | `web-features` 3.50.0 (2026-12-10) |
| REACT | [reactjs/react.dev at 3d9862b](https://github.com/reactjs/react.dev/tree/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content), paths under `src/content/` |
| GO | [golang/go at go1.27.5](https://github.com/golang/go/tree/go1.27.5) |
| OTEL | [OpenTelemetry specification v1.63.0, `logs/data-model.md`](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.63.0/specification/logs/data-model.md) (2026-11-23) |
| LAYERS | `atlases/typescript/layers.md` on branch `atlas/typescript`, commit `e6248136a04300b308bad2409f221e1bdd4726a2` |

Column meanings in the candidate tables are defined under [Method](#method).

## Summary

- **Built-ins that cover a job on some platforms:**

  | Job | Node 26 | Workers | Browsers |
  | --- | --- | --- | --- |
  | Dates | Temporal on by default since 26.0.0 | Temporal on for compatibility date `2026-12-01` or later | Chrome 144, Firefox 139; Safari only in 27.3 beta. WF: not Baseline. |
  | IDs | `crypto.randomUUID()` (v4) and `crypto.randomUUIDv7()` (added v26.1.0) | `crypto.randomUUID()` (v4) only. `randomUUIDv7` "is not supported". | `crypto.randomUUID()` (v4), secure contexts only |
  | Env | `--env-file`, `process.loadEnvFile`, `util.parseEnv`, stable since v24.10.0 | `env` from `cloudflare:workers`, `process.env` (from 2025-04-01), `secrets.required` | n/a |
  | Password hashing | `crypto.argon2` / `argon2Sync`, marked stable in 26.4.0 | No argon2. PBKDF2 via WebCrypto, capped at 100,000 iterations by WORKERD's default limit | n/a |
  | Timeouts | `AbortSignal.timeout` / `any` | Same statics | Same statics, Baseline high |
  | CLI args | `util.parseArgs` (stable since v20.0.0; option types `boolean` or `string` only) | n/a | n/a |
  | HTML sanitizing | none | `HTMLRewriter` (a parser and rewriter, not described as a sanitizer) | `Element.setHTML` in Chrome 146 and Firefox 148; not Safari. WF: not Baseline. |
  | Logging | `console` | `console` captured by Workers Logs, JSON fields indexed | `console` |
  | Forms | n/a | n/a | React 19 `<form action>`, `useActionState`, `useOptimistic`, `useFormStatus` |

- **Go:** Go 1.27's standard library has package `uuid` with `NewV7`. `crypto/pbkdf2` is in the standard library; Argon2 is only in `golang.org/x/crypto/argon2`.
- **Advisories and notices to know before picking:**
  - `react-hook-form` 7.73.0 was malware: [MAL-2026-2853](https://osv.dev/vulnerability/MAL-2026-2853) (GHSA-w8j3-qvc3-h56f), published 2026-04-18. The version is gone from the registry: `npm view react-hook-form@7.73.0` returns E404.
  - `dompurify`: 27 OSV entries published in 2026 (2 HIGH, 16 MODERATE, 9 LOW). `sanitize-html`: 9 in 2026, including CRITICAL [GHSA-rpr9-rxv7-x643](https://osv.dev/vulnerability/GHSA-rpr9-rxv7-x643) (2026-05-14).
  - `nanoid`: 3 HIGH entries in 2026. `uuid`: 1 MODERATE in 2026.
  - `vitest` and `@vitest/browser`: 4 CRITICAL entries in 2026, all fixed in the 5.x line (see Testing).
  - `@cloudflare/vitest-pool-workers` is deprecated in favour of `@cloudflare/vitest-plugin` (LAYERS, "Cloudflare Workers > Versions").
  - No release in 2026: `consola`, `winston`, `luxon`, `@js-temporal/polyfill`, `ulid`, `typeid-js`, `bcrypt`, `bcryptjs`, `jsonwebtoken`, `big.js`, `decimal.js`, `clipanion` (last version 4.0.0-rc.4, 2024-09-06).
- **Headline per job:**
  1. Logging: pino is CJS and its transports need `node:worker_threads`, a non-functional stub on Workers. LogTape has zero dependencies and runs on Workers; one author wrote 95% of its commits. Workers Logs indexes JSON `console` output without a library.
  2. Dates: Temporal is native on Node 26 and on Workers from compatibility date 2026-12-01. Safari ships it only in beta. `temporal-polyfill` 1.0.9 is 19,444 bytes gzip.
  3. IDs: Node 26 and Go 1.27 have UUIDv7 built in; Workers and browsers have only v4.
  4. Config: `@t3-oss/env-core` accepts any Standard Schema validator; `envalid` 9 is ESM only with zero dependencies.
  5. Password hashing: Node 26 `crypto.argon2` is stable, but `node-argon2`'s README lists what it lacks (PHC strings, verify, rehash). On Workers there is no Argon2.
  6. JOSE: `jose` 6.3.1 has zero dependencies and names Node, browsers, Workers, Deno and Bun. `jsonwebtoken` depends on Node and has had no release in 2026.
  7. Money: there is no decimal type (TC39 Decimal is at Stage 1, Amount at Stage 2). `dinero.js` 2.0.0 shipped on 2026-03-02 as a rewrite.
  8. Retries: `p-retry` 9.0.0, ESM only, Node `>=22`. Effect's `Schedule` is stable.
  9. CLIs: `commander` 15 is ESM only and has 831,943,977 downloads/week. `citty` is built on `util.parseArgs`.
  10. Testing: Vitest 5 requires Node 22 and Vite 6.4. Playwright 1.66 moved component testing into a built-in `mount` fixture.
  11. HTML: DOMPurify needs a DOM; on Workers its README points to a third-party project. `sanitize-html` runs on htmlparser2.
  12. Data and state: react.dev names TanStack Query, useSWR and React Router as client-side caches.
  13. Forms: React 19 `<form action>` resets uncontrolled fields after a successful Action. React Hook Form v8 is in beta.

## 1. Logging

### Built in

- **Node 26:** `console`.
- **Workers: Workers Logs** (CFD `docs/workers/observability/logs/workers-logs.mdx`):
  - It is turned on with `observability.enabled` and `observability.logs.enabled` in the Wrangler config. Options: `head_sampling_rate` ("optional. default = 1.", L48) and `invocation_logs` (L179).
  - [L161](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/observability/logs/workers-logs.mdx?plain=1#L161): "it is recommended you log in JSON format. Workers Logs automatically extracts the fields and indexes them intelligently in the database."
  - Each invocation adds one invocation log (L175). Its fields include `$metadata.requestId`, "ID shared by the invocation log and the console logs and exceptions from the same invocation", and `$metadata.traceId`, "Trace ID associated with the invocation" (L222-223).
  - Redaction: "Workers Logs replaces sensitive values with a placeholder, such as `REDACTED`" (L244). "Redaction uses heuristic rules. Logs can retain client IP addresses in headers such as `cf-connecting-ip`, and query parameter values that the rules do not match. Do not put secrets in URLs." (L252).
  - Limits (L330-336): retention 7 days; 5 billion logs per account per day; 256 KB per log.
- **Workers: OpenTelemetry export** (CFD `docs/workers/observability/opentelemetry-export.mdx`):
  - "Workers can export OpenTelemetry-compliant logs and traces to external destinations." (L13). `observability.traces.destinations` and `observability.logs.destinations` name destinations set up in the dashboard (L24-49).
  - [L57-58](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/observability/opentelemetry-export.mdx?plain=1#L57-L58): "By default, `persist` is `true`. Logs and traces are exported and stored in Cloudflare. Beginning December 1, 2026, persisted data contributes to Cloudflare Observability ingestion and storage usage."
  - L69: "Workers infrastructure metrics and custom metrics cannot be exported through OpenTelemetry."
- **Workers: tracing** (Beta):
  - "Cloudflare Workers provides tracing instrumentation **out of the box** — no code changes or SDK are required." (CFD `docs/workers/observability/traces/index.mdx` L27).
  - Custom spans come from `import { tracing } from "cloudflare:workers"` or `ctx.tracing`, with `enterSpan()`, `startActiveSpan()`, `startSpan()` and `getActiveSpan()` (CFD `docs/workers/observability/traces/custom-spans.mdx`, Beta).
  - Known limitation: "When exporting traces to external platforms, trace IDs are not propagated to services outside of Cloudflare." ([`traces/known-limitations.md` L23](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/observability/traces/known-limitations.md?plain=1#L23)).
- **Workers: `node:worker_threads`** is a "module stub", enabled by default with `nodejs_compat` for compatibility dates on or after 2026-03-17 (CFD `compatibility-flags/enable-nodejs-worker-threads-module.md` L9-16). CFD `docs/workers/runtime-apis/nodejs/index.mdx` lists it under "Non-functional stub modules".
- **Browsers:** `console`.

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `pino` | 10.4.0, 2026-10-02 | MIT | CJS (`type: commonjs`, no `exports`), bundled | 6 / 6 | 4 | 87,732,691 | 66 by 35 authors; top 32%; 4 to 50% | 0 | 14,062 / 5,026 |
| `@logtape/logtape` | 2.4.3, 2026-11-26 | MIT | ESM+CJS, bundled; 0 deps | 270 / 102 | 1 | 1,344,916 | 711 by 13; top 95%; 1 to 50% | 0 | 69,042 / 20,446 |
| `consola` | 3.4.2, 2025-03-18 | MIT | ESM+CJS, bundled; 0 deps | 0 | 2 | 68,350,324 | 0 human commits (one renovate commit, 2026-03-01) | 0 | 6,346 / 2,475 |
| `winston` | 3.19.0, 2025-12-07 | MIT | CJS, bundled; 11 deps | 0 | 8 | 40,658,092 | 6 by 4; last 2026-07-16 | 0 | 153,253 / 38,168 |
| `effect` (Logger module) | 4.2.1, 2026-12-06 | MIT | ESM only, bundled | 155 / 39 | 2 | 60,598,546 (whole library) | 3,715 by 338; top 37%; 2 to 50% | 3 / 3 | n/a |

### Feature facts

| Fact | pino | LogTape | consola | winston | Effect `Logger` |
| --- | --- | --- | --- | --- | --- |
| JSON output | JSON lines by default ("adds a `name` field to every JSON line logged", [api.md L58](https://github.com/pinojs/pino/blob/v10.4.0/docs/api.md?plain=1#L58)). Levels `trace` 10 to `fatal` 60 (L1187). | `jsonLinesFormatter` | No JSON reporter built in. The README's "Simple JSON reporter" example writes `console.log(JSON.stringify(logObj))` ([README L199-208](https://github.com/unjs/consola/blob/v3.4.2/README.md?plain=1#L199-L208)). | Default `format` is `winston.format.json` ([README L162](https://github.com/winstonjs/winston/blob/v3.19.0/README.md?plain=1#L162)) | `Logger.consoleJson`, `Logger.formatJson` (stable) |
| Redaction | `redact` option: paths plus `censor` and `remove` options. [redaction.md L114-115](https://github.com/pinojs/pino/blob/v10.4.0/docs/redaction.md?plain=1#L114-L115) says it "is built on top of `fast-redact`" and "adds about 2% overhead", but `package.json` L100 depends on `@pinojs/redact ^0.4.0`. L127: "Path strings must not originate from user input." | Separate package `@logtape/redaction` (308,491/wk): pattern-based and field-based. "No redaction system is perfect." ([manual/redaction.md L21](https://github.com/dahlia/logtape/blob/2.4.3/docs/manual/redaction.md?plain=1#L21)) | None in the README | None in the README | `Redacted` values print as `<redacted>` in string and JSON output (stable) |
| OTel correlation | `@opentelemetry/instrumentation-pino` 0.72.1 (18,344,076/wk, Node `>=22.15.0`) covers pino `>=5.14.0 <11`. It adds `trace_id`, `span_id` and `trace_flags` ("log correlation") and sends records to the OTel Logs SDK ("log sending", pino 7 and later) ([README L6-21, L57](https://github.com/open-telemetry/opentelemetry-js-contrib/blob/instrumentation-pino-v0.72.1/packages/instrumentation-pino/README.md?plain=1#L6-L21)). Also `pino-opentelemetry-transport` 5.0.0 (488,113/wk), which writes the OTel log data model over OTLP. | `@logtape/otel` 2.4.3 (96,171/wk, 9 deps) maps levels to SeverityNumber. It calls `logger.emit` without a context argument; the OTel SDK then uses `context.active()` (opentelemetry-js v3.1.2 `packages/sdk-logs/src/Logger.ts` L41). Its http/json protocol "Works in all environments including browsers"; gRPC does not run in browsers. | None found | `@opentelemetry/instrumentation-winston` 0.71.1 (17,709,381/wk) covers `>=1.0.0 <4`; log sending also needs `@opentelemetry/winston-transport` (3,413,256/wk) | `tracerLogger` records logs as span events and is in the default logger set. `effect/observability/OtlpLogger` is `@stability unstable` and writes `traceId` and `spanId` ([OtlpLogger.ts L294-295](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/observability/OtlpLogger.ts#L294-L295)). `@effect/opentelemetry` 4.2.1: 2,590,421/wk. |
| Workers | Transports run "in a separate worker thread" ([transports.md L49](https://github.com/pinojs/pino/blob/v10.4.0/docs/transports.md?plain=1#L49)) through `thread-stream` (`package.json` L110). "Due to its internal architecture based on Worker Threads, it is not possible to bundle Pino *without* generating additional files." ([bundling.md L3](https://github.com/pinojs/pino/blob/v10.4.0/docs/bundling.md?plain=1#L3)). Not run on workerd for this atlas. | Lists Deno, Node.js, Bun, browsers and edge functions. LogTape's own comparison table marks LogTape ✅ and winston and Pino ❌ for "Edge functions" ([comparison.md L147-153](https://github.com/dahlia/logtape/blob/2.4.3/docs/comparison.md?plain=1#L147-L153)). | Not stated | Not stated | Runs where `effect` runs |
| Browser | Browser build. `pino.destination()`, `pino.transport()` and `pino.multistream()` are "available in Node.js only" ([browser.md L23-29](https://github.com/pinojs/pino/blob/v10.4.0/docs/browser.md?plain=1#L23-L29)). | Yes (see above) | "Browser support"; `consola/browser` build ([README L19, L73](https://github.com/unjs/consola/blob/v3.4.2/README.md?plain=1#L19)). `CONSOLA_LEVEL` is "not supported for browser and core builds" (L237). | Not stated | Yes |
| Performance claims | README: "In many cases, Pino is over 5x faster than alternatives." ([README L111](https://github.com/pinojs/pino/blob/v10.4.0/README.md?plain=1#L111)). The benchmarks page was last changed 2022-06-01 and names no machine. | [comparison.md L202-232](https://github.com/dahlia/logtape/blob/2.4.3/docs/comparison.md?plain=1#L202-L232), last changed 2026-07-30, run with LogTape 2.2.0 and Pino 10.3.1. Console logging, ns/iteration: Node LogTape 451, Pino 339; Bun 215 and 944; average 352 and 553. Null output, average: LogTape 301, Pino 750, winston 743. Run by LogTape's author; no machine named. | None | None | None found |

### OpenTelemetry severity numbers

- OTEL, "Field: SeverityNumber" (Stable): ranges TRACE 1-4, DEBUG 5-8, INFO 9-12, WARN 13-16, ERROR 17-20, FATAL 21-24. `0` means unspecified. A record with no severity is interpreted as INFO (9).
- Appendix B of the same file maps zap's `DPanic` to 18, `Panic` to 19 and `Fatal` to 21.
- Go `log/slog` levels: Debug -4, Info 0, Warn 4, Error 8. `otelslog` sets SeverityNumber to the level plus an offset, so Info maps to 9.

### What OpenTelemetry costs, and what each alternative covers

**TypeScript, measured installs** (`npm install --ignore-scripts` into empty folders, 2026-12-14; sizes from `du -sk` on `node_modules`):

| Install | Packages | Size on disk |
| --- | ---: | ---: |
| (a) `@opentelemetry/sdk-node` 0.302.0 + `exporter-trace-otlp-http` + `exporter-logs-otlp-http` | 68 | 40,800 KB |
| (b) (a) + `@opentelemetry/auto-instrumentations-node` 0.84.1 | 190 | 70,168 KB |
| (c) `dd-trace` 6.28.0 (Node `>=22`) | 29 | 103,428 KB, of which 78,812 KB are `@datadog/*` native packages |
| (d) `pino` 10.4.0 | 13 | 2,384 KB |
| (e) `@logtape/logtape` 2.4.3 | 1 | 1,440 KB |

- OTel JS `latest` tags: `@opentelemetry/sdk-node` 0.302.0 (2026-12-02), `@opentelemetry/sdk-logs` 3.1.2, `@opentelemetry/api` 1.10.0, `@opentelemetry/api-logs` 0.223.0.
- `dd-trace` without OTel:
  - `logInjection` (`DD_LOGS_INJECTION`) is "@default false" (`index.d.ts` L611-617 at v6.28.0). Its pino, winston and bunyan plugins add `dd.trace_id`, `dd.span_id`, `service`, `version` and `env`.
  - README: "The wrapper does not instrument client or edge bundles."
- Workers without a library: Workers Logs plus built-in tracing and OTLP export, as above.

**Go, measured binaries** (Go 1.27.5, darwin/arm64, `go build -trimpath`; module counts from `go list -m all` and `go version -m`):

| Program | Modules in graph | Modules compiled in | Binary | Stripped (`-s -w`) |
| --- | ---: | ---: | ---: | ---: |
| (a) `log/slog` `JSONHandler` only | 0 | 0 | 3,960,338 B | 2,613,618 B |
| (b) `otelslog` + `sdk/log` + `otlploghttp` + `sdk/trace` + `otlptracehttp` | 59 | 27 (incl. grpc, protobuf, genproto, x/net, `cenkalti/backoff/v7`); 277 graph edges | 21,447,474 B | 14,568,866 B |
| (c) `dd-trace-go/v2` + `contrib/log/slog/v2` | 167 | 58; 858 graph edges | 22,317,314 B | 14,979,298 B |

- Versions: `go.opentelemetry.io/otel` v1.48.0 (2026-12-03); `otlploghttp` v0.24.0; `otelslog` v0.21.1 (2026-12-05); `dd-trace-go/v2` and `contrib/log/slog/v2` v2.12.0 (2026-11-03).
- `otelslog` is a `slog.Handler` that converts each record and calls `logger.Emit(ctx, …)`; its `go.mod` requires `otel` v1.48.0 and `otel/log`.
- Trace IDs in logs without OTel: dd-trace-go's `contrib/log/slog` `WrapHandler` adds `dd.trace_id` and `dd.span_id` from `tracer.SpanFromContext` at the record's root level.
- A dd-trace-go build compiles in `go.uber.org/zap` (through datadog-agent and the OTel collector `component` module) and `go.opentelemetry.io/otel`. Counted from `go version -m` on binary (c).
- `log/slog` alone: `ReplaceAttr` can "sanitize personal information" ([handler.go L147-172](https://github.com/golang/go/blob/go1.27.5/src/log/slog/handler.go#L147-L172)). The `LogValuer` example `Token` prints `REDACTED_TOKEN` ([example_logvaluer_secret_test.go L13-35](https://github.com/golang/go/blob/go1.27.5/src/log/slog/example_logvaluer_secret_test.go#L13-L35)). [doc.go L215-224](https://github.com/golang/go/blob/go1.27.5/src/log/slog/doc.go#L215-L224): "you can redact secret information like passwords".

### Go: zap and zerolog

| Module | Latest | Commits, 12 mo | Claims and notes |
| --- | --- | --- | --- |
| `go.uber.org/zap` | v1.28.0, 2026-04-28 | 14 by 9; top 21%; 3 to 50% | README: "Blazing fast", "4-10x faster than other structured logging packages". The slog handler `zapslog` is in `go.uber.org/zap/exp` v0.3.0 (2024-10-22). |
| `github.com/rs/zerolog` | v1.35.1, 2026-04-20 | 35 by 21; top 29%; 5 to 50% | README: "Zero Allocation JSON Logger"; "zerolog provides a `slog.Handler` implementation" (L719-721). |

- Bans found in public configs, recorded in [go-lint/lint-patterns.md](../go-lint/lint-patterns.md): SigNoz's depguard rule `nozap`, "Do not use zap logger. Use slog instead." (L331), and milvus's `no-zap-outside-mlog`.

## 2. Dates and time

### Built in

- **Node 26:** "The Temporal API is now enabled by default in Node.js 26" ([CHANGELOG_V26.md L3391](https://github.com/nodejs/node/blob/v26.15.0/doc/changelogs/CHANGELOG_V26.md?plain=1#L3391), 26.0.0, 2026-05-05, PR #61806).
- **Workers:** "Temporal will be turned on for Workers with a compatibility date of `2026-12-01` or later." ([CFD changelog/workers/2026-12-01-temporal-api.mdx L13](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/changelog/workers/2026-12-01-temporal-api.mdx?plain=1#L13)). Flags `temporal` and `no_temporal` (CFD `compatibility-flags/temporal.md` L9-11).
- **Browsers (BCD):** Chrome 144 (2026-01-13), Firefox 139 (2025-05-27), Safari 27.3, which is in beta (the current release is 27.2). WF: Temporal is not Baseline.
- **TC39:** Temporal is in the finished proposals, with expected publication year 2027 (tc39/proposals at `442c38c`).
- Vitest 5 supports mocking Temporal (Testing, below).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `temporal-polyfill` | 1.0.9, 2026-11-29 | MIT | ESM only, bundled; 2 deps | 11 / 11 | 1 | 9,584,966 | 808 by 10; top 99%; 1 to 50% | 0 | 57,594 / 19,444 |
| `@js-temporal/polyfill` | 0.5.1, 2025-03-31 | ISC | ESM+CJS, bundled | 0 | 3 | 7,117,134 | 140 by 9; top 65%; 1 to 50% | 0 | 157,763 / 45,167 |
| `date-fns` | 4.4.0, 2026-05-29 | MIT | ESM+CJS, bundled; 0 deps | 5 / 4 | 1 | 130,678,708 | 315 by 15; top 95%; 1 to 50% | 0 | 70,724 / 17,488 |
| `dayjs` | 1.11.23, 2026-08-17 | MIT | CJS, bundled | 4 / 4 | 1 | 122,556,253 | 44 by 10; top 70%; 1 to 50% | 0 | 7,170 / 3,062 |
| `luxon` | 3.7.2, 2025-09-05 | MIT | ESM+CJS; types in `@types/luxon` 3.7.6 | 0 | 2 | 66,046,861 | 21 by 13; top 24%; 4 to 50% | 1 / 0 (HIGH ReDoS, 2023) | 70,637 / 21,895 |

- `temporal-polyfill` has no git tag for its 1.x releases; the newest tag in `fullcalendar/temporal-polyfill` is v0.3.2.
- Pre-releases: `date-fns` 5.0.0-alpha.0 (2026-05-29); `dayjs` 2.0.0-alpha.4 (2022-09-26); `luxon` 3.8.0-alpha.1 (2025-08-11).

## 3. IDs

### Built in

- **Node 26:** `crypto.randomUUID()` (v4). `crypto.randomUUIDv7()` was added in v26.1.0 ([crypto.md L6555](https://github.com/nodejs/node/blob/v26.15.0/doc/api/crypto.md?plain=1#L6555)). L6573: "The embedded timestamp relies on a non-monotonic clock and is not guaranteed to be strictly increasing."
- **Workers:** `crypto.randomUUID()` (CFD `docs/workers/runtime-apis/web-crypto.mdx` L127). In `node:crypto`, "`randomUUIDv7` is not supported." ([CFD nodejs/crypto.mdx L20](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/runtime-apis/nodejs/crypto.mdx?plain=1#L20)).
- **Browsers:** `crypto.randomUUID()` in Chrome 92, Firefox 95 and Safari 15.4 (BCD), in secure contexts only (MDN `mdn/content` at `4c2dd66`).
- **Go 1.27** has package `uuid` in the standard library:
  - `New()`: "At this time, New is equivalent to [NewV4]." ([uuid.go L62-67](https://github.com/golang/go/blob/go1.27.5/src/uuid/uuid.go#L62-L67)).
  - `NewV7()`: "NewV7 always returns UUIDs which sort in increasing order, except when the system clock moves backwards." ([L203-210](https://github.com/golang/go/blob/go1.27.5/src/uuid/uuid.go#L203-L210)).
  - `github.com/google/uuid` v1.6.0 dates from 2024-01-23. It had no release in 2026, and its last commit was on 2024-11-14.

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `uuid` | 14.0.3, 2026-10-10 | MIT | ESM only, bundled | 8 / 8 | 2 | 404,758,863 | 33 by 15; top 55%; 1 to 50% | 1 / 1 | 10,204 / 3,840 |
| `uuidv7` | 1.2.1, 2026-03-22 | Apache-2.0 | ESM+CJS, bundled | 2 / 2 | 1 | 5,031,123 | 19 by 2; top 95%; 1 to 50% | 0 | 4,815 / 1,762 |
| `nanoid` | 6.0.2, 2026-10-05 | MIT | ESM only, bundled; Node `^22 \|\| ^24 \|\| >=26` | 22 / 22 | 1 | 426,998,125 | 140 by 17; top 78%; 1 to 50% | 5 / 3 | 849 / 511 |
| `ulid` | 3.0.2, 2025-11-30 | MIT | ESM+CJS, bundled | 0 | 2 | 19,043,248 | 0; last commit 2025-11-30 | 0 | 4,520 / 1,972 |
| `typeid-js` | 1.2.0, 2025-02-04 | Apache-2.0 | ESM+CJS, bundled | 0 | 3 | 3,664,055 | 5 by 3; top 60%; 1 to 50% | 0 | 7,923 / 2,733 |

- `uuid`:
  - 14.0.0 (2026-04-19) breaking changes: "`crypto` is now expected to be globally defined (requires node@20+)"; drops node@18.
  - README: "Starting with `uuid@12` CommonJS is no longer supported."
  - 2026 entry: [GHSA-w5hq-g745-h8pq](https://osv.dev/vulnerability/GHSA-w5hq-g745-h8pq), MODERATE, 2026-04-22, "Missing buffer bounds check in v3/v5/v6 when buf is provided"; fixed in 11.1.1, 12.0.1 and 13.0.1.
- `nanoid`:
  - 6.0.0 (2026-07-12): "Made `nanoid()` and `customAlphabet()` 4 times faster"; "Removed Node.js 18 and 20 support."
  - README: "117 bytes (minified and brotlied)"; "50% faster than native `crypto.randomUUID()`."
  - 2026 entries, all HIGH:
    - [GHSA-28wg-ghj8-5hjv](https://osv.dev/vulnerability/GHSA-28wg-ghj8-5hjv), 2026-07-29, "non-secure generators can loop indefinitely with negative size"
    - [GHSA-2v37-7h3g-55p8](https://osv.dev/vulnerability/GHSA-2v37-7h3g-55p8), 2026-07-29, "custom generators can loop indefinitely when size is zero"
    - [GHSA-xwg4-73v4-xw9w](https://osv.dev/vulnerability/GHSA-xwg4-73v4-xw9w), 2026-09-01, "Integer Overflow or Wraparound"
- `typeid-js` has no release tag; its last commit is `6d3c9e5`. The TypeID spec is at "Version 0.3.0" (jetify-com/typeid at `23d60e7`).

## 4. Configuration and env

### Built in

- **Node 26** ("This API is no longer experimental" since v24.10.0 and v22.21.0 for all three):
  - `--env-file` ([cli.md L1273](https://github.com/nodejs/node/blob/v26.15.0/doc/api/cli.md?plain=1#L1273))
  - `process.loadEnvFile(path)` ([process.md L2740](https://github.com/nodejs/node/blob/v26.15.0/doc/api/process.md?plain=1#L2740))
  - `util.parseEnv(content)` ([util.md L2521](https://github.com/nodejs/node/blob/v26.15.0/doc/api/util.md?plain=1#L2521))
- **Workers:**
  - Variables "attach text strings or JSON values to your Worker" (CFD `docs/workers/configuration/environment-variables.mdx` L14).
  - `import { env } from "cloudflare:workers"` reads them anywhere (L65-70).
  - `process.env` is populated with `nodejs_compat` for compatibility dates on or after 2025-04-01 (L155).
  - Secrets: with `secrets.required` set, "`wrangler deploy` and `wrangler versions upload` will fail with a clear error if any required secrets are not configured on the Worker." ([CFD configuration/secrets.mdx L100](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/configuration/secrets.mdx?plain=1#L100)).
- **Zod (already decided):** `z.stringbool()` is documented "(e.g. parsing environment variables)" (zod v4.6.7 `packages/docs/content/api.mdx` L998-1031). The `zod` 4.6.7 OSV record [GHSA-mrhx-c7xc-m3w5](https://osv.dev/vulnerability/GHSA-mrhx-c7xc-m3w5) (HIGH, 2026-10-01, "Zod can exhaust memory while validating oversized constrained collections") is fixed in 4.6.6.
- **Effect:** `Config` is stable, with constructors for redacted values, schemas, ports, URLs and more. The default provider is `ConfigProvider.fromEnv()` ([ConfigProvider.ts L318-353](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/ConfigProvider.ts#L318-L353)).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `@t3-oss/env-core` | 0.13.11, 2026-03-22 | MIT | ESM only, bundled; 0 deps | 1 / 1 | 2 | 6,079,806 | 18 by 11; top 44%; 2 to 50%; last 2026-04-01 | 0 | 1,607 / 858 |
| `envalid` | 9.0.0, 2026-10-23 | MIT | ESM only, bundled; 0 deps; Node `>=22` | 3 / 2 | 1 | 1,101,620 | 27 by 4; top 85%; 1 to 50% | 0 | 5,652 / 2,424 |

- `@t3-oss/env-core` README: "ESM only"; "You may use any Standard Schema compliant validator". Options include `clientPrefix`, `runtimeEnv`, `runtimeEnvStrict` and `emptyStringAsUndefined`.
- `envalid` 9.0.0 release notes: Node v22 minimum, ESM only, zero runtime dependencies, and "Empty/whitespace strings now count as missing". The README at the [v9.0.0 tag](https://github.com/af/envalid/blob/v9.0.0/README.md) still says "envalid v9 is in beta!".

## 5. Password hashing

### Built in

- **Node 26:**
  - `crypto.argon2(algorithm, parameters, callback)` and `crypto.argon2Sync`, added in v24.7.0 ([crypto.md L3651, L3735](https://github.com/nodejs/node/blob/v26.15.0/doc/api/crypto.md?plain=1#L3651)).
  - Node 26.4.0 (2026-06-24) carries "doc,crypto: mark argon2 and encap/decap as stable" ([CHANGELOG_V26.md L2600](https://github.com/nodejs/node/blob/v26.15.0/doc/changelogs/CHANGELOG_V26.md?plain=1#L2600)).
  - WebCrypto `Argon2d`, `Argon2i` and `Argon2id` are under "Modern Algorithms", "Stability: 1.1 - Active development", and need OpenSSL 3.2 ([webcrypto.md L115-126](https://github.com/nodejs/node/blob/v26.15.0/doc/api/webcrypto.md?plain=1#L115-L126)).
  - `crypto.scrypt` is also available.
  - Measured locally (Node 26.13.1, Apple silicon): `argon2Sync('argon2id', …)` with m=19456 KiB, t=2, p=1 took 20.5 ms on its first call.
- **Workers:**
  - "`argon2` and `argon2Sync` are not supported." ([CFD nodejs/crypto.mdx L19](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/runtime-apis/nodejs/crypto.mdx?plain=1#L19)).
  - WebCrypto supports PBKDF2 (CFD `web-crypto.mdx` L537). The `webcrypto_modern_algorithms` flag "enables a subset" of the Modern Algorithms draft (L557), covering ML-DSA and ML-KEM.
  - WORKERD [`limit-enforcer.h` L28-29, L86-92](https://github.com/cloudflare/workerd/blob/v1.20261211.1/src/workerd/io/limit-enforcer.h#L86-L92) sets `DEFAULT_MAX_PBKDF2_ITERATIONS = 100'000` and `DEFAULT_MAX_SCRYPT_COST = 1u << 20`, with the comment: "historically we've limited this to 100,000 iterations max … Note, this current default limit is *WAY* below the recommended minimum iterations for pbkdf2." The limit in Cloudflare's production runtime is not documented.
  - CPU time per HTTP request: 10 ms on Free, 5 min on Paid (default 30 seconds). Memory: 128 MB ([CFD platform/limits.mdx L28-29, L80](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/platform/limits.mdx?plain=1#L28-L29)).
- **OWASP Password Storage Cheat Sheet** (OWASP/CheatSheetSeries at `4d7a5db`, 2026-12-13):
  - "Use Argon2id with a minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism."
  - scrypt: N=2^17, r=8, p=1.
  - bcrypt: work factor 10 or more, with input limited to 72 bytes.
  - PBKDF2-HMAC-SHA256: 600,000 iterations.
- **Go:** no Argon2 in the standard library; `crypto/pbkdf2` is. `golang.org/x/crypto/argon2` (x/crypto v0.61.0, 2026-12-09) cites RFC 9106: time=1, memory 2 GiB, threads 4 first, or time=3, 64 MiB, threads 4. x/crypto has 58 OSV entries, none for `argon2` or `bcrypt`.

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- |
| `@node-rs/argon2` | 2.2.2, 2026-10-06 | MIT | CJS, native (N-API), bundled | 4 / 4 | 1 | 3,403,040 | napi-rs/node-rs monorepo: 29 by 8; top 69%; 1 to 50%; plus 180 bot commits | 0 |
| `argon2` | 0.45.3, 2026-12-12 | MIT | CJS, native, bundled; Node `>=16.17.0`; 4 deps | 6 / 4 | 1 | 3,870,959 | 32 by 4; top 91%; 1 to 50% | 0 |
| `bcrypt` | 6.0.0, 2025-05-11 | MIT | CJS, native; types in `@types/bcrypt` 6.0.0 | 0 | 5 | 8,778,313 | 2 by 2 | 1 / 0 (2020) |
| `bcryptjs` | 3.0.3, 2025-11-02 | BSD-3-Clause | ESM+CJS, bundled | 0 | 1 | 21,201,962 | 0 | 0 |

- `@node-rs/argon2` README benchmark (Apple M5 Max, Node 24, m=19456, t=2, p=1): 7.58 ms, against 15.41 ms for `node-argon2` and 13.05 ms for `node:crypto`. Its defaults are m=19456, t=2, p=1.
- `argon2` (node-argon2) README: "Once all supported Node releases include native Argon2… node-argon2 will transition into a minimal wrapper". Its comparison table shows `node:crypto` argon2 without PHC string formatting, verification, rehash checks or default parameters. 1.0.0-beta.1 shipped on 2026-11-24.
- `bcrypt` and `bcryptjs` both truncate input at 72 bytes.

## 6. Tokens and JOSE

### Built in

- WebCrypto (`crypto.subtle`) is available on Node 26 (NODE `doc/api/webcrypto.md`), Workers (CFD `docs/workers/runtime-apis/web-crypto.mdx`) and browsers.
- Effect: `effect/jose` (`Jwe`, `Jwk`, `Jwks`, `Jws`, `Jwt`) is `@stability unstable` since 4.1.1. It supports compact serialization with HS, RS, PS, ES and EdDSA, and `dir` with A256GCM.

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `jose` | 6.3.1, 2026-12-08 | MIT | ESM only, bundled; 0 deps | 22 / 22 | 1 | 266,132,219 | 238 by 5; top 97%; 1 to 50% | 3 / 0 (2021-2024, MODERATE) | 60,574 / 19,032 |
| `jsonwebtoken` | 9.0.3, 2025-12-04 | MIT | CJS; types in `@types/jsonwebtoken` 9.0.10; 10 deps | 0 | 1 | 90,856,228 | 4 by 1 | 4 / 0 (2018-2022; 1 CRITICAL, 1 HIGH) | 52,984 / 16,002 |
| `@tsndr/cloudflare-worker-jwt` | 4.0.0, 2026-12-09 | MIT | ESM only, bundled | 4 / 4 | 1 | 214,638 | 11 by 1 | 0 | 16,064 / 4,826 |
| `paseto` | 4.0.1, 2026-09-04 | MIT | ESM only, bundled; 0 deps | 2 / 2 | 1 | 68,817 | 13 by 1 | 0 | not measured |
| `paseto-ts` | 2.0.8, 2026-12-01 | MIT | ESM only, bundled; 3 `@stablelib` deps | 3 / 3 | 1 | 50,809 | 5 by 1 | 0 | bundlephobia error (EntryPointError) |

- `jose` README: it works across "Node.js, browsers, Cloudflare Workers, Deno, Bun"; "Dependencies: 0". CommonJS callers load it through `require(esm)`. 6.0.0 shipped on 2025-02-22.
- `jsonwebtoken` signs through `node-jws`, which depends on Node APIs.
- `@tsndr/cloudflare-worker-jwt` 4.0.0 release notes: RFC parity, and "`alg: \"none\"` disabled by default".
- `paseto` README: "no dependencies"; runs on Workers among other runtimes.
- **Go:**

  | Module | Latest | Commits, 12 mo | Notes |
  | --- | --- | --- | --- |
  | `github.com/golang-jwt/jwt/v5` | v5.4.0, 2026-11-30 | 15 by 8; top 40%; 2 to 50% | HMAC, RSA, RSA-PSS, ECDSA; no JWE. OSV: 2 entries (GHSA-mh63-6h87-95cp / GO-2025-3553), both 2025. |
  | `github.com/lestrrat-go/jwx/v4` | v4.7.2, 2026-12-05 (v3: v3.5.1, 2026-12-02) | 628 by 5; top 98%; 1 to 50%; default branch `develop/v4` | "v4 uses `encoding/json/v2`… part of the standard library from Go 1.27". Ships a Claude Code skill, `jwx-dev-v4`. |

## 7. Money and decimals

### Built in

- No decimal type. TC39 Decimal is at Stage 1 and Amount at Stage 2 (tc39/proposals at `442c38c`).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `dinero.js` | 2.0.2, 2026-03-13 | MIT | ESM only, bundled; Node `>=20.0.0` | 6 / 3 | 1 | 1,035,030 | 197 by 3; top 99%; 1 to 50%; last 2026-07-06 | 0 | 18,291 / 5,301 |
| `big.js` | 7.0.1, 2025-04-21 | MIT | ESM+CJS; types in `@types/big.js` 7.0.0 | 0 | 1 | 45,915,146 | 0; last commit 2025-04-22 | 0 | 7,075 / 3,074 |
| `decimal.js` | 10.6.0, 2025-07-06 | MIT | ESM+CJS, bundled | 0 | 1 | 157,411,428 | 14 by 7; top 57% | 0 | 32,297 / 12,655 |
| `bignumber.js` | 11.1.5, 2026-07-05 | MIT | ESM+CJS, bundled | 10 / 10 | 1 | 109,214,053 | 29 by 4; top 90% | 0 | 20,486 / 8,673 |

- `dinero.js` 2.0.0 (2026-03-02) is "a complete rewrite… functional architecture of pure, standalone functions". It ships 166 ISO 4217 currencies, and its amount type is pluggable, including `bigint`.
- `big.js` README: "Only 6 KB minified"; it calls itself the little sister of `bignumber.js` and `decimal.js`.
- `bignumber.js` 11.0.0 shipped on 2026-04-14.
- **Go:**
  - `github.com/shopspring/decimal` v1.6.0 (2026-10-18). Commits: 51 by 17; top 69%; 1 to 50%. `DivisionPrecision` defaults to 16. Its README names `apd` as "more performant than this library".
  - `github.com/cockroachdb/apd/v3` v3.2.3 (2026-03-23). Commits: 16 by 9; top 31%; 3 to 50%. It offers "Panic-free operation" and implements the General Decimal Arithmetic specification.

## 8. Retries, timeouts and backoff

### Built in

- **Node 26:** `AbortSignal.timeout(delay)` (added v17.3.0) and `AbortSignal.any(signals)` (added v20.3.0) ([globals.md L120, L133](https://github.com/nodejs/node/blob/v26.15.0/doc/api/globals.md?plain=1#L120)).
- **Workers:** `AbortSignal.timeout`, `any` and `abort` are static methods (WORKERD `src/workerd/api/basics.h` L652-675).
- **Browsers:** both are Baseline high in WF (`any`: 2026-09-19; `timeout`: 2026-10-18).
- **Effect:** `Schedule` is stable (`exponential`, `jittered`, `recurs`, `spaced`, `fibonacci`, `upTo`, `during`).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `p-retry` | 9.0.0, 2026-11-02 | MIT | ESM only, bundled; Node `>=22`; 1 dep (`is-network-error`) | 3 / 3 | 1 | 87,785,437 | 32 by 1 | 0 | 4,859 / 1,929 |

- `p-retry` 9.0.0 breaking changes: once the signal aborts, its abort reason always wins; "Non-network `TypeError`s always abort retries".
- **Go:** `github.com/cenkalti/backoff` moved to new major paths in 2026:
  - v5.0.3 (2025-07-23).
  - v6.0.0 (2026-06-16): "migrate module path…/v6", adding `RetryError`, `ErrPermanent` and more.
  - v7.0.0 (2026-06-30): `RetryAfter(d time.Duration, cause error)`.
  - Latest v7.0.3 (2026-11-01); the default branch is `v7`. Commits: 24 by 7; top 54%; 1 to 50%.
  - The OTel Go OTLP exporters compile in `cenkalti/backoff/v7` (Logging, Go table).

## 9. CLIs

### Built in

- **Node 26:** `util.parseArgs`. "The API is no longer experimental." since v20.0.0 ([util.md L2300-2315](https://github.com/nodejs/node/blob/v26.15.0/doc/api/util.md?plain=1#L2300-L2315)). An option's `type` "must be either `boolean` or `string`" (L2336).
- **Effect:** the `effect/cli` modules are `@stability unstable`.

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `commander` | 15.1.0, 2026-11-07 | MIT | ESM only, bundled; Node `>=22.12.0` | 4 / 3 | 2 | 831,943,977 | 66 by 15; top 73%; 1 to 50% | 0 | 39,382 / 11,088 |
| `citty` | 0.2.2, 2026-04-01 | MIT | ESM only, bundled; 0 deps | 3 / 3 | 2 | 50,462,051 | 31 by 10; top 68% | 0 | 9,149 / 3,593 |
| `clipanion` | 4.0.0-rc.4, 2024-09-06 | MIT | ESM+CJS, bundled | 0 | 1 | 7,816,144 | 0; last commit `434b5a6` | 0 | not measured |
| `yargs` | 18.2.1, 2026-12-08 | MIT | ESM only, bundled; 6 deps | 8 / 5 | 2 | 419,545,763 | 39 by 13; top 67% | 0 | 94,830 / 30,115 |

- `commander` 15.0.0 (2026-05-29): "Commander 15 is ESM only". It needs Node `>=22.12.0`, and Commander 14 gets security updates until May 2027.
- `citty` README: "Zero dependency… (based on native `util.parseArgs`)".
- `clipanion` README: "Type-safe CLI library with no runtime dependencies". The `latest` tag on npm points to the release candidate.
- `yargs` 18.0.0 (2025-05-26): "ESM first"; its `exports` has only `./index.mjs`. 19.0.0-alpha.0 shipped on 2026-11-28.
- **Go:**

  | Module | Latest | 2026 releases | Commits, 12 mo | Notes |
  | --- | --- | ---: | --- | --- |
  | `github.com/spf13/cobra` | v1.10.2, 2025-12-03 | 0 | 6 by 6; top 17%; 3 to 50% | Requires `pflag`, `go-md2man`, `mousetrap` and a YAML module |
  | `github.com/urfave/cli/v3` | v3.15.1, 2026-12-13 | 13 | 345 by 106; top 17%; 10 to 50% | `go.mod` has no requirements |
  | `github.com/alecthomas/kong` | v1.17.0, 2026-10-30 | n/c | 44 by 29; top 20%; 7 to 50% | |

## 10. Testing

### Built in

- **Node 26:** `node:test`; for its stability table, see LAYERS, "Node 26 > Built-in test runner".
- **Workers:** tests run through `@cloudflare/vitest-plugin`. LAYERS ("Cloudflare Workers > Testing") records that it replaces the deprecated `@cloudflare/vitest-pool-workers`.
- **Go:**
  - Fuzzing is built into `testing` (`testing.go` L207).
  - "The testing/quick package is frozen and is not accepting new features." ([quick.go L7](https://github.com/golang/go/blob/go1.27.5/src/testing/quick/quick.go#L7)).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV (all / 2026) |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- |
| `vitest` | 5.1.2, 2026-11-25 | MIT | ESM+CJS, bundled; Node `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0` | 47 / 27 | 5 | 207,311,695 | 1,180 by 201; top 39%; 2 to 50% | 3 / 2 |
| `@vitest/browser` | 5.1.2 | MIT | ESM only, bundled | 47 / 27 | 4 | 27,868,520 | (vitest repo) | 5 / 4 |
| `@vitest/browser-playwright` | 5.1.2 | n/c | peers `vitest` 5.1.2, `playwright` `*` | n/c | n/c | 20,708,671 | (vitest repo) | n/c |
| `playwright` / `@playwright/test` | 1.66.0, 2026-12-10 | Apache-2.0 | ESM+CJS, bundled; Node `>=20` | 548 / 17 (`playwright`) | 5 | 198,425,083 / 147,518,626 | 2,431 by 181; top 27%; 3 to 50% | 1 / 0 (HIGH, 2025) |
| `msw` | 3.0.10, 2026-12-08 | MIT | ESM only, bundled; Node `>=22.12.0`; 12 deps | 34 / 34 | 1 | 39,317,198 | 124 by 8; top 94%; 1 to 50% | 0 |
| `testcontainers` | 12.2.2, 2026-11-19 | MIT | CJS, bundled; Node `>= 22.22`; 15 deps | 12 / 12 | 1 | 12,622,760 | 153 by 25; top 73%; 1 to 50% | 0 |
| `@cloudflare/vitest-plugin` | 1.11.3 | n/c | n/c | n/c | n/c | 3,809,611 | cloudflare/workers-sdk: 2,364 by 364; top 14%; 6 to 50% | 0 |
| `fast-check` | 4.11.0, 2026-11-21 | MIT | ESM+CJS, bundled | 11 / 9 | 1 | 70,476,419 | 525 by 12; top 88%; 1 to 50% | 0 |
| `@fast-check/vitest` | 0.6.2, 2026-12-08 | MIT | ESM only, bundled; peers `vitest ^4.1.0 \|\| ^5.0.0` | 7 / 7 | 1 | 926,830 | (fast-check repo) | 0 |

- **Vitest 5.0.0** (2026-09-03) breaking changes:
  - It requires Node 22 and Vite 6.4.
  - Mocks are cleared by default.
  - The webdriverio package is removed.
  - "Fail the test when an asynchronous assertion is not awaited".
  - Temporal can be mocked.
- **Vitest 4** blog (2025-10-22): "Browser Mode is Stable". Providers: `@vitest/browser-playwright`, `@vitest/browser-webdriverio` and `@vitest/browser-preview`.
- **Vitest advisories published in 2026** (OSV):

  | Advisory | Package | Severity | Fixed in |
  | --- | --- | --- | --- |
  | [GHSA-5xrq-8626-4rwp](https://osv.dev/vulnerability/GHSA-5xrq-8626-4rwp), UI server file read and execute | `vitest` | CRITICAL | 4.1.0, 3.2.6 |
  | [GHSA-82fw-gwwq-j7x9](https://osv.dev/vulnerability/GHSA-82fw-gwwq-j7x9), `@vitest/mocker` path traversal | `vitest` | MODERATE | 4.1.11, 5.0.0-rc.2 |
  | [GHSA-2h32-95rg-cppp](https://osv.dev/vulnerability/GHSA-2h32-95rg-cppp), unsanitized `otelCarrier` as inline script | `@vitest/browser` | CRITICAL | 4.1.6, 5.0.0-beta.3 |
  | [GHSA-g8mr-85jm-7xhm](https://osv.dev/vulnerability/GHSA-g8mr-85jm-7xhm), exposed Browser Mode API proxies CDP | `@vitest/browser` | CRITICAL | 4.1.8, 3.2.5, 5.0.0-beta.4 |
  | [GHSA-p63j-vcc4-9vmv](https://osv.dev/vulnerability/GHSA-p63j-vcc4-9vmv), provider commands bypass file-access gate | `@vitest/browser` | CRITICAL | 4.1.10, 3.2.7, 5.0.0-beta.6 |
  | [GHSA-p458-7748-mcp3](https://osv.dev/vulnerability/GHSA-p458-7748-mcp3), `server.fs.deny` misapplied | `@vitest/browser` | MODERATE | 5.0.5 |

- **Playwright 1.66:** "The experimental `@playwright/experimental-ct-react`… have been removed". Component testing is now a built-in `mount` fixture against a story-gallery page. Bundled browsers: Chromium 160, Firefox 162, WebKit 27.2.
- **MSW 3.0.0** (2026-09-28): "MSW is now ESM-only". It needs Node v22 or later, removes `msw/native`, and supports Node 24 and 26.
- **testcontainers 12.0.0** (2026-05-19): needs Node `>=22.22`. Its new default wait strategy is based on the Docker healthcheck.
- **fast-check:** 5.0.0-beta.2 shipped on 2026-12-11.
- **Go:**

  | Module | Latest | Commits, 12 mo | Notes |
  | --- | --- | --- | --- |
  | `github.com/stretchr/testify` | v1.12.1, 2026-08-17 | 19 by 13; top 26%; 4 to 50%; last 2026-09-24 | "Testify is being maintained at v1, no breaking changes will be accepted in this repo." proxy.golang.org also lists v1.2.3 with a 2026-05-15 timestamp. |
  | `go.uber.org/mock` | v0.6.0, 2025-08-18 | n/c | |
  | `pgregory.net/rapid` | v1.3.0, 2026-03-30 | 7 by 3; top 57% | "No dependencies outside the Go standard library"; stateful testing |
  | `github.com/leanovate/gopter` | v0.2.11, 2024-04-03 | 3 by 3 | QuickCheck-style |

## 11. HTML sanitizing and escaping

### Built in

- **Browsers:**
  - Sanitizer API and `Element.setHTML`: Chrome 146 and Firefox 148; no Safari (BCD).
  - WF: not Baseline. Its support data lists Chrome 159 and Firefox 158, because `setJavascriptURLs` arrived in Chrome 159.
  - MDN describes `setHTML` as an "XSS-safe method… recommended (if supported) as a drop-in replacement for innerHTML".
- **React:** for `dangerouslySetInnerHTML`, "If the HTML inside isn't trusted… you risk introducing an XSS vulnerability" ([REACT reference/react-dom/components/common.md L31](https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react-dom/components/common.md?plain=1#L31)).
- **Workers:** `HTMLRewriter` "can be thought of as a jQuery-like experience" for parsing and transforming HTML ([CFD runtime-apis/html-rewriter.mdx L14](https://github.com/cloudflare/cloudflare-docs/blob/fdfea8bce2d2279c4429b97e8927fe03c7201000/src/content/docs/workers/runtime-apis/html-rewriter.mdx?plain=1#L14)). The page does not call it a sanitizer.
- **Go:** `html/template` generates "HTML output safe against code injection" (`src/html/template/doc.go`).

### Candidates

| Package | Latest | License | Format, types | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV (all / 2026) | min / gzip |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `dompurify` | 3.5.1, 2026-12-02 | MPL-2.0 OR Apache-2.0 | ESM+CJS, bundled | 24 / 24 | 1 | 114,474,687 | 230 by 18; top 89%; 1 to 50% | 35 / 27 (2 HIGH, 16 MODERATE, 9 LOW) | 30,672 / 12,207 |
| `isomorphic-dompurify` | 4.10.0, 2026-12-04 | MIT | ESM+CJS, bundled; Node `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` | 41 / 38 | 1 | 9,661,525 | 104 by 1 | 0 | not measured |
| `sanitize-html` | 2.18.2, 2026-11-11 | MIT | CJS; types in `@types/sanitize-html` 2.16.2; Node `>=22.12.0`; 6 deps | 11 / 10 | 3 | 20,174,852 | apostrophecms monorepo: 396 by 29; top 42%; 2 to 50% | 17 / 9 (1 CRITICAL, 7 MODERATE, 1 LOW) | 136,125 / 50,459 |

- **DOMPurify README:**
  - Its test matrix runs Node v20 to v26 on jsdom.
  - "happy-dom… **are not considered safe**".
  - "On runtimes where _jsdom_ cannot run, such as Cloudflare Workers… purify-edge is a third-party project".
  - "The DOMPurify project inspired the creation of the HTML Sanitizer API".
  - HIGH entries in 2026: [GHSA-87xg-pxx2-7hvx](https://osv.dev/vulnerability/GHSA-87xg-pxx2-7hvx) (2026-06-01) and [GHSA-hrxw-jjj6-2g2j](https://osv.dev/vulnerability/GHSA-hrxw-jjj6-2g2j) (2026-12-03).
- **sanitize-html README:**
  - It is "intended for use with Node.js and supports Node 10+". The package's `engines` field says `>=22.12.0`.
  - It is built on htmlparser2.
  - On browser use: "Think first: why do you want to use it in the browser?"
  - CRITICAL [GHSA-rpr9-rxv7-x643](https://osv.dev/vulnerability/GHSA-rpr9-rxv7-x643) (2026-05-14) concerns `xmp` passthrough.
- **Go:** `github.com/microcosm-cc/bluemonday` v1.0.27 (2024-07-04).
  - No commits in 12 months; the last was on 2025-04-04.
  - Under "Is it production ready?": "We are using bluemonday in production".
  - It parses with `x/net/html`.
  - OSV: 4 entries, all from 2021.

## 12. Data fetching and state on React 19

### Built in

- `use(resource)` reads a Promise or context during render. "Promises passed to `use` must be cached so the same Promise instance is reused across re-renders." ([REACT reference/react/use.md L78](https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react/use.md?plain=1#L78)). Sources it names: "a cache, a Suspense-enabled framework, or a Server Component" (L508).
- `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot?)` subscribes to an external store (REACT `reference/react/useSyncExternalStore.md`).
- On fetching in Effects, [REACT reference/react/useEffect.md L1052-1053](https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react/useEffect.md?plain=1#L1052-L1053) says:
  - "If you use a framework, use its built-in data fetching mechanism."
  - "Otherwise, consider using or building a client-side cache. Popular open source solutions include TanStack Query, useSWR, and React Router."
- REACT `learn/you-might-not-need-an-effect.md` L795: a custom Hook "won't be as efficient as using a framework's built-in data fetching mechanism".
- React `latest` is 19.3.1 (2026-10-14).

### Candidates

| Package | Latest | License | Format, types | React peer | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | min / gzip |
| --- | --- | --- | --- | --- | --- | ---: | ---: | --- | --- |
| `@tanstack/react-query` | 5.108.7, 2026-12-08 | MIT | ESM+CJS, bundled | `^18 \|\| ^19` | 81 / 81 | 3 | 98,016,342 | TanStack/query: 1,794 by 175; top 77%; 1 to 50% | 46,809 / 13,542 |
| `swr` | 2.5.1, 2026-08-12 | MIT | ESM+CJS, bundled | `^16.11.0 … \|\| ^19.0.0` | 8 / 5 | 3 | 28,115,227 | 46 by 17; top 43%; 2 to 50% | 12,921 / 5,711 |
| `zustand` | 5.1.0, 2026-11-06 | MIT | ESM+CJS, bundled; 0 deps | `>=18.0.0` | 8 / 8 | 3 | 102,185,520 | 111 by 33; top 32%; 3 to 50% | 833 / 491 |
| `jotai` | 3.1.0, 2026-12-01 | MIT | ESM only, bundled; Node `>=22.12.0` | `>=18.0.0` | 17 / 15 | 2 | 11,872,212 | 120 by 16; top 60%; 1 to 50% | 8,205 / 3,438 |
| `@reduxjs/toolkit` | 2.16.0, 2026-11-29 | MIT | ESM+CJS, bundled; 6 deps | n/c | 5 / 5 | 6 | 54,573,182 | 230 by 64; top 36%; 2 to 50% | 41,958 / 15,200 |

- None has an OSV entry.
- TanStack Query: `latest` is 5.108.7. No v6 tag is on npm (dist-tags: `latest`, `previous` 4.44.0, and 5.0 `alpha`/`beta`/`rc`). It ships `useSuspenseQuery` (`build/modern/useSuspenseQuery.d.ts` in the 5.108.7 tarball).
- SWR: 2.6.0-beta.0 shipped on 2026-09-22.
- Jotai 3.0.0 (2026-09-08): "a mostly backward-compatible update, dropping some legacy support and deprecated APIs". It drops Node 20 ([release](https://github.com/pmndrs/jotai/releases/tag/v3.0.0)).
- Zustand's peers also list `use-sync-external-store` and `immer`.

## 13. Forms on React 19

### Built in

- `<form action={fn}>` calls the function with a `FormData` of every named input. "You don't need `value`/`onChange` pairs, an `onSubmit` handler, or `e.preventDefault()`." ([REACT reference/react-dom/components/form.md L97](https://github.com/reactjs/react.dev/blob/3d9862bce9612a3aefb110d6e1f623e907e8bce2/src/content/reference/react-dom/components/form.md?plain=1#L97)).
- "If you pass a function to `action` or `formAction`, React resets all uncontrolled field elements after the Action succeeds." (L51).
- `useActionState(reducerAction, initialState, permalink?)` returns `[state, dispatchAction, isPending]` (REACT `reference/react/useActionState.md`).
- `useOptimistic(value, reducer?)` (REACT `reference/react/useOptimistic.md`).
- `useFormStatus()` from `react-dom` returns `pending`, `data`, `method` and `action`. The component calling it "must be rendered within a `<form>`" (REACT `reference/react-dom/hooks/useFormStatus.md` L43).

### Candidates

| Package | Latest | License | Format, types | React peer | 2026 releases | npm maint. | Downloads/wk | Commits, 12 mo | OSV | min / gzip |
| --- | --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| `react-hook-form` | 7.93.0, 2026-12-05 | MIT | ESM+CJS, bundled; 0 deps | `^16.8.0 … \|\| ^19` | 33 / 28 | 1 | 70,093,501 | 529 by 121; top 39%; 4 to 50% | 1 / 1 (malware, 7.73.0) | 49,676 / 16,862 |
| `@hookform/resolvers` | 7.0.16, 2026-12-13 | MIT | ESM+CJS, bundled | peer `react-hook-form ^7.55.0` | 40 / 40 | 3 | 56,371,242 | (n/c) | 0 | 1,182 / 648 |
| `@tanstack/react-form` | 1.33.6, 2026-11-26 | MIT | ESM+CJS, bundled; 2 deps | `^17 \|\| ^18 \|\| ^19` | 27 / 22 | 3 | 7,336,440 | TanStack/form: 134 by 64; top 20%; 9 to 50% | 0 | 67,796 / 16,696 |
| `@conform-to/react` | 1.21.4, 2026-12-05 | MIT | ESM+CJS, bundled | `>=18` | 17 / 17 | 1 | 472,158 | 132 by 14; top 82%; 1 to 50% | 0 | 32,916 / 10,532 |

- **React Hook Form:**
  - [MAL-2026-2853](https://osv.dev/vulnerability/MAL-2026-2853) (2026-04-18) affects version 7.73.0: "Any computer that has this package installed or running should be considered fully compromised…". 7.73.1 followed on 2026-04-20.
  - v8 is in beta: 8.0.0-beta.5 (2026-10-23) "Improve React Compiler compatibility and add full test coverage with React Compiler (#13864)" ([release](https://github.com/react-hook-form/react-hook-form/releases/tag/v8.0.0-beta.5)).
  - `@hookform/resolvers` 7.0.0 shipped on 2026-10-31. Its optional peers include `zod ^3.25.0 || ^4.0.0`, `effect ^4.0.0` and `@standard-schema/spec ^1.0.0`.
- **TanStack Form:** "TanStack Form natively supports all libraries following the Standard Schema specification" ([docs/framework/react/guides/validation.md L470](https://github.com/TanStack/form/blob/%40tanstack/react-form%401.33.6/docs/framework/react/guides/validation.md?plain=1#L470)). 2.0.0-alpha.4 shipped on 2026-12-13.
- **Conform:**
  - README: "Progressively enhance HTML forms with React"; "Standard Schema support with enhanced Zod and Valibot integration"; "Native Server Actions support for Remix and Next.js" ([README L12-23](https://github.com/edmundhung/conform/blob/v1.21.4/README.md?plain=1#L12-L23)).
  - `@conform-to/zod` 1.21.4 peers `zod ^3.21.0 || ^4.0.0`. It has one HIGH OSV entry, [GHSA-624g-8qjg-8qxf](https://osv.dev/vulnerability/GHSA-624g-8qjg-8qxf) (2024, prototype pollution).

## Effect 4.2 across the jobs

| Job | Effect module | Stability in 4.2.1 |
| --- | --- | --- |
| Logging | `Logger` (`consoleJson`, `formatJson`, `tracerLogger`); `effect/observability/OtlpLogger` | stable; OtlpLogger `@stability unstable` |
| Config | `Config`, `ConfigProvider`, `Redacted` | stable |
| Retries | `Schedule` | stable |
| JOSE | `effect/jose` | `@stability unstable` since 4.1.1 |
| CLIs | `effect/cli` | `@stability unstable` |

- `effect` OSV entries, all published in 2026:
  - [GHSA-38f7-945m-qr2g](https://osv.dev/vulnerability/GHSA-38f7-945m-qr2g), HIGH, fixed in 3.20.0
  - [GHSA-7589-6fvf-x4pw](https://osv.dev/vulnerability/GHSA-7589-6fvf-x4pw), HIGH, fixed in 3.22.1
  - [GHSA-chp3-j5qr-2vfr](https://osv.dev/vulnerability/GHSA-chp3-j5qr-2vfr), MODERATE, fixed in 4.0.0-beta.103
  - None lists 4.2.1 as affected.
- Module layout: LAYERS, "Effect 4.2 > Module layout".

## Method

- **Version, date, license, maintainers, deps:** npm `dist-tags.latest` and `time[<version>]` from `https://registry.npmjs.org/<package>`. "npm maint." is the length of `maintainers`. Deps count the `dependencies` of the latest version.
- **2026 releases:** versions whose `time` falls in 2026 and that still exist in `versions`, written as all / stable (no `-` pre-release suffix). LogTape's count includes its dev builds.
- **Format, types:** "ESM only" means the latest version's `exports` (or `main`) offers no CommonJS entry; "ESM+CJS" means it offers both; "CJS" means CommonJS only. "Bundled" means the package ships `.d.ts` files, checked against jsDelivr file lists where the registry fields were ambiguous. Otherwise the `@types/*` package is named.
- **Downloads:** `https://api.npmjs.org/downloads/point/2026-12-06:2026-12-12/<package>`.
- **Commit concentration:** GitHub `GET /repos/{owner}/{repo}/commits` with `since=2025-12-14` and `until=2026-12-14`, paginated, on the default branch. Merge commits are excluded (more than one parent). So are authors ending in `[bot]`, `effect-bot`, and authors named renovate, dependabot or github-actions. "Top" is the top author's share. "N to 50%" is the smallest number of authors whose commits make up half the total. GitHub's `stats/contributors` endpoint was tried first and dropped: it reported 3 commits for cobra where the commits API lists 6. "n/c" means not collected.
- **Advisories:** `POST https://api.osv.dev/v1/query` with `{"package":{"name":<package>,"ecosystem":"npm"}}`, run on 2026-12-14. "All / 2026" counts every entry and those whose `published` falls in 2026. Severity comes from `database_specific.severity`.
- **Bundle size:** bundlephobia `https://bundlephobia.com/api/size?package=<package>@<version>` for the version listed: minified bytes / minified+gzip bytes, with every export of the main entry and no tree shaking.
- **Go modules:** versions and dates from `https://proxy.golang.org/<module>/@v/list` and `@v/<version>.info`; advisories from OSV with ecosystem `Go`.
- **Browser support:** BCD 8.1.13 and WF 3.50.0 from npm, read locally.
- **Measurements:** the OTel install and binary tables, and the `argon2Sync` timing, were run on 2026-12-14 on an Apple silicon Mac in a scratch folder.
- **Quotes** from READMEs and release notes were read at the git tag matching the npm or Go version listed, unless a commit is named.

## Coverage limits

- Pino was not run on workerd. Its Workers status rests on its docs (transports need worker threads) and on CFD's note that `node:worker_threads` is a stub.
- The PBKDF2 and scrypt limits are WORKERD's open-source defaults. Cloudflare does not document the limit in its production runtime.
- Commit concentration counts default-branch, non-merge commits only. Co-authors and work on other branches are not counted. Monorepos (napi-rs/node-rs, apostrophecms, cloudflare/workers-sdk, TanStack, Effect) are measured for the whole repository, not the one package.
- bundlephobia sizes are for the whole main entry. A tree-shaken bundle can be smaller.
- BCD and WF disagree on Temporal and the Sanitizer API because WF counts only released browsers, and Safari 27.3 is in beta.
- Performance numbers are the projects' own claims, except the local `argon2Sync` timing. No benchmark was rerun.
- LogTape's runtime-support table is LogTape's own claim about other libraries.
- Candidates were limited to those named here. Others, such as `async-retry`, `exponential-backoff`, `valibot`-based env helpers, `bunyan` and `cleye`, were not researched.
- The OTel install sizes use `--ignore-scripts`, so postinstall downloads (if any) are not counted. The `dd-trace` size includes prebuilt native binaries for several platforms.
- No second reviewer cross-checked these facts.
