# Rust static security, supply chain, and custom analysis

Snapshot date: 2026-12-28.

## Supply-chain and dependency policy (`cargo-deny` 0.22.3)

`cargo-deny` audits a workspace's `Cargo.lock` and dependency graph offline (for bans, licenses, sources) and against the RustSec Advisory Database (for advisories):

- **`[advisories]`**: Checks crates against RustSec (`RUSTSEC-*`) vulnerabilities and unmaintained/yanked notices. Offline runs use `--offline` with a cached database or run `cargo deny check bans licenses sources` in air-gapped CI while `osv-scanner` / online jobs run full advisory checks.
- **`[bans]`**:
  - `multiple-versions = "warn"` (or `"deny"`): highlights duplicate crate major versions inflating binary size and compile time.
  - `wildcards = "deny"`: rejects `*` version requirements.
  - `deny = [{ crate = "...", reason = "..." }]`: bans specific crates across direct and transitive dependencies, printing the actionable reason string naming the replacement pick.
  - `wrappers = ["..."]` on a banned crate lets the named crates depend on it: `sqlx-postgres` 0.9.1 needs `md-5` for PostgreSQL's MD5 login, and `axum` 0.8.9 (feature `ws`), `tungstenite` and `sqlx-mysql` need `sha1`.
  - `allow-wildcard-paths = true` lets a private crate (`publish = false`) name a path dependency with no version.
  - `deny = ["openssl-sys"]` / `openssl`: enforces pure-Rust TLS (`rustls`) by blocking native OpenSSL linkage.
- **`[licenses]`**: Enforces an explicit SPDX allowlist (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `Unicode-3.0`, `Zlib`, `MPL-2.0`, etc.) and rejects unlicensed or copyleft crates unless explicitly approved. `reqwest` 0.13.5 with `rustls` brings `webpki-root-certs`, whose license is `CDLA-Permissive-2.0`.
- **`[sources]`**: Restricts dependencies to `https://github.com/rust-lang/crates.io-index`, rejecting `unknown-registry` and `unknown-git` sources.

## First-party API bans (`clippy.toml`)

Clippy's `disallowed-methods`, `disallowed-types`, and `disallowed-macros` enforce security and reliability invariants at the type-checked HIR level with zero external tooling:

- **Unbounded HTTP clients**: Banning `reqwest::get` and `reqwest::Client::new` forces callers through `reqwest::Client::builder().timeout(...).connect_timeout(...)`.
- **Disabled TLS verification**: Banning `reqwest::ClientBuilder::danger_accept_invalid_certs` and `reqwest::ClientBuilder::danger_accept_invalid_hostnames` prevents certificate checks from being turned off. `reqwest` 0.13 adds the names `tls_danger_accept_invalid_certs` and `tls_danger_accept_invalid_hostnames`.
- **Raw SQL execution**: Banning `sqlx::raw_sql` blocks unparameterized SQL entrypoints.
- **Blocking inside async runtimes**: Banning `std::thread::sleep` in the `service` profile prevents blocking Tokio worker threads (use `tokio::time::sleep`).
- **Process termination**: Banning `std::process::exit` in `service` and `library` profiles prevents skipping destructors and graceful shutdown handlers.
- **Weak crypto types**: Banning `md5::Md5`, `md5::Context`, and `sha1::Sha1` in `disallowed-types` complements `cargo-deny` crate bans (`md-5`, `md5`, `sha1`, `sha-1`) and catches uses even where a crate is stubbed or vendored.

## Pattern and taint SAST (`opengrep` 2.2.0)

Opengrep 2.2.0 (LGPL-2.1 fork of Semgrep) ships first-class tree-sitter Rust parsing and taint/pattern matching in the same single binary already pinned in `kits/repo/tools/tools.tsv`. It catches security defects that Clippy's path-level bans cannot see:

- **SQL injection**: `format!(...)` or string concatenation passed into `sqlx::query(...)`, `sqlx::query_as(...)`, `sqlx::raw_sql(...)`, `Client::query(...)`, `Client::execute(...)`, or `Connection::execute(...)`.
- **Command injection**: `std::process::Command::new("sh")` / `tokio::process::Command::new("sh")` (or `bash`, `dash`, `zsh`, `ash`) invoked with `-c` and a dynamically formatted or concatenated script.
- **SSRF**: Request input (Axum `Query`, `Path`, `Json`, `HeaderMap`, `Uri`) flowing into outbound `reqwest::Client::{get,post,put,patch,delete,head,request}` without fixing the origin or allowlisting the host.
- **Path traversal**: Request input flowing into `std::fs::*` or `tokio::fs::*` without canonicalizing and verifying a root prefix or stripping directory components (`Path::file_name`).
- **TLS verification disabled**: `danger_accept_invalid_certs(true)` / `danger_accept_invalid_hostnames(true)` and their `tls_danger_*` names (defense in depth alongside `clippy.toml` and covering custom/other builders).
- **Unbounded `reqwest::Client::builder()`**: `Client::builder()...build()` without `.timeout(...)`.

## Header timeouts (`axum` 0.8.9)

- `axum::serve` gives hyper no timer (`src/serve/mod.rs:391`), so hyper's `header_read_timeout` never runs. `tower-http`'s `TimeoutLayer` starts once the header is in.
- Run on 2026-12-28: one client that sent `GET / HTTP/1.1` and half a header kept `with_graceful_shutdown` from ending, with no limit.
- [#3478](https://github.com/tokio-rs/axum/pull/3478), merged into `main` on 2025-09-16, sets a timer for HTTP/1 (30 s by default). It is a breaking change, and 0.8.9 (2026-04-14), the newest release, doesn't have it.
- Until a release has it, a public service needs a reverse proxy in front that buffers the request and has a header timeout, such as nginx's [`client_header_timeout`](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_header_timeout) (60 s by default).

## Vulnerability scanning (`osv-scanner` 2.8.1)

`osv-scanner scan --lockfile Cargo.lock` cross-checks `Cargo.lock` against OSV (including RustSec, GHSA, and NVD) using the same scanner binary already pinned in `kits/repo/tools/tools.tsv`.

## Why `syn` over nightly `dylint` for future Phase 2 custom analyzers

When a Rust kit needs custom AST checks beyond Clippy + Opengrep (Phase 2):

- **`dylint`** loads dynamic libraries linked against `rustc_private`. Because `rustc_private` has no stable ABI, every `dylint` library is coupled to a specific nightly compiler toolchain (`nightly-YYYY-MM-DD`), breaks across toolchain bumps, and adds heavy CI build times to compile the lint dylibs on every runner.
- **`syn` (stable Rust CLI binary)** parses `.rs` source files with a stable Rust toolchain, compiles once, runs in milliseconds across a workspace without nightly `rustc_private` coupling, and can ship as a normal crate or prebuilt binary. Its trade-off is lack of full `rustc` type resolution — which is already covered by Clippy's `disallowed-*` and `rustc`/Clippy lints for type-level checks.
