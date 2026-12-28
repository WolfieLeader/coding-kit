# Rust toolchain, compiler lints, Clippy, and formatting

Facts recorded on 2026-12-28 against `rustc 1.101.0 (4fe83d837 2026-12-22)`, `cargo 1.101.0`, `clippy 0.1.101`, and `rustfmt 1.12.0-stable`.

## Rust 1.101.0 and Edition 2024

- **Edition 2024** stabilized in Rust 1.85.0 and is the current edition in Rust 1.101.0. Key language-level defaults in Edition 2024 include:
  - `unsafe_op_in_unsafe_fn` warns by default (`unsafe` blocks are required inside `unsafe fn` bodies so individual unsafe operations remain scoped).
  - `std::env::set_var` and `std::env::remove_var` are `unsafe` because concurrent reads in multithreaded processes (including C libraries) cause undefined behavior.
  - `extern` blocks require the `unsafe extern` keyword (`missing_unsafe_on_extern`).
  - `impl Trait` return types capture all in-scope lifetime parameters by default (RPIT lifetime capture rules).
  - Temporary drop order in `if let` and tail expressions was tightened (`if_let_rescope`, `tail_expr_drop_order`).
- **Toolchain pinning via `rust-toolchain.toml`**: Cargo and `rustup` honor a repository-root `rust-toolchain.toml` specifying `[toolchain] channel = "1.101.0"`, `profile = "minimal"`, and `components = ["rustfmt", "clippy", "llvm-tools-preview"]` (sources: [The rustup book — Overrides](https://rust-lang.github.io/rustup/overrides.html)).
- **Standalone offline-verifiable archives**: `https://static.rust-lang.org/dist/channel-rust-1.101.0.toml` publishes dated tarballs (`2026-12-24`) with SHA-256 digests for `x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`, `aarch64-apple-darwin`, and `x86_64-apple-darwin`.

## Cargo supply-chain and build configuration

- **`global-min-publish-age` in `.cargo/config.toml`**: Cargo stabilized registry publish-age filtering (`[registry] global-min-publish-age = "1 day"` or equivalent duration) in Rust 1.100.0, instructing the dependency resolver to avoid brand-new crates.io versions published within the configured cooldown window unless explicitly pinned in `Cargo.lock` (matching pnpm's `minimumReleaseAge: 1440` cooldown model).
- **`Cargo.lock` enforcement**: Passing `--locked` to `cargo check`, `cargo clippy`, `cargo test`, and `cargo build` fails if `Cargo.lock` is missing or out of date with `Cargo.toml`.
- **`[lints]` tables in `Cargo.toml`**: Stabilized in Rust 1.74.0, `[lints.rust]` and `[lints.clippy]` (or `[workspace.lints.rust]` / `[workspace.lints.clippy]` inherited via `[lints] workspace = true`) configure compiler and Clippy lints directly in the manifest without repeating `RUSTFLAGS` or crate-root `#![warn(...)]` attributes.
  - Individual lint entries take `{ level = "warn" | "deny" | "forbid" | "allow", priority = <i8> }`, or the shorthand string `"warn"` / `"deny"` / `"forbid"` / `"allow"` (default priority `0`).
  - Passing `-- -D warnings` to `cargo clippy` promotes all `warn`-level lints to hard errors in CI while keeping `#[expect(..., reason = "...")]` ergonomics during local development.

## `rustc` lints (258 lints in Rust 1.101.0)

Running `rustc -W help` on Rust 1.101.0 reports 258 individual lints across four default levels (`allow`, `warn`, `deny`, `forbid`):

- **Default `allow` lints** include high-signal opt-in safety, async, and API discipline checks such as `unsafe_code`, `missing_debug_implementations`, `missing_docs`, `let_underscore_drop`, `macro_use_extern_crate`, `meta_variable_misuse`, `trivial_casts`, `trivial_numeric_casts`, `unused_extern_crates`, `unused_import_braces`, `unused_lifetimes`, `unused_macro_rules`, `unused_qualifications`, `unused_results`, `variant_size_differences`, `single_use_lifetimes`, `explicit_outlives_requirements`, `elided_lifetimes_in_paths`, `closure_returning_async_block`, `dead_code_pub_in_binary`, and `redundant_imports`.
- **Default `warn` and `deny` lints** cover unused code, unreachable code, unsound pointer/lifetime patterns, future-incompatible behavior, and UB-prone constructs (`invalid_value`, `unconditional_panic`, `overflowing_literals`, `ambiguous_glob_reexports`, etc.).
- Note on `rustc` vs `Cargo.toml`: `rustc -W help` prints lint names with hyphens (e.g., `unsafe-op-in-unsafe-fn`), while Cargo `[lints.rust]` uses snake_case (`unsafe_op_in_unsafe_fn`). Certain lints (such as `warnings` or deprecated/renamed lints) have special handling; individual lints listed under `Lint checks provided by rustc:` are valid lint names.

## Clippy 0.1.101 (841 lints across 9 categories)

Running `cargo clippy -- -W help` on Rust 1.101.0 reports 841 individual `clippy::` lints grouped into 9 disjoint categories:

| Category | Count | Default level | Focus |
| --- | ---: | --- | --- |
| `correctness` | 67 | `deny` | Outright wrong or useless code (nearly zero false positives). |
| `suspicious` | 86 | `warn` | Code that is very likely wrong or unintentional, including `await_holding_lock`, `await_holding_refcell_ref`, `let_underscore_future`, `mutable_key_type`, `zombie_processes`. |
| `complexity` | 146 | `warn` | Overly complex expressions that can be simplified with zero behavior change. |
| `perf` | 39 | `warn` | Unnecessary allocations, clones, regex compilation in loops (`regex_creation_in_loops`), `large_enum_variant`, `result_large_err`, `unbuffered_bytes`, `vec_init_then_push`. |
| `style` | 160 | `warn` | Non-idiomatic Rust patterns. |
| `pedantic` | 148 | `allow` | Stricter correctness, clarity, and performance checks (`large_futures`, `needless_collect`, `inefficient_to_string`, `manual_assert`, `cast_possible_truncation`, `cast_sign_loss`, `checked_conversions`, etc.) mixed with stylistic preferences (`module_name_repetitions`, `must_use_candidate`, `missing_errors_doc`). |
| `restriction` | 137 | `allow` | Opt-in discipline lints that deliberately forbid language features (`unwrap_used`, `expect_used`, `panic`, `dbg_macro`, `print_stdout`, `print_stderr`, `todo`, `unimplemented`, `exit`, `allow_attributes`, `allow_attributes_without_reason`, `clone_on_ref_ptr`, `undocumented_unsafe_blocks`, `indexing_slicing`). Clippy itself warns against enabling the whole `restriction` group (`clippy::blanket_clippy_restriction_lints`). |
| `nursery` | 53 | `allow` | Lints under development whose false-positive rates are still being tuned; selected lints such as `or_fun_call`, `mutex_atomic`, `debug_assert_with_mut_call`, `significant_drop_tightening`, and `collection_is_never_read` are widely audited individually. |
| `cargo` | 5 | `allow` | `Cargo.toml` hygiene (`cargo_common_metadata`, `multiple_crate_versions`, `negative_feature_names`, `redundant_feature_names`, `wildcard_dependencies`). |

## `clippy.toml` configuration

Clippy reads `clippy.toml` (or `.clippy.toml`) from the workspace root. Key configuration levers:

- `msrv = "1.101.0"` — prevents suggestions that an older Rust can't compile. Without it, Clippy reads `rust-version` from `Cargo.toml`; when both are set and differ, it prints a warning on every run.
- `allow-unwrap-in-tests = true`, `allow-expect-in-tests = true`, `allow-panic-in-tests = true`, `allow-dbg-in-tests = true`, `allow-print-in-tests = true`, `allow-indexing-in-tests = true` — scopes panic-free production rules (`unwrap_used`, `expect_used`, `panic`, `dbg_macro`, `print_stdout`, `indexing_slicing`) to non-test code while allowing concise assertions in `#[cfg(test)]`.
- `disallowed-methods`, `disallowed-types`, `disallowed-macros` — first-party path-based bans enforced directly by Clippy's `clippy::disallowed_methods`, `clippy::disallowed_types`, and `clippy::disallowed_macros` lints, each with a custom `reason` string printed verbatim in diagnostics. A path that its crate lacks, such as one behind a feature, prints a warning unless its entry has `allow-invalid = true`. `disallowed-macros` also reports `println!` in build scripts and in tests, which `print_stdout` and `allow-print-in-tests` leave out.
- `cognitive-complexity-threshold = 30` — configurable threshold for `clippy::cognitive_complexity`.
- `future-size-threshold = 16384` — threshold (in bytes) for `clippy::large_futures`.

## `rustfmt` (`rustfmt.toml`)

- `rustfmt 1.12.0-stable` formats Rust code deterministically using stable options only: `edition = "2024"`, `max_width = 100`, `use_small_heuristics = "Default"`, `newline_style = "Unix"`.
- Unstable options (such as `imports_granularity`, `group_imports`, `wrap_comments`) require nightly `rustfmt` and emit warnings or fail on the stable toolchain.
- `cargo fmt --all -- --check` exits non-zero on any formatting diff.
