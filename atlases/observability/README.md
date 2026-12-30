# Observability, redaction and telemetry atlas

Verifiable facts about structured logging, secret/PII redaction types, log-injection mechanics, OpenTelemetry semantic conventions and OTLP SDKs, high-cardinality metric explosion, trace attribute PII hazards, and statistical/continuous profiling across eight target languages.

An atlas holds facts only. Decisions and opinions belong in [`kits/`](../../kits/).

## Snapshot

- Date: 2026-12-30, for package versions, GitHub releases, specification versions, source-code inspections, and fetched documentation.
- Reference specifications: OpenTelemetry Specification `v1.64.0` (2026-12-18), OpenTelemetry Semantic Conventions `v1.46.0` (2026-12-14), OpenTelemetry GenAI Semantic Conventions `v0.1.0` (2026-11-21), OTLP `v1.12.0` (2026-12-04), OpAMP `0.17.0`, and RFC 8259 (JSON).
- Reference language toolchains and runtimes checked in this snapshot: Node `v26.15.1` / TypeScript (`pino` `10.4.0`, `effect` `4.2.2`, `hono` `5.0.6`), Go `go1.27.5`, CPython 3.15 (`structlog` `26.1.0`, `pydantic` `2.14.4`), Rust `1.101.0` (`tracing` `0.1.45`, `tracing-subscriber` `0.3.24`, `secrecy` `0.10.3`), Blood `v0.0.26`, Swift (`os.Logger`, `apple/swift-log` `1.18.0`), Kotlin (`slf4j` `2.0.20`, `kotlin-logging` `8.0.7`, `kotlinx.coroutines` `1.11.0`, Android R8 / `liblog`), and .NET `11.0.1` / `10.0.16` (`dotnet/extensions` `v11.1.0`).

## Numbers

| Count | What was counted |
| ---: | --- |
| 8 | Target languages covered across structured logging, secret redaction, and OpenTelemetry SDK status: TypeScript, Go, Python, Rust, Blood, Swift, Kotlin, and C# (.NET). |
| 5 | Closed variants of Blood `v0.0.26` `std.log.Field` (`Str`, `Int`, `Uint`, `Float`, `Bool`), excluding `std.Redacted<T>` from structured log fields at compile time. |
| 100 | `maxLogValues` recursion limit in Go `1.27.5` `log/slog/value.go` when resolving chained `slog.LogValuer` implementations. |
| 256 KB | Maximum log size per Cloudflare Workers invocation before truncation (`$cloudflare.truncated: true`); maximum retention in Workers Logs is 7 days. |
| 4,068 bytes | `LOGGER_ENTRY_MAX_PAYLOAD` payload ceiling in Android `liblog`/`logd` before silent truncation of a single `android.util.Log` entry. |
| 2,000 | Default `aggregation_cardinality_limit` (MetricPoints per instrument per collection cycle) in OpenTelemetry Metrics SDK specification `v1.64.0`, verified as the default constant in the Go, JS, Python, Rust, Java, and .NET SDKs. |
| 0 | Default `sample_limit`, `label_limit`, `label_name_length_limit`, `label_value_length_limit`, `target_limit`, and `body_size_limit` in Prometheus `v3.17.0` scrape configuration (meaning unlimited). |
| 100 Hz | Default CPU sampling frequency in Go `1.27.5` `runtime/pprof` (`runtime/pprof/pprof.go:895`); `runtime.MemProfileRate` defaults to `524,288` bytes (`512 * 1024`). |
| 19 Hz | Default eBPF CPU sampling frequency in both `parca-agent` `v0.52.1` (`flags/flags.go:52`) and Grafana Alloy `v1.23.0` `pyroscope.ebpf` (`ebpf_linux.go:324`). |
| 6 | Minimum paired blocks required by `@hona/strobe` `v0.44.1` for a 95% Walsh-average confidence interval (covering 96.9% at 6 pairs); exact Wilcoxon signed-rank is computed up to `n = 400`. |

## Files

