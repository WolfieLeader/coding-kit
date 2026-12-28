# Rust ecosystem picks (factual survey)

Snapshot date: 2026-12-28. Facts about widely adopted crates for Rust 1.101.0 / Edition 2024 services, libraries, and CLIs, and the alternatives commonly replaced in production workspaces.

## Async runtime and HTTP

| Job | Crate (snapshot version) | Key facts | Common alternatives |
| --- | --- | --- | --- |
| Async runtime | `tokio` (`1.55`) | De-facto production async runtime with multi-threaded work-stealing scheduler, timers, signals (`tokio::signal::unix::SignalKind::terminate`), and cancellation (`tokio_util::sync::CancellationToken`). | `async-std` (discontinued/unmaintained; RUSTSEC-2025-0052), `smol` (minimal runtime, smaller ecosystem). |
| HTTP server | `axum` (`0.8.9`) | Built directly on `hyper` 1.x and `tower` (`tower::Service`); zero macro-based routing magic; shares middleware ecosystem (`tower-http`) across HTTP and gRPC (`tonic`). | `actix-web` (separate actor/service ecosystem), `rocket` (macro-heavy), `warp` (stalled maintenance, complex filter types). |
| HTTP middleware | `tower-http` (`0.7`) | Standard `tower` layers for `RequestBodyLimitLayer`, `TimeoutLayer`, `TraceLayer`, `CorsLayer`, `CatchPanicLayer`, and `SetResponseHeaderLayer`. | Framework-specific middleware crates. |
| HTTP client | `reqwest` (`0.13.5`) with `rustls` | Supports `default-features = false, features = ["rustls", "json", "http2"]` to avoid a system OpenSSL dependency (0.13 renamed the feature from `rustls-tls`). Top-level `reqwest::get` and `reqwest::Client::new()` have **no default request timeout**; `Client::builder().timeout(...).connect_timeout(...)` is required for bounded outbound calls. `ClientBuilder::danger_accept_invalid_certs(true)` disables TLS verification; 0.13 renames it `tls_danger_accept_invalid_certs` and keeps the old name. | `ureq` (blocking-only), `isahc` (libcurl C dependency), `surf` (tied to `async-std`). |

## Data, time, serialization, and secrets

| Job | Crate (snapshot version) | Key facts | Common alternatives |
| --- | --- | --- | --- |
| PostgreSQL / SQL | `sqlx` (`0.9.1`) | Async native Rust SQL driver with compile-time checked `sqlx::query!` / `sqlx::query_as!` macros and parameterized `sqlx::query("... $1").bind(...)`. Supports TLS via `rustls`. Exposes `sqlx::raw_sql` for unparameterized execution, which must not receive untrusted input. | `diesel` (sync-first ORM), `rusqlite` (SQLite-only), `postgres` (sync). |
| Date & time | `jiff` (`1.1.1`) | Modern datetime library by BurntSushi with first-party IANA timezone (`Zoned`), civil dates, RFC 9557 / ISO 8601 parsing, and checked arithmetic. Avoids `localtime_r` unsafety on Unix multithreaded processes (`RUSTSEC-2020-0071` / `RUSTSEC-2020-0159` history in `chrono` and `time`). | `chrono` (legacy API, historical unsoundness workarounds), `time` (minimal TZ ergonomics, historical unsoundness). |
| Serialization | `serde` (`1.0`) + `serde_json` | Standard zero-overhead derive-based serialization (`#[derive(Serialize, Deserialize)]`), with `#[serde(deny_unknown_fields)]` for strict API input decoding. | `json`, `rustc-serialize` (deprecated). |
| Secret types | `secrecy` (`0.10.3`) | Provides `SecretBox<T>` / `SecretString` that redact `Debug`/`Display` output (`[REDACTED]`), zeroize memory on drop via `zeroize`, and require explicit `.expose_secret()` at usage boundaries. | Raw `String` / `Vec<u8>` fields that leak in `{:?}` logs and panic messages. |
| Constant-time comparison | `subtle` (`2.6`) | Provides `ConstantTimeEq::ct_eq` for constant-time comparison of HMACs, API keys, and tokens without short-circuiting on the first differing byte. | Standard `==` on slices or strings. |

## Observability, errors, and CLI

| Job | Crate (snapshot version) | Key facts | Common alternatives |
| --- | --- | --- | --- |
| Structured logging & tracing | `tracing` (`0.1`) + `tracing-subscriber` (`0.3`) | Structured, span-aware, async-compatible instrumentation (`#[tracing::instrument]`, JSON subscriber, OpenTelemetry bridge). | `log` + `env_logger` (unstructured text, no async span context), `slog` (superseded in async Rust). |
| Library error types | `thiserror` (`2.0`) | Zero-overhead derive macro for typed domain `enum` errors implementing `std::error::Error` and `Display`. | `failure` (deprecated), `error-chain` (unmaintained), `snafu` (heavier boilerplate). |
| Application / CLI errors | `anyhow` (`1.0`) | Ergonomic context-carrying `anyhow::Result<T>` with `.context(...)` for binary/CLI top-level error reporting. | `eyre` / `color-eyre` (alternative binary error reporter). |
| CLI argument parsing | `clap` (`4.5`) with `derive` | Standard derive-based argument parser with shell completions, validation, and env-var fallback. | `structopt` (merged into `clap` 3+), `argh`, `gumdrop`. |

## Testing, coverage, and dependency hygiene

| Tool / Crate | Snapshot version | Key facts |
| --- | --- | --- |
| `cargo-nextest` | `0.9.154` | Process-per-test Rust test runner with clean isolation, fast parallel execution, per-test timeouts, retries, and JUnit output. Does not run doctests (pair with `cargo test --doc`). |
| `proptest` | `1.12` | Property-based testing with shrinking and persisted regression files (`proptest-regressions/`). |
| `cargo-llvm-cov` | `0.9.4` | Source-based LLVM instrumentation coverage (`llvm-tools-preview`), supporting `--fail-under-lines` thresholds and LCOV/JSON reports. |
| `cargo-machete` | `0.10.1` | Fast heuristic detector for unused dependencies in `Cargo.toml` (seconds vs `cargo-udeps`, which requires a nightly compiler). |
