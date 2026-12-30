# Rune desktop workspace template (experimental)

Copy-and-adapt guardrails for native Rust desktop workspaces built on [Rune](https://github.com/anomalyco/rune), paired with [`kits/rust/profiles/desktop/`](../../profiles/desktop/Cargo.lints.toml).

## What is included

| File | Purpose |
| --- | --- |
| [`check-workspace.py`](check-workspace.py) | Stdlib Python 3.11+ + `cargo metadata --no-deps` guardrail verifying: (1) `*-core` crates (including a root `*-core` package) never depend — directly, via renamed workspace deps, or transitively through local crates — on Rune or other UI crates, (2) every Rune git pin across root `Cargo.toml`, workspace members, `[patch.*]`, and `Cargo.lock` shares one URL and commit `rev`, and (3) every workspace member sets `[lints] workspace = true`. |
| [`headless_and_layout_test.rs`](headless_and_layout_test.rs) | Copy-and-adapt starter combining compile-time 64-bit `size_of` layout locks (`Cold` boxing with non-allocating resets) and headless `--snap` / `--tree` verification without a display server. |

## Quick start

1. Copy the `desktop` profile into your workspace root:

   ```sh
   cp kits/rust/profiles/desktop/rust-toolchain.toml .
   cp kits/rust/profiles/desktop/rustfmt.toml .
   cp kits/rust/profiles/desktop/clippy.toml .
   cp kits/rust/profiles/desktop/deny.toml .
   mkdir -p .cargo scripts
   cp kits/rust/profiles/desktop/.cargo/config.toml .cargo/config.toml
   cp kits/rust/templates/rune/check-workspace.py scripts/check-workspace.py
   ```

2. Append `[workspace.lints.rust]` and `[workspace.lints.clippy]` from `kits/rust/profiles/desktop/Cargo.lints.toml` to your root `Cargo.toml`, and set `[lints] workspace = true` in every workspace member.

3. Run the workspace guardrail in your local check script and CI:

   ```sh
   python3 scripts/check-workspace.py --manifest Cargo.toml
   ```

4. Copy `headless_and_layout_test.rs` into your integration test suite and run headless snapshots in CI without a display server:

   ```sh
   cargo build -p my-desktop-app
   RUNE_APP_BIN=target/debug/my-desktop-app cargo nextest run --locked
   ```
