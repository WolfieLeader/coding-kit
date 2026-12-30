# Metrics, tracing, OpenTelemetry, and profiling

Snapshot date: 2026-12-30. Basis, registry queries, and source tags are recorded in [README.md](README.md).

## OpenTelemetry specifications and OTLP wire contracts

Sources: `open-telemetry/opentelemetry.io` (`data/spec-versions.yml`), [`open-telemetry/opentelemetry-specification` `v1.64.0`](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/metrics/sdk.md) (2026-12-18), [`open-telemetry/semantic-conventions` `v1.46.0`](https://github.com/open-telemetry/semantic-conventions/tree/v1.46.0) (2026-12-14), `open-telemetry/semantic-conventions-genai` `v0.1.0` (2026-11-21), and [`open-telemetry/opentelemetry-proto` `v1.12.0`](https://github.com/open-telemetry/opentelemetry-proto/blob/v1.12.0/docs/specification.md) (2026-12-04; `docs/specification.md`).

- **Protocol versions at snapshot:** Specification `1.64.0`, OTLP `1.12.0`, Semantic Conventions `1.46.0`, OpAMP `0.17.0`. GenAI conventions moved from the main repository to `open-telemetry/semantic-conventions-genai` (`v0.1.0`), and end-user client attributes moved to `open-telemetry/semantic-conventions-client-side`.
- **OTLP/gRPC:** unary RPCs (`ExportTraceServiceRequest`, `ExportMetricsServiceRequest`, `ExportLogsServiceRequest`, `ExportProfilesServiceRequest`) over HTTP/2 + Protobuf on default port **`4317`**.
- **OTLP/HTTP:** HTTP `POST` on default port **`4318`** with default signal paths:
  - Traces: `/v1/traces`
  - Metrics: `/v1/metrics`
  - Logs: `/v1/logs`
  - Profiles: `/v1development/profiles` (Alpha signal in `v1.64.0`)
- **OTLP/HTTP encodings and compression:**
  - Binary Protobuf (`Content-Type: application/x-protobuf`) and JSON Protobuf (`Content-Type: application/json`, proto3 JSON mapping where 64-bit integers and `fixed64` timestamps such as `timeUnixNano` encode as decimal strings).
  - All OTLP servers are required to accept `none` (identity) and `gzip` (`Content-Encoding: gzip`).
  - Partial success responses (`partial_success` with `rejected_*` counts and optional `error_message`) are carried inside HTTP 200 / gRPC `OK` responses and are terminal rather than retried.

## Cross-language OpenTelemetry SDK status

Sources: GitHub releases queried 2026-12-30, `open-telemetry/opentelemetry.io` `data/instrumentation.yaml`, [`spec-compliance-matrix.md`](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/spec-compliance-matrix.md) (`v1.64.0`), and per-SDK repository source trees.

| Language | SDK / release (date) | Traces | Metrics | Logs | Profiles | OTLP/gRPC | OTLP/HTTP Proto | OTLP/HTTP JSON | Default cardinality limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| TypeScript / JS | `opentelemetry-js` `v3.2.0` (2026-12-16); `@opentelemetry/api` `1.10.0`; `sdk-node` `0.303.0` | Stable | Stable | Development | — | Yes | Yes | Yes | `2,000` (`MetricCollector.ts:100`) |
| Go | `opentelemetry-go` `v1.48.0` (2026-12-03) | Stable | Stable | Stable | — | Yes | Yes | Yes | `2,000` (`sdk/metric/config.go:37`) |
| Python | `opentelemetry-python` `v1.46.2` (2026-12-17) | Stable | Stable | Development (site YAML) / Stable (repo README) | — | Yes | Yes | No | `2,000` (`_DEFAULT_CARDINALITY_LIMIT`) |
| Rust | `opentelemetry-rust` `0.33.1` (2026-10-09) | Beta | Stable | Stable | — | Yes | Yes | Unmarked in matrix | `2,000` (`pipeline.rs:53`) |
| Blood | `anomalyco/blood` `v0.0.26` (2026-12-28) `pkg/otel`, `pkg/metrics` | Early pre-alpha SDK + codecs | Protobuf request codecs; `pkg/metrics` Prometheus/OpenMetrics | Protobuf codecs + `otel.http.LogSink` | — | Yes (`pkg/otel/grpc`) | Yes (`pkg/otel/http`) | Traces only (`pkg/otel/http`) | Unbounded in `pkg/metrics` (`*Vec`) |
| Swift | `opentelemetry-swift` `3.0.0` (2026-11-27) | Stable | Development | Development | — | Yes (`OpenTelemetryProtocolGrpc`) | Yes (`OpenTelemetryProtocolHttp`, `-` in matrix) | No | Not listed in matrix |
| Kotlin / JVM | `opentelemetry-kotlin` `v0.12.0` (2026-12-14); `opentelemetry-java` `v1.69.1` (2026-12-17); `opentelemetry-android` `v1.9.0` (2026-11-19) | Development (Kotlin) / Stable (Java) | Development (Kotlin) / Stable (Java) | Development (Kotlin) / Stable (Java) | — (Kotlin) / Development (`1.69.1-alpha`, Java) | No (Kotlin) / Yes (Java) | Yes (Kotlin & Java) | No (Java) / `exporters-json` module (Kotlin) | `2,000` (Java `MetricStorage.java:24`) |
| C# (.NET) | `opentelemetry-dotnet` `core-1.22.0` (2026-12-14); `System.Diagnostics.Activity` & `Meter` | Stable | Stable | Stable | — | Yes | Yes | No | `2,000` (`MeterProviderBuilderSdk.cs:19`, plus `DefaultMetricLimit = 1,000` streams) |

Source-vs-matrix discrepancies observed on 2026-12-30:

- `spec-compliance-matrix.md` marks Python and Rust cardinality limits as `-`, while both `opentelemetry-python` `v1.46.2` (`_DEFAULT_CARDINALITY_LIMIT`) and `opentelemetry-rust` `0.33.1` (`DEFAULT_CARDINALITY_LIMIT: usize = 2000`) implement the 2,000 default.
- `spec-compliance-matrix.md` marks Swift OTLP/HTTP binary Protobuf as `-`, while `opentelemetry-swift` `3.0.0` ships `Sources/Exporters/OpenTelemetryProtocolHttp`.
- `opentelemetry.io` `data/instrumentation.yaml` lists Python Logs as `development`, whereas `opentelemetry-python`'s `README.md` lists Logs as `Stable`.
- `opentelemetry-kotlin` `v0.12.0` designates JVM and Android (API 21+) as Tier 1 production targets and iOS, tvOS, JS, and Linux (x64/ARM64) as Tier 2; JVM Kotlin applications also consume `opentelemetry-java` `v1.69.1` directly.

### Blood `v0.0.26` `pkg/otel` and `pkg/metrics`

Sources: `anomalyco/blood` `v0.0.26` (`pkg/otel/README.md`, `pkg/otel/grpc/README.md`, `pkg/otel/http/README.md`, `pkg/otel/http/config.blood`, `pkg/metrics/README.md`, `pkg/metrics/vec.blood`).

- **`pkg/otel` (core, `caps: [.Clock, .Env, .Random]`, zero `unsafe`, zero C FFI):**
  - Reuses non-zero `std.log.TraceId` (16 bytes), `std.log.SpanId` (8 bytes), and `std.log.SpanContext`.
  - Implements W3C Trace Context (`traceparent` and 32-entry `tracestate`) and W3C Baggage (`Baggage.Parser` enforcing 180-entry and 8 KiB limits). Legacy B3 and Jaeger headers are not included.
  - Head-based sampling (`AlwaysOn`, `AlwaysOff`, `TraceIdRatio`, `ParentBased`) uses a 48-byte `Copy` `Sampler` with precomputed 56-bit thresholds and zero heap allocation.
  - `SpanLimits` default to `128` attributes, `128` events, and `128` links with dropped counters. `BatchProcessor` defaults to a `2,048`-span bounded FIFO queue and `512`-span batch size (drop-newest on overflow) with explicit `should_flush` / `take_batch` polling rather than a hidden background thread.
  - `otel.Header` stores its value as `std.Redacted<str>`, so `std.Show` redacts header values; `parse_headers_env` emits static error messages that never echo secret values.
  - Metrics and logs provide request models and OTLP/Protobuf encoders (`metrics_proto.blood`, `logs_proto.blood`), not full recording SDKs. Exemplars, exponential histograms, and summaries are not modeled.
- **`pkg/otel/grpc` (`otel.grpc`):** exports traces, metrics, and logs as OTLP/Protobuf unary RPCs over a caller-owned `grpc.Channel`. Defaults: identity compression (`none` or `gzip`), `10 s` timeout, no automatic retries; empty inputs skip the RPC. Blood's `pkg/tls` is unaudited.
- **`pkg/otel/http` (`otel.http`):** defaults to `http://127.0.0.1:4318`, `Protocol.Protobuf`, identity compression, `10 s` timeout, `max_retries = 3`, `initial_backoff = 100 ms`, `max_backoff = 2,000 ms`, and `max_response_bytes = 1,048,576` (1 MiB). `Protocol.Json` is supported for traces only; metrics and logs reject `.Json` with `Error.UnsupportedProtocol`. Retries apply to HTTP `429`, `502`, `503`, `504` (honoring `Retry-After`) and transient transport errors; 2xx responses (including `partialSuccess`) are terminal. `LogSink` wraps `std.Log` with a bounded linear `Queue` and discards collector `partial_success.error_message` text so echoed headers cannot enter `Queue.last_error()`. `Config.client_fetch_config()` permits cleartext HTTP and private IPs only for `http://127.0.0.1`.
- **`pkg/metrics` (`caps: []`, zero `unsafe`, zero FFI):**
  - Lock-free `Counter` (`u64`), `FloatCounter` (`f64`), `Gauge` (`i64`), `FloatGauge` (`f64`), `Histogram` (`f64`), labeled `*Vec` families, and `Registry`.
  - Exports Prometheus text `0.0.4` (`text/plain; version=0.0.4; charset=utf-8`) and OpenMetrics `1.0.0` (`application/openmetrics-text; version=1.0.0; charset=utf-8`). Does not support exemplars, `_created` lines, native histograms, or Protobuf exposition.
  - Standalone and hot labeled series use 32 cache-line-padded atomic stripes; beyond the hot stripe threshold (`VEC_HOT_STRIPED_LIMIT`), `*Vec` allocates compact 16-byte single-atomic slots in an open-addressed table. `*Vec` enforces no hard cardinality ceiling, so dynamic label values grow series memory without an SDK-imposed cap.

## High-cardinality metric explosion mechanics

### Cardinality math and unbounded label examples

In label-indexed time-series models (Prometheus and OpenTelemetry Metrics), each unique tuple `(metric_name, label_1=v_1, ..., label_k=v_k)` creates a distinct **time series** (or **MetricPoint** stream). Total series count is bounded above by the Cartesian product of the distinct value domains of all attached labels:

| Label pattern | Domain behavior | Illustrative product (20 routes × 5 status codes × 4 methods = 400 base series) |
| --- | --- | --- |
| Bounded route template (`http.route="/users/:id"`) | Fixed by application router | `400` active series |
| Raw URI path (`url.path="/users/849102"`) | Unbounded (1 per resource ID + 404 scanner paths) | `100,000` resources × `5` statuses = `500,000+` series (unbounded under 404 scans) |
| User identifier (`user_id`) | Linear in active users (`10^5`–`10^7`) | `1,000,000` users × `20` routes × `5` statuses = `100,000,000` series |
| Request / trace identifier (`request_id`, `trace_id`) | Strictly monotonic; 1 new series per request | At `1,000 req/s`, creates `7,200,000` single-sample series per 2-hour TSDB head block |
| Client IP (`client.address`) or raw error text | High / adversary-controlled cardinality | Unbounded under botnet traffic or interpolated dynamic error strings |

Histograms multiply this count further by `(bucket_count + 3)` series per label set (`le` buckets plus `+Inf`, `_sum`, and `_count`) in classic Prometheus exposition.

### Prometheus `v3.17.0` TSDB internals and scrape defaults

Sources: `prometheus/prometheus` `v3.17.0` (published 2026-12-11; [`docs/storage.md`](https://github.com/prometheus/prometheus/blob/v3.17.0/docs/storage.md), [`docs/configuration/configuration.md`](https://github.com/prometheus/prometheus/blob/v3.17.0/docs/configuration/configuration.md)) and published Prometheus/TSDB storage documentation.

- **Head block and on-disk layout (`docs/storage.md`):** incoming samples are held in an in-memory **head block** spanning roughly 2 hours before compaction into immutable 2-hour on-disk blocks (`chunks` up to `512 MB` per segment, `index`, `meta.json`, `tombstones`). Crash recovery uses a Write-Ahead Log (`wal`) in `128 MB` segments (minimum 3 segments retained).
- **Inverted index RAM overhead:** although filled sample chunks are memory-mapped (`mmap`) to disk (`chunks_head`), every active series in the head block keeps in-memory bookkeeping in Go heap: label strings/symbol-table entries, series structs, chunk references, and **postings lists** (mapping every `label=value` pair to sorted integer series IDs). Published operational estimates place head-block RAM at roughly **1 KiB to 3 KiB per active time series** depending on label count and length (`1,000,000` active series ≈ 1–3 GB baseline RAM before query evaluation and Go GC heap headroom).
- **Series churn and WAL replay:** short-lived series (such as `request_id` or `trace_id` labels) remain indexed in the head block until head compaction cuts a block, enlarging postings lists and symbol tables even after receiving only a single sample. On restart, Prometheus replays the WAL to rebuild the head index; millions of churned series in the WAL can exhaust RAM during startup. Active head series are exposed via `prometheus_tsdb_head_series` and `/api/v1/tsdbstatus`.
- **Default scrape limits (`docs/configuration/configuration.md`):** in Prometheus `v3.17.0`, every per-scrape guardrail defaults to **`0` (unlimited)**: `sample_limit: 0`, `label_limit: 0`, `label_name_length_limit: 0`, `label_value_length_limit: 0`, `target_limit: 0`, and `body_size_limit: 0`. When a non-zero limit is exceeded after metric relabeling, the entire target scrape fails.

### OpenTelemetry `MetricPoints` cardinality limits

Sources: [`open-telemetry/opentelemetry-specification` `v1.64.0`](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/metrics/sdk.md#cardinality-limits) (`specification/metrics/sdk.md#cardinality-limits`) and verified SDK source trees.

- **Specification status and default:** **Stable**. If neither a matching `View` (`aggregation_cardinality_limit`) nor the `MetricReader` configures a limit, the specification sets a default limit of **`2,000`** distinct MetricPoints per instrument per collection cycle, enforced *after* View attribute filtering.
- **Overflow attribute:** when distinct attribute sets exceed the limit, measurements for unseen attribute sets are aggregated into a single synthetic point carrying the sole attribute `otel.metric.overflow = true`. Measurements are neither dropped nor double-counted.
- **Temporality rules:**
  - Synchronous cumulative instruments must continue exporting all attribute sets observed before overflow and route subsequent unseen sets to `otel.metric.overflow = true`.
  - Synchronous delta instruments may choose an arbitrary subset up to the limit per collection cycle.
  - Asynchronous instrument callbacks retain first-observed attribute sets in preference to later ones when the limit is reached.
- **SDK implementation notes:** Go (`v1.48.0`, `sdk/metric/config.go:37`), JS (`v3.2.0`, `MetricCollector.ts:100`), Python (`v1.46.2`, `_DEFAULT_CARDINALITY_LIMIT`), Rust (`0.33.1`, `pipeline.rs:53`), Java (`v1.69.1`, `MetricStorage.java:24`), and .NET (`core-1.22.0`, `MeterProviderBuilderSdk.cs:19`) all default to `2,000`. OTel .NET additionally enforces `DefaultMetricLimit = 1,000` distinct metric streams per `MeterProvider`.

### Published SaaS metric billing mechanics

Publicly documented billing units across major managed metric backends as of 2026-12-30 (subject to contract and regional tiers):

| Provider | Primary billing unit | Published baseline / allowance | Published overage / scaling mechanism |
| --- | --- | --- | --- |
| Grafana Cloud | Active series (95th percentile over the billing month) | Free and Pro tiers include `10,000` active series (`$19/mo` Pro base fee) | Approx. `$6.50` per `1,000` active series/month beyond allowance |
| Datadog | Custom metrics (monthly hourly average of distinct metric-name × tag-set series) | Pro (`~$15/host/mo`) includes `100` custom metrics/host; Enterprise (`~$23/host/mo`) includes `200`/host | Approx. `$5.00` per `100` custom metrics/month (`$0.05`/series/month) over host pool |
| AWS Managed Service for Prometheus (AMP) | Ingested metric samples, GB-month storage, and Query Samples Processed (QSP) | Pay-as-you-go (no included active-series allowance) | Sample ingestion scales as `active_series × scrapes_per_month`; managed collector adds `$0.04`/collector-hour |

Under active-series billing, adding a `100,000`-value label to a single metric produces `100,000` active series (~`$650/mo` at `$6.50`/1k series or ~`$5,000/mo` at `$5`/100 custom metrics). Under sample-ingestion billing, `100,000` series scraped every `15 s` generates `1.728 × 10^10` samples per 30-day month.

## Trace attribute PII and security hazards

Unlike metric series, trace span attributes are scoped to individual traces and do not multiply TSDB series cardinality (so opaque identifiers such as `user.id` or `order.id` do not cause TSDB OOM). However, trace stores are typically indexed for broad engineering search and retained outside primary database access controls, making personal data and credentials on spans a direct disclosure channel.

### Semantic Conventions `v1.46.0` rules and explicit warnings

Sources: [`open-telemetry/semantic-conventions` `v1.46.0`](https://github.com/open-telemetry/semantic-conventions/tree/v1.46.0) (`docs/http/http-spans.md`, `docs/url/README.md`, `docs/registry/attributes/url.md`, `docs/registry/attributes/http.md`, `docs/db/database-spans.md`, `docs/exceptions/exceptions-spans.md`, `docs/registry/attributes/user.md`, `docs/registry/attributes/enduser.md`).

| Attribute / field | Stability (`v1.46.0`) | Documented hazard and specification rule |
| --- | --- | --- |
| `url.full`, `url.query` | Stable | `docs/url/README.md` and `url.md`: `url.full` `MUST NOT` record RFC 3986 userinfo credentials (redact to `https://REDACTED:REDACTED@...`); instrumentations aware of sensitive query parameters `MUST` scrub their values before capturing `url.query`. |
| `http.request.header.<key>`, `http.response.header.<key>` | Stable | `http.md`: instrumentations `SHOULD` require explicit allowlist configuration of headers to capture because capturing all headers leaks `Authorization`, `Cookie`, `Set-Cookie`, and API keys. |
| `http.request.body.content` | Development | `http.md`: carries an explicit warning ("This attribute may contain sensitive information"); instrumentations `MUST NOT` capture it by default. |
| HTTP span name (`{method} {target}`) | Stable | `http-spans.md`: `target` is low-cardinality `http.route` (server) or `url.template` (client); "Instrumentation MUST NOT default to using URI path as a `{target}`." |
| `db.query.text` | Stable | `database-spans.md`: `SHOULD` be collected by default only when sanitized to replace all literals (string, numeric, date/time, boolean, interval, binary, hex) with `?`; parameterized queries are kept; `IN (?, ?, ...)` clauses may collapse to `IN (?)`. |
| `db.query.parameter.<key>` | Development (`Opt-In`) | `database-spans.md`: opt-in only because bound query parameters frequently hold passwords, tokens, and PII. |
| `exception.message`, `exception.stacktrace` | Stable (event on spans: Deprecated) | `exceptions-spans.md`: `exception.message` carries an explicit warning ("This attribute may contain sensitive information"). Recording exceptions as span events is marked Deprecated in `v1.46.0` in favor of logs (`OTEL_SEMCONV_EXCEPTION_SIGNAL_OPT_IN=logs` or `logs/dup`). |
| `user.email`, `user.full_name`, `user.name`, `user.id`, `user.hash` | Development | `user.md`: defines `user.hash` specifically for cases where `user.id` or `user.name` contains confidential data and cannot be recorded directly. |
| `enduser.id`, `enduser.pseudo.id` | Deprecated (moved to `semantic-conventions-client-side`) | `enduser.md`: `enduser.id` carries warning "This field contains sensitive (PII) information"; `enduser.pseudo.id` carries warning "This field contains sensitive (linkable PII) information." |
| `gen_ai.*` prompt / completion payloads | Moved (`semantic-conventions-genai` `v0.1.0`) | Prompt and completion message contents are opt-in in GenAI conventions due to user-supplied PII and secrets in LLM inputs/outputs. |

### OpenTelemetry Collector pipeline processors (`v0.167.0`)

Source: [`open-telemetry/opentelemetry-collector-contrib` `v0.167.0`](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.167.0/processor/redactionprocessor/README.md) (published 2026-12-10; `processor/redactionprocessor/README.md`).

- **`redactionprocessor`** (stability: `beta` for traces, `alpha` for logs and metrics): fails closed by default (`allow_all_keys: false`). Attributes whose keys are not in `allowed_keys` (or `ignored_keys`) are deleted before `blocked_values` regex masking runs.
- **`attributesprocessor`** and **`transformprocessor`** (OTTL): provide rule-based deletion, hashing, and regex/function rewriting of span, log, and metric attributes at the collector tier after telemetry has left the application process.

## Statistical and continuous profiling

### Profiler landscape overview

| Tool / system | Snapshot version (date) | License | Primary mechanism | Output / storage format |
| --- | --- | --- | --- | --- |
| `@hona/strobe` (`anomalyco/strobe`) | `v0.44.1` (2026-11-22) | MIT | Alternating A/B paired benchmarking on isolated CPUs + separated attribution runs | `result.json`, `.pftrace`, V8 `.cpuprofile`, Gecko `.json.gz`, PR cards |
| Perfetto (`google/perfetto`) | `v60.0` (2026-12-18) | Apache-2.0 | System-wide (`ftrace`, `traced`, `heapprofd`, `traced_perf`) + Track Events SDK | Protobuf `.pftrace`; PerfettoSQL `trace_processor` |
| Go `pprof` (`runtime/pprof`, `net/http/pprof`) | `go1.27.5` | BSD-3-Clause | 100 Hz `SIGPROF` CPU sampling; 512 KiB heap alloc sampling; goroutine/block/mutex | `pprof` Protobuf (`profile.proto`) + `runtime/trace` |
| `samply` (`mstange/samply`) | `v0.13.1` (2025-02-01) | Apache-2.0 | `perf_event_open` (Linux), Mach thread sampling (macOS), ETW (Windows) | Firefox Profiler JSON + local symbolication server |
| `cargo-flamegraph` (`flamegraph-rs/flamegraph`) | `v0.6.15` (2026-11-02) | Apache-2.0 | `perf` (Linux), `xctrace` (macOS), `blondie`/`dtrace` (Windows) + `inferno` | Interactive SVG flamegraph |
| Grafana Pyroscope + Alloy | `v2.5.1` (2026-12-03) / `v1.23.0` (2026-12-14) | AGPL-3.0 / Apache-2.0 | Continuous pull (`pprof`), push SDKs, and eBPF (`pyroscope.ebpf` at `19` Hz) | Pyroscope v2 direct object storage (no in-memory ingesters) |
| Parca + `parca-agent` | `v0.30.1` (2026-12-10) / `v0.52.1` (2026-12-09) | Apache-2.0 | Continuous eBPF whole-system profiler (`19` Hz default) + `pprof` scrape | FrostDB columnar storage; `pprof` / OTLP ingestion |
| OpenTelemetry Profiles | Spec `v1.64.0` / Proto `v1.12.0` (Alpha) | Apache-2.0 | Dictionary-compressed `pprof` superset with Resource/Scope and trace/span `Link`s | OTLP `/v1development/profiles` (`profiles/v1development`) |

### `@hona/strobe` (`v0.44.1`)

Sources: [`anomalyco/strobe` `v0.44.1`](https://github.com/anomalyco/strobe/blob/v0.44.1/SPEC.md) (published 2026-11-22, MIT; `README.md`, `SPEC.md` §§1, 8, 9, 10, 14).

- **Alternating paired execution (`SPEC.md` §9.1):** runs base and head variants in alternating single-variant blocks (`A B, B A, A B, ...`) with fresh isolated profiles/homes per launch so thermal drift and host-level noise hit both sides symmetrically. Two builds never run concurrently. Warmup settles on work (`Performance.getMetrics` `TaskDuration` / process-tree CPU), ending when two consecutive runs agree within `5%` or `1 ms` (up to `10` runs before warning `NotSteady`).
- **Timing vs attribution separation (`SPEC.md` §§1, 8.1, 9.1):** profilers, heap snapshots, allocation sampling, and full timeline traces never run inside timed comparison blocks. `SPEC.md` records measured probe perturbation on a Chromium scroll workload: full timeline tracing increased main-thread work by `+12%`–`+15%`, and adding invalidation/V8 tracing increased it by `+39%`–`+52%`. Attribution blocks run separately only after a primary metric differs (`--why auto`).
- **Non-parametric statistical model (`SPEC.md` §9.3):**
  - Paired differences `d` are tested with the **Wilcoxon signed-rank test** (zeros dropped; mid-ranks for ties; exact null distribution up to `n = 400`; tie-corrected normal variance `n(n+1)(2n+1)/24 - sum(t^3 - t)/48` with `erfc` tail above `n = 400`).
  - Effect sizes and intervals use the **Hodges–Lehmann estimator** and distribution-free intervals from sorted **Walsh averages** (`95%` default confidence level; default equivalence bound `±2%`).
  - A verdict requires at least **6 pairs** (at 6 pairs, `[W(c), W(m-1-c)]` covers `96.9%`; below 6 pairs, `[min, max]` covers `1 - 2^(1-n)` and emits a `FewPairs` smoke result with no verdict).
  - Secondary metrics receive verdict words only after the primary metric reaches a verdict, with **Holm–Bonferroni** multiplicity correction across actually tested secondaries.
- **Refusal and CI contract (`README.md`, `SPEC.md` §10):** validators refuse undefendable comparisons (such as `OverheadBudget` when strobe's own CPU exceeds `20%` unpinned or `2%` for dedicated probes, `ClockUnsynced` beyond `1 ms`, `Throttled`, `RunIncomplete`, `LiveChannel`, or `VariantMismatch`). Exit codes: `0` success (including `worse` unless gated by CI `fail-on: worse`), `1` check/command failure or `--noworse` counter regression, `2` usage error, `3` environment/live-channel error, `4` refused comparison or zero comparable `--noworse` counters, `5` `unclear` or `underpowered` when `--require-verdict` is passed.
- **Local privacy and Perfetto integration (`SPEC.md` §1, `README.md`):** recordings stay local and owner-only because traces and heap snapshots can contain prompts, file contents, and credentials; string contents appear only with `--reveal`, and reports/PR cards omit unrelated host processes. `strobe open <rec>` opens `.pftrace` captures in Perfetto, and `bunx strobe up` registers the CLI, agent skill, and a 5-tool MCP server.

### Perfetto (`v60.0`)

Source: [`google/perfetto` `v60.0`](https://github.com/google/perfetto/releases/tag/v60.0) (published 2026-12-18, Apache-2.0; `README.md`).

- Default system tracing platform for **Android** and **Chromium**.
- System-wide recording on Android and Linux captures scheduler events (`ftrace`), CPU frequency, memory, syscalls, kernel tracepoints, Android framework events, callstack sampling (`traced_perf`), and Java/native heap profiles (`heapprofd`) into Protobuf `.pftrace` files.
- Provides C++ and Rust Track Events SDKs for application-level instrumentation.
- The browser UI ([ui.perfetto.dev](https://ui.perfetto.dev)) runs locally in the browser without uploading traces and opens Chrome JSON, Linux `perf`, Firefox Profiler, macOS Instruments, `pprof`, systrace, and Fuchsia traces.
- `trace_processor` exposes trace contents as SQL tables (PerfettoSQL) accessible from CLI, Python, and C++.

### Go `pprof` (`go1.27.5`)

Sources: Go `go1.27.5` standard library (`runtime/mprof.go:856-870`, `runtime/pprof/pprof.go:895-955`, `net/http/pprof/pprof.go:25-196`).

- **Sampling rates and built-in profiles:**
  - CPU profiling (`pprof.StartCPUProfile`) runs at `const hz = 100` samples per second (`runtime/pprof/pprof.go:895`) via `runtime.SetCPUProfileRate(100)`.
  - Heap/allocation profiling samples one allocation per `runtime.MemProfileRate = 512 * 1024` bytes (`512 KiB`, `runtime/mprof.go:870`); setting `1` profiles every allocation and `0` disables memory profiling.
  - Block (`runtime.SetBlockProfileRate`) and mutex (`runtime.SetMutexProfileFraction`) profiles default to `0` (disabled).
  - Predefined `runtime/pprof.Profile` names: `goroutine`, `heap`, `allocs`, `threadcreate`, `block`, and `mutex`, alongside binary execution traces via `runtime/trace`.
- **Profile-Guided Optimization (PGO):** the Go compiler (`go build -pgo=auto`) consumes `default.pgo` CPU profiles in `pprof` Protobuf format (supported since Go 1.21) to guide inlining and devirtualization.
- **`net/http/pprof` exposure mechanics (`net/http/pprof/pprof.go:100-104`):** importing `_ "net/http/pprof"` registers five handlers on `http.DefaultServeMux` via `init()`: `/debug/pprof/`, `/debug/pprof/cmdline`, `/debug/pprof/profile`, `/debug/pprof/symbol`, and `/debug/pprof/trace`. When an application serves `http.DefaultServeMux` on a public listener, those endpoints expose process command-line arguments (`/cmdline`), live goroutine stacks and symbol tables, heap/allocation metadata, and attacker-triggered CPU profiling or execution tracing (`/profile?seconds=...`, `/trace?seconds=...`).

### Rust `samply` (`v0.13.1`) and `cargo-flamegraph` (`v0.6.15`)

Sources: [`mstange/samply` `samply-v0.13.1`](https://github.com/mstange/samply/releases/tag/samply-v0.13.1) (published 2025-02-01, Apache-2.0; `README.md`) and [`flamegraph-rs/flamegraph` `v0.6.15`](https://github.com/flamegraph-rs/flamegraph/releases/tag/v0.6.15) (published 2026-11-02, Apache-2.0; `README.md`).

- **`samply` (`v0.13.1`):** sampling CPU profiler supporting Linux (`perf_event_open`, requiring appropriate `perf_event_paranoid` or `CAP_PERFMON`), macOS (Mach thread sampling), and Windows (ETW, with Microsoft Symbol Server pre-configured). `samply record <cmd>` captures stacks, launches a local symbolication HTTP server, and opens the profile in the Firefox Profiler UI (`profiler.firefox.com`).
- **`cargo-flamegraph` (`v0.6.15`):** built on the Rust `inferno` library to emit SVG flamegraphs without Perl scripts. OS backends: `perf` on Linux, `xctrace` on macOS, and `blondie` (or `dtrace`) on Windows.
- **Linker and unwinding constraint on Linux (`flamegraph` `README.md`):** Rust `1.90.0` made `lld` the default linker on `x86_64-unknown-linux-gnu`. Both `lld` and `mold` require `-Clink-arg=-Wl,--no-rosegment` for `perf` to unwind stack traces accurately. Accurate function/line attribution in release builds also depends on emitting debuginfo (e.g., `debug = "line-tables-only"` or `debug = 2` in `Cargo.toml`) and preserving frame pointers (`-C force-frame-pointers=yes`) when DWARF unwinding is not used.

### Continuous profiling: Pyroscope, Parca, and OpenTelemetry Profiles

Sources: [`grafana/pyroscope` `v2.5.1`](https://github.com/grafana/pyroscope/releases/tag/v2.5.1) (2026-12-03, AGPL-3.0), `grafana/alloy` `v1.23.0` (2026-12-14, Apache-2.0; `internal/component/pyroscope/ebpf/ebpf_linux.go:321-326`), `parca-dev/parca` `v0.30.1` (2026-12-10, Apache-2.0), [`parca-dev/parca-agent` `v0.52.1`](https://github.com/parca-dev/parca-agent/blob/v0.52.1/flags/flags.go) (2026-12-09, Apache-2.0; `flags/flags.go:42-52,414`), and [`open-telemetry/opentelemetry-specification` `v1.64.0`](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.64.0/specification/profiles/README.md) (`specification/profiles/README.md`).

- **Grafana Pyroscope (`v2.5.1`) and Grafana Alloy (`v1.23.0`):**
  - Pyroscope `2.0+` (`v2.5.1`, AGPL-3.0) makes its v2 architecture the default, writing profiles directly to object storage without in-memory ingesters or local disks.
  - Collects profiles via HTTP pull (`pprof`), language SDK push, and eBPF via Grafana Alloy's `pyroscope.ebpf` component, which defaults to `SampleRate = 19` Hz and `CollectInterval = 15s` (`ebpf_linux.go:323-324`).
- **Parca (`v0.30.1`) and `parca-agent` (`v0.52.1`):**
  - Both repositories are licensed Apache-2.0. Parca stores profiles in FrostDB (columnar storage) and serves its UI on port `7070` by default.
  - `parca-agent` runs Linux eBPF whole-system CPU sampling at `defaultCPUSamplingFrequency = 19` Hz (`flags/flags.go:52`) with a `5s` profiling duration (`flags/flags.go:414`) and `64 MB` memlock rlimit (`512 MB` with DWARF unwinding, `flags/flags.go:42-43`). As noted in `flags/flags.go:45-51`, `19` Hz is chosen as a prime frequency to avoid lock-step aliasing with periodic `10 ms` (`100` Hz) application timers.
- **OpenTelemetry Profiles signal (`v1.64.0`):**
  - Status: **Alpha** in `opentelemetry-specification` `v1.64.0`, defined in `opentelemetry/proto/profiles/v1development/profiles.proto` and exported over OTLP/HTTP at `/v1development/profiles` or OTLP/gRPC `ExportProfilesServiceRequest`.
  - Extends the `google/pprof` Protobuf model with `Resource` and `InstrumentationScope`, generalized dictionary deduplication, `KeyValueAndUnit` attributes, `original_payload_format` (known values: `pprof`, `jfr`, `linux_perf`), and direct `Link` references (`trace_id` and `span_id`) correlating individual stack samples to distributed traces.
