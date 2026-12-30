# Rune desktop framework and Rust async static analysis gaps

Facts gathered on 2026-12-30 from [`anomalyco/rune`](https://github.com/anomalyco/rune/tree/e8fb89df8cd26d34a25cb230e7652e28668547a3) (checked at `a0fe85fd88fafac697e5b502072a240e8b04ac69` / `e8fb89df8cd26d34a25cb230e7652e28668547a3`, 15,336 stars, MIT), four public Rune applications ([`anomalyco/darkline`](https://github.com/anomalyco/darkline/tree/ef528bd11fc759a59117401ed3dd14ceb94c8c66), [`anomalyco/hex`](https://github.com/anomalyco/hex/tree/a0e668f6a8273b3dfac16b78e531aca6d06cfe03), [`anomalyco/hokum`](https://github.com/anomalyco/hokum/tree/e2e31b146792da21b9c6c691703433a6d2d72bbe), [`anomalyco/graft`](https://github.com/anomalyco/graft/tree/b4514343d61c1306d5278b4e62f929b6dcb92668)), and the installed Rust 1.101.0 / Clippy 0.1.101 lint catalogs ([`kits/rust/testdata/rules/`](../../kits/rust/testdata/rules/clippy.txt)).

An atlas holds dated facts only. Decisions and profiles belong in [`kits/rust/`](../../kits/rust/README.md).

## Observed Rune workspaces (2026-12-30)

| Repository | Default branch | Pinned commit | Stars | License | Toolchain / Edition | Workspace shape |
| --- | --- | --- | ---: | --- | --- | --- |
| [`anomalyco/rune`](https://github.com/anomalyco/rune/tree/e8fb89df8cd26d34a25cb230e7652e28668547a3) | `dev` | `e8fb89df` | 15,336 | MIT | Rust `1.99.1`, Edition `2024` | Multi-crate framework workspace (`crates/rune`, `crates/rune-core`, `crates/rune-gpu`, `crates/rune-window`, `crates/rune-headless`, `crates/procwatch`, etc.); zero vendored crates |
| [`anomalyco/hex`](https://github.com/anomalyco/hex/tree/a0e668f6a8273b3dfac16b78e531aca6d06cfe03) | `dev` | `a0e668f6` | 12,446 | MIT | Edition `2024` | Root binary (`hex`) plus `crates/console`, `crates/router`, and platform-gated `crates/capture-core` / `crates/capture`; CLI + MCP + Rune desktop UI |
| [`anomalyco/darkline`](https://github.com/anomalyco/darkline/tree/ef528bd11fc759a59117401ed3dd14ceb94c8c66) | `dev` | `ef528bd1` | 2,132 | Apache-2.0 / MIT | Rust `1.99.1`, Edition `2024` | Portable `crates/{core,ocr,export,ops,view-core,...}` + thin `apps/desktop` (Rune) + Rune-free `apps/cli` |
| [`anomalyco/hokum`](https://github.com/anomalyco/hokum/tree/e2e31b146792da21b9c6c691703433a6d2d72bbe) | `dev` | `e2e31b14` | 279 | MIT | Edition `2024` | Single crate (`hokum`) separating `src/{sound,bluetooth}/{model.rs,mock.rs}` from `ui/` and Wayland/PipeWire/BlueZ backends |
| [`anomalyco/graft`](https://github.com/anomalyco/graft/tree/b4514343d61c1306d5278b4e62f929b6dcb92668) | `main` | `b4514343` | 27 | MIT | Edition `2024` | Two-crate workspace: pure-Rust `crates/git-core` and Rune UI `apps/desktop` |

## Headless rendering and element-tree verification

Sources: [`rune/README.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/README.md), [`rune/crates/rune/README.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/crates/rune/README.md), [`rune/crates/rune/src/testing.rs`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/crates/rune/src/testing.rs), [`hex/AGENTS.md`](https://github.com/anomalyco/hex/blob/a0e668f6a8273b3dfac16b78e531aca6d06cfe03/AGENTS.md), [`hokum/AGENTS.md`](https://github.com/anomalyco/hokum/blob/e2e31b146792da21b9c6c691703433a6d2d72bbe/AGENTS.md), [`graft/README.md`](https://github.com/anomalyco/graft/blob/b4514343d61c1306d5278b4e62f929b6dcb92668/README.md).

- **Built-in headless CLI:** Debug builds of Rune apps include headless flags by default (release builds opt in via `features = ["tooling"]`). Headless runs execute the renderer and layout engine against a deterministic virtual clock with no display server:
  - `--list-scenes [--json]` / `--list-stories` enumerate registered scenes and stories without constructing app state or a GPU device.
  - `--snap out.png [--scene <name>] [--at <sec>] [--settle] [--size WxH] [--scale N]` renders a PNG frame headlessly.
  - `--tree tree.json [--settle]` dumps the laid-out element tree, rects, styles, and accessibility tree.
  - `--script events.json [--frames N] [--every K] [--strip strip.png] [--video out.mp4]` replays timestamped pointer, key, focus, scroll, and `wait_s` steps against the virtual clock.
  - `--trace run.jsonl` records frame-by-frame motion traces consumed by `scripts/motion-audit`.
- **In-process Rust tests:** `App::headless_runtime` (and `App::headless_runtime_with_on_ready`) drives clicks, keys, `TextEdit` input, timers, and layout/a11y assertions inside `cargo test` without opening OS windows.
- **macOS AppKit main-thread tests:** Because `libtest` runs tests on worker threads, `crates/rune/src/testing.rs` re-executes AppKit main-thread tests via `RUNE_APPKIT_CHILD=1` from an image initializer (`__DATA,__mod_init_func`) guarded by a `!Send + !Sync` `MainThreadMarker` witness.
- **Application usage:** `hex` renders deterministic scenes via `--snap <png> --scene <name> --theme dark` and injects WAV fixtures via `HEX_AUDIO_FIXTURE`; `hokum` renders mock backend scenes via `HOKUM_SOUND_BACKEND=mock HOKUM_BLUETOOTH_BACKEND=mock hokum --snap <png> --scene <name>`; `graft` snapshots scenes via `--scene changes-dark --size 1280x820 --scale 2 --settle --snap out.png`.

## `*-core` versus UI crate separation

Sources: [`rune/AGENTS.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/AGENTS.md), [`darkline/AGENTS.md`](https://github.com/anomalyco/darkline/blob/ef528bd11fc759a59117401ed3dd14ceb94c8c66/AGENTS.md), [`graft/Cargo.toml`](https://github.com/anomalyco/graft/blob/b4514343d61c1306d5278b4e62f929b6dcb92668/Cargo.toml), [`hex/Cargo.toml`](https://github.com/anomalyco/hex/blob/a0e668f6a8273b3dfac16b78e531aca6d06cfe03/Cargo.toml).

- **Inside Rune:** Foundation crates (`rune-alloc`, `rune-layout`, `rune-justify`, `rune-preview`, `procwatch`) have zero Rune dependencies; `rune-core`, `rune-paint`, `rune-present`, and `rune-cpu-boot` have no GPU or windowing dependencies; `crates/rune` sits above them and re-exports their APIs so applications depend on `rune` alone.
- **Inside Rune applications:**
  - `darkline` keeps `crates/core`, `crates/ocr`, `crates/export`, and `apps/cli` free of `rune`, `winit`, `wgpu`, or any UI crate so they compile for `aarch64-apple-darwin`, `aarch64-apple-ios`, and `aarch64-linux-android` while `apps/desktop` holds the UI shell.
  - `graft` splits Git subprocess, model, and persistence logic into `crates/git-core` and confines Rune dependencies to `apps/desktop`.
  - `hex` isolates platform screen capture logic (`crates/capture-core`) and shares a single SQLite/query layer across its Rune UI, CLI, and stdio MCP server.
- **Persistence portability:** Rune keeps persistence APIs free of `std::fs` and `PathBuf` so `wasm32-unknown-unknown` builds can substitute browser storage.

## `procwatch` memory accounting

Sources: [`rune/crates/procwatch/Cargo.toml`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/crates/procwatch/Cargo.toml), [`rune/AGENTS.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/AGENTS.md).

- `crates/procwatch` is a standalone crate (`libc` only on Unix, zero Rune dependency) providing process footprint, per-thread CPU (including exited threads), open file counts, a counting allocator, byte gauges, log warnings, and a loopback JSON endpoint.
- Its `release-gauges` Cargo feature is off by default so gauge instrumentation compiles out in release builds unless enabled.
- Rune documents a strict accounting split in `AGENTS.md`:
  - Rust-heap engine caches report via `procwatch::Gauge::heap` + `Lease` (not `Gauge::new`, which tracks external/off-heap memory and skews `Snapshot::unaccounted()`).
  - `MemoryDomain` separates `GpuLogical` from `CpuHeap` bytes; shared `Arc`/`Rc` allocations are deduplicated once; global traversal assertions gate on `procwatch::gauges_enabled()`.

## `size_of` layout locks

Sources: [`rune/AGENTS.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/AGENTS.md), [`rune/crates/rune-el/src/el/visuals/mod.rs`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/crates/rune-el/src/el/visuals/mod.rs).

- Hot structs in Rune carry compile-time `size_of` assertions gated on 64-bit targets:

  ```rust
  #[cfg(target_pointer_width = "64")]
  const _: () = assert!(std::mem::size_of::<RadialGradient>() <= 40);
  ```

- Documented ceilings in `anomalyco/rune/AGENTS.md` (as of 2026-12-30): `El == 160 B`, `Node == 144 B`, `Visual == 32 B`, `CompactStyle == 48 B`, `RetainedSlot == 144 B`, `NodeCold <= 160 B`, `TextSpec == 112 B`, `TextCold <= 96 B`, `Instance == 128 B`, `GlyphQuad == 56 B`, `Tx <= 400 B`, `Inh <= 96 B`.
- Cold fields are boxed in two-tier `Cold<*Rare>` containers, and reset/drop paths guard access with `get_mut_if_some()` so clearing an absent rare block does not allocate only to free.

## Git-rev pin parity

Sources: [`rune/README.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/README.md), [`rune/crates/rune/README.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/crates/rune/README.md), [`rune/scripts/check_rune_pins.py`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/scripts/check_rune_pins.py), [`graft/Cargo.toml`](https://github.com/anomalyco/graft/blob/b4514343d61c1306d5278b4e62f929b6dcb92668/Cargo.toml).

- Rune is pre-release and consumed primarily by pinning a commit on `dev` (`rune = { git = "https://github.com/anomalyco/rune", rev = "<sha>" }`); `dev` is fast-forward-only and never rewritten. Maintainers also stage 74-crate `0.0.0-dev.N` development snapshots on crates.io under `rune-ui`.
- At `a0fe85fd` / `e8fb89df` (2026-12-29), Rune ships zero vendored crates and requires zero `[patch.crates-io]` entries downstream. Older revisions (such as `graft`'s `1f3a9630` pin) required matching `[patch.crates-io]` entries for forked crates (`wgpu-hal`, `winit`, `accesskit_*`, `parley_engine`, `naga`).
- Cargo treats every distinct `(git URL, rev)` pair as a separate package source, causing duplicate crate compilation or ignored `[patch.crates-io]` entries when manifests drift.
- `scripts/check_rune_pins.py` (Python 3.11+, stdlib `tomllib`, zero network) walks root and `[workspace].members` `Cargo.toml` files plus `Cargo.lock` to verify that every Rune git dependency and patch entry shares one normalized `git` URL and one pinned `rev`, matches the pinned rev's required patch list, and resolves to a single locked commit.

## `win32-lparam-casts` and strict pointer provenance

Sources: [`rune/AGENTS.md`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/AGENTS.md), [`rune/scripts/check-win32-lparam-casts.mjs`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/scripts/check-win32-lparam-casts.mjs).

- Creating a Rust `&T` or `&mut T` directly from a Win32 `LPARAM` buffer while forwarding a window message via `DefSubclassProc` violates Rust aliasing rules because the next window procedure may mutate the same OS buffer.
- Rune's convention converts `lparam` via `std::ptr::with_exposed_provenance{,_mut}::<T>(lparam as usize)` and accesses fields strictly through raw place operations (`ptr.read()`, `(&raw mut (*ptr).field).write(...)`).
- CI runs `node scripts/check-win32-lparam-casts.mjs` across Win32 production trees (`rune-host/src/platform/win32`, `rune-host/src/window/win32`, `rune-host/src/platform/ime`, `rune-shell/src/popup`, `rune-window/src/win32`), stripping comments/strings and rejecting:
  1. Direct casts from `lparam`/`l_param`/`lParam` (including intermediate integer casts like `(lparam as usize) as *mut T`) to `*mut T` or `*const T`.
  2. References taken directly through `lparam` (`&*lparam`, `&mut *(lparam ...)`).
- The script includes a `--self-test` mode verifying both positive detections and permitted scalar casts (`lparam as usize`, `lparam as u32`).

## Desktop workspace lint and crate conventions

Sources: [`rune/Cargo.toml`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/Cargo.toml), [`rune/clippy.toml`](https://github.com/anomalyco/rune/blob/e8fb89df8cd26d34a25cb230e7652e28668547a3/clippy.toml), [`hex/Cargo.toml`](https://github.com/anomalyco/hex/blob/a0e668f6a8273b3dfac16b78e531aca6d06cfe03/Cargo.toml), [`hex/clippy.toml`](https://github.com/anomalyco/hex/blob/a0e668f6a8273b3dfac16b78e531aca6d06cfe03/clippy.toml), [`darkline/Cargo.toml`](https://github.com/anomalyco/darkline/blob/ef528bd11fc759a59117401ed3dd14ceb94c8c66/Cargo.toml), [`darkline/deny.toml`](https://github.com/anomalyco/darkline/blob/ef528bd11fc759a59117401ed3dd14ceb94c8c66/deny.toml).

- **Workspace lints observed on 2026-12-30:**
  - Both `anomalyco/rune` and `anomalyco/hex` set `unsafe_op_in_unsafe_fn = "deny"`, `unused_must_use = "deny"`, `await_holding_lock = "deny"`, `await_holding_refcell_ref = "deny"`, `dbg_macro = "deny"`, `disallowed_types = "deny"`, and `todo = "warn"` in `[workspace.lints]`, with `allow-unwrap-in-tests`, `allow-expect-in-tests`, `allow-panic-in-tests`, and `allow-dbg-in-tests` enabled in `clippy.toml`.
  - `anomalyco/rune` additionally sets `unsafe_code = "deny"`, `disallowed_methods = "deny"`, `let_underscore_must_use = "deny"`, and `undocumented_unsafe_blocks = "deny"`, while setting `unwrap_used = "allow"` and `expect_used = "allow"`.
  - `anomalyco/hex` explicitly sets `unsafe_code = "allow"`, `disallowed_methods = "allow"`, `let_underscore_must_use = "allow"`, `undocumented_unsafe_blocks = "allow"`, `expect_used = "allow"`, and `unwrap_used = "allow"` in `Cargo.toml` (with comments recording remaining violation counts under `-D warnings`).
- **Desktop crate patterns that differ from HTTP backend services:**
  - Desktop workspaces depend on GUI frameworks by git revision (`rune` on GitHub `dev` rev) and frequently use OS-native TLS (`native-tls` via `ureq`, as in `hex` for OS root-store and corporate proxy trust; on Linux `native-tls` transitively depends on `openssl` and `openssl-sys`) or synchronous HTTP clients (`ureq`) on dedicated background threads rather than pulling a Tokio server stack.
  - Platform FFI leaf modules (AppKit/`objc2`, Win32, Wayland/PipeWire/zbus, Metal/DX12/Vulkan) require `unsafe_code` at narrow module boundaries (`#![forbid(unsafe_code)]` on pure-Rust crates; `unsafe_op_in_unsafe_fn` denied everywhere).
  - Dev build ergonomics commonly configure `[profile.dev] debug = "line-tables-only"` and `[profile.dev.package."*"] debug = 0` (`darkline`, `hex`) to keep backtrace file:line info while cutting target directory bloat.

## Tokio and async static analysis gaps in Clippy 0.1.101

Verified on 2026-12-30 against [`kits/rust/testdata/rules/clippy.txt`](../../kits/rust/testdata/rules/clippy.txt) (841 Clippy 0.1.101 lints) and [`kits/rust/testdata/rules/rustc.txt`](../../kits/rust/testdata/rules/rustc.txt) (258 `rustc` 1.101.0 lints).

| What Clippy 0.1.101 / `rustc` 1.101.0 checks | Default level | What it covers |
| --- | --- | --- |
| `clippy::async_yields_async` | `deny` | Async block returning an un-awaited `Future`. |
| `clippy::await_holding_lock` | `warn` | Holding a `std::sync::MutexGuard` / `RwLock*Guard` across `.await`. |
| `clippy::await_holding_refcell_ref` | `warn` | Holding a `RefCell` borrow across `.await`. |
| `clippy::await_holding_invalid_type` | `warn` | Holding types listed in `clippy.toml`'s `await-holding-invalid-types` across `.await`. |
| `clippy::let_underscore_future` | `warn` | Dropping an un-awaited `Future` (including `let _ = tokio::spawn(...)`, because `JoinHandle` implements `Future`). |
| `clippy::large_futures` | `allow` (`pedantic`) | Futures exceeding `future-size-threshold` bytes on the stack. |
| `clippy::future_not_send` | `allow` (`nursery`) | Public/generic `async fn` futures that are not `Send`. |
| `clippy::redundant_async_block` / `unused_async` | `warn` / `allow` | Unnecessary `async` wrappers or `async fn` without `.await`. |
| `rustc::rtsan_nonblocking_async` | `warn` | `#[nonblocking]` real-time sanitizer async attribute misuse (unstable/specialized). |

Four async and database bug classes have **no** built-in lint in `rustc` 1.101.0 or Clippy 0.1.101:

1. **Blocking I/O inside `async fn` / `async` blocks:** Clippy has no lint flagging blocking `std::fs` operations, `std::thread::sleep`, `reqwest::blocking::*`, or `std::process::Command::new(...).output()` called directly in an async context outside `spawn_blocking`. (`clippy.toml` `disallowed-methods` can ban `std::thread::sleep` workspace-wide, but cannot distinguish async contexts from sync CLI/worker functions or cover blocking `std::fs` calls used legitimately in sync code.)
2. **Unbounded channels:** Neither `rustc` nor Clippy flags `tokio::sync::mpsc::unbounded_channel`, `flume::unbounded`, or `crossbeam_channel::unbounded`, which permit unbounded heap growth under producer/consumer backpressure mismatch.
3. **Database queries inside `for` loops (N+1):** Neither `rustc` nor Clippy flags `sqlx::query` / `sqlx::query_as` / `query!` / `.execute` / `.fetch_*` executed per loop element inside `for` loops.
4. **Bare `tokio::spawn(...);` `JoinHandle` drops:** While `clippy::let_underscore_future` catches `let _ = tokio::spawn(...);` (because `tokio::task::JoinHandle` implements `Future`), a bare statement `tokio::spawn(...);` triggers neither `clippy::let_underscore_future` nor `rustc::unused_must_use` because `JoinHandle` is not marked `#[must_use]` (dropping a `JoinHandle` detaches the task rather than cancelling it, silently swallowing panics and leaking work on shutdown).
