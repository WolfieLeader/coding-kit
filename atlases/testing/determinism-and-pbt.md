# Deterministic Simulation, Virtual Clocks, and Property-Based Testing

Verified facts as of 2026-12-30 on test isolation, virtual clocks, deterministic concurrency/network simulation, and property-based testing across TypeScript, Go 1.27, Python 3.15, Rust 1.101, Blood 0.0.26, Swift 6, Kotlin 2, and C#/.NET.

All versions, star counts, licenses, and push dates were queried on 2026-12-30 from package registries and GitHub API metadata; CLI flags and stdlib APIs were verified against installed toolchains and upstream source files.

## TypeScript

| Tool / Package | Registry version (date) | Stars | License | Primary role |
| --- | --- | ---: | --- | --- |
| [`vitest`](https://github.com/vitest-dev/vitest) | `5.1.2` (2026-11-25) | 17,693 | MIT | Test runner with fake timers, process/VM pools, and dependency-graph affected-test selection |
| [`fast-check`](https://github.com/dubzzz/fast-check) | `5.0.1` (2026-12-17) | 5,508 | MIT | Property-based testing, model-based commands, and async race scheduling |
| [`@anomaly/tear`](https://github.com/anomalyco/tear) | `0.4.0` (2026-12-16) | 2,364 | MIT | Multi-language deterministic simulation, model-based testing, and shared-core PBT |
| [`@playwright/test`](https://github.com/microsoft/playwright) | `1.66.1` (2026-12-17) | 103,822 | Apache-2.0 | Browser E2E runner with browser clock virtualization and HAR/route network determinism |

### Vitest 5

Sources: `vitest-dev/vitest` `v5.0.0` release notes, `docs/guide/mocking/timers.md`, `docs/config/pool.md`, and `docs/guide/cli.md` (2026-12-30).

- **Runtime requirements & v5 defaults:** Vitest 5 requires Node.js 22+ and Vite 6.4+ (`vite` is a peer dependency rather than bundled). `clearMocks` defaults to `true`, unawaited async assertions fail rather than warn, `expect.poll` fails when its function does not resolve in time, and generated attachments default to `.vitest/attachments/`.
- **Fake timers:** Powered by `@sinonjs/fake-timers`; Vitest 5 updated `@sinonjs/fake-timers` and added `Temporal` mocking support.
  - Core APIs: `vi.useFakeTimers()`, `vi.advanceTimersByTime(ms)`, `vi.advanceTimersToNextTimer()`, `vi.runAllTimers()`, per-test `fakeTimers` option (which can seed initial clock time from the test seed), and automatic advancing inside `vi.waitFor`, `vi.waitUntil`, and `expect.poll`.
  - Tick modes via `vi.setTimerTickMode` or `fakeTimers.tickMode`: `interval` (advances fake time on a real-time step) and `nextTimerAsync` (fires the next pending timer after each macrotask).
  - Pool interaction: faking `process.nextTick` is unsupported under `--pool=forks` because `node:child_process` uses `process.nextTick` internally and hangs workers; faking `nextTick` requires `--pool=threads` or `vmThreads`.
- **Isolated pools:** `pool` accepts `'forks' | 'threads' | 'vmThreads' | 'vmForks'` and defaults to `'forks'` (`node:child_process`) with `isolate: true` per file.
  - `forks` supports process-level APIs (`process.chdir()`, `process.env.TZ`) and native addons (`Prisma`, `bcrypt`, `canvas`) that can segfault in worker threads. Under `threads`, mutating `process.env.TZ` does not change timezone behavior inside `worker_threads`.
  - `vmForks` and `vmThreads` amortize DOM/custom environment creation across files inside VM contexts; `vmForks` reclaims memory by letting child processes exit, avoiding full worker-thread GC teardown pileups when `vmMemoryLimit` is hit.
  - `vitest doctor` benchmarks `forks`, `threads`, `vmThreads`, `vmForks`, and `isolate: false` (validating `isolate: false` across two shuffled file-order runs) and probes `maxWorkers`.
- **Affected-test selection:**
  - `vitest run --changed [ref]` queries Git for modified files and runs only test files whose static/dynamic import graph or setup files intersect the diff.
  - `vitest run --since-last-run` (experimental since `5.1.0`) enables `changed`, `experimental.recordDependencies`, and the `mtime` VCS provider (requiring `cache`), selecting tests whose loaded files changed since the prior run and automatically re-running prior failures without requiring Git.

### `fast-check`

Sources: `dubzzz/fast-check` `v5.0.0` / `v5.0.1` release notes and `packages/fast-check/README.md` (2026-12-30).

- **v5 breaking changes (2026-12-16):** Requires Node.js `>=22.12.0` and TypeScript `>=5.7`, dropped the CommonJS bundle (ESM-only) and default import, merged `asyncProperty` into unified `property` (making `fc.assert`, `fc.sample`, and `fc.statistics` asynchronous), removed the legacy `fc.check` runner, and returned `Iterator` instances from `shrink`.
- **Shrinking & replay:** Failure reports emit `{ seed, path }` (for example `seed: 1527422598337, path: 0:0`), allowing deterministic replay of the exact failing or shrunk case by passing `{ seed, path }` to `fc.assert`.
- **Stateful & concurrency primitives:** `fc.commands` with `fc.modelRun` / `fc.asyncModelRun` drives stateful model-based command sequences; `fc.scheduler` (`fc.schedulerFor`) intercepts and deterministically reorders promises/tasks to surface race conditions and shrinks failing interleavings.

### `@anomaly/tear`

Sources: `anomalyco/tear` `README.md`, `DETERMINISM.md`, `skills/tear/SKILL.md`, and `v0.4.0` release metadata (2026-12-30; earlier 2026-12-18 overview in [../craft-orgs/anomaly.md](../craft-orgs/anomaly.md#tear)).

- **Two-layer architecture:**
  - **Layer 1 (MBT / deterministic simulation):** Rust `tear-mbt-core` drives real applications (single processes, multi-process `*.system.ts` topologies, browser components, Cloudflare Workers/Durable Objects, MySQL, iOS/Android) over a JSON-lines host protocol (`tear test --host <cmd>` or loopback dial-in `tear test --listen 127.0.0.1:<port>`). TypeScript `*.tear.ts` model tests require Bun on `PATH`; property tests run directly in Bun, Vitest, Jest, or `node:test`.
  - **Layer 2 (shared-core PBT):** Rust `tear-pbt-core` compiles natively for Rust (`tear-pbt`), to Wasm for TypeScript (`@anomaly/tear/pbt`), and to a static C ABI library for Swift (`TearPBT`), verified bit-for-bit against `pbt/spec/verify.ts` across 6 conformance families (`1,955/1,955` cases).
- **Four-Ring Determinism Framework (`DETERMINISM.md`):**
  - **Ring 0 (OS sandbox & launch env):** Linux namespaces (`unshare`), macOS Seatbelt, Windows AppContainer/Job Object, `TZ=UTC`, `LC_ALL=C`, `OPENSSL_ia32cap=0:0`.
  - **Ring 1 (In-process native shim):** `LD_PRELOAD` / `DYLD_INSERT_LIBRARIES` / Detours reading a shared 4 KB `TEAR_SHM` page for unified virtual clock `TEAR_SHM->realtime_ns`, seed `S`, and virtual PIDs across JS, C SQLite (`sqlite3_tearsqlite_init`), Rust, and Swift.
  - **Ring 2 (Stock engine flags & browser CDP):** Node `--predictable --random-seed=S --hash-seed=S`, Bun `BUN_JSC_forceWeakRandomSeed=1`, Swift `SWIFT_DETERMINISTIC_HASHING=1`, Chromium CDP `VirtualTimePolicy` + SwiftShader.
  - **Ring 3 (In-host control):** Restricted to active schedule exploration (`--schedule`, `--concurrency N`), protocol fault injection, `.unref()` / turn quiescence, explicit refusals (Gate 4), or four empirically proven engine/C++ walls (Gate 3: zero-syscall engine internals like `heapUsed`, un-trappable hardware/C++ internals like Chromium BoringSSL `rdrand` and Blink `TimeClamper`, process-once cached PRNGs across warm trials, and kernel `fs.watch` coalescing).
- **Portable replay tokens & CLI:**
  - Failures shrink and emit self-contained replay tokens bound to the test identity: `tpbt1_...` for model tests (`tear test <file> --replay <token>`) and `tpbt2_...` for property tests (`PBT_REPLAY=tpbt2_...`, persisted in `.tear-failures/<test>.jsonl`).
  - CLI flags include `--runs N`, `--seed N`, `--concurrency N`, `--twice` (verifies identical replay to catch ambient clock/RNG leaks), `--plant-bug` / `--fixed`, `--record <dir>` + `tear view <dir>`, `tear view --explore`, `tear export`, and `--json`.
  - Uniform exit codes: `0` pass, `1` fail/counterexample, `2` bounded/inconclusive, `3` usage or infrastructure error.

### Playwright

Sources: `microsoft/playwright` `v1.66.1` release metadata and Playwright Clock / Network documentation (2026-12-30).

- **Browser clock control (`page.clock`):** Overrides `Date`, `setTimeout`, `setInterval`, `requestAnimationFrame`, and `performance.now` inside the browser page.
  - `await page.clock.install({ time })` must be called before `page.goto()` or application timer registration.
  - `page.clock.setFixedTime(time)` freezes `Date.now()` while letting timers run normally; `page.clock.pauseAt(time)` pauses the clock at a given instant; `page.clock.fastForward(duration)` jumps ahead firing due timers once; `page.clock.runFor(duration)` steps through every scheduled interval callback sequentially.
- **Network determinism:** `page.route()` / `context.route()` intercepts requests programmatically, and `page.routeFromHAR(path, { url, update: false })` replays recorded HTTP Archive (HAR) fixtures without live backend traffic (`update: true` records or refreshes the HAR). Blocking service workers via context option `serviceWorkers: 'block'` prevents service workers from bypassing Playwright's routing layer.

## Go 1.27

| Tool / Facility | Version (date) | Stars | License | Primary role |
| --- | --- | ---: | --- | --- |
| `testing/synctest` (Go stdlib) | Go `1.27.5` (stabilized Go 1.25) | — | BSD-3-Clause | Isolated concurrency bubbles with fake clock and goroutine quiescence |
| [`pgregory.net/rapid`](https://github.com/flyingmutant/rapid) | `v1.3.0` (2026-03-30) | 964 | MPL-2.0 | Property-based and state-machine testing with integrated shrinking |
| `go test` (`-race`, `-shuffle`, `-count`) | Go `1.27.5` | — | BSD-3-Clause | Built-in race detector, order randomization, and cache-bypass repeat runs |

### `testing/synctest`

Source: `go doc testing/synctest` on `go1.27.5` and Go 1.24–1.27 release notes (2026-12-30).

- **Lifecycle across Go releases:** Introduced behind `GOEXPERIMENT=synctest` in Go 1.24 (`synctest.Run`), stabilized in Go 1.25 with `synctest.Test(t *testing.T, f func(t *testing.T))` (deprecating `Run`), and cleaned up in Go 1.26 (removing `synctest.Run`). Stable in Go 1.27 with unchanged API (`synctest.Test` and `synctest.Wait`).
- **Virtual clock:** Every bubble gets an isolated fake clock for the `time` package starting at `2000-01-01 00:00:00 UTC`. Time never advances while any goroutine in the bubble is runnable; once every goroutine in the bubble is durably blocked (and `synctest.Wait` is not waiting and the root goroutine has not exited), the clock jumps directly to the next timer/sleep wakeup. If no wakeup exists, `synctest.Test` panics with a deadlock.
- **Durably blocked semantics & `synctest.Wait()`:** `synctest.Wait()` blocks until all other goroutines in the bubble are durably blocked.
  - **Durably blocking operations:** send/receive on a channel created inside the bubble, `select` where every case is a bubbled channel, `sync.Cond.Wait`, `sync.WaitGroup.Wait` (when `Add`/`Go` was called inside the bubble), and `time.Sleep`.
  - **Not durably blocking:** `sync.Mutex` / `sync.RWMutex` locks, network/file I/O, and system calls (because external events can unblock them).
- **Isolation boundaries:** Accessing a bubbled channel, `time.Timer`, `time.Ticker`, `sync.WaitGroup`, or `sync.Cond` from outside the bubble panics or terminates fatally. Package-level `var wg sync.WaitGroup` values cannot be associated with a bubble (unlike `var wg = new(sync.WaitGroup)`). `runtime.AddCleanup` and `runtime.SetFinalizer` callbacks execute outside bubbles.

### `rapid`

Sources: `flyingmutant/rapid` `README.md` and `engine.go` at `v1.3.0` (2026-12-30).

- **Zero external dependencies:** Uses only the Go standard library and Go generics (`rapid.Check`, `rapid.SliceOf(...).Draw(t, "name")`).
- **Shrinking & stateful testing:** Performs automatic internal shrinking without user-written shrinkers, supports state-machine tests (`rapid.StateMachine` / `rapid.Repeat`), persists minimized failing inputs in fail files for automatic replay, and exposes `rapid.MakeFuzz` to wrap any `rapid` property as a `testing.F` target for `go test -fuzz`.
- **CLI flags (`engine.go`):** `-rapid.checks` (number of checks), `-rapid.steps` (average `Repeat` actions), `-rapid.seed` (uint64 PRNG seed; `0` = random), `-rapid.failfile` / `-rapid.nofailfile`, `-rapid.shrinktime` (max minimization duration), `-rapid.log`, `-rapid.v`, `-rapid.debug`, and `-rapid.debugvis`.

### `go test` Determinism & Race Flags

Source: `go help testflag` on `go1.27.5` (2026-12-30).

- `-race`: Enables the ThreadSanitizer-based data race detector and switches `-covermode` default from `set` to `atomic`.
- `-shuffle=off|on|N`: Randomizes execution order of tests and benchmarks (`off` by default). `-shuffle=on` seeds from the system clock and prints the seed; `-shuffle=N` replays the exact integer seed `N`.
- `-count=N`: Runs each test, benchmark, and fuzz seed `N` times (default `1`; does not apply to fuzz targets matched by `-fuzz`). Passing `-count=1` disables `go test` package-level result caching.
- `-parallel=N` (defaults to `GOMAXPROCS`) caps concurrent `t.Parallel()` tests within a single test binary; `-timeout=d` defaults to `10m` (`0` disables).

## Python 3.15

| Tool / Package | PyPI version (date) | Stars | License | Python 3.15 classifier | Primary role |
| --- | --- | ---: | --- | --- | --- |
| [`pytest`](https://github.com/pytest-dev/pytest) | `9.2.0` (2026-10-27) | 15,106 | MIT | Yes (`>=3.10`) | Test runner with fixture scoping and native `pytest.toml` / `strict` mode |
| [`hypothesis`](https://github.com/HypothesisWorks/hypothesis) | `6.179.0` (2026-12-25) | 9,485 | MPL-2.0 | Yes (`>=3.11`) | Property-based and stateful `RuleBasedStateMachine` testing with example DB |
| [`time-machine`](https://github.com/adamchainz/time-machine) | `3.6.0` (2026-10-25) | 1,027 | MIT | Yes (`>=3.11`) | CPython C-API time hooking (`time` / `datetime`) without `LD_PRELOAD` |
| [`freezegun`](https://github.com/spulec/freezegun) | `1.5.5` (2025-08-09) | 4,541 | Apache-2.0 | No (lists up to `3.13`) | Pure-Python module-import patching for `datetime` and `time` |

### `pytest`

Sources: `pytest-dev/pytest` `9.2.0` on PyPI and [../python/picks.md](../python/picks.md#tests) (2026-12-30).

- **Configuration & strictness:** `pytest` 9.0+ supports native `pytest.toml` and `[tool.pytest]` in `pyproject.toml`, plus a `strict` configuration option tightening unknown markers, config keys, and xfail behavior. Ships pure-Python `py3-none-any` wheels supporting Python 3.10–3.15.
- **Process/order control:** Built-in execution is single-process and deterministic by collection order; parallel worker isolation and randomized test ordering rely on plugins (`pytest-xdist`, `pytest-randomly`).

### `Hypothesis`

Sources: `HypothesisWorks/hypothesis` `pyproject.toml`, `hypothesis/rust/Cargo.toml`, `hypothesis/src/hypothesis/database.py`, `hypothesis/src/_hypothesis_pytestplugin.py`, and PyPI `6.179.0` metadata (2026-12-30).

- **Native Rust extension (`maturin` / `pyo3`):** `hypothesis` builds with `maturin` and ships `cp311-abi3` native wheels (`hypothesis-native` using `pyo3 0.30.1`), including a feature targeting free-threaded Python 3.15 (`abi3t-py315`).
- **Stateful testing (`RuleBasedStateMachine`):** Defines stateful models with `@initialize`, `@rule`, `@precondition`, `@invariant`, and `Bundle` value pools; Hypothesis generates interleaved action sequences and shrinks failing traces using the same choice-sequence shrinker as stateless `@given` properties.
- **Example database (`database.py`):** Persists failing inputs automatically in `.hypothesis/examples` via `DirectoryBasedExampleDatabase` and replays saved failures before generating new inputs. Built-in backends include `InMemoryExampleDatabase`, `DirectoryBasedExampleDatabase`, `ReadOnlyDatabase`, `MultiplexedDatabase`, `GitHubArtifactDatabase` (for sharing CI corpora across PRs), and `BackgroundWriteDatabase`.
- **Pytest CLI flags (`_hypothesis_pytestplugin.py`):** `--hypothesis-seed=<N>`, `--hypothesis-profile=<name>`, `--hypothesis-verbosity=<quiet|normal|verbose|debug>`, `--hypothesis-show-statistics`, and `--hypothesis-explain`. Settings also expose `derandomize=True`, `max_examples`, and `deadline`.

### `time-machine` vs `freezegun`

Sources: `adamchainz/time-machine` `docs/comparison.rst`, `spulec/freezegun` `README.rst`, and PyPI metadata (2026-12-30).

- **`time-machine` (`3.6.0`):** C extension hooking CPython's C-level `time` and `datetime` functions directly without `LD_PRELOAD`. Ships prebuilt wheels for Linux (`x86_64`, `aarch64`, `musllinux`), macOS (`x86_64`, `arm64`), and Windows (`amd64`, `arm64`), lists Python 3.11–3.15, and includes a built-in pytest fixture (`time_machine.move_to(...)`, `shift(...)`, `tick=True|False`). Because it hooks CPython internals, it does not support PyPy and does not intercept third-party C libraries making direct OS time syscalls.
- **`freezegun` (`1.5.5`):** Pure-Python library (`py3-none-any`) that walks loaded `sys.modules` to find and patch references to `datetime` and `time` (`@freeze_time(...)`, `tick`, `move_to`). Startup cost scales with the number of imported modules; it misses hidden/class-level references and C extensions/Cython code calling standard library C functions directly. Last PyPI release was 2025-08-09 with classifiers up to Python 3.13.

## Rust 1.101

| Tool / Crate | crates.io version (date) | Stars | License | Primary role |
| --- | --- | ---: | --- | --- |
| [`cargo-nextest`](https://github.com/nextest-rs/nextest) | `0.9.154` (2026-12-14) | 3,487 | Apache-2.0 OR MIT | Process-per-test runner with profiles, timeouts, retries, and JUnit output |
| [`proptest`](https://github.com/proptest-rs/proptest) | `1.12.0` (2026-10-10) | 2,347 | MIT OR Apache-2.0 | Strategy-based PBT with persisted regression files (`proptest-state-machine` `0.9.0`) |
| [`tokio`](https://github.com/tokio-rs/tokio) (`time::pause`) | `1.55.1` (2026-12-27) | 34,296 | MIT | Paused virtual clock with auto-advance on `current_thread` runtime |
| [`loom`](https://github.com/tokio-rs/loom) | `0.7.3` (2026-11-08) | 2,927 | MIT | Permutation model checker for concurrent Rust under a C11-based memory model |
| [`madsim`](https://github.com/madsim-rs/madsim) | `0.2.34` (2025-10-11) | 1,205 | Apache-2.0 | Deterministic async runtime drop-in replacement for Tokio/Tonic |
| [`turmoil`](https://github.com/tokio-rs/turmoil) | `0.7.2` (2026-04-24) | 1,362 | MIT | Single-threaded distributed-system simulator (`turmoil-net`, `turmoil-fs`, `turmoil-io-uring`) |
| [`shuttle`](https://github.com/awslabs/shuttle) | `0.9.12` (2026-12-11) | 1,169 | Apache-2.0 | Randomized concurrency testing (PCT / random / DFS schedulers) |

### `cargo-nextest`

Sources: `nextest-rs/nextest` `site/src/docs/configuration/index.md` and [../rust/picks.md](../rust/picks.md#testing-coverage-and-dependency-hygiene) (2026-12-30).

- Executes every test in its own OS process, isolating global state, environment variables, and signals across tests.
- Supports repository-scoped profiles in `.config/nextest.toml` (`-P` / `--profile`), per-test slow/terminate timeouts, flaky-test retries, test groups, sharded partitions, binary test archives, and JUnit XML reporting.
- Does not execute Rust doctests; workspaces run `cargo test --doc` separately.

### `proptest`

Sources: `proptest-rs/proptest` `proptest/README.md` and `proptest/src/test_runner/config.rs` (2026-12-30).

- **Maintenance & MSRV:** Stated in `README.md` as "fairly close to being feature-complete... At this point, it mainly sees passive maintenance"; MSRV is Rust 1.88 (`<= current stable - 7`).
- **Shrinking, persistence & state machines:** Strategy-coupled value-tree shrinking preserves invariants across `prop_flat_map`; failing seeds persist automatically in `proptest-regressions/` files checked into Git. Companion crate `proptest-state-machine` (`0.9.0`) adds reference-model stateful testing.
- **Environment variables (`config.rs`):** `PROPTEST_CASES`, `PROPTEST_RNG_SEED`, `PROPTEST_RNG_ALGORITHM`, `PROPTEST_MAX_SHRINK_ITERS`, `PROPTEST_MAX_SHRINK_TIME`, `PROPTEST_MAX_LOCAL_REJECTS`, `PROPTEST_MAX_GLOBAL_REJECTS`, `PROPTEST_MAX_FLAT_MAP_REGENS`, `PROPTEST_FORK`, `PROPTEST_TIMEOUT`, `PROPTEST_DISABLE_FAILURE_PERSISTENCE`, and `PROPTEST_VERBOSE`.

### `tokio::time::pause()`

Source: `tokio-rs/tokio` `tokio/src/time/clock.rs` at `tokio-1.55.1` (2026-12-30).

- Requires Tokio's `test-util` feature and a `current_thread` runtime (`#[tokio::test(start_paused = true)]` or calling `tokio::time::pause()`; panics on multi-threaded runtimes or if already paused).
- Freezes `tokio::time::Instant::now()` only (`std::time::Instant` and `std::time::SystemTime` remain real wall time).
- **Auto-advance & inhibition:** When the runtime has no runnable tasks, the clock auto-advances to the next pending Tokio timer (`Sleep`, `Interval`, `timeout`). Explicit progression uses `tokio::time::advance(duration)` and `tokio::time::resume()`. Active `tokio::task::spawn_blocking` tasks inhibit auto-advance while they execute.

### Concurrency Checkers and Deterministic Simulators (`loom`, `shuttle`, `turmoil`, `madsim`)

Sources: `tokio-rs/loom`, `awslabs/shuttle`, `tokio-rs/turmoil`, and `madsim-rs/madsim` `README.md` files (2026-12-30).

- **`loom` (`0.7.3`):** Exhaustively permutes thread interleavings under a C11 memory model with CDSChecker state-space reduction (`RUSTFLAGS="--cfg loom" cargo test --release`). Documented limits in `README.md`: `SeqCst` atomic loads/stores are modeled as `AcqRel` (producing false alarms; `fence(SeqCst)` is supported) and load-buffering executions are not explored (not sound for every C11 litmus case). Combinatorial growth constrains `loom` to small concurrent primitives (few threads/operations).
- **`shuttle` (`0.9.12`):** Randomized concurrency scheduler implementing PCT (*Probabilistic Concurrency Testing*, Burckhardt et al. ASPLOS 2010), random, and DFS schedulers (`shuttle::check_random`, `check_pct`). Reproduces failures deterministically via persisted schedules/seeds and ships wrapper modules for `std::sync`, `tokio`, and `rand`. Trades exhaustive soundness for scalability to larger concurrent systems than `loom`.
- **`turmoil` (`0.7.2`):** Runs multiple simulated distributed hosts inside a single thread with seeded RNG or manual fault controls (latency, packet drops, network partitions, host crashes, torn writes). Comprises four crates: `turmoil` (framework), `turmoil-net` (drop-in replacement for `tokio::net`), `turmoil-fs` (drop-in replacement for `std::fs` / `tokio::fs`), and `turmoil-io-uring` (deterministic `io_uring` wired to `turmoil-fs`).
- **`madsim` (`0.2.34`):** Deterministic simulator activated via `RUSTFLAGS="--cfg madsim" cargo test` using forked/patched drop-in crates (`tokio`, `tonic`, `getrandom`, `quanta`, `tokio-postgres`, `tokio-stream`, `tokio-retry`). Used for deterministic simulation of RisingWave and MadRaft. Last crates.io publish was 2025-10-11 (repo pushed 2026-02-16).

## Blood 0.0.26

| Tool / Package | Version (date) | Stars | License | Primary role |
| --- | --- | ---: | --- | --- |
| [`blood test` + `std.sys` handlers](https://github.com/anomalyco/blood) | `0.0.26` (2026-12-28) | 23,005 | MIT | Built-in test runner, VM tape replay/fuzzing, and capability-injected `MemFs` / `Clock.{Test,Fixed}` layers |
| [`pkg/verify`](https://github.com/anomalyco/blood/blob/dev/pkg/verify/README.md) | `0.0.26` (2026-12-28) | 23,005 | MIT | Pure Blood state-space explorer, liveness/linearizability checker, PBT, simulation, and mutation break-gate library |

Sources: Installed `blood 0.0.26 (#26b18274)` (`blood test --help`, `blood guide testing`, `blood guide effects`), `anomalyco/blood` `v0.0.26` release (2026-12-28), and `anomalyco/blood/pkg/verify/README.md` (2026-12-30).

### Capability-Injected Test Handlers and `blood test`

- **Compile-time capability isolation:** Functions declare effects with `needs { ... }` and errors with `fails { ... }`; calling a host capability without declaring it is a compile-time error (`service_wiring` / `missing_provider`). Tests supply deterministic in-memory handlers lexically via `provide { ... } { ... }` with static dispatch and no ambient filesystem or clock access.
- **Built-in test layers (`blood guide testing`):**
  - **Filesystem:** `provide { std.sys.MemFs }` (in-memory `std.sys.Fs`), `std.r#test.MemFs.new()`, `std.sys.Fs.Empty`, and linear `std.r#test.TempDir`.
  - **Clock & time:** `std.sys.Clock.Test` (fresh mutable clock per `provide`, steered via `Clock.TestControl`), `std.sys.Clock.Fixed` (stateless fixed clock at `0`), and `std.tasks.SimClock` / `std.sim.SimClock`.
  - **Environment, I/O & RNG:** `Env.Test` (`Env.TestControl`), `Stdio.Capture` (`Stdio.CaptureControl`), `Stdio.{Null,BrokenPipe,Full}`, and `Random.Fixed`.
- **Parameterized tape tests & `blood test` flags (`blood test --help`):**
  - `test "name" (seed: u64)` runs seeds `0..7` by default; `test "name" (seed: u64, mut t: std.Tape)` draws from a shrinkable byte/choice tape on the VM by default (emitting `bt1_` replay tokens on failed `assert`).
  - Selection & caching: `TARGET...` on a non-test file runs sibling `*_tests.blood` plus 1-hop callers (`--all-reaching` widens; caps >500 unless explicit); `-k TEXT`, `--exact`, `--tag TAG`, `--skip-tag TAG`, `--last`, `--failed`, `--list`. Zero matching tests exit `2`. Verdict caching is keyed by compiler image, target, `BLOOD_*` settings, and transitive cone digest (`BLOOD_NO_VERDICT_CACHE=1` bypasses).
  - Execution & replay flags: `--seed N`, `--seeds N|START:COUNT`, `--fuzz N|Ns`, `--replay TOKEN` (`bt1_...`), `--trials N`, `--shrink-probes N`, `--engine vm|native`, `--trace TEST|TOKEN` (last 256 VM events), `--dev` / `--release`, `--guard[=underflow]`, `--asan | --tsan | --ubsan`, `--timeout SEC|TEST=SEC`, `--slowest N`, `--offline`.

### `pkg/verify`

Source: `anomalyco/blood/pkg/verify/README.md` (2026-12-30).

- Pure Blood verification library (`caps: []` in production; `test_caps: [.Clock, .Env, .Scheduler, .Stdio]` for its own tests). Every verification engine shares one `FailureId`, one `std.Tape`, one `bt1_` replay token codec, one `std.tape.ShrinkCursor`, and one typed `Proof<A>` verdict (`.Proved`, `.Bounded`, `.Sampled`, `.Violated`, `.Unknown`).
- **Engines in `pkg/verify`:**
  - `space.blood` (`Spec.explore`): Breadth-first state-space exploration with optional symmetry folding (`spec.fold()`, internal `SYM_CONCRETE_LIMIT = 32,768`). Stops with `.Bounded` on `MaxStates`/`MaxDepth` rather than claiming `.Proved`.
  - `liveness.blood` (`Spec.liveness`): Temporal property checking under fairness constraints, producing lasso witnesses (`Witness.Lasso { stem, cycle, root }`).
  - `conform.blood` (`Spec.conform`, `Spec.refine`): Exact conformance replay and refinement against a `Sut<S, A>`.
  - `linear.blood` (`Spec.linearizable`): Wing–Gong linearizability search with Lowe's memoization and indeterminate call (`return_t: .None`) support.
  - `pbt.blood` (`verify.property`, `verify.check`) and `compare.blood` (`verify.compare`): Tape-backed property and differential (`fast` vs `full` oracle) testing with identity-locked ShortLex shrinking (`shrink.blood`, internal scan limit `64`), `replay:`, and `regress:`.
  - `run.blood` (`Spec.campaign`, `Spec.sweep`, `Spec.walk`, `verify.simulate`) and `reach.blood` (`ReachTracker`, `SwarmMask`): Randomized simulation campaigns with Antithesis-style reachability expectations (`always`, `sometimes`, `reachable`, `unreachable`) and Groce swarm testing masks (up to 64 bits).
  - `break_gate.blood` (`verify.breaks`, `verify.assert_all_break`): Fail-first mutation gate verifying that planted mutations produce `.Violated` (optionally pinned to expected `FailureId`).

## Swift 6, Kotlin 2, and C#/.NET

| Ecosystem | Tool / Package | Registry / Tag version (date) | Stars | License | Primary role |
| --- | --- | --- | ---: | --- | --- |
| Swift 6 (`6.4.4`) | [`Swift Testing`](https://github.com/swiftlang/swift-testing) | `swift-6.4.4-RELEASE` (2026-12-16) | 2,182 | Apache-2.0 (w/ Runtime Library Exception) | Built-in Swift 6 macro-based testing framework |
| Swift 6 (`6.4.4`) | [`TearPBT`](https://github.com/anomalyco/tear) | `v0.4.0` (2026-12-16) | 2,364 | MIT | Cross-language PBT (Rust `tear-pbt-core` C ABI) for Swift Testing & XCTest |
| Kotlin 2 (`2.5.0`) | [`Kotest`](https://github.com/kotest/kotest) (`kotest-property`) | `6.3.0` (2026-12-18) | 4,798 | Apache-2.0 | Multiplatform test framework and property testing (`Arb`/`Exhaustive`) |
| Kotlin 2 (`2.5.0`) | [`kotlinx-coroutines-test`](https://github.com/Kotlin/kotlinx.coroutines) | `1.11.0` (2026-05-08); `1.12.0-rc01` (2026-12-18) | 13,840 | Apache-2.0 | `runTest`, `TestDispatcher`, and virtual-time `TestCoroutineScheduler` |
| Kotlin 2 (`2.5.0`) | [`Turbine`](https://github.com/cashapp/turbine) | `1.2.1` (2025-06-11) | 2,869 | Apache-2.0 | Deterministic `Flow` event-consumption testing |
| C# / .NET (`11.0.1`) | [`TUnit`](https://github.com/thomhurst/TUnit) | `1.96.0` (2026-12-29) | 3,998 | MIT | Source-generated, Native AOT-compatible test runner on Microsoft.Testing.Platform |
| C# / .NET (`11.0.1`) | [`xUnit`](https://github.com/xunit/xunit) (`xunit.v3`) | `4.0.4` (2026-12-04); `xunit` v2 `2.9.3` | 4,617 | Apache-2.0 | .NET test framework supporting VSTest, Microsoft.Testing.Platform, and Native AOT |
| C# / .NET (`11.0.1`) | [`FakeTimeProvider`](https://github.com/dotnet/extensions) | `11.1.0` (2026-12-09) | 3,291 | MIT | Controllable `System.TimeProvider` fake clock & timer test double |
| C# / .NET (`11.0.1`) | [`FsCheck`](https://github.com/fscheck/FsCheck) | `3.6.1` (2026-12-27) | 1,265 | BSD-3-Clause | QuickCheck-derived PBT for F# and C# (`FsCheck.Xunit.v3`, `FsCheck.Nunit`) |
| C# / .NET (`11.0.1`) | [`CsCheck`](https://github.com/AnthonyLloyd/CsCheck) | `5.0.2` (repo pushed 2026-12-28) | 289 | Apache-2.0 | PCG-based reflection-free, Native AOT-compatible C# PBT & MBT |
| C# / .NET (`11.0.1`) | [`Verify`](https://github.com/VerifyTests/Verify) | `33.9.4` (2026-12-17) | 3,478 | MIT (source; NuGet binaries v33+ carry Open Source Maintenance Fee) | Snapshot/approval testing with deterministic span-based scrubbers |

### Swift 6

Sources: `swiftlang/swift-testing` `README.md` and `Sources/Testing/ExitTests/`, `anomalyco/tear` `pbt/swift/README.md` (2026-12-30).

- **`Swift Testing`:** Ships inside official Swift 6 toolchains (Apple platforms, Linux, FreeBSD, Windows, Android automated CI; Wasm build-only, OpenBSD manual) with zero package dependencies (`import Testing`).
  - Uses Swift macros (`@Test`, `@Suite`, `#expect`, `#require`), executes tests in parallel by default integrated with Swift Concurrency, supports parameterized `@Test(arguments:)` inputs, traits (`.serialized`, `.tags(...)`, `.timeLimit(...)`), `withKnownIssue`, `Attachment.record`, and process-isolated exit tests (`Sources/Testing/ExitTests/`). Coexists with `XCTest` in the same package.
- **`TearPBT`:** Ships prebuilt static libraries (`TearPBTCore.artifactbundle` for Linux `x86_64`/`aarch64` requiring Swift 6.2+; `TearPBTCore.xcframework` for macOS 15+/iOS 18+ `arm64`) backed by Rust `tear-pbt-core` over C ABI (`crates/tear-pbt-ffi`) with zero Swift package dependencies (avoiding `swift-syntax` macro plugins, which `pbt/swift/README.md` measured at `70.99s` / `282 MB` `.build` vs `10.83s` / `53 MB` without macros).
  - Adapters: `TearPBTSwiftTesting` (`.tearProperty(...)` trait, attaches `replay-token.txt` via `Attachment.record`) and `TearPBTXCTest` (`assertProperty` / `assertPropertyAsync`).
  - Shares bit-for-bit draws, shrinking, canonical floating-point `NaN`/`-0.0` keys, `.tear-failures/` persistence, `tpbt2_` tokens, and `PBT_PROFILE` / `PBT_REPLAY` / `PBT_SEED` / `PBT_MAX_RUNS` / `PBT_FAILURE_DIR` env vars with `@anomaly/tear/pbt` and `tear-pbt`.

### Kotlin 2

Sources: `kotest/kotest` `kotest-property/src/commonMain/kotlin/io/kotest/property/config.kt`, `Kotlin/kotlinx.coroutines` `kotlinx-coroutines-test/README.md`, and `cashapp/turbine` `README.md` (2026-12-30).

- **`Kotest` (`6.3.0`):** Kotlin Multiplatform testing and property-testing framework (`kotest-property`: `checkAll`, `forAll`, `Arb` random generators, `Exhaustive` finite generators).
  - Defaults in `PropertyTesting` (`config.kt`): `defaultIterationCount = 1000`, `defaultShrinkingMode = ShrinkingMode.Bounded`, `maxDiscardPercentage = 20` (checked after `discardCheckThreshold = 50`), and `edgecasesBindDeterminism = 0.9`.
  - Seed derivation (changed in Kotest `6.3`): `kotest.proptest.default.seed` now derives a distinct per-test seed from the global seed rather than reusing the identical seed across property tests; supplying the printed global seed reproduces every property test in a run provided test names and positions stay fixed.
- **`kotlinx-coroutines-test` (`1.11.0` / `1.12.0-rc01`):**
  - `runTest` executes `suspend` test bodies on a `TestScope` backed by a `TestCoroutineScheduler` that skips virtual `delay()` calls automatically and reports uncaught coroutine exceptions.
  - Provides `StandardTestDispatcher` (queues coroutines until `runCurrent()`, `advanceUntilIdle()`, or `advanceTimeBy(ms)` runs them) and `UnconfinedTestDispatcher` (eagerly enters launched coroutines without queueing, mirroring `Dispatchers.Unconfined`).
  - `Dispatchers.setMain` / `Dispatchers.resetMain` globally swaps `Dispatchers.Main`; when set to a `TestDispatcher`, newly constructed `TestDispatcher` / `TestScope` instances inherit its `TestCoroutineScheduler` automatically.
- **`Turbine` (`1.2.1`):** Thin `Channel`-backed test harness for Kotlin `Flow` (`flow.test { awaitItem(); awaitComplete(); awaitError(); cancel(); ensureAllEventsConsumed() }`). Times out and fails if an expected event does not arrive, fails on unconsumed events at block exit, and explicitly notes in its `README.md` a dependency on `kotlinx-coroutines-test`'s experimental `UnconfinedTestDispatcher` (tracking issue `#132`).

### C# / .NET

Sources: `thomhurst/TUnit` `README.md`, `xunit/xunit` `README.md` & `LICENSE`, `dotnet/extensions` `FakeTimeProvider.cs`, `fscheck/FsCheck` `README.md`, `AnthonyLloyd/CsCheck` `README.md`, and `VerifyTests/Verify` `readme.md` & `docs/scrubbers.md` (2026-12-30).

- **`TUnit` (`1.96.0`) and `xUnit` (`xunit.v3` `4.0.4`):**
  - **TUnit** discovers tests at compile time via Roslyn source generators on `Microsoft.Testing.Platform`, ships build-time Roslyn analyzers, supports Native AOT and trimming, and runs tests in parallel by default with `[NotInParallel]`, `[DependsOn]`, and `[ParallelLimiter<T>]`.
  - **xUnit.net v3** (`4.0.4`) supports .NET 8.0+ and .NET Framework 4.7.2+, runs on both `Microsoft.Testing.Platform` and VSTest, and supports Native AOT.
  - Published weekly benchmark in `thomhurst/TUnit` `README.md` (2026-12-27, .NET 11.0.1, x86-64-v4, mean wall time across identical suites): e.g. large-suite scale measured `13.62 ms` for TUnit (AOT), `19.51 ms` for xUnit v3 (AOT), `322.45 ms` for TUnit (JIT), `484.84 ms` for xUnit v3 (JIT), `472.64 ms` for NUnit `5.0.0`, and `346.68 ms` for MSTest `4.5.3`.
- **`TimeProvider` and `FakeTimeProvider` (`11.1.0`):**
  - `System.TimeProvider` (built into .NET 8+) abstracts UTC/local time, high-resolution timestamps, and timers (`CreateTimer`).
  - `Microsoft.Extensions.TimeProvider.Testing` (`11.1.0`, NuGet) provides `FakeTimeProvider` with `SetUtcNow(DateTimeOffset)`, `Advance(TimeSpan)` (firing due timers deterministically), `AdjustTime(DateTimeOffset)`, `AutoAdvanceAmount`, and `SetLocalTimeZone(TimeZoneInfo)`.
- **`FsCheck` (`3.6.1`) and `CsCheck` (`5.0.2`):**
  - **FsCheck** is a QuickCheck/ScalaCheck-derived library for F#, C#, and VB with `FsCheck.Xunit`, `FsCheck.Xunit.v3`, and `FsCheck.Nunit` adapters, generator/shrinker `Arbitrary` pairs, and stateful model specs.
  - **CsCheck 5** uses PCG-based generation and parallelized automatic shrinking without separate `Arb` shrinker classes, uses zero reflection (Native AOT compatible), emits reproducible seeds for shrunk counterexamples, supports continuing shrinking from a seed, and includes model-based, metamorphic, concurrency, and causal-profiling APIs.
- **`Verify` (`33.9.4`):**
  - Serializes complex graphs/documents to snapshot files (`Verify.XunitV3`, `Verify.TUnit`, `Verify.NUnit`, `Verify.MSTest`) and runs a deterministic span-based scrub engine (`ScrubInlineGuids`, `ScrubInlineDateTimes`, `ScrubMachineName`, `ScrubReplace`, `ScrubWindow`, `ScrubLines*`) with newline normalization (`\n`) and replacement quarantine so scrubbed tokens are never re-matched by later scrubbers.
  - **Licensing note (`readme.md`):** Source code remains MIT, but official NuGet packages released after 2026-09-01 (v33+) participate in the Open Source Maintenance Fee ($60–$1,200/year by organization size for revenue-generating organizations and government agencies), enforced offline at build time via `SponsorCheck`.
