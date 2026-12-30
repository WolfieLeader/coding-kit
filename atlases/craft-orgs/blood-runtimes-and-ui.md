# Blood `0.0.26` runtimes, `pkg/` surface, scanner, and multi-runtime apps

Facts gathered on 2026-12-30 from [`anomalyco/blood`](https://github.com/anomalyco/blood/tree/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9) (release `v0.0.26` built from `5e39bf1d`, published 2026-12-28; `dev` HEAD `0b0b3c6f`, 2026-12-29; `22,936` stars, MIT), [`hashgraph-online/blood-scanner`](https://github.com/hashgraph-online/blood-scanner/tree/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1) (`v0.16.0`, 2026-12-29), and six flagship public Blood applications. Twelve more UI and runtime repositories were read the same day, after Blood `0.0.28` ([below](#ui-and-runtime-programs-read-on-2026-12-30)); what `0.0.27` and `0.0.28` changed is in [blood.md](blood.md#compiler-releases-0027-and-0028-2026-12-30). Earlier Blood `0.0.19` compiler and port snapshots are in [blood.md](blood.md) and [blood-ports.md](blood-ports.md).

An atlas holds facts only. It makes no recommendation and records no decision.

## Blood `0.0.26` release and compilation targets

Sources: `anomalyco/blood` release [`v0.0.26`](https://github.com/anomalyco/blood/releases/tag/v0.0.26), [`README.md`](https://github.com/anomalyco/blood/blob/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9/README.md), [`docs/targets.md`](https://github.com/anomalyco/blood/blob/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9/docs/targets.md), and [`bench/wasm/README.md`](https://github.com/anomalyco/blood/blob/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9/bench/wasm/README.md) (2026-12-30).

- **Status and security caveats:** Blood remains early pre-alpha with no backward compatibility before 1.0. Both `README.md` and the `v0.0.26` release notes state that the ownership checker has known gaps and that Blood's cryptography and TLS (`std.crypto`, BLAKE3 in `std.hash`, `pkg/crypto`, `pkg/bls`, `pkg/jwt`, `pkg/kzg`, `pkg/merkle`, `pkg/secp256k1`, `pkg/tls`) are unaudited and must not be used in production.
- **Release binaries (`v0.0.26`):** Four prebuilt archives with `SHA256SUMS.txt`, `UPGRADE.md`, `api-diff.txt`, and `api-sigs.tar.gz`:
  - `blood-0.0.26-macos-arm64.tar.gz` (macOS 15+ Apple Silicon, Xcode CLT)
  - `blood-0.0.26-linux-x86_64.tar.gz` (glibc 2.27+, Clang 16+, Haswell/Zen or `BLOOD_CPU=generic`)
  - `blood-0.0.26-linux-arm64.tar.gz` (glibc 2.27+, Clang 16+, Graviton2/Pi 5 or `BLOOD_CPU=generic`)
  - `blood-0.0.26-windows-x86_64.zip` (experimental in 0.x; verified via cold-bootstrap in `.github/workflows/windows.yml`)
- **Compiler target matrix (`TARGET_PROFILES` in `docs/targets.md`, 20 entries):**

| Runtime family | Targets (`--target`) | Emits (`--emit`) | Status in `0.0.26` |
| --- | --- | --- | --- |
| **Native desktop & server** | `macos-arm64`, `linux-x64`, `linux-arm64` | `exe`, `cdylib`, `staticlib`, `dylib`, `ir` | CI-tested and released (`linux-arm64` cross-built + QEMU-smoked) |
| **Native cross / experimental** | `macos-x64`, `windows-x64`, `windows-arm64`, `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl` | `exe`, `cdylib`, `dylib`, `ir` (`musl`: `exe`, `staticlib`, `ir`) | `windows-x64` experimental + CI; `macos-x64`, `windows-arm64` (ABI checks only), and `musl` cross-compile only |
| **Apple mobile & spatial** | `ios-arm64`, `ios-sim-arm64`, `maccatalyst-arm64`, `tvos-arm64`, `tvos-sim-arm64`, `visionos-arm64`, `visionos-sim-arm64`, `watchos-arm64` (`26.0+`), `watchos-sim-arm64` | `staticlib`, `ir` | Cross-compile on macOS with Xcode SDK |
| **Android** | `android-arm64` (default API 28; `android<N>` for `N >= 28`) | `exe`, `cdylib`, `dylib`, `ir` | Cross-compile with Android NDK (no `staticlib`) |
| **WebAssembly** | `wasm32-unknown` (`wasm32-unknown-unknown`, alias `wasm32`), `wasm32-wasi` (`wasm32-wasip1`, aliases `wasi`, `wasip1`) | `exe`, `cdylib`, `ir` | `wasm32-unknown` CI-tested (`ui-preview`); `wasm32-wasi` cross-compile with no syscalls linked; links require `wasm32` Clang + `wasm-ld` |

`--emit dylib` produces a hot-reload library paired with a native `--export-rt` host built by the same Blood version (`hot_state_abi` v13 in `v0.0.26`).

### WebAssembly compilation and published size measurements

- **Zero-import freestanding Wasm ABI (`bench/wasm/README.md`):** Blood compiles freestanding `wasm32-unknown-unknown` `cdylib` modules exporting `memory`, `blood_alloc(len, align)`, `blood_free(ptr, len)`, and `@export` kernels with `WebAssembly.Module.imports(mod).length === 0` and an explicit 1 MiB stack (`--stack-first -zstack-size=1048576`, raised after an earlier 64 KiB default trapped on a ~71 KiB resolver call chain).
- **Blood vs Rust Wasm size benchmark (`bench/wasm/README.md`, measured 2026-12-22 with Blood `0.0.18` and Rust `1.100.1` across 6 workloads with `+simd128`, zero host imports, and pinned SHA-256 outputs):**

| Build configuration | Blood raw (B) | Rust raw (B) | Blood gzip-9 (B) | Rust gzip-9 (B) |
| --- | ---: | ---: | ---: | ---: |
| Default speed (`opt-level=3`, Rust `lto=fat`, 1 CGU, `abort`, `strip`) | 228,558 | 255,238 | 70,195 | 95,585 |
| Size (`--opt z` / `opt-level="z"`) | 154,361 | 200,803 | 56,040 | 74,777 |
| Size + Binaryen 132 `wasm-opt -Oz` | 140,377 | 175,300 | 52,093 | 71,464 |

- **Public Wasm deployments verified on 2026-12-30:**
  - **Browser zero-import engine (`R44VC0RP/bloom`, `18a62818`, `7` stars, GPL-2.0):** DOOM shareware episode in one `2,359`-line Blood `0.0.19` file (`doom.blood`), compiling to `34,692` bytes raw (`16,736` bytes Brotli) of zero-import WebAssembly with a `7.6 KB` library-free `index.html`.
  - **Cloudflare Workers (`southpolesteve/first-blood`, `60251224`, `1` star, MIT):** Blood `0.0.19` compiled via `--emit cdylib --target wasm32-unknown-unknown --release` with zero host imports; `worker/index.js` passes request/response bytes through a single `blood_alloc` allocation and `test.mjs` enforces exact byte-size parity with committed `worker/blood.wasm`.
  - **Browser WebGPU/WebGL2 app (`R44VC0RP/bleed`, `82985768`, `193` stars, MIT):** Full browser design/photo/shader editor (`apps/editor`) compiled from Blood to WebAssembly at **3.4 MiB Brotli-compressed**, rendering on WebGPU with a WebGL2 fallback.

### GPU targets and graphics stacks

Blood's compiler emits CPU native code and WebAssembly rather than GPU ISA kernels directly; Blood applications drive GPUs through four verified layers:

- **First-party `pkg/gpu`, `pkg/shader`, and `pkg/abi`:** Pure-Blood (`caps: []`, zero FFI) GPU-host contract/simulator (`pkg/gpu`), WGSL fragment-shader front end with CPU interpreter and pure-Blood MSL 3.x emitter (`pkg/shader`), and `@derive(abi.C, abi.Metal, abi.Wgsl, abi.Hlsl)` struct layout/header generator (`pkg/abi`).
- **Cross-platform WebGPU/Vulkan/D3D12/Metal (`Joseluk/bgpu`, `e347f0c6`, `72` stars, MIT):** Pure-Blood port of `wgpu` and `naga` targeting Vulkan, Direct3D 12, Metal, OpenGL, and browser WebGPU; `pkg/bgpu-native` implements all `228` C functions in `webgpu.h` and `wgpu.h` from `wgpu-native v29.0.1.1`.
- **Native desktop UI rendering (`pkg/ui`):** Metal/AppKit on macOS, `wgpu-native` v29 (Vulkan) on Linux, and Direct3D 12 + DirectWrite + DirectComposition on Windows.
- **Native compute and shader pipelines:** `Heman10x-NGU/llama.blood` pairs Blood orchestration with custom Apple Metal and NVIDIA CUDA/PTX kernels over Objective-C/C FFI; `R44VC0RP/bleed` runs 14 built-in + custom WGSL shader fills on WebGPU/WebGL2 and desktop; `MarrowMC/marrow` drives Vulkan (`Renderpearl`) and native Metal 3 (`libmarrow_metal.dylib`) via its zero-allocation `MRHI` v1 command stream and pure-Blood GLSL 450 lowering + `shaderc` SPIR-V cache.

## Blood `0.0.26` first-party `pkg/` surface inventory

Source: `anomalyco/blood` `pkg/` (`0b0b3c6f`, 2026-12-30), [`pkg/README.md`](https://github.com/anomalyco/blood/blob/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9/pkg/README.md), and individual `pkg/<name>/package.blood` manifests.

`anomalyco/blood/pkg/` contains **92** top-level package directories grouped across 10 sections in `pkg/README.md`: Data formats (`arrow`, `cbor`, `config`, `csv`, `gguf`, `html`, `md`, `mermaid`, `msgpack`, `parquet`, `pdf`, `proto`, `semver`, `toml`, `xml`, `yaml`), Compression and archives (`brotli`, `lz4`, `snappy`, `tar`, `xz`, `zip`), Databases (`bsqlite`, `kv`, `pg`, `redis`, `sql`), Networking (`grpc`, `http`, `jsonrpc`, `jwt`, `mcp`, `quic`, `tls`), Text and search (`ansi`, `diff`, `fuzzy`, `grammar`, `regex`, `syntax`, `text`, `tree_sitter`), Collections and numbers (`bitmap`, `blas`, `cache`, `decimal`, `graph`, `kmeans`, `math`, `pool`, `ratelimit`, `rational`, `schedule`, `sketch`, `trie`, `uint`), Cryptography (`bls`, `crypto`, `kzg`, `merkle`, `secp256k1`), Interfaces (`ui`, `tui`, `terminal`, `vt`, `pty`), Graphics/audio/time (`audio`, `color`, `ffv1`, `flac`, `gpu`, `image`, `materials`, `motion`, `noise`, `shader`, `svg`, `time`, `timeline`), and Systems/testing (`abi`, `binfmt`, `core` [`blood_core`], `git`, `jni`, `log`, `lua`, `metrics`, `objc`, `otel`, `verify`, `walk`, `watch`).

### Selected runtime, UI, interop, networking, and verification packages

All `caps` and `ffi` values below were read directly from `pkg/<name>/package.blood` at `0b0b3c6f` (2026-12-30):

| Package | Runtime `caps` | FFI / native linkage | Targets & capabilities |
| --- | --- | --- | --- |
| `ui` (`ui.app`, `ui.desktop`, `ui.terminal`, `ui.android`, `ui.web`, `ui.tokens`, `ui.doc`, `ui.authority`, `ui.handoff`, `ui.render_plan`) | `[]` (tests: `.Env`, `.Fs`, `.Process`, `.Stdio`) | Native host (`allow_ffi: true`, `allow_callbacks: ["blood_ui_live_relayout_cb"]`) | Retained GPU UI toolkit. macOS: Metal/AppKit (Xcode CLT 16.3+); Linux: Wayland/XCB + `wgpu-native` v29 + FreeType/HarfBuzz/Fontconfig (`optional=` libs so headless builds run without GUI headers); Windows (experimental): zero-external-DLL Win32 + D3D12 + DirectWrite + DComp + UIA; plus `ui.android` and `ui.web` hosts. |
| `tui` | `[.Env]` | Via `terminal` (`allow_ffi: true`) | Whole-cell integer retained-frame TUI (`tui`, `tui.kit`, `tui.engine`) over `terminal`, `ui.tokens`, `ui.doc`, `fuzzy`; zero C sources and zero dependency on desktop/GPU `pkg/ui`. |
| `terminal` | `[.Env]` | `ffi.symbols` (POSIX/Windows console host) | Terminal screen model, input decoding, diff encoder, and inline/full-screen host; includes OpenTUI conformance tests. |
| `vt` | `[]` | None | Pure-Blood VT500/xterm terminal emulator (8-byte packed `Cell` in 256 KiB pages, Kitty graphics/Unicode, Sixel, BiDi, HTML/snapshot formatting). |
| `gpu` | `[]` | None | Pure-Blood GPU-host contract, handles, leases, ring/cache primitives, and deterministic simulator; identical on native and Wasm. |
| `shader` | `[]` | None | WGSL fragment-shader front end with annotated `Params` control schema, CPU reference interpreter, and pure-Blood MSL 3.x emitter (`Shader.msl`). |
| `motion` | `[]` | None | Closed-form springs, designer spring tokens, easing curves, odometer, and sequence combinators for UI, TUI, games, and Wasm. |
| `mcp` (`mcp.client`, `mcp.http`, `mcp.stdio`, `mcp.oauth`, `mcp.events`, `mcp.process`, `mcp.skills`, `mcp.tasks`, `mcp.testing`) | `[]` (core `mcp`) | None (core `mcp`) | Sans-I/O Model Context Protocol server/client core layered on `pkg/jsonrpc`, with separate transport and extension subpackages (`early`). |
| `objc` | `[]` | `ffi.symbols` (Darwin runtime) | Objective-C interop handles, `MainThread`, `ClassBuilder`, weak/retained refs, and `blood_objc_try` exception guards on Apple platforms. |
| `jni` | `[]` | `ffi.symbols: ["@indirect"]` | Minimal opt-in pure-Blood JNI 1.6 `JNIEnv*` vtable bindings using `@indirect` ops with zero C source files (`early`). |
| `abi` | `[]` | None | `@derive(abi.C, abi.Metal, abi.Wgsl, abi.Hlsl)` generating C11, Metal, WGSL, and HLSL struct layout and prototype headers. |
| `grpc` | `[.Clock, .Fs, .Net, .Process, .Random, .Scheduler]` | None (pure Blood over `http` + `proto` + `tls`) | gRPC clients/servers over HTTP/2 (`http.H2Socket`) with deadlines, bounded envelopes, compression, streaming, gRPC-Web, and reactor/io_uring servers. |
| `quic` | `[.Net, .Clock, .Fs]` | `quic_shim.c` (`allow_ffi: true`) | QUIC v1 transport (RFC 9000/9001/9002/9221) backed by `libngtcp2`, `libngtcp2_crypto_ossl`, and OpenSSL (`early`). |
| `otel` (`otel.grpc`, `otel.http`) | `[.Clock, .Env, .Random]` | None | OpenTelemetry tracing SDK and OTLP codecs (W3C Trace Context/Baggage, deterministic/parent sampling, OTLP/gRPC and OTLP/HTTP export replacing `log.otlp` in `v0.0.26`, `early`). |
| `verify` | `[]` | None | Property-based testing with shrinking, finite-state model checking, linearizability, liveness, conformance, and simulation testing. |
| `tls` (`tls.io`, `tls.openssl`) | `[.Fs]` (`TrustStore.system()`) | None in `tls` (`tls.openssl` links Linux OpenSSL 3) | Sans-I/O TLS 1.3 (RFC 8446) and X.509 validation (RFC 5280). **Unaudited pre-alpha; not for production.** |
| `crypto` (`crypto.openssl`) | `[]` | None in `crypto` (`crypto.openssl` links Linux OpenSSL 3) | Swappable `crypto.Crypto` service (no default layer) plus opt-in `crypto.Unaudited` pure-Blood layer (`aes_gcm`, `argon2`, `ed25519`, `hmac`, `pbkdf2`). **Unaudited pre-alpha; not for production.** |
| `bsqlite` (`bsqlite.cabi`) | `[.Clock, .Fs, .Stdio]` | None in core (`bsqlite.cabi` exports C/Wasm ABI) | Pure-Blood SQLite 3 reader, transaction engine, FTS5, and WAL writer (`sql.sqlite` wraps it). |
| `pg` | `[.Clock, .Fs, .Net, .Random]` | None (depends on `crypto`, `tls`, `tls.io`) | Pure-Blood PostgreSQL wire client with pipelining, COPY, transactions, and SCRAM-SHA-256 (depends on unaudited `crypto`/`tls`). |

## `hashgraph-online/blood-scanner` rule inventory and comparison with `blood lint`

Sources: [`hashgraph-online/blood-scanner`](https://github.com/hashgraph-online/blood-scanner/tree/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1) (`152` stars, Apache-2.0, release `v0.16.0` published 2026-12-29, built with Blood `0.0.26`), [`README.md`](https://github.com/hashgraph-online/blood-scanner/blob/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1/README.md), [`docs/rules.md`](https://github.com/hashgraph-online/blood-scanner/blob/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1/docs/rules.md) (Ruleset `2.7.0`), [`docs/calibration.md`](https://github.com/hashgraph-online/blood-scanner/blob/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1/docs/calibration.md), and [`action.yml`](https://github.com/hashgraph-online/blood-scanner/blob/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1/action.yml).

### Architecture, trust score, SARIF output, and GitHub Action

- **Execution model:** Written in Blood (`v0.0.26`) as a read-only static analyzer that never compiles, executes, or downloads code from the scanned repository. The `blood_scanner` library package declares `caps: [.Fs]` only; network-calling checks (`verify`, `verify-release`, `submit`, `doctor`) live in a separate binary (`blood-scanner-online`).
- **Scoring and gates:** Ruleset `2.7.0` defines **40 rules** across **6 weighted categories** (`score = floor(100 * sum(weight * earned / possible) / sum(weight))`, deducting each failed rule's points once regardless of finding count, and omitting categories with no applicable rules). Grades map `A >= 90`, `B >= 80`, `C >= 70`, `D >= 60`, `F < 60`.
  - Gates: `clear` (no high/critical finding and nothing critical skipped), `review` (at least one high finding, native code alongside a committed binary, or new native code under `--diff-base`; caps score at `69`), `blocked` (critical finding or failed/unrun profile rule; score `0`), and `unknown` (incomplete scan; no score).
  - Built-in profiles: `default`, `public-registry`, `strict-security`, and `first-party`.
  - Output formats: `text`, `json`, `markdown`, and `sarif` (`--format sarif` / `--report FMT=FILE`).
- **GitHub Action (`action.yml`):** Downloads a prebuilt scanner binary verified against pinned digests in `scanner-release.json`, supports `min_score`, `fail_on_severity`, `strict`, `profile`, `baseline`, `compare_with_base`, `pr_comment`, `upload_sarif` (`security-events: write`), and optional HOL registry reporting via OIDC (`id-token: write`). When `agent_check: auto` sees editor/agent files or literal shell commands, the Action invokes **HOL Guard** (`3.64.0a49` alpha preview, checking up to 200 literal commands per project without changing the scanner's score, gate, or job outcome).
- **Published calibration (`docs/calibration.md`, 2026-12-29):** Evaluated offline against `305` public Blood project snapshots (`205` + `100`): `191` clear, `88` review, `26` incomplete (`22` newly hitting bounded worklist limits, which prevent a `clear` gate; `2` false alarms inspected on inherited env / unrelated pipe messages). The docs note that bounded dataflow tracing can miss indirect calls, computed paths, aliases, split expressions, macro expansions, and cross-package flows.

### Ruleset `2.7.0` inventory (40 rules: 9 high, 24 medium, 6 low, 1 info)

| Category (weight; points) | Count | Rules (`severity`) |
| --- | ---: | --- |
| **Security behaviour** (weight 30; 51 pts) | 13 | `HARDCODED_SECRET` (high), `PRIVILEGED_UNTRUSTED_CHECKOUT` (high), `WRITE_ALL_PERMISSIONS` (high), `WORKFLOW_SCRIPT_INJECTION` (high), `SHELL_WRAPPER` (high), `HIDDEN_TEXT` (high), `ACTION_INPUT_IN_SCRIPT` (medium), `GITHUB_ACTION_UNPINNED` (medium), `PROCESS_EXEC` (medium), `ENV_FILE_COMMITTED` (medium), `UNAUDITED_CRYPTO_DEP` (medium), `UNAUDITED_CRYPTO_USE` (medium), `ENCODED_BLOB` (low) |
| **Package conformance** (weight 20; 23 pts) | 8 | `MANIFEST_MISSING` (medium), `MANIFEST_INVALID` (medium), `TOOLCHAIN_UNPINNED` (medium), `TESTS_MISSING` (medium), `MERGE_CONFLICT_MARKER` (medium), `RESOURCE_INVALID` (medium), `VERSION_MISSING` (low), `DBG_LEFTOVER` (low) |
| **Source and dependency provenance** (weight 15; 29 pts) | 8 | `DEP_UNPINNED` (high), `STORE_COMMITTED` (high), `DEP_BRANCH_PIN` (medium), `LOCKFILE_MISSING` (medium), `BLOOD_STORE_NOT_IGNORED` (medium), `LOCKFILE_MISMATCH` (medium), `DEP_NAME_IMPERSONATES` (medium), `LOOKALIKE_NAME` (medium) |
| **Authority and native boundary** (weight 15; 24 pts) | 7 | `UNSAFE_CODE` (high), `FFI_SELF` (medium), `FFI_DEP` (medium), `LIBC_BYPASS` (medium), `DEP_OVER_GRANTED` (medium), `DEP_RISKY_CAPS` (medium), `NATIVE_BINARY_COMMITTED` (medium) |
| **Maintenance reliability** (weight 10; 1 pt) | 1 | `RELEASE_HISTORY` (info; checks `CHANGELOG.md` or `docs/releases`) |
| **Transparency** (weight 10; 10 pts) | 3 | `README_MISSING` (low), `LICENSE_MISSING` (low), `SECURITY_MD_MISSING` (low) |

### Factual comparison: `blood lint` (`v0.0.26`) vs `blood-scanner` (`v0.16.0`)

Source: `anomalyco/blood` [`compiler/lint/types.blood`](https://github.com/anomalyco/blood/blob/0b0b3c6fd5f7995765abc91cd1cda41ec6e802f9/compiler/lint/types.blood) vs `hashgraph-online/blood-scanner` `docs/rules.md` (2026-12-30).

| Dimension | `blood lint` (`anomalyco/blood` `v0.0.26`) | `hashgraph-online/blood-scanner` (`v0.16.0`, Ruleset `2.7.0`) |
| --- | --- | --- |
| **Rule count** | `70` wire ordinals in `RULE_META`: **64 active** (`24` Warning [exit 1], `40` Advice [exit 0], including 8 opt-in `cache_keys` rules) and **6 retired** (`IsAndFallthrough`, `SilentVecAppend`, `IndexedForMut`, `UiPairedOpenEnd`, `UiHoistedStyle`, `UiEmptyButtonBox`) | **40 rules** (`9` high, `24` medium, `6` low, `1` info) plus optional HOL Guard agent/shell text classification |
| **Analysis representation** | Typed compiler AST, CFG, ownership/copy facts, and whole-branch reachability (`UnwiredExport`, `CacheKeyDuplicateDomain`) | Static source lexer (splitting code, comments, strings), `package.blood` / `package.lock` parser, bounded local dataflow, `.github/workflows/*.yml`, `action.yml`, `.gitignore`, repo metadata |
| **What it checks** | Correctness (`27` active: `UnusedLocal`, `EmptyCatchSwallow`, `SilentCatch`, `AssertlessTest`, `ConditionalAssert`, `SleepInTest`, `BlockingSleepInTask`, `UnwiredExport`, `DivergingBinaryOperand`, `BareInterpAccess`, etc.), Style (`22` active: `BoolParamFlag`, `AmbientLibc`, `LexStutter*`, `UnusedFails`, etc.), Perf (`15` active: `RedundantSelfCopy`, `CloneInLoop`, `NeedlessClone`, `WhilePushGrow`, `MapDoubleProbe`, etc.) | Supply-chain, security, and repository hygiene: hardcoded secrets, `.env` files, hidden Unicode, GitHub Actions hazards (`pull_request_target`, `write-all`, script injection, unpinned actions), `sh -c` shell wrappers, `std.sys.Process`, unaudited crypto/TLS deps & calls, unpinned/branch deps, lockfile mismatch, `.blood/` store committed/unignored, lookalike/impersonated dep names, `std.Unsafe`, FFI, `std.os.Libc`, over-granted or exfiltration-capable (`Net` + `Fs`/`Env`/`Process`) dep caps, committed native binaries, README/LICENSE/SECURITY/CHANGELOG |
| **Overlap** | `AmbientLibc` (Style/Warning) checks direct libc calls; `blood check` rejects undeclared capabilities and `dbg()` in library deps | `LIBC_BYPASS`, `DBG_LEFTOVER`, and capability manifest checks inspect the same boundaries from static files without invoking the compiler |
| **Extensibility & output** | Closed set; `blood-lint.json` disables rules by name; machine-applicable `--fix` rewrites for eligible rules | External CLI + GitHub Action + Blood library; `text`, `json`, `markdown`, `sarif`; weighted 0–100 trust score and `clear`/`review`/`blocked`/`unknown` gate; `lint --fix` currently adds `.blood/` to `.gitignore` |

## Flagship multi-runtime Blood applications

All repositories, stars, commit SHAs, toolchain pins, and measurements below were verified on 2026-12-30.

| Repository (license) | Stars | Default branch HEAD (UTC) | Blood pin | Runtime targets | Key verification / test harness |
| --- | ---: | --- | --- | --- | --- |
| [`context-dot-dev/blood-browser`](https://github.com/context-dot-dev/blood-browser) (MIT) | 4,913 | `ffd5efa8` (2026-12-29) | Blood 0.x | Native Linux x64/arm64, macOS arm64, experimental Windows x64, Docker | `test262`, WPT (testharness/reftests/crash), Playwright, Puppeteer, Selenium, WPT WebDriver Classic & BiDi, chromedp |
| [`Heman10x-NGU/llama.blood`](https://github.com/Heman10x-NGU/llama.blood) (MIT) | 274 | `c2ef2936` (2026-12-29) | `0.0.25` | macOS Metal, Linux/Windows NVIDIA CUDA/PTX | NumPy kernel checks, `llama-server b13707` / `llama-tokenize` parity, `compute-sanitizer`, `tests/check_seal.sh`, vLLM GSM8K/HumanEval/KL parity |
| [`R44VC0RP/bleed`](https://github.com/R44VC0RP/bleed) (MIT) | 193 | `82985768` (2026-12-29) | `0.0.25` | Browser Wasm (WebGPU/WebGL2) + native macOS/Windows/Linux desktop + server/CLI/MCP | `tools/ui-audit/run.ts` (`scripts/capture.sh` over Chrome CDP & WebKit), 157 agent design rules + 14 general lint rules |
| [`s-kris/transfuse`](https://github.com/s-kris/transfuse) (MIT) | 228 | `cf49b27a` (2026-12-29) | `0.0.25` | Native macOS arm64, Windows x64, Linux x64 (`pkg/ui` + system `curl`) + stdio MCP | `TRANSFUSE_LIVE=1 blood test` against `tests/server.py`, `tests/mcp.py`, OS UI driver scripts (`drive-{mac,linux,windows}`) in CI |
| [`anomalyco/hex`](https://github.com/anomalyco/hex) (MIT) | 12,446 | `0bfadc4d` (`dev`, 2026-12-29) | Blood Hex `4.0.0-beta.27` | Native macOS arm64, Windows x64, Linux x64/arm64 desktop | `site/public/blood/numbers.js` + `site/blood.test.ts` (51 `data-n` parity checks) + warm ABBA benchmarks |
| [`MarrowMC/marrow`](https://github.com/MarrowMC/marrow) (MIT; formerly `Hona/marrow`) | 77 | `f9fd9ece` (2026-12-29) | Blood 0.x (`v0.3.25`) | Native shared lib (`marrow.dll`/`.dylib`/`.so`) + JDK 25 FFM host + Vulkan/Metal 3 | `marrow.SimHost` (no JVM), 18 Java `ClassFile.verify` suites, `marrow drive`/`mcp`/`parity`/`snapshot`/`diff-png`, recorded JSON bench receipts |

### `context-dot-dev/blood-browser`

Sources: `context-dot-dev/blood-browser` at [`ffd5efa8`](https://github.com/context-dot-dev/blood-browser/tree/ffd5efa8f0cfba6b58e37a28cc61d596fa66c7dd) (`README.md`, `docs/ARCHITECTURE.md`, `docs/CONFORMANCE.md`).

- **Packaging and footprint:** Single `26 MB` native executable written from scratch in Blood (no Chromium), distributed via shell installer (`Linux x64 AVX2`, `Linux arm64 Armv8.2+`, `macOS arm64`), `npx @context-dot-dev/blood-browser`, Docker (`ghcr.io/context-dot-dev/blood-browser`), and an experimental sequential Windows x64 CLI. The README explicitly states the browser has not had a security audit.
- **Capability-isolated architecture (`docs/ARCHITECTURE.md`):**
  - Page engine code (HTML, CSS, layout, paint, JavaScript, web APIs) depends only on `pkg/net` (`caps: []`) and declares zero host services, so the Blood compiler rejects direct socket or file access from page code.
  - All host I/O runs on a dedicated I/O thread provided by `pkg/netio` communicating over typed `net.Cmd` / `net.Event` channels (~20 µs synchronous round-trip).
  - DOM nodes, layout boxes, styles, AST nodes, and JS objects live in flat `u32`-indexed arenas rather than pointer graphs.
  - Process isolation runs one page process per browsing context group (max `20` windows per process; `noopener`/`noreferrer`/separate targets get isolated processes), so a trap or OOM terminates only that worker process.
- **Automation protocols:** Exposes CLI commands (`html`, `markdown`, `links`, `extract`, `eval`, `screenshot`, `pdf`), HTTP API (`serve`), Chrome DevTools Protocol (`serve --cdp` for Playwright and Puppeteer), WebDriver Classic and BiDi (`serve --webdriver` for Selenium and Puppeteer BiDi), and a built-in stdio MCP server (`blood-browser mcp`).
- **Published conformance and benchmarks (`docs/CONFORMANCE.md`, pinned at `29e1a69b` on 2026-12-26 against Google Chrome for Testing `151.0.7922.108`):**
  - `test262` (`3bdf15a6`, 54,111 files, strict + non-strict): `103,338 / 103,970` (**99.39%**).
  - WPT (`38815ba2`): testharness `15,399 / 21,686` (**71.01%**), reftests `18,239 / 27,375` (**66.63%**), crash tests `1,682 / 1,682` (**100.00%**).
  - Control protocol suites (pass rate on Chrome-passing test IDs): Playwright page launch `2,620 / 2,626` (**99.77%**), Playwright page CDP `2,611 / 2,617` (**99.77%**), Playwright Python sync `3,824 / 3,863` (**98.99%**), Puppeteer CDP `1,590 / 1,626` (**97.79%**), Puppeteer BiDi `1,280 / 1,419` (**90.20%**), Selenium `727 / 746` (**97.45%**), Selenium BiDi `885 / 905` (**97.79%**), WPT WebDriver classic `3,582 / 3,650` (**98.14%**), WPT WebDriver BiDi `5,909 / 5,936` (**99.55%**), `chromedp` `112 / 120` (**93.33%**).
  - Resource comparison against `chrome-headless-shell` 151 (`README.md`): 933-page crawl in `29 MB` RAM and `3.8 s` (`1.3 s` CPU) vs `1,011 MB` and `14.5 s` (`21.2 s` CPU); 100 Puppeteer runs in `0.58 s` vs `4.4 s`; launch-to-screenshot on a small page in `20 ms` vs `144 ms`.

### `Heman10x-NGU/llama.blood`

Sources: `Heman10x-NGU/llama.blood` at [`c2ef2936`](https://github.com/Heman10x-NGU/llama.blood/tree/c2ef2936abc53249d532e12abf95fe712cab35d7) (`README.md`).

- **Architecture and GPU targets:** LLM inference engine written in Blood `0.0.25` with custom Apple Metal kernels (`src/kernels/`) and NVIDIA CUDA C++ / inline PTX kernels (`src/kernels/cuda/`), zero Python/PyTorch. Produces a `1.3 MB` (`1,331,718 B`) macOS CLI binary (`blood_cpp`, with embedded Metal shaders) and a `2.0 MB` OpenAI + Anthropic compatible HTTP server (`llama-blood-server`). Supports GGUF models (Llama 3.1/3.2, Qwen3, Mistral Nemo 12B, up to 16 shared-prefix agents) on Metal and CUDA (A100/L4/H100/RTX 4090; experimental Windows x64 CUDA) plus Inkling 2 Mini (26.4B Looped MoE, 128 experts, NVFP4/MXFP8 safetensors, `80` custom CUDA/PTX kernel variants, up to 64 concurrent agents and DFlash-2 speculative decoding) on RTX PRO 6000 Blackwell (`sm_120a`) and H100 (`sm_90`).
- **Zero-network CLI enforcement (`tests/check_seal.sh`):** `src/package.blood` omits the `.Net` capability so Blood rejects network calls in the CLI's Blood source. Because native Metal/CUDA Objective-C/C bridges sit outside Blood's capability checker, `tests/check_seal.sh` also inspects the linked binary's symbol table: **0** network symbols in `blood_cpp` vs **6** in `llama-blood-server` on macOS and Linux (on Windows, Blood `0.0.25`'s file-handle runtime imports one Winsock symbol, `closesocket`, with no socket-opening/connect/send/recv imports).
- **Server safety and SSD KV cache:** `llama-blood-server` binds `127.0.0.1` only (non-configurable), rejects foreign `Host` headers, unapproved `Origin` headers, non-JSON POSTs, and bodies over `16 MiB`, and never logs prompts. Optional `--kv-cache-dir` (macOS/Linux only; refused on Windows) stores 256-token KV blocks keyed by full-model BLAKE3 hashes with directory mode `0700` and file mode `0600`.
- **Published verification suite:**
  - `269 / 269` kernels verified against NumPy within `1e-3` on both Metal and CUDA (`136 / 136` real-weight Metal cases; `144 / 144` CUDA attention shapes).
  - Greedy token parity against `llama-server b13707` across 20 × 64-token prompts; tokenizer parity on `537 / 537` texts against `llama-tokenize`.
  - `compute-sanitizer` (`memcheck`, `synccheck`, `initcheck`, `racecheck`): `0` errors across `71` GGUF kernel cases and `77 / 80` reachable Inkling kernels on H100.
  - Inkling 2 Mini parity against vLLM on RTX PRO 6000 / H100: `60 / 60` exact token-for-token `ze` speculation matches, `60 / 60` long-context retrieval (4K–128K), GSM8K `96 / 100` vs vLLM `96 / 100`, HumanEval `142 / 164` vs vLLM `146 / 164` (`p = 0.45`), and shared-prefix HTTP throughput up to `2,533 tok/s` (`3.92x` vs `llama.cpp` on 16-agent Llama 3.2 3B H100) and `3,640 tok/s` (64-agent Inkling 2 Mini `--spec dflash2` on RTX PRO 6000).

### `R44VC0RP/bleed` (`bleed.build`)

Sources: `R44VC0RP/bleed` at [`82985768`](https://github.com/R44VC0RP/bleed/tree/829857680cb7b44e46030ed895c3172f0ae217e0) (`README.md`, `scripts/capture.sh`, `tools/ui-audit/run.ts`, `pkg/lint/{lint,agent_rules}.blood`, `skills/bleed-design/SKILL.md`).

- **Multi-runtime architecture:** Free local-first design, photo editing, live shader, and code canvas written ~88% in Blood (`0.0.25`, ~285k lines across `apps/` and `pkg/`):
  - `apps/editor`: compiled to WebAssembly (`3.4 MiB` Brotli-compressed editor) targeting browser WebGPU with WebGL2 fallback, 14 built-in GPU shader fills + custom WGSL shaders, 52 non-destructive photo adjustments/filters, and on-GPU background removal (U²-Net / BiRefNet).
  - `apps/desktop`: native alpha desktop binaries (`bleed-desktop`) for macOS arm64, Windows x64, and Linux x64.
  - `apps/server`: native HTTP server, collaboration relay, CLI (`bleed new|render|exec|unpack|pack|share|mcp`), and MCP endpoint (`https://bleed.build/mcp` or headless local `bleed mcp`), exposing `83` document MCP tools, `7` project tools, and `319` RPC commands.
- **Agent-only design lint (`pkg/lint/`):** Separates a `14`-rule pure zero-capability design/accessibility linter with 1-click auto-fix (`pkg/lint/lint.blood`) from **157 agent-only anti-slop design rules** (`pkg/lint/{agent_rules,rules_slop,rules_math,bitmap_lint,apca,genre,overrides}.blood`). Agent rules never run on human edits (`is_agent == false` returns a clean 100 score), default to non-blocking `Warn` mode (with opt-in `Strict` blocking/rollback), and select profiles (`Default`, `StrictSystem`, `Editorial`, `Off`) by frame genre.
- **Automated UI audit (`tools/ui-audit/run.ts` + `scripts/capture.sh`):** Zero-npm-dependency Bun CLI driving headless Chrome (CDP, `cdp.ts`) and WebKit (`webkit.ts`) across subcommands `capture`, `compare` (`--fail-on-shift` pixel + layout anchor diffs), `shifts` (CLS), `lint` (DOM lint), `perf`, `e2e`, and `all`.

### `s-kris/transfuse`

Sources: `s-kris/transfuse` at [`cf49b27a`](https://github.com/s-kris/transfuse/tree/cf49b27a3b9ae6ccbb874fe266a2b22431a1244c) (`README.md`, `.github/workflows/platforms.yml`, `tests/`).

- **Desktop UI and TLS boundary:** Native API client importing Postman (v2.0/v2.1) and Bruno collections and storing requests as plain `.http` files in `~/Transfuse`, written in Blood `0.0.25`. Draws its window with Blood `pkg/ui` (Objective-C/Metal on macOS, Win32/D3D12 on Windows, `wgpu-native v29.0.1.1` on Linux) and intentionally delegates outbound HTTP/TLS calls to the operating system's `curl` binary over a pipe (avoiding argv leaks) because Blood's own TLS stack is unaudited.
- **Measured size and idle memory (`README.md`, measured 2026-12-29 against Postman `12.42.3`):**
  - macOS arm64 (Retina Mac): `1.7 MB` installed / `59 MB` idle footprint vs Postman `479 MB` / ~`400 MB`.
  - Windows x64 (GitHub runner, software rendering): `1.8 MB` installed / `82 MB` private working set vs Postman `583 MB` / `361 MB`.
  - Linux x64 (GitHub runner, software rendering): `9.3 MB` installed (`7.7 MB` is `libwgpu_native.so`) / `162 MB` PSS vs Postman `580 MB` / `556 MB`.
- **MCP surface and OS-driver CI tests:** Exposes a stdio MCP server (`transfuse mcp`) that allows AI tools to list, read, send, and save requests using the active environment while hiding secret-like headers/URL tokens and refusing to save requests referencing token/password variable names or attach local upload files. `.github/workflows/platforms.yml` builds with `--opt z --strip-blame`, runs `TRANSFUSE_LIVE=1 blood test` against local `tests/server.py`, verifies `tests/mcp.py`, and drives the real desktop window via `tests/drive-linux.sh` (`xvfb-run`, `openbox`, `xdotool`, `xclip`, `zenity`, `imagemagick`), `tests/drive-windows.ps1`, and `tests/drive-mac.sh`.

### `anomalyco/hex` (Blood Hex `4.0.0-beta.27`)

Sources: `anomalyco/hex` `dev` at [`0bfadc4d`](https://github.com/anomalyco/hex/tree/0bfadc4d84665c1387b955b8c0b884a7694f4d15) (`site/public/blood/numbers.js`, `site/public/blood/index.html`, `site/blood.test.ts`; `12,446` stars, MIT).

- **Published Rust-to-Blood desktop rewrite numbers (`site/public/blood/numbers.js`, Blood Hex `4.0.0-beta.27` vs baseline Rust Hex `3.9.1 / dev-2388` on macOS Apple Silicon, decimal MB):**

| Metric | Rust Hex `3.9.1` | Blood Hex `4.0.0-beta.27` | Published ratio / delta |
| --- | ---: | ---: | ---: |
| App bundle | 125.4 MB | 26.6 MB | 4.7× smaller |
| Main binary | 124.1 MB | 17.0 MB | 7.3× smaller |
| DMG installer | 49.8 MB | 10.7 MB | 4.7× smaller |
| Update ZIP | 48.9 MB | 13.8 MB | 3.5× smaller |
| Linked system libraries | 70 | 32 | 2.2× fewer |
| Idle RAM (model unloaded) | 46.4 MB | 21.9 MB | 2.1× less |
| Startup peak RAM | 187.2 MB | 22.1 MB | 8.5× less |
| Idle threads | 28–29 | 9–10 | −19 |
| Release build time | 351 s | 54 s | 6.5× faster |
| Transcription, 11.8 s audio (infer: 121 ms vs 54 ms) | 529.3 ms | 132.9 ms | 4.0× faster |
| Transcription, 58.8 s audio (infer: 438 ms vs 171 ms) | 831.3 ms | 246.0 ms | 3.4× faster |
| History search, query hit | 103.3 ms | 16.8 ms | 6.1× faster |
| History search, query miss | 104.2 ms | 10.9 ms | 9.6× faster |

- **Cross-platform beta download sizes (`numbers.js`):** macOS arm64 DMG `10.7 MB`, Windows x64 ZIP `26.1 MB`, Linux x64 `.deb` `11.2 MB` / `.tar.gz` `14.0 MB`, Linux arm64 `.deb` `10.8 MB` / `.tar.gz` `13.5 MB`.
- **Automated `numbers.js` drift check (`site/blood.test.ts` + `bindNumbers()`):** `numbers.js` is the single source of truth for published figures while `index.html` repeats them in static text for non-JS clients via `data-n="..."` attributes. `site/blood.test.ts` asserts exact `4.0.0-beta.27` version parity, verifies all `51` `data-n` elements in `index.html` match `lookup(key)` from `numbers.js` (`expect(drift).toEqual([])`), checks the exact 5-file shipped manifest (`< 350 KB`), and `bindNumbers()` additionally surfaces any mismatch at runtime on localhost.

### `MarrowMC/marrow` (formerly `Hona/marrow`)

Sources: `MarrowMC/marrow` at [`f9fd9ece`](https://github.com/MarrowMC/marrow/tree/f9fd9ecebbf1cda15d84dbb2fde575c7d401565a) (`77` stars, MIT, latest release `v0.3.25`, `README.md`).

- **Architecture and runtime boundaries:** Standalone native mod loader targeting unmodified vanilla Minecraft `26.4.1` without Forge, Fabric, NeoForge, JNI, ASM, or Mixin.
  - **JDK 25 FFM Java host (`host/src/`):** `55,043` non-test lines of Java (`--release 25`) hooking unobfuscated Minecraft `26.4.1` classes via `java.lang.classfile` (`57` typed hooks) and bridging into the native Blood shared library (`marrow.dll` / `.dylib` / `.so`) over a 17-function `marrow_*` C ABI through JDK 25 Foreign Function & Memory (`Arena.global()`).
  - **67-package Blood workspace DAG:** `workspace.blood` enforces an 8-tier acyclic DAG (`Tier 0..7`, `258` edges, `0` cycles, `0` upward deps) separating zero-dependency primitives (`prim`), wire/RHI/codecs, manifests/GLSL/ABI vtable, SDK v3 (`marrow`), pure-Blood immediate-mode 2D HUD (`ui`), CLI/agent (`50` native CLI commands), example mods, and the `runtime` shared library.
- **Sandboxing and immutable `.clot` modpacks:**
  - Mods declare `caps: []` by default and access the host only through `17` capability-split, side-scoped SDK v3 services (`1,018`–`1,034` schema-generated opcodes, append-only `.bmod` vtable ABI v4 `200 B`). Denied calls fail loud; a 1,024-slot fail-closed loader automatically quarantines any mod after `3` traps in `60` seconds.
  - Manifests, `MMET` v1 compatibility metadata, hook tables, compiled native code, and assets pack into one immutable `.clot` image verified by BLAKE3-256 (integrity hash, not asymmetric signature) and mapped with `mmap`. Recorded receipts in `tests/bench/receipts/`: `0.631 ms` offline 200-mod manifest fuse (`36.0 KiB`), `56.1 us` warm `mmap` + header check (`+ 22.1 us` BLAKE3 verify), `12.26 ns/op` asset lookup, and `35.56 us/tick` (`0 B` allocated) on a 10,000-node SoA factory tick vs `181.44 us/tick` (`180.0 KB/tick`) in OpenJDK 25 `HashMap<Long, BlockEntity>`.
- **Rendering and headless testing:** Drives Vulkan (`Renderpearl` on Windows/Linux) and native Metal 3 (`libmarrow_metal.dylib` on macOS) over a 3-frame `12 MiB` zero-pointer `MRHI` v1 shared-memory command stream (no OpenGL linking), hosting `Bloodstream` v2 native 11-pass HDR shaders and `BSZP` v1 `.zip` shaderpacks (pure-Blood GLSL 450 lowering + `shaderc` SPIR-V cache). Testing combines JVM-free `marrow.SimHost` unit tests, `18` Java `*Test.java` suites (`ClassFile.verify` against real `26.4.1` classes), loopback HTTP/MCP driving (`marrow drive`, `marrow mcp`), and image verification (`marrow parity`, `marrow snapshot`, `marrow diff-png --crop`).

## UI and runtime programs read on 2026-12-30

Each repository was read at the commit linked here, after Blood `0.0.28` came out. Lines are those of the tracked `.blood` files. Nothing was built or run, and the speeds and sizes are the projects' own.

| Repository | Stars | License | Blood pin | Lines | What it is |
| --- | ---: | --- | --- | ---: | --- |
| [`anomalyco/switchblade`](https://github.com/anomalyco/switchblade/tree/51f8e1eb3c06669d41970118bf068668d5bd47f7) | 685 | MIT | `0.0.27` | 334,120 | Desktop launcher |
| [`anomalyco/bloodshot`](https://github.com/anomalyco/bloodshot/tree/bfa3e7152076a8eb498041f9c62a0202d2dbe318) | 7,230 | MIT | `0.0.23` | 507,024 | Films written in code |
| [`anomalyco/blood-web`](https://github.com/anomalyco/blood-web/tree/7455e0ebf55a8fe4691380ed100dc1eef2054687) | 278 | MIT | `0.0.26` | 67,145 | Web framework |
| [`anomalyco/blood-watch`](https://github.com/anomalyco/blood-watch/tree/405932fd8ca80c6b254bff035e17442fb6856058) | 36 | MIT | `0.0.22` | 13,119 | Tracker of public Blood code |
| [`anomalyco/crypt`](https://github.com/anomalyco/crypt/tree/7e1e389d61b0a57fd1b8aa46f5718e2f4772e442) | 345 | MIT | `0.0.27` | 222,707 | Mail client |

### `anomalyco/switchblade`

- **What:** a launcher for macOS 15+, Windows 11 x64 and Linux x64. The repository was created on 2026-12-28, and `v0.1.18` came out on 2026-12-30.
- **Every platform call is a service:** 20 of them, 19 for the desktop and one for randomness, make up `pub layer AppServices`. `AppLive`, `AppDemo` and `AppTest` are three versions of it ([`docs/ARCHITECTURE.md`](https://github.com/anomalyco/switchblade/blob/51f8e1eb3c06669d41970118bf068668d5bd47f7/docs/ARCHITECTURE.md#L3-L10)).
- **Drawing:** `libs/ui` is a copy of Blood's `pkg/ui`, pinned by a script. macOS draws with Metal and Windows with Direct3D 12. `libs/gui2/linux` is the only Linux host, on Wayland or X11 with Vulkan ([`docs/ARCHITECTURE.md`](https://github.com/anomalyco/switchblade/blob/51f8e1eb3c06669d41970118bf068668d5bd47f7/docs/ARCHITECTURE.md#L62-L99)).
- **One struct layout for CPU and GPU:** structs marked `@repr(C, nopad) @derive(abi.C, abi.Metal)` generate the C and Metal headers. The headers are checked in, and a test fails when they drift ([`libs/ui/gpu_abi.blood`](https://github.com/anomalyco/switchblade/blob/51f8e1eb3c06669d41970118bf068668d5bd47f7/libs/ui/gpu_abi.blood#L1-L53)).
- **Plugins:** `libs/plugin-host` runs WebAssembly plugins in `libs/bwasm`, an interpreter in Blood with no JIT. Both have `caps: []`. A plugin gets 16 to 64 MiB of memory and a budget of steps ([`docs/PLUGINS.md`](https://github.com/anomalyco/switchblade/blob/51f8e1eb3c06669d41970118bf068668d5bd47f7/docs/PLUGINS.md#L230-L236)).
- **Allocation tests:** `@budget(max_heap_allocs: 0` stands 2,136 times in its `.blood` files. A function marked so stops with `heap_budget_exceeded` at its first allocation, when it runs ([Blood's guide](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/docs/guide/perf.md#L44)).
- **Test builds:** the tests are a batch marked `.Leaf`, so an edit to a test doesn't recompile the program ([`src/package.blood`](https://github.com/anomalyco/switchblade/blob/51f8e1eb3c06669d41970118bf068668d5bd47f7/src/package.blood#L33)).

### `anomalyco/bloodshot`

- **What:** a film is a Blood program, and each frame is a pure function of a time in nanoseconds ([`ARCHITECTURE.md`](https://github.com/anomalyco/bloodshot/blob/bfa3e7152076a8eb498041f9c62a0202d2dbe318/ARCHITECTURE.md#L3-L5)). It is version `0.1.0`, and its README says that it "will change a lot".
- **Output:** one program of about 5 MB per film. Frames can render in any order and on several machines, and give the same pixels and sound ([`README.md`](https://github.com/anomalyco/bloodshot/blob/bfa3e7152076a8eb498041f9c62a0202d2dbe318/README.md#L17-L22)).
- **3D:** path tracing with MetalRT on Apple silicon, and on the CPU or through WGSL on Linux without a screen. Shapes can be modelled as signed distance fields of up to 1,024³ cells ([`README.md`](https://github.com/anomalyco/bloodshot/blob/bfa3e7152076a8eb498041f9c62a0202d2dbe318/README.md#L24-L31)).
- **Checks before a render:** every frame is checked on the CPU for clipping, overlaps and jumps. `--pick` inspects a pixel, `catalog` searches the API, and `measure` and `qa` judge a finished render ([`README.md`](https://github.com/anomalyco/bloodshot/blob/bfa3e7152076a8eb498041f9c62a0202d2dbe318/README.md#L41-L44)).
- **Layers in the build:** five batches, `core < scene < verify < host < leaf`, and `./scripts/bloodshot dag` proves that each one compiles without the later ones ([`ARCHITECTURE.md`](https://github.com/anomalyco/bloodshot/blob/bfa3e7152076a8eb498041f9c62a0202d2dbe318/ARCHITECTURE.md#L29-L35)).

### `anomalyco/blood-web`

- **Status:** "experimental and very early — do not rely on it" ([`README.md`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/README.md#L3-L4)).
- **Three tiers, picked per page** ([`README.md`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/README.md#L19), sizes with Brotli):

| Tier | For | JavaScript | WebAssembly |
| --- | --- | ---: | ---: |
| 0 | Static pages | 0 B | 0 B |
| 1 | Tabs, copy, toggles, theme | 493 B | 0 B |
| 2 | Islands with state | 7,083 B | 31,593 B for the counter example |

- **Islands:** `wasm32-unknown-unknown` modules with no imports, and a test counts them ([`js/test-blood-lang.mjs`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/js/test-blood-lang.mjs#L9-L10)).
- **Hydration without markers:** the island takes over the server's DOM nodes by position and tag, with no comment markers in the HTML. The README adds that this is not resumability ([`README.md`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/README.md#L10)).
- **Reconciler:** the tree is one flat array of 56-byte nodes. The fields of [`Node`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/pkg/web/tree.blood#L62-L77) add up to 54 bytes, and alignment makes them 56.
- **Cloudflare Workers:** `web.worker` turns a request into bytes, and `js/blood-worker.js` carries out the answer ([`pkg/web/worker.blood`](https://github.com/anomalyco/blood-web/blob/7455e0ebf55a8fe4691380ed100dc1eef2054687/pkg/web/worker.blood#L1-L4)).

### `anomalyco/blood-watch`

- The collector, the site generator, the HTTP server and the browser client are Blood. What isn't is `web/boot.js` (125 lines) and the CSS ([`README.md`](https://github.com/anomalyco/blood-watch/blob/405932fd8ca80c6b254bff035e17442fb6856058/README.md#L5)).
- `og/ttf.blood` (995 lines) reads TrueType fonts and draws the 1200×630 preview picture, from before Blood had `pkg/text/font`.
- `blood-watch verify` fails when the browser module has an import or reaches 1 MiB ([`cli/verify.blood`](https://github.com/anomalyco/blood-watch/blob/405932fd8ca80c6b254bff035e17442fb6856058/cli/verify.blood#L161-L186)).
- Its counts are in [blood.md](blood.md#public-blood-code-counted-by-blood-watch).

### `anomalyco/crypt`

- `0.2.0` (2026-12-20) replaced the Rust program with one in Blood. The macOS app went from 158 MB to about 14 MB, and old mailboxes move over ([`changelog/0.2.0.md`](https://github.com/anomalyco/crypt/blob/7e1e389d61b0a57fd1b8aa46f5718e2f4772e442/changelog/0.2.0.md#L6-L10)).
- The desktop app draws with Metal on macOS, `wgpu-native` with Vulkan on Linux and Direct3D 12 on Windows ([`README.md`](https://github.com/anomalyco/crypt/blob/7e1e389d61b0a57fd1b8aa46f5718e2f4772e442/README.md#L5-L9)).
- `inbox --serve` serves a web client in TypeScript on `127.0.0.1`.
- Since `0.3.4` (2026-12-30), update checks and Gravatar lookups use the system's TLS ([`changelog/0.3.4.md`](https://github.com/anomalyco/crypt/blob/7e1e389d61b0a57fd1b8aa46f5718e2f4772e442/changelog/0.3.4.md#L16-L17)).

### Community repositories

| Repository | Stars | License | What it does | Runs on | Limits it states |
| --- | ---: | --- | --- | --- | --- |
| [`cyriltovena/leech`](https://github.com/cyriltovena/leech/tree/02898b0a7dcc8a77879b403d59fce06b1958830a) | 454 | MIT | Disk explorer | Metal, Vulkan, Direct3D 12 | No Apple notarization. Windows is a preview ([README](https://github.com/cyriltovena/leech/blob/02898b0a7dcc8a77879b403d59fce06b1958830a/README.md#L5)) |
| [`erkamyaman/blood-native`](https://github.com/erkamyaman/blood-native/tree/de33a32c107bd8bdddcf634cef0750146446350d) | 625 | MIT | Phone apps in Blood, drawn by React Native's Fabric through Expo, or by its own hosts (Plasma) | iOS 17+, Android 9+ | "Early alpha". Plasma is experimental ([README](https://github.com/erkamyaman/blood-native/blob/de33a32c107bd8bdddcf634cef0750146446350d/README.md#L333-L339)) |
| [`orhun/batatui`](https://github.com/orhun/batatui/tree/95bb3ad728ccc5aeb2da0637367935da30db513e) | 117 | MIT | Ratatui, ported from Rust | Terminals | "Experimental port" ([README](https://github.com/orhun/batatui/blob/95bb3ad728ccc5aeb2da0637367935da30db513e/README.md#L5-L8)) |
| [`devagrawal09/clots`](https://github.com/devagrawal09/clots/tree/98e1894a3e82058db425d0ba3e2c472e02363d97) | 27 | MIT | Compiles ReactiveScript components to native Blood UI, with no JavaScript engine | macOS windows. Linux without a screen | "Experimental". A subset of the language ([README](https://github.com/devagrawal09/clots/blob/98e1894a3e82058db425d0ba3e2c472e02363d97/README.md#L9-L27)) |
| [`spacemandev-git/bones-games-engine`](https://github.com/spacemandev-git/bones-games-engine/tree/567abfc4f51e30cc116c3d318b455bcd4357eadc) | 57 | MIT | Game engine without an editor, for coding agents | macOS, Linux, Windows, WebGPU, iOS, Android | No consoles. It lists the comparisons it loses ([README](https://github.com/spacemandev-git/bones-games-engine/blob/567abfc4f51e30cc116c3d318b455bcd4357eadc/README.md#L396-L426)) |
| [`Joseluk/bgpu`](https://github.com/Joseluk/bgpu/tree/58d4ca843ffb521ccf2396e5cc45ec1333fa09c3) | 73 | MIT | `wgpu` and `naga`, ported from Rust | Vulkan, Direct3D 12, Metal, OpenGL, WebGPU | Differences from `wgpu-native` are listed ([README](https://github.com/Joseluk/bgpu/blob/58d4ca843ffb521ccf2396e5cc45ec1333fa09c3/README.md#L64-L67)) |
| [`voidfab/bloodmagic`](https://github.com/voidfab/bloodmagic/tree/d4894eb9ad4049f44c8d55aa44e5b3ebbfc2eaeb) | 15 | MIT | 488 small libraries for UI, graphics, audio and maps. Shaders are written once in WGSL | Metal on macOS, WebAssembly in the browser. Embeds in a GPUI app | 402 of the 488 are experimental ([README](https://github.com/voidfab/bloodmagic/blob/d4894eb9ad4049f44c8d55aa44e5b3ebbfc2eaeb/README.md#L215)) |

## Coverage limits

- No Blood compiler binary, scanner binary, or application benchmark was executed locally; all counts, timings, conformance rates, and calibration tables are taken verbatim from the linked repositories and releases as of 2026-12-30.
- Blood `0.0.26` and several flagship applications (`bleed` desktop, `transfuse`, `hex` `4.0.0-beta.27`, `marrow` `v0.3.25`, `blood-browser` Windows CLI) are early pre-alpha/beta software whose APIs, rule counts, and package layouts change rapidly across releases.
