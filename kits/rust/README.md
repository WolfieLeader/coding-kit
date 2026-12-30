# Rust kit

Targets Rust `1.101.0`, Edition `2024`, Clippy `0.1.101`, `rustfmt`, `cargo-deny 0.22.3`, `cargo-nextest 0.9.155`, `cargo-llvm-cov 0.9.4`, `cargo-machete 0.10.1`, `opengrep v2.2.0`, and `osv-scanner v2.8.1`.

| Path | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | Pinned Rust, Edition, and companion CLI versions (`tools.tsv` parity checked). |
| [`rustc-lints.yaml`](rustc-lints.yaml) | All 258 `rustc` 1.101.0 lints decided explicitly with a one-sentence reason. |
| [`clippy.yaml`](clippy.yaml) | All 841 Clippy 0.1.101 lints decided explicitly across all 9 categories with zero bare `pedantic`/`restriction`/`nursery` enables. |
| [`picks.yaml`](picks.yaml) | One pick per job, rendering `deny.toml` crate bans and `clippy.toml` `disallowed-*` bans. |
| [`checks.yaml`](checks.yaml) | The kit's 6 Opengrep security and reliability checks with severities and rationales. |
| [`opengrep/request-input.yaml`](opengrep/request-input.yaml) | Opengrep 2.2.0 rules for SQL injection, command injection, SSRF, path traversal, TLS verification off, and unbounded HTTP clients. |
| [`analyzers/`](analyzers/README.md) | The Rust analyzers, `cargo coding-kit`: 34 rules for what `rustc` and Clippy accept, 3 of them off by default ([a page for each](analyzers/docs/README.md)), plus `cargo coding-kit compare` for cross-language rewrite verification. On crates.io as `coding-kit`. |
| `profiles/{service,library,cli,desktop}/` | Generated `Cargo.lints.toml`, `clippy.toml`, `deny.toml`, `rustfmt.toml`, `rust-toolchain.toml`, and `.cargo/config.toml` per role (`desktop` is experimental for native Rune workspaces). |
| [`RULES.md`](RULES.md) | Severity, rationale, bad code, and good code for each kit check, verified by `docs_test.go`. |
| [`templates/Makefile`](templates/Makefile) | Copy-and-adapt verification `Makefile` (`make verify`, `make full`, `make fix`). |
| [`templates/service/`](templates/service/src/main.rs) | Minimal Axum 0.8.9 starter with `RequestBodyLimitLayer`, `TimeoutLayer`, `/readyz`, structured `tracing`, and a graceful `SIGTERM`/`Ctrl+C` shutdown that ends within 20 s. In public, run it [behind a reverse proxy](#known-limits). |
| [`templates/rune/`](templates/rune/README.md) | Experimental Rune desktop workspace guardrail (`check-workspace.py` for headless-first `*-core` boundaries, Rune git pin parity, and workspace lint inheritance) plus a `size_of` layout-lock and headless snapshot test starter. |
| [`scripts/install-rust.sh`](scripts/install-rust.sh) | SHA-256-verified standalone Rust `1.101.0` installer for Linux and macOS (`amd64` and `arm64`). |

## Quick start

1. **Install the pinned Rust toolchain and companion CLI tools:**

   ```sh
   sh kits/rust/scripts/install-rust.sh
   sh kits/repo/tools/macos.sh   # or: sh kits/repo/tools/ubuntu.sh
   cargo install --locked coding-kit
   ```

2. **Copy a profile** (`service`, `library`, `cli`, or experimental `desktop`) into your workspace root:

   ```sh
   cp kits/rust/profiles/service/rust-toolchain.toml .
   cp kits/rust/profiles/service/rustfmt.toml .
   cp kits/rust/profiles/service/clippy.toml .
   cp kits/rust/profiles/service/deny.toml .
   mkdir -p .cargo opengrep
   cp kits/rust/profiles/service/.cargo/config.toml .cargo/config.toml
   cp kits/rust/opengrep/request-input.yaml opengrep/request-input.yaml
   cp kits/repo/betterleaks.toml .betterleaks.toml
   ```

   Append `[workspace.lints.rust]` and `[workspace.lints.clippy]` from `kits/rust/profiles/service/Cargo.lints.toml` into your root `Cargo.toml`, and set `[lints] workspace = true` in each workspace member crate.

3. **Copy the `Makefile` and run the verification loop.** The secret scan reads commits, so the folder must be a Git repository, and `--locked` needs a `Cargo.lock`:

   ```sh
   cp kits/rust/templates/Makefile Makefile
   cargo generate-lockfile   # only when there is no Cargo.lock yet
   make verify
   ```

   Or run the exact commands directly:

   ```sh
   cargo fmt --all -- --check
   cargo clippy --workspace --all-targets --locked -- -D warnings
   cargo nextest run --workspace --locked
   cargo test --doc --workspace --locked   # only with a library: it fails in a workspace that has none
   cargo deny check bans licenses sources
   cargo machete
   opengrep scan --config opengrep/request-input.yaml --enable-interfile --no-rewrite-rule-ids --error --quiet .
   cargo coding-kit .
   ```

   For release or full checks (`make full`), also run:

   ```sh
   cargo llvm-cov nextest --workspace --locked --fail-under-lines 80
   cargo deny check advisories
   osv-scanner scan --lockfile Cargo.lock
   ```

   When porting an existing program into Rust, hold the rewrite to the original with `cargo coding-kit compare port.json` (compatible with Blood's `port.json`, plus `--passing` ratchet, `--cheat` self-check, and output normalizers; see [`analyzers/README.md`](analyzers/README.md#comparing-a-rewrite-compare)).

   For native Rune desktop workspaces (experimental), copy `profiles/desktop/` and [`templates/rune/`](templates/rune/README.md), and run `python3 scripts/check-workspace.py` in CI.

4. **Containerize services** with [`kits/docker/templates/rust.Dockerfile`](../docker/templates/rust.Dockerfile) and its matching `.dockerignore` (pinned multi-stage build onto distroless `cc-debian13:nonroot`, `USER 65532:65532`, `ENV TZ=UTC`), alongside the Docker kit's lint settings and checks:

   ```sh
   mkdir -p scripts
   cp kits/docker/.hadolint.yaml .hadolint.yaml
   cp kits/docker/scripts/check-docker.ts scripts/check-docker.ts
   ```

## What each check catches

### The kit's own checks

[RULES.md](RULES.md) shows bad and good code for each.

| Check | [Severity](../README.md#severity) | Fails on | Write instead |
| --- | --- | --- | --- |
| [`rust-sql-injection`](RULES.md#rust-sql-injection) | 🔴 Critical | `format!`, `+`, or `push_str` reaching `sqlx::query`, `sqlx::raw_sql`, or `execute`/`query` sinks | Static SQL literal with `.bind(...)` or `sqlx::query!` |
| [`rust-command-injection`](RULES.md#rust-command-injection) | 🔴 Critical | Dynamic string passed to `Command::new("sh"\|"bash"\|...)` after `-c` or a group such as `-lc`, in one chain or in separate `arg` calls | `Command::new("program").arg("--").arg(value)` |
| [`rust-ssrf`](RULES.md#rust-ssrf) | 🟠 High | Axum request extractor (`Query`, `Path`, `Json`, `Form`) or headers/URI flowing to the URL of a call that ends in `.send()`, or of a receiver named as an HTTP client | Fixed origin (`format!("https://api.example.com/orders/{id}")`) or host allowlist check |
| [`rust-path-traversal`](RULES.md#rust-path-traversal) | 🟠 High | Axum request extractor reaching `std::fs` or `tokio::fs` paths, also through `format!("uploads/{name}")` and `push_str` | `Path::new(&input).file_name()` or `canonicalize()` + `starts_with(root)` |
| [`rust-tls-verify-off`](RULES.md#rust-tls-verify-off) | 🔴 Critical | `danger_accept_invalid_certs(true)`, `danger_accept_invalid_hostnames(true)`, or the same with `tls_danger_` | `add_root_certificate(cert)` with verification enabled |
| [`rust-unbounded-client`](RULES.md#rust-unbounded-client) | 🟠 High | `reqwest::get`, `reqwest::Client::new()`, `reqwest::Client::default()`, or `Client::builder().build()` with no `.timeout(...)` | `reqwest::Client::builder().timeout(...).connect_timeout(...).build()` |

### Compiler, Clippy, and supply-chain layers

- **`rustc` (258 lints decided):** `unsafe_code`, `unsafe_op_in_unsafe_fn`, `missing_unsafe_on_extern`, `deprecated_safe_2024`, `non_ascii_idents`, `macro_use_extern_crate` denied; `missing_docs` and `missing_debug_implementations` warned in `library`; `dead_code_pub_in_binary` warned in `service`/`cli`.
- **Clippy (841 lints decided):**
  - **Correctness & async/concurrency:** all 67 `correctness` lints plus `await_holding_lock`, `await_holding_refcell_ref`, `await_holding_invalid_type`, `let_underscore_future`, `arc_with_non_send_sync`, and `mutable_key_type` denied; `future_not_send` warned.
  - **Performance:** all 39 `perf` lints plus `large_futures`, `needless_collect`, `inefficient_to_string`, `or_fun_call`, `mutex_atomic`, `clone_on_ref_ptr`, `collection_is_never_read`, `large_stack_arrays`, `large_types_passed_by_value`, and `redundant_clone`.
  - **Panic-free production:** `unwrap_used`, `expect_used`, `panic`, `dbg_macro`, `todo`, and `unimplemented` denied in production code while allowed in `#[cfg(test)]` via `clippy.toml`. `print_stdout`, `print_stderr`, and `exit` denied in `service` and `library`, allowed in `cli`.
    A helper function in `tests/*.rs` is outside `#[cfg(test)]`, and in a member of a workspace Clippy reads it as production code. That holds for all six lints that `clippy.toml` turns off in tests: `unwrap_used`, `expect_used`, `panic`, `dbg_macro`, `print_stdout` and `print_stderr`. Name the ones that the file needs at its top:

    ```rust
    #![expect(clippy::unwrap_used, reason = "a helper that fails stops its test")]
    ```

    It covers the file's modules too, such as `tests/common/mod.rs`. Leave it out in a repository that is one package: Clippy 0.1.101 knows `tests/` at the root, and an `expect` with nothing to expect fails.

  - **Suppressions:** `allow_attributes` and `allow_attributes_without_reason` require `#[expect(..., reason = "...")]` so stale suppressions fail automatically.
  - **Disallowed APIs (`clippy.toml`):** bans `reqwest::get`, `reqwest::Client::new`, `danger_accept_invalid_certs`, `danger_accept_invalid_hostnames` and their `tls_danger_*` names (also on `reqwest::blocking::ClientBuilder`), `sqlx::raw_sql`, `sqlx::AssertSqlSafe`, `md5::Md5`/`sha1::Sha1`, and (in `service`) `std::thread::sleep`. A query with fixed names from a list needs `AssertSqlSafe`: put `#[expect(clippy::disallowed_methods, reason = "...")]` on it, and say where the names come from.
- **Supply chain & hygiene:** `.cargo/config.toml` sets `[registry] global-min-publish-age = "1 day"` (stabilized in Rust 1.100.0); `deny.toml` enforces SPDX licenses, bans `chrono`, `time` (except below `cookie`, which `axum-extra` needs), `async-std`, `openssl`/`openssl-sys`/`native-tls`, `md-5`/`sha1` (except below `sqlx`, `axum` and `tungstenite`, whose protocols need them), `actix-web`/`rocket`/`warp` (in `service`), `env_logger`/`slog`, and `failure`/`error-chain`; `cargo-machete` flags unused dependencies.

## Change the kit

1. Edit `decisions.yaml`, `rustc-lints.yaml`, `clippy.yaml`, `picks.yaml`, or `checks.yaml`.
2. Run `go run ./kits/rust/cmd/render` from the repository root to regenerate `profiles/{service,library,cli,desktop}/`.
3. When bumping Rust, run `sh kits/rust/rules.sh` to refresh `testdata/rules/` and decide every added or removed lint.
4. Run `go test -count=1 ./kits/rust/...` and `sh kits/repo/tools/check.sh`.

## Known limits

- Opengrep rules follow a value through helpers, with `--enable-interfile` also into other files, but don't resolve Rust traits. A method behind a trait or a custom HTTP client wrapper needs project-local rules or Clippy `disallowed-methods` entries.
- `cargo-deny check advisories` and `osv-scanner` require network access (or a cached advisory DB) and run in `make full`, while `cargo deny check bans licenses sources` runs fully offline in `make verify`.
- `cargo-nextest` does not execute doctests; `make verify` pairs `cargo nextest run` with `cargo test --doc`, and skips the second in a workspace with no library.
- `rust-sql-injection` reads a receiver's name to tell a database from a cache: `pool`, `conn`, `tx`, `db` and `client` are databases, `redis` and `cache` are not.
- **The starter needs a reverse proxy in public.** `axum::serve` 0.8.9 sets no time limit on a request's header, so a client that sends half of one holds its connection. Run it behind a proxy that reads the whole header first and has a header timeout, such as nginx (`client_header_timeout`), until axum releases [#3478](https://github.com/tokio-rs/axum/pull/3478). The shutdown has its own limit, so such a client can't hold a deploy.
- Unstable `rustc` lints (16 in Rust 1.101.0) are decided in `rustc-lints.yaml` with `unstable: true` and omitted from stable `Cargo.lints.toml` to avoid `unknown_lints` warnings on stable toolchains.
- The facts behind these decisions live in [atlases/rust/](../../atlases/rust/README.md).

## OWASP Top 10:2025 coverage

<!-- BEGIN GENERATED OWASP COVERAGE -->
Generated by `node invariants/attacks/coverage.ts --write` from [`invariants/attacks/manifest.json`](../../invariants/attacks/manifest.json) (40 of 55 attack samples statically caught). See [full attack proof coverage](../../invariants/attacks/COVERAGE.md).

| OWASP Top 10:2025 | Coverage | Rules & test templates | Uncovered |
| --- | ---: | --- | --- |
| A01 Broken Access Control | 7 of 13 | `known-origin`, `redirect-target`, `rust-path-traversal`, `rust-ssrf`, `shared-cache`, `websocket-origin` | `no-auth` (nothing yet), `owner` (nothing yet), `no-return` (nothing yet), `mass-assign` (nothing yet), `csrf` (nothing yet), `zip-slip` (nothing yet) |
| A02 Security Misconfiguration | 4 of 5 | `clippy::disallowed_methods`, `known-origin`, `rust-tls-verify-off`, `secret-answer`, `session-cookie` | `clickjacking` (nothing yet) |
| A03 Software Supply Chain Failures | supply chain | `cargo-deny`, `global-min-publish-age = 1 day`, `osv-scanner` | — |
| A04 Cryptographic Failures | 6 of 6 | `cipher-nonce`, `clippy::disallowed_types`, `guessable-token`, `password-hash`, `plain-http`, `secret-compare` | — |
| A05 Injection | 14 of 17 | `clippy::disallowed_methods`, `code-from-input`, `own-address`, `rust-command-injection`, `rust-sql-injection`, `server-html`, `shared-cache`, `unsafe_code` | `option` (nothing yet), `mcp-tool` (nothing yet), `prompt-injection` (nothing yet) |
| A06 Insecure Design | 1 of 2 | `stale-write` | `negative-amount` (nothing yet) |
| A07 Authentication Failures | 3 of 6 | `Betterleaks`, `token-check` | `secret-fallback` (nothing yet), `brute-force` (nothing yet), `user-enumeration` (nothing yet) |
| A08 Software or Data Integrity Failures | 1 of 1 | `check-answer` | — |
| A09 Security Logging and Alerting Failures | 1 of 2 | `safe-logs` | `log-injection` (nothing yet) |
| A10 Mishandling of Exceptional Conditions | 3 of 3 | `bounded-read`, `error-text`, `fail-open` | — |
<!-- END GENERATED OWASP COVERAGE -->
