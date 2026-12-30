# Rust runtimes, WebAssembly targets, and native UI frameworks

Facts gathered on 2026-12-30 against `rustc 1.101.0 (4fe83d837 2026-12-22)`, `clippy 0.1.101`, Edition 2024, crates.io release metadata, and each named repository's default branch.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-30.
- Local toolchain queried: `rustc 1.101.0 (4fe83d837 2026-12-22)`, `cargo 1.101.0`, `clippy 0.1.101` (baseline lint inventory in [toolchain.md](toolchain.md)).
- Target lists and Clippy lint categories were queried directly from the installed Rust 1.101.0 toolchain; crate versions came from the crates.io API; repository counts, commits, and documentation were read from GitHub API and official docs on 2026-12-30.

## Rust runtimes and compilation targets

Running `rustc --print target-list` on Rust 1.101.0 lists 10 WebAssembly target triples alongside native desktop/server targets (`x86_64` / `aarch64` Linux, macOS, Windows) and bare-metal `no_std` targets:

- `wasm32-unknown-unknown` (Tier 2, `std` with unsupported OS stubs)
- `wasm32-wasip1` (Tier 2, WASI Preview 1)
- `wasm32-wasip1-threads` (Tier 2, WASI Preview 1 with threads)
- `wasm32-wasip2` (Tier 2, WASI 0.2 / Component Model)
- `wasm32-wasip3` (Tier 2, WASI 0.3 / Component Model async; first available on stable in Rust 1.100.0)
- `wasm32-unknown-emscripten` (Tier 2, Emscripten)
- `wasm32v1-none` (Tier 2, `core` only, WebAssembly 1.0 feature set, zero host imports)
- `wasm32-none-component` (Tier 3, bare components)
- `wasm32-wali-linux-musl` (Tier 3, WALI Linux syscall interface)
- `wasm64-unknown-unknown` (Tier 3, Memory64)