| File | Contents |
| --- | --- |
| [logging-and-redaction.md](logging-and-redaction.md) | Cross-language log-injection mechanics (CWE-117, CWE-532, RFC 8259 control-character escaping) and structured logging, redaction types, and serializer hazards across TypeScript, Go, Python, Rust, Blood `v0.0.26`, Swift, Kotlin, and C# (.NET). |
| [metrics-and-tracing.md](metrics-and-tracing.md) | OpenTelemetry `v1.64.0` / SemConv `v1.46.0` / OTLP `v1.12.0` status across all eight languages (including Blood `v0.0.26` `pkg/otel` and `pkg/metrics`), Prometheus `v3.17.0` and OTel high-cardinality explosion mechanics and SaaS billing units, trace attribute PII hazards, and statistical/continuous profiling (`@hona/strobe`, Perfetto, Go `pprof`, Rust `samply` and `cargo-flamegraph`, Grafana Pyroscope, Parca, and OTel Profiles). |

## Method

- **Registry metadata:** npm packages queried from `https://registry.npmjs.org/<pkg>/latest`; Python packages from `https://pypi.org/pypi/<pkg>/json`; Rust crates from `https://crates.io/api/v1/crates/<crate>` on 2026-12-30.
- **Upstream source and releases:** GitHub releases, tags, READMEs, and pinned source files read via `gh api` against `anomalyco/blood` (`v0.0.26`), `anomalyco/strobe` (`v0.44.1`), `pinojs/pino` (`v10.4.0`), `pinojs/redact`, `pinojs/pino-std-serializers`, `Effect-TS/effect` (`effect@4.2.2`), `honojs/hono` (`v5.0.6`), `cloudflare/cloudflare-docs`, `hynek/structlog` (`26.1.0`), `pydantic/pydantic` (`v2.14.4`), `tokio-rs/tracing` (`tracing-0.1.45` / `tracing-subscriber-0.3.24`), `iqlusioninc/crates` (`secrecy`), `apple/swift-log` (`1.18.0`), `qos-ch/slf4j` (`v_2.0.20`), `oshai/kotlin-logging` (`8.0.7`), `Kotlin/kotlinx.coroutines` (`1.11.0`), `qos-ch/logback` (`v_1.6.10`), `apache/logging-log4j2` (`rel/2.26.1`), `logfellow/logstash-logback-encoder` (`9.0`), `dotnet/runtime` (`v11.0.1`), `dotnet/extensions` (`v11.1.0`), `open-telemetry/*` repositories, `prometheus/prometheus` (`v3.17.0`), `google/perfetto` (`v60.0`), `mstange/samply` (`samply-v0.13.1`), `flamegraph-rs/flamegraph` (`v0.6.15`), `grafana/pyroscope` (`v2.5.1`), `grafana/alloy` (`v1.23.0`), `parca-dev/parca` (`v0.30.1`), and `parca-dev/parca-agent` (`v0.52.1`).
- **Local standard-library inspection:** Go `log/slog`, `net/url`, `runtime`, `runtime/pprof`, and `net/http/pprof` source files read directly from the installed `go1.27.5` toolchain; Python `logging` `StreamHandler.emit` and `Formatter.format` inspected from installed CPython.
- **Platform documentation:** Apple `os.Logger` / `OSLogPrivacy`, Android R8 / `liblog` payload ceilings, and published SaaS observability billing units verified via web search and official documentation on 2026-12-30.

## Coverage limits

- No runtime profiling, TSDB ingestion, or redaction micro-benchmark was executed for this snapshot; all overhead percentages, memory ranges, and sampling timings are those published in upstream specifications or documentation and cite their source.
- Apple Unified Logging (`os.Logger`) and Android R8 bytecode stripping were verified from documentation and tooling specifications rather than compiled and disassembled on physical iOS or Android devices.
- Published cloud observability pricing (Grafana Cloud, Datadog, AWS Managed Service for Prometheus) reflects public list-price billing units as of 2026-12-30; enterprise volume discounts, regional tiers, and contract pricing differ.
- Logging backends, SIEM query languages, log-shipping agents (Fluent Bit, Vector, Logstash), and distributed tracing storage engines (Tempo, Jaeger, ClickHouse) are outside this snapshot except where OpenTelemetry Collector processors or OTLP wire contracts apply.
