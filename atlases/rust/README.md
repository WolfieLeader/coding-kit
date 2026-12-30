# Rust atlas

Verifiable facts about the Rust 1.101.0 toolchain, Edition 2024, Clippy 0.1.101, `rustfmt`, Cargo supply-chain controls, the library ecosystem for services/libraries/CLIs, and static security tooling.

An atlas holds facts only. Decisions and opinions belong in [`kits/rust/`](../../kits/rust/README.md).

## Snapshot

- Date: 2026-12-28.
- Reference toolchain: `rustc 1.101.0 (4fe83d837 2026-12-22)` (released 2026-12-24), `cargo 1.101.0`, `clippy 0.1.101`, `rustfmt 1.12.0-stable`, Edition 2024.
- Companion tools verified at this snapshot: `cargo-deny 0.22.3`, `cargo-nextest 0.9.154`, `cargo-llvm-cov 0.9.4`, `cargo-machete 0.10.1`, `opengrep 2.2.0`, `osv-scanner 2.8.1`.

## Numbers

| Count | What was counted |
| ---: | --- |
| 258 | Individual lints printed by `rustc -W help` on Rust 1.101.0. |
| 841 | Individual `clippy::` lints printed by `cargo clippy -- -W help` on Clippy 0.1.101 across 9 categories (`correctness` 67, `suspicious` 86, `complexity` 146, `perf` 39, `style` 160, `pedantic` 148, `restriction` 137, `nursery` 53, `cargo` 5). |
| 4 | Target platforms with official standalone release tarballs in `channel-rust-1.101.0.toml` covered by the kit installer (`x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-apple-darwin`). |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | Rust 1.101.0, Edition 2024, `rust-toolchain.toml`, Cargo `[lints]` tables, `.cargo/config.toml` (`global-min-publish-age` stabilized in Rust 1.100.0), Clippy 0.1.101 categories and `clippy.toml`, `rustfmt`. |
| [picks.md](picks.md) | Ecosystem library facts: Tokio, Axum, `tower-http`, `sqlx`, `reqwest` (rustls), `jiff`, `serde`, `secrecy`, `subtle`, `tracing`, `thiserror`, `anyhow`, `clap`, `cargo-nextest`, `proptest`, `cargo-llvm-cov`, `cargo-machete`. |
| [security.md](security.md) | `cargo-deny`, `clippy.toml` `disallowed-*` checks, Opengrep 2.2.0 Rust support, `osv-scanner`, and trade-offs between `syn`-based static checks and nightly `dylint` for custom analyzers. |
| [rune.md](rune.md) | Rune desktop framework facts (2026-12-30 snapshot of `anomalyco/rune` and flagship workspaces), headless verification, `*-core` split, `procwatch`, `size_of` locks, pin parity, `win32-lparam-casts`, and Clippy 0.1.101 async analysis gaps. |

## Method

- Compiler and Clippy lint counts come directly from running `rustc -W help` and `cargo clippy -- -W help` against the installed Rust 1.101.0 toolchain on 2026-12-28.
- Standalone toolchain hashes come from `https://static.rust-lang.org/dist/channel-rust-1.101.0.toml`.
- Companion CLI versions and SHA-256 digests were verified directly against their GitHub releases and downloaded release tarballs on 2026-12-28.

## Coverage limits

- This atlas focuses on standard `std` server, library, and CLI development on Linux and macOS targets. Embedded `no_std`, kernel, and WebAssembly-specific crates and lints are out of scope for this snapshot.
- Official Docker Hub `library/rust` images lag minor releases by several days; as of 2026-12-28, the newest published `library/rust` tag on Docker Hub is `1.100.1-trixie`.