Source: local `rustc --print target-list` and [`rust-lang/rust` `platform-support.md`](https://github.com/rust-lang/rust/blob/main/src/doc/rustc/src/platform-support.md) (2026-12-30).

### `wasm32-unknown-unknown`, browser WebGPU, and Cloudflare Workers (`workers-rs`)

Sources: [`rust-lang/rust` `wasm32-unknown-unknown.md`](https://github.com/rust-lang/rust/blob/main/src/doc/rustc/src/platform-support/wasm32-unknown-unknown.md), `library/std/src/sys/{fs,net/connection,thread}/unsupported.rs`, [`cloudflare/workers-rs`](https://github.com/cloudflare/workers-rs/tree/9ccf53969bf3a1724705e8a6f0a879a18440f9a9) (`3,849` stars, Apache-2.0, `worker 0.10.0` / `worker-build 0.10.0` released 2026-12-25), [`rust-random/getrandom`](https://github.com/rust-random/getrandom) (`0.4.4`, 2026-12-07), [`gfx-rs/wgpu`](https://github.com/gfx-rs/wgpu) (`18,966` stars, `wgpu 31.0.1`, 2026-12-05), and [`developers.cloudflare.com/workers/platform/limits`](https://developers.cloudflare.com/workers/platform/limits/) (2026-12-30).

- **Standard library behavior (`std::fs`, `std::net`, `std::thread`):** `wasm32-unknown-unknown` imports zero host functions for `std`, uses `dlmalloc` as the default global allocator, and links via `wasm-ld`. In `rust-lang/rust`, `std::fs`, `std::net`, and `std::thread` compile against `unsupported.rs` uninhabited wrapper structs (`File(!)`, `TcpStream(!)`, `Thread(!)`):
  - `std::fs` operations and `TcpStream::connect` return `Err(io::Error::UNSUPPORTED_PLATFORM)` at runtime rather than failing to compile.
  - `Thread::new` returns `Err(io::Error::UNSUPPORTED_PLATFORM)`, which `std::thread::spawn` unwraps and panics on at runtime; `available_parallelism()` returns `Err(io::Error::UNKNOWN_THREAD_COUNT)`.
  - `println!` is a no-op, and `std::collections::HashMap` is not randomized.
- **Target-aware linting (`cargo clippy --target wasm32-unknown-unknown`):** Host-target `cargo clippy` evaluates only host `#[cfg(...)]` branches. Passing `--target wasm32-unknown-unknown` compiles and lints `#[cfg(target_arch = "wasm32")]` modules, `wasm-bindgen` exports, and feature-gated Wasm code paths.
- **JS entropy (`getrandom 0.4.4`):** `getrandom` supports `wasm32-wasip1`, `wasm32-wasip2`, `wasm32-wasip3` (added in `0.4.0`), and `wasm32-unknown-emscripten` automatically, but does not enable a default backend on `wasm32-unknown-unknown` or `wasm64-unknown-unknown` because the target triple alone does not guarantee JavaScript availability.
  - `getrandom 0.3.0` (2025-01-25) removed the `js` feature in favor of `--cfg getrandom_backend="wasm_js"`.
  - `getrandom 0.3.4` (2025-10-14) changed `features = ["wasm_js"]` to select the `Crypto.getRandomValues` (`wasm-bindgen`) backend automatically without `RUSTFLAGS`, behavior preserved in `0.4.0`–`0.4.4` (`0.4.3` added `wasm64-unknown-unknown` support).
  - The `getrandom` README states that enabling `wasm_js` in non-JS libraries pulls `wasm-bindgen` into `Cargo.lock` across all targets and breaks non-web Wasm builds.
- **Single-threaded isolate event loop and lock hazards:** Standard `wasm32-unknown-unknown` browser tabs and Cloudflare Workers isolates execute async tasks cooperatively on a single thread. Holding a `std::sync::MutexGuard` or `std::cell::Ref` / `RefMut` across an `.await` point can deadlock (re-locking a non-reentrant mutex on the same thread) or panic (`RefCell` double borrow) when another task resumes on the same isolate. In Clippy 0.1.101, `clippy::await_holding_lock`, `clippy::await_holding_refcell_ref`, and `clippy::await_holding_invalid_type` all sit in `clippy::suspicious` (default `warn`).
- **Cloudflare Workers (`worker 0.10.0`, `worker-build 0.10.0`):**
  - The `http` feature replaces custom request/response types with `http::Request<worker::Body>` and `http::Response<B>`, allowing `tower::Service` / `axum::Router` apps to run directly inside `#[event(fetch)]`.
  - **`panic = "abort"` vs `panic = "unwind"` isolate recovery:** By default, Workers Wasm builds use `panic = "abort"`. When a panic, `unreachable` trap, stack overflow, OOM, or uncaught JS import exception occurs, the Wasm instance is terminated and the `worker` crate calls `abortIsolate()` from `cloudflare:workers`, failing in-flight requests on that isolate so the next request boots a fresh isolate. Passing `--panic-unwind` to `worker-build` catches Rust panics and converts them to JS exceptions so the isolate stays alive; closures passed to JS via `Closure::new` then require `UnwindSafe` (wrapping `&mut T`, `Cell`, or `RefCell` in `std::panic::AssertUnwindSafe`, or opting into `Closure::own_aborting`).
  - Local integration testing in `workers-rs` uses Wrangler + Miniflare (`wrangler deploy --dry-run` before running JS/TS tests against the compiled `.wasm`).
- **JS↔Wasm serialization and interop crates:**
  - `wasm-bindgen 0.2.131` (2026-12-24) generates JS/Wasm glue and handles `JsValue` crossings; `serde-wasm-bindgen 0.6.5` converts Rust types directly to/from JS objects rather than JSON strings; `tsify 0.5.8` derives TypeScript definitions for `serde` types; `console_error_panic_hook 0.1.7` forwards panic messages to `console.error`.
  - Crossing the JS↔Wasm boundary copies strings (UTF-8 ↔ UTF-16) and serializes structured objects unless callers pass raw numeric offsets into shared linear memory (`Uint8Array` views).
- **Browser WebGPU (`wgpu 31.0.1`):** `wgpu` compiles to Vulkan, Metal, DirectX 12, and OpenGL ES natively, and targets WebGPU and WebGL2 on `wasm32-unknown-unknown`.
- **Binary size budgets and tooling:**
  - As of 2026-12-30, Cloudflare Workers' documented Worker size limit is **64 MiB uncompressed** on both Free and Paid plans ("There is no compressed size limit. Only the uncompressed bundle size counts"), alongside a **128 MB** isolate memory limit and a **1 second** global-scope startup limit (matching [../runtimes/built-ins.md](../runtimes/built-ins.md#workers-limits)).
  - Size-reduction levers documented in `cloudflare/workers-rs` and the Rust Wasm book: `[profile.release]` `opt-level = "s"` or `"z"`, `lto = true` / `"fat"`, `codegen-units = 1`, `panic = "abort"`, and Binaryen `wasm-opt` (`-Os` / `-Oz`). The `workers-rs` README notes that `opt-level = "s"` retains more runtime speed than `"z"`, and that release builds keep Wasm function names for stack traces unless `-g` is removed from `worker-build`'s `wasm-opt` arguments (instead of setting `strip = true`).

### WASI (`wasm32-wasip2`, `wasm32-wasip3`, Component Model, `wit-bindgen`)

Sources: [`rust-lang/rust` `wasm32-wasip2.md`](https://github.com/rust-lang/rust/blob/main/src/doc/rustc/src/platform-support/wasm32-wasip2.md), [`wasm32-wasip3.md`](https://github.com/rust-lang/rust/blob/main/src/doc/rustc/src/platform-support/wasm32-wasip3.md), [`bytecodealliance/wit-bindgen`](https://github.com/bytecodealliance/wit-bindgen) (`1,493` stars, Apache-2.0, `0.64.1`, 2026-12-11), and [`bytecodealliance/wasmtime`](https://github.com/bytecodealliance/wasmtime) (`19,066` stars, Apache-2.0, `52.0.1`, 2026-12-22).

- **`wasm32-wasip2` status in Rust 1.101.0:** Tier 2 target with full `std` support, outputting a WebAssembly Component Model binary rather than a core module. Conditionally compiled with `#[cfg(all(target_os = "wasi", target_env = "p2"))]`, with `-Cpanic=abort` by default. Executable natively in Wasmtime 17+ (current `52.0.1`).
- **`wasm32-wasip3` status in Rust 1.101.0:** Tier 2 target first shipped on stable in Rust 1.100.0 (`rust-lang/compiler-team#1001`), requiring LLVM 23 and `wasi-sdk-34` or later for external C linking. Adds native Component Model async support over WASIp2 and moves the linear-memory shadow stack pointer into a Component Model task context slot to prepare for cooperative multithreading; `std::thread::spawn` still returns an error in Rust 1.101.0 (`wasm32-wasip3.md`).
- **`wit-bindgen 0.64.1`:** Generates typed guest bindings from `*.wit` interface and `world` definitions for Rust, C, C++, C#, Go, D, and Zig so core modules lift into typed Component Model components.
- **Capability model vs `wasm32-unknown-unknown`:**

| Property | `wasm32-unknown-unknown` | `wasm32-wasip2` / `wasm32-wasip3` |
| --- | --- | --- |
| Output artifact | Core `.wasm` module | Component Model `.wasm` component |
| Standard host imports | None (`std::fs`, `std::net`, `std::thread` fail or panic) | Typed WIT interfaces (`wasi:filesystem`, `wasi:sockets`, `wasi:http`, `wasi:clocks`, `wasi:random`) |
| Authority boundary | Whatever custom JS / host imports the embedder supplies | Capability-based: only imports declared in the WIT `world` and preopened/granted by the host runtime (e.g., Wasmtime) |
| C/C++ interop | No standard C/C++ toolchain for the triple | Supported via `wasi-sdk` |
| `getrandom` (`0.4.4`) | Requires explicit `wasm_js` feature or custom backend | Built-in (`get-random-u64` on WASIp2; WASIp3 supported since `0.4.0`) |

### `no_std` and embedded target lints

Source: `cargo clippy -- -W help` on Clippy `0.1.101` (`rustc 1.101.0`, 2026-12-30).

- `#![no_std]` crates omit the standard library and link `core`, optionally opting into heap collections via `extern crate alloc` when a global allocator is registered.
- Clippy 0.1.101 provides three `clippy::restriction` lints (all default `allow`) that enforce `no_std` / `alloc` import paths even when building or testing a library crate with `std` enabled on the host:

| Lint | Category | Default | Reported condition (`cargo clippy -- -W help`) |
| --- | --- | --- | --- |
| `clippy::std_instead_of_core` | `restriction` | `allow` | "type is imported from std when available in core" |
| `clippy::std_instead_of_alloc` | `restriction` | `allow` | "type is imported from std when available in alloc" |
| `clippy::alloc_instead_of_core` | `restriction` | `allow` | "type is imported from alloc when available in core" |

## Rust native UI frameworks

Snapshot date: 2026-12-30.

| Framework | Repository (license) | Stars | Latest stable crate | Architecture | Renderer backends | Headless / automated testing |
| --- | --- | ---: | --- | --- | --- | --- |
| **GPUI** | [`zed-industries/gpui`](https://github.com/zed-industries/gpui) (Apache-2.0) | 9,219 | `gpui 0.3.0` (2026-12-09) | Entity graph + retained/declarative views, Tailwind-style Flexbox | Metal (macOS/iOS), D3D11 (Windows), `wgpu` (Linux/FreeBSD Wayland+X11, WebGPU/WebGL2) | `#[gpui::test]`, `#[gpui::property_test]`, `TestAppContext`, `VisualTestContext`, `open_headless_window` + `capture_screenshot` |
| **Rune** | [`anomalyco/rune`](https://github.com/anomalyco/rune) (MIT) | 15,339 | Pre-release (`dev` rev; `rune-ui 0.0.0-dev.N` on crates.io) | Pure-Rust declarative `El` views, retained `RuntimeCore`, springs | `rune-gpu` (native Metal, Vulkan/D3D/WebGPU), `rune-cpu-boot` CPU rasterizer | `rune-headless` PNG render, element-tree dump, scripted input |
| **Tauri v2** | [`tauri-apps/tauri`](https://github.com/tauri-apps/tauri) (MIT / Apache-2.0) | 114,358 | `tauri 2.13.1` (2026-12-13; `3.0.0-alpha.7` prerelease) | Rust backend + web frontend over capability-gated IPC | OS WebView via `WRY` + `tao` (`WKWebView`, `WebView2`, `WebKitGTK`, Android WebView) | `tauri::test::mock_builder` (unstable), `@tauri-apps/api/mocks`, `@wdio/tauri-service` (embedded WebDriver or `tauri-driver`) |
| **Dioxus** | [`DioxusLabs/dioxus`](https://github.com/DioxusLabs/dioxus) (MIT / Apache-2.0) | 40,287 | `dioxus 0.7.10` (crates.io; tag `v0.7.12` 2026-12-10; `0.8.0-alpha.4` prerelease) | `rsx!` + fine-grained `signals` + `VirtualDom` | `WRY` WebView (`desktop`/`mobile`), Wasm DOM (`web`), `liveview`, `dioxus-native` via **Blitz** (`vello-gpu` + `winit`) | `dioxus-core` `VirtualDom` & `dioxus-ssr` headless renders; Playwright (`packages/playwright-tests`) for web/fullstack |
| **Iced** | [`iced-rs/iced`](https://github.com/iced-rs/iced) (MIT) | 32,409 | `iced 0.14.0` (2025-12-07) | Elm architecture (State, Message, View, Update, Subscription) | `iced_wgpu` (Vulkan, Metal, DX12, WebGPU/WebGL) + `iced_tiny_skia` (CPU software fallback) | First-party `iced_test::Simulator` (`click`, `tap_key`, `typewrite`, `find`, `snapshot`) |
| **egui** | [`emilk/egui`](https://github.com/emilk/egui) (MIT / Apache-2.0) | 33,131 | `egui 0.38.1` (2026-12-15) | Immediate-mode GUI (`#![forbid(unsafe_code)]` in core) | `eframe` with `wgpu` default (`egui-wgpu`) or optional `glow` (`egui_glow` OpenGL/WebGL) | First-party `egui_kittest 0.38.1` (AccessKit queries + `wgpu` pixel-diff snapshots) |

### GPUI (`zed-industries/gpui` and `longbridge/gpui-kit`)

Sources: [`zed-industries/gpui`](https://github.com/zed-industries/gpui/tree/8033604e6b36262fd4548998ff5d0091d824ff37) (`9,219` stars, Apache-2.0, `dev` extracted from [`zed-industries/zed`](https://github.com/zed-industries/zed) [`97,833` stars, pinning `gpui` rev `ae352876`]), `Cargo.toml`, `README.md`, `AGENTS.md`, `docs/platform-backends.md`, `docs/src/concepts/{entities,contexts,async,testing}.md`, `docs/src/platforms/{macos,windows,linux,web}.md`, `docs/src/troubleshooting.md`, `crates/gpui_visual_tests/README.md`, and [`longbridge/gpui-kit`](https://github.com/longbridge/gpui-kit/tree/66a90c06cde7e21e109f92ed2ffacf0f82731592) (`24,119` stars, formerly `longbridge/gpui-component`, `gpui-kit 1.2.0` / `gpui-component 1.2.0` released 2026-12-28).

- **Packaging and toolchain:** Standalone crates `gpui 0.3.0` and `gpui_platform 0.3.0` (Edition 2024, released 2026-12-09). GPUI makes no MSRV guarantee and tracks latest stable Rust; multithreaded WebAssembly builds (default on web) require nightly Rust and cross-origin isolation headers (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`) for `SharedArrayBuffer`. Single-threaded web builds work on stable Rust via `gpui_platform::single_threaded_web()`.
- **Component layer (`longbridge/gpui-kit`):** Pins official `gpui = "=0.3.0"` and `gpui_platform = "=0.3.0"`, layering `gpui-base` (unstyled behavior/state), `gpui-component` (`1.2.0`, 75+ styled components, virtualized tables/lists, 200K-line Tree-sitter/LSP code editor, dock layouts, AccessKit), and optional `gpui-shell` (capability-granted JavaScript extensions).
- **Renderer and platform backends:**
  - **macOS / experimental iOS:** `gpui_renderer_metal` + `gpui_platform_macos` / `gpui_platform_ios`. Requires full Xcode (`xcrun --sdk macosx metal` and `metallib`) at build time unless `runtime_shaders` is enabled on `gpui_platform`. Enabling `font-kit` on `gpui_platform` is required to render glyphs on macOS; without it, the fallback text system lays out text without drawing glyphs (`docs/src/troubleshooting.md`).
  - **Windows:** `gpui_renderer_d3d11` + `gpui_platform_windows` (Win32, Direct3D 11, DirectWrite). Native `--release` builds invoke the Windows SDK's `fxc.exe` (overridable via `GPUI_FXC_PATH`).
  - **Linux / FreeBSD:** `gpui_renderer_wgpu` + `gpui_platform_linux` (Vulkan/OpenGL via `wgpu`, replacing the earlier Blade renderer). Neither `wayland` nor `x11` is enabled by default on `gpui_platform`; when both are enabled, GPUI picks Wayland if `WAYLAND_DISPLAY` is nonempty and otherwise X11 if `DISPLAY` is nonempty, without falling back if the selected server is unreachable.
  - **Web:** `gpui_renderer_wgpu` + `gpui_platform_web` (WebGPU / WebGL2).
  - **Optional `[patch.crates-io]` forks documented in `README.md`:** Zed publishes forks of `calloop` (capping Linux idle callbacks to ~10 ms), `khronos-egl` (avoiding EGL panic on driver `EGL_SUCCESS`), `windows-capture` (GPUI ≤ 0.3.0), and `wasm_thread` (GPUI ≤ 0.3.0).
- **Entity and context model (`docs/src/concepts/{entities,contexts}.md`):**
  - `Entity<T>` is a strong handle created by `cx.new(...)`; `WeakEntity<T>` (`entity.downgrade()`) is a non-owning handle that returns `None` from `upgrade()` or an error from `update`/`read_with` after release.
  - `App` is the root context; `Context<T>` dereferences to `App` and adds `notify`, `emit`, `observe`, and `subscribe`; `Window` holds window focus/input state and is not a context; `AsyncApp` (`cx.spawn`) and `AsyncWindowContext` (`cx.spawn_in(window, ...)`) cross `.await` points.
- **Documented footguns (`docs/src/concepts/`, `AGENTS.md`, `docs/platform-backends.md`):**
  - **Forgetting `cx.notify()`:** Mutating fields inside `entity.update(cx, ...)` does not automatically invalidate rendering or fire `cx.observe` callbacks. Calling `cx.emit(event)` notifies only `cx.subscribe` listeners and does not replace `cx.notify()`.
  - **Nested `&mut App` / `&mut Context` and reentrant update panics:** `entity.update(cx, |state, cx| ...)` holds exclusive access to that entity; reading or updating the same entity through its handle while the closure is active — even transitively through another entity — panics. Inside nested `update` closures, the outer `cx` is already borrowed and callers must use the inner closure's `cx`. In platform backends, updating `App` or a window synchronously inside an AppKit or Win32 OS callback causes double-borrow panics or deadlocks (`docs/platform-backends.md`).
  - **Holding `Context` / `App` across `.await`:** `App` and `Context<T>` cannot be held across `.await`. Tasks spawned on `Context<T>` receive `WeakEntity<T>` and `&mut AsyncApp` (or `&mut AsyncWindowContext`), borrowing `App`/`Window` only inside short synchronous closures after each `.await` and handling dropped-entity / closed-window errors. Running blocking I/O or `std::thread::sleep` on the foreground executor stalls rendering and input.
  - **Dropped `Subscription` and `Task` handles:** Dropping a `Subscription` returned by `cx.observe` or `cx.subscribe` unregisters the callback immediately unless stored on the entity or detached with `.detach()`. A `Task<T>` returned by `cx.spawn` or `cx.background_spawn` begins executing immediately; dropping it cancels the task at its next `.await` point (synchronous CPU work already running finishes first, and prior side effects are not rolled back) unless awaited, stored, or detached via `.detach()` / `TaskExt::detach_and_log_err(cx)`.
  - **Reference cycles and leak detection:** Storing strong `Entity<T>` handles in closures/tasks stored on that entity or in cyclic pairs prevents deallocation (`AGENTS.md` notes capturing `WeakEntity`). `App::leak_detector_snapshot` / `assert_no_new_leaks` and `weak_entity.assert_released()` perform no tracking unless compiled with the `leak-detection` feature or `GPUI_LEAK_DETECTION=1` (`LEAK_BACKTRACE=1` adds allocation backtraces).
- **Testing and headless CI limitations (`docs/src/concepts/testing.md`, `crates/gpui_visual_tests/README.md`):**
  - `#[gpui::test]` and `#[gpui::property_test]` (proptest-backed, deterministic `SEED` and `ITERATIONS` env vars, rejecting `StdRng` in property tests so inputs remain shrinkable) require the `test-support` feature.
  - `TestAppContext` drives entities and deterministic executors without windows; `VisualTestContext` (`add_empty_window` / `add_window_view`) exercises layout, focus, actions (`dispatch_action`), and simulated input (`simulate_click`, `simulate_keystrokes`, `simulate_input`).
  - `cx.run_until_parked()` drains ready tasks without delivering display ticks and fails with `Parking forbidden` if a future waits on external OS I/O unless `cx.executor().allow_parking()` is called (`PENDING_TRACES=1` prints pending task creation sites). `cx.run_frame()` delivers one frame tick without running queued tasks; `cx.run_until_parked_with_frame()` drains both. Standalone contexts created outside `#[gpui::test]` do not fire quit observers on drop unless `cx.quit()` followed by `cx.run_until_parked()` is called.
  - **Headless CI limits:** Simulated input does not test native OS input pipelines or screen-reader integration. Without a display server (`App::graphical_environment()` returns `None`), Linux opens invisible headless windows while Windows fails to open a window (`docs/src/troubleshooting.md`). Pixel capture via `open_headless_window` + `capture_screenshot` requires a configured `with_renderer_factory`. GPUI's own `gpui_visual_tests` suite (rendering real Metal/D3D11/wgpu headless scenes across 1×–2× scales) runs only in a daily `main` workflow rather than on PRs or the merge queue because it is slow and requires platform GPU drivers plus a separately fetched 16 MB Noto CJK font (`fetch-cjk-font.sh`).

### Rune (`anomalyco/rune`)

Sources: [`anomalyco/rune`](https://github.com/anomalyco/rune/tree/0c0db417a7116d16287d5206efd3328509090cb4) (`15,339` stars, MIT, `dev` pushed 2026-12-29), `README.md`, `Cargo.toml`, `AGENTS.md`, `ARCHITECTURE.md`, and [../craft-orgs/anomaly.md](../craft-orgs/anomaly.md#rune).

- **Packaging and dependencies:** Pre-release Rust workspace (Cargo resolver 3) consumed by pinning a `dev` git `rev` or via 74-crate `0.0.0-dev.N` snapshots published under `rune-ui` (`[lib] name = "rune"`, 65 `rune-ui-*` internal crates, 8 public companion crates). Ships zero vendored crates and requires no `[patch.crates-io]` entries downstream. Ships `rune-cli` (`rune new`, `rune dev`, `rune bundle`, `rune check`, `rune doctor`).
- **Subsystem crates:**
  - Rendering and shaders: `rune-gpu` (GPU adapter selection, backend dispatch, native Apple Metal backend), `rune-wgsl` / `rune-wgsl-gpu`, `rune-staging`, `rune-paint` (128-byte `#[repr(C)]` `Pod` device-pixel `Instance` ABI), `rune-present`, `rune-cpu-boot` (software CPU rasterizer for first-frame startup, GPU-less fallback, and synchronous subtree capture), `rune-fx`, `rune-light`.
  - Layout, typography, motion, diagrams, and telemetry: `rune-layout` (in-house layout engine replacing earlier `rune-taffy`), `rune-justify` (Knuth–Plass total-fit paragraph justification), `rune-text` / `rune-shape` / `rune-font`, `rune-motion` (springs and transitions, `#![no_std]` + `alloc` via `rune-alloc`), `rune-mermaid` (17 Mermaid diagram types), and `procwatch` (in-process Rust-heap and GPU/off-heap memory telemetry gauges and leases).
- **Headless verification:** `rune-headless` and `rune-cpu-boot` let any Rune app render to PNG, dump the element tree, and run scripted pointer/keyboard/IME input without an OS window.
- **`*-core` vs UI crate boundary:** Inside Rune, `rune-alloc`, `rune-layout`, `rune-justify`, `rune-preview`, `procwatch`, `rune-core`, `rune-paint`, `rune-present`, and `rune-cpu-boot` have zero GPU or windowing dependencies. Downstream apps such as `anomalyco/darkline` follow the same split, keeping domain logic in UI-free `*-core` crates callable from a headless CLI with zero Rune dependency ([../craft-orgs/anomaly.md](../craft-orgs/anomaly.md#darkline)).
- **Static and layout guardrails:**
  - `scripts/check_rune_pins.py` verifies identical git URL and `rev` across every Rune pin on bumps.
  - `Runtime<S>` and type-erased `RuntimeCore` are `#[repr(C)]` structs generated from `runtime_core_fields!` with compile-time `offset_of!` and 64-bit `size_of` locks (`#[cfg(target_pointer_width = "64")]`) pinning struct and `Instance` layout.
  - Pre-merge checks include `scripts/file-size.sh`, `cargo check-wasm`, subsystem memory invariants, and CI job `win32-lparam-casts` (`scripts/check-win32-lparam-casts.mjs`) for strict Win32 pointer provenance. On Windows GNU (`x86_64-pc-windows-gnu`), `windows-link` `raw-dylib` imports require MSYS2's `dlltool` due to `rust-lang/rust#140704`.

### Tauri v2 (`tauri-apps/tauri`)

Sources: [`tauri-apps/tauri`](https://github.com/tauri-apps/tauri/tree/c85537e4a1bbfa75943cd8bfde9258f22b314051) (`114,358` stars, MIT / Apache-2.0, latest stable `tauri 2.13.1` released 2026-12-13; `3.0.0-alpha.7` prerelease), `crates/tauri/src/test/mod.rs`, and [`tauri-apps/tauri-docs`](https://github.com/tauri-apps/tauri-docs) (`security/{capabilities,csp,scope,runtime-authority}.mdx`, `concept/Inter-Process Communication/isolation.md`, `develop/Tests/{mocking,WebDriver/index}.mdx`).

- **Windowing and WebView backends:** `tao` windowing + `WRY` OS WebView (`WKWebView` on macOS 10.15+ and iOS 9+, `WebView2` on Windows 10+, `WebKitGTK` 4.1 on Linux, Android System WebView on Android 7+/8+). Bundled assets load over a custom native WebView protocol rather than a localhost HTTP server.
- **Security, IPC, and WebView boundaries:**
  - **Capabilities and ACL files (`src-tauri/capabilities/*.json|toml`):** Capabilities bind specific windows/webviews to named `permissions` (`core:*` and plugin permissions). Every capability file in `src-tauri/capabilities/` is enabled automatically unless `app.security.capabilities` in `tauri.conf.json` lists explicit identifiers. When a window matches multiple capabilities, Tauri merges all of their permissions.
  - **Runtime Authority and Command Scopes:** Before executing any `#[tauri::command]`, Tauri Core's Runtime Authority checks the request origin and window against active capabilities and injects matching `allow`/`deny` scopes (`deny` always supersedes `allow`, e.g., glob path scopes in `plugin-fs` or URL filters in `plugin-http`). Denied requests never reach the command function. Tauri's scope docs caution that custom command authors must enforce and audit scope validation inside the command body itself.
  - **Content Security Policy (`app.security.csp`):** Disabled unless configured in `tauri.conf.json`. At compile time, Tauri injects cryptographic nonces and hashes for bundled scripts and styles; because browsers ignore `'unsafe-inline'` in any directive containing a nonce or hash, runtime-injected `<style>`/`<script>` elements are blocked in built apps unless `dangerousDisableAssetCspModification` lists the affected directives (`tauri#3427`). Tauri's CSP docs flag `data:` and `blob:` in `script-src` as nonce/hash bypasses and note that WebAssembly frontends require `'wasm-unsafe-eval'` in `script-src`.
  - **Isolation Pattern:** Optional sandboxed `<iframe>` app interposed between the frontend and Tauri Core that intercepts all IPC calls (including Events) and encrypts permitted messages with a per-launch AES-GCM key via `SubtleCrypto` before Core decrypts them.
- **Headless and automated testing:**
  - Rust-side IPC unit testing uses the unstable `tauri::test` module (`mock_builder()`, `MockRuntime`, `get_ipc_response`) to invoke `#[tauri::command]` handlers without opening a WebView.
  - Frontend unit testing uses `@tauri-apps/api/mocks` (`mockIPC`, `clearMocks`) under `jsdom` / Vitest.
  - End-to-end WebDriver testing uses WebdriverIO (`@wdio/tauri-service`), which supports three providers: an embedded WebDriver server (`tauri-plugin-wdio-webdriver`, working on macOS, Windows, and Linux without external drivers), external `tauri-driver` (Windows and Linux only; macOS `WKWebView` has no native free `tauri-driver` backend), or CrabNebula's cross-platform fork (paid API key required for macOS), plus a Chrome browser mode that mocks `invoke()`.

### Dioxus (`DioxusLabs/dioxus`)

Sources: [`DioxusLabs/dioxus`](https://github.com/DioxusLabs/dioxus/tree/6fb42d6b6444db1606b198111ce5cc4eb26fb058) (`40,287` stars, MIT / Apache-2.0, crates.io `dioxus 0.7.10` / `dioxus-desktop 0.7.10`, GitHub release `v0.7.12` on 2026-12-10, `0.8.0-alpha.4` prerelease), `packages/dioxus/Cargo.toml`, `packages/desktop/Cargo.toml`, `packages/native/Cargo.toml`, and [`DioxusLabs/blitz`](https://github.com/DioxusLabs/blitz) (`4,741` stars, Apache-2.0, pushed 2026-12-29).

- **Architecture and renderers:** Declarative `rsx!` macro and reactive `signals`/`stores` compiled over `dioxus-core`'s `VirtualDom`, targeting multiple renderers via Cargo features:
  - `web`: compiles to `wasm32-unknown-unknown` targeting browser DOM (with optional `wasm-split` and `fullstack` SSR hydration).
  - `desktop` / `mobile`: `dioxus-desktop` uses `tao` + `wry` OS WebView (`os-webview`, plus `rfd` with `xdg-portal` for native file dialogs).
  - `liveview`: renders on the server (e.g., Axum) and streams DOM diffs over WebSockets.
  - `native`: `dioxus-native` renders HTML/CSS directly via **Blitz** (beta, `vello-gpu` + `winit` + `blitz-dom` + AccessKit + `woff` font decoding) without an OS WebView or JavaScript engine.
- **Headless testing:** `dioxus-core` `VirtualDom` and `dioxus-ssr` execute component trees and serialize HTML headlessly inside standard `cargo test` runs. Web and fullstack end-to-end tests in the upstream repo run in Playwright (`packages/playwright-tests`), while `dioxus-desktop` exercises native WebView windows.

### Iced (`iced-rs/iced`)

Sources: [`iced-rs/iced`](https://github.com/iced-rs/iced/tree/1778a675d3183f40c2e7cc2ab3234fe03cdba734) (`32,409` stars, MIT, `iced 0.14.0` / `iced_wgpu 0.14.0` / `iced_test 0.14.0` released 2025-12-07), `README.md`, `test/src/lib.rs`, and `test/src/simulator.rs`.

- **Architecture and renderers:** Implements The Elm Architecture (State, Message, View, Update, Subscription with async futures), marked experimental software in its README. Targets Windows, macOS, Linux, and Web over `winit` windowing with two built-in renderers: `iced_wgpu` (`wgpu` over Vulkan, Metal, DX12, WebGPU/WebGL) and `iced_tiny_skia` (CPU software fallback).
- **Headless testing (`iced_test 0.14.0`):** `iced_test::simulator(view)` builds a headless widget simulator supporting text-based `Selector` queries (`find`), synthetic pointer and keyboard events (`click`, `tap_key`, `typewrite`), message extraction (`into_messages()` fed directly into `state.update(msg)`), and headless rendering via `Simulator::snapshot(&theme)` without creating an OS window.

### egui (`emilk/egui`)

Sources: [`emilk/egui`](https://github.com/emilk/egui/tree/74e4dac7ac472446af76e8e6ec85581bb777fdfb) (`33,131` stars, MIT / Apache-2.0, `egui 0.38.1` / `eframe 0.38.1` / `egui_kittest 0.38.1` released 2026-12-15), `README.md`, `crates/eframe/Cargo.toml`, and `crates/egui_kittest/README.md`.

- **Architecture and renderers:** Pure-Rust immediate-mode GUI (`#![forbid(unsafe_code)]` in core `egui`) outputting textured triangle meshes. The official application shell `eframe` targets Web (Wasm), macOS, Windows, Linux, and Android with `wgpu` (`egui-wgpu`) enabled by default and AccessKit enabled by default; switching to optional `glow` (`egui_glow` OpenGL/WebGL) reduces binary size (`crates/eframe/Cargo.toml`).
- **Headless testing (`egui_kittest 0.38.1`):** First-party testing crate layered on `rerun-io/kittest` and AccessKit. `Harness::new_ui` drives immediate-mode frames headlessly, queries controls via accessibility metadata (`get_by_label`, `accesskit_node().toggled()`), simulates clicks and settles multi-frame UI transitions (`Harness::run`, `wait_for_loading`), and supports image snapshot testing via `wgpu` (`harness.snapshot(...)`) configured in `kittest.toml` (defaults: YIQ color distance `threshold = 0.6`, `max_failed_pixels = 0`, `check_painted_vertical_alignment = true`, per-OS overrides).

## Coverage limits

- Crate versions and repository metadata reflect 2026-12-30; pre-release crates (`gpui`, `rune`, `dioxus`, `iced`, `egui`, `tauri 3.0.0-alpha.7`) change frequently.
- No UI framework benchmarks or headless CI runs were executed locally; runtime and testing behaviors are recorded from upstream source code, documentation, and local `rustc 1.101.0` / `clippy 0.1.101` queries.
- Embedded HALs, RTOS crates (`embassy`, `rtic`), and Rust frameworks outside the six named above (`slint`, `floem`, `makepad`, `xilem`) are outside this snapshot.
