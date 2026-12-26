# Blood (`blood-lang.org` / `anomalyco/blood`)

Facts gathered on 2026-12-18 from `https://blood-lang.org/`, `https://github.com/anomalyco/blood`, and the public Blood-authored repositories `anomalyco/thorn`, `anomalyco/casket`, and `anomalyco/bpack`. The compiler came out on 2026-12-22, and the first section is about it. The `thorn` section was read again on 2026-12-26. What other programs were rewritten in Blood is in [blood-ports.md](blood-ports.md).

## The public compiler, 0.0.19

Source: `anomalyco/blood` at [`a8c7ce6`](https://github.com/anomalyco/blood/tree/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6), and the `0.0.19` release for macOS arm64, run on 2026-12-23.

- **Status:** "early pre-alpha". Syntax and flags are deleted in the commit that replaces them, [with no deprecation](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/AGENTS.md#L39). The project says its ownership checker "still accepts some unsafe programs", and that its TLS and cryptography are unaudited ([SECURITY.md](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/.github/SECURITY.md#L25-L48)).
- **Releases:** archives of 122 to 125 MB for Linux x86-64, Linux arm64 and macOS arm64, with SHA-256 sums. Each holds the compiler, its standard library, and an agent skill in `share/skill`.
- **Pinning:** `toolchain: "0.0.19"` in `package.blood` or `workspace.blood` makes `blood` download and run that version.
- **Linter:** a closed set of [60 rules](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/compiler/lint/types.blood) with no way to add one. 23 are warnings, which make `blood lint` exit 1, and 37 are advice, which doesn't. `blood-lint.json` turns a rule off by name, and a name it doesn't know is an error. 14 rules look at the folder's name: the same code gets `lex_stutter_error` under `pkg/` and nothing under `libs/`.
- **Secrets:** `std.Redacted<str>` has no `==`, prints `<REDACTED>`, and doesn't fit in a log field.
- **What `check` and `lint` accept:** a value pasted into the text of `sql.exec`, or into a script for `sh -c`; an HTTP client with its deadline turned off; a server that waits for `SIGINT` only; a metric label with a user's ID ([fixtures](../../kits/blood/testdata/fixtures/flagged)). A query is only text to them, so a misspelled column and a `DELETE` with no `WHERE` pass too.
- **Packages:** `blood pkg` takes a dependency from Git by tag, branch or commit, or from Blood's own release, and `package.lock` holds the commit and a BLAKE3 hash. There is no registry. A dependency gets a capability only when `package.blood` names it, and one that a dependency brings along needs a `Grant` line of its own. `blood run` refuses the `main` of a dependency, and a test can call it.
- **Not there yet:** `blood fmt`.
- **Published speed:** `blood check` after an edit took 78 ms, and `cargo check` 541 ms on the same generated code. A development build after an edit took 9,480 ms, and Cargo's 743 ms. Three runs at most, marked provisional, on `0.0.17` ([benchmarks](https://github.com/anomalyco/blood-benchmarks/blob/a093f1b164ce82a11b5e2d418816631dace3a19e/README.md#L80-L97)).

## Language design and status

Sources: `blood-lang.org` and `anomalyco/blood` `README.md` (2026-12-18; `2,451` stars, MIT license).

- **Release status on 2026-12-18:** Five native CLI utilities written in Blood are live and installable (`brew install anomalyco/tap/blood-tools` or direct install scripts). The README states: "The full Blood compiler and standard library source drops next week."
- **Stated language properties:**
  - **Targets:** Compiles to native code and WebAssembly.
  - **Zero `unsafe` and no garbage collector:** "The compiler, standard library, and every tool above are written in safe Blood with zero `unsafe` blocks." Memory management uses lexical ownership and value semantics.
  - **Refinement types:** "refinement types prove bounds at compile time." "the compiler removes bounds and overflow checks it can prove redundant."
  - **Typed effects and capabilities (`needs` / `fails`):** "Functions declare the services they require (`Fs`, `Net`, `Tasks`, `Arena`) and the errors they can fail with." "tests can replace the filesystem or clock at compile time" with "in-memory handlers · static dispatch · 0 temp dirs".
  - **Incremental, definition-addressed compiler:** "One store holds the program by definition so type-checking, ownership verification, and affected tests rerun in milliseconds."
  - **Explicit FFI opt-in (observed in `anomalyco/casket` README):** Direct dependencies requiring FFI must declare `allow_ffi: true` and executables must opt into FFI explicitly; entry points pass concrete capability providers such as `std.sys.ProcSys`, `std.sys.SystemFs`, `std.sys.SystemStdio`, and `std.mem.Arena`.

## Five Blood CLI tools and published benchmarks

Source: `anomalyco/blood` `README.md` and `https://blood-lang.org/` (2026-12-18).

| Tool | Drop-in for | Published headline claim |
| --- | --- | --- |
| [`bgrep`](https://blood-lang.org/bgrep) | `rg` (ripgrep) | Faster than ripgrep on multi-core search, with pure-Blood `-z` decompression |
| [`bfd`](https://blood-lang.org/bfd) | `fd` | "1.88x faster than `fd`, 3.58x less RAM" |
| [`bdu`](https://blood-lang.org/bdu) | `du` / `dua` / `dust` | "1.12x faster than `dua`, 12.6x less RAM than `dust`" |
| [`bjq`](https://blood-lang.org/bjq) | `jq` / `jaq` | "7.28x faster than `jaq` (14.96x on NDJSON)" |
| [`bawk`](https://blood-lang.org/bawk) | `gawk` / `mawk` | "3.04x faster than the fastest rival" |

Published `bgrep 0.1.5` vs `ripgrep 16.0.0` breakdown on Apple M5 Max (`blood-lang.org`, 2026-12-18; "5/5 byte-identical (sorted)"):

| Workload | `bgrep` | `ripgrep 16.0.0` | Published ratio |
| --- | ---: | ---: | --- |
| Literal `'fn '` | 21.50 ms | 24.81 ms | 1.15x faster |
| `-l fn` | 19.63 ms | 35.19 ms | 1.79x faster |
| `-c fn` | 20.14 ms | 36.21 ms | 1.80x faster |
| `--files` | 3.98 ms | 7.91 ms | 1.99x faster |
| `-z` (40 `.zst` files) | 5.51 ms | 17.97 ms | 3.26x faster |
| Stripped binary size | 2.447 MB | 4.569 MB | 1.87x smaller |

## Systems infrastructure written in Blood

Three public `anomalyco` repositories on 2026-12-18 form a layered, daemon-free build and packaging stack authored in Blood:

### `casket` — native build isolation

Source: `anomalyco/casket` `README.md` (`4` stars, pushed 2026-12-18).

- **Purpose:** Blood library and single executable running one cooperative build action in a fresh native workspace on Linux, macOS, and Windows x64 — "No daemon, image, Docker or Bubblewrap." Explicitly documented as dependency isolation, not a security boundary for hostile code.
- **Action model (`action.json`):** Declares typed roots (`read`, `copy`, `empty`, `output`), explicit rooted `argv`/`cwd` (no shell, `PATH` search, or interpolation), explicit `env`, and `network: "off"` (default private network namespace with no interfaces up, blocking even host loopback) or `"host"` (for fetch steps only). There is no silent fallback to an unisolated host process on setup failure.
- **OS isolation primitives:** Linux uses unprivileged user/mount/network/UTS/IPC/PID namespaces under a dedicated PID 1; macOS uses Apple's sandbox profile API with unique private writable paths; Windows uses per-run AppContainer + kill-on-close Job Object.
- **Exit code & outcome semantics:** Tool exit codes pass through; runner errors exit `125`, cancellation exits `130`, signals map to `128 + signal`. Library API distinguishes `Outcome.Exited`, `Signaled`, `Cancelled`, and `Unsettled` (preserving staging for inspection when cleanup could not be confirmed).

### `thorn` — package manager and build system

Source: `anomalyco/thorn` at [`09cbc7b`](https://github.com/anomalyco/thorn/tree/09cbc7b63f8d21a33768423d40206fd404f372fa), its releases and its issues, read on 2026-12-26 and not run (`142` stars, pushed 2026-12-26; `83` stars on 2026-12-18).

- **Purpose:** Installs CLI tools for Linux x86-64 and Apple Silicon (macOS 26+) into immutable versioned store directories from JavaScript recipes. Built in Blood (`src/api.blood`), evaluating JS recipes via **Psychoscript** and executing isolated build actions via **Casket**.
- **Version and age:** the repository was created on 2026-12-15. The newest of its 20 tags is `v0.3.15` (2026-12-26), seven releases after `v0.3.8` (2026-12-18). The 0.1 lockfile needs [`thorn update`](https://github.com/anomalyco/thorn/blob/09cbc7b63f8d21a33768423d40206fd404f372fa/README.md) after an upgrade.
- **License:** the repository has no license file, and GitHub's license API finds none. [`THIRD_PARTY.md`](https://github.com/anomalyco/thorn/blob/09cbc7b63f8d21a33768423d40206fd404f372fa/THIRD_PARTY.md) covers only what the binary bundles.
- **Release files:** binaries for Linux x86-64 and macOS arm64, with `SHA256SUMS` and a signature for each. Windows x64 builds from source only, and runs neither `script` steps nor fetch steps ([`WINDOWS.md`](https://github.com/anomalyco/thorn/blob/09cbc7b63f8d21a33768423d40206fd404f372fa/WINDOWS.md)).
- **Two-phase fetch/build reproducibility:** Networked fetch steps run separately from offline build steps (recommending `--ignore-scripts` during fetch and running builds offline). `thorn lock` records canonical digests of fetch outputs in `thorn.lock` and fails if a subsequent fetch differs (`fetch output differs from thorn.lock`). `THORN_OFFLINE=1` fails any fetch step that is not already cached.
- **Sandbox limits:** the README says "Only use trusted recipes. The sandbox isolates build inputs; it isn't a boundary for hostile programs." [`MACOS.md`](https://github.com/anomalyco/thorn/blob/09cbc7b63f8d21a33768423d40206fd404f372fa/MACOS.md) calls the macOS sandbox "weaker than Linux's": it has no PID namespace, so a process that calls `setsid` outlives the build and can still write files it opened in the output.
- **Cache limits:** a restored cache record is checked by its digest, which "doesn't authenticate the publisher". Issues open on 2026-12-26, as reported there:
  - [#15](https://github.com/anomalyco/thorn/issues/15): two hours after `v0.3.15`, the binary cache held 28 of 95 approved builds, so `thorn run hello` compiled `gcc`.
  - [#16](https://github.com/anomalyco/thorn/issues/16): one build blocks every other `thorn` process on the machine, also for unrelated packages.
  - [#17](https://github.com/anomalyco/thorn/issues/17): sources are downloaded before the cache is asked, about 100 MB for a cached `fzf`.
  - [#14](https://github.com/anomalyco/thorn/issues/14): unpacking `gcc` fails on NixOS, which has no `C.UTF-8` locale in `/usr/lib/locale`.
- **CLI ergonomics and exit codes:** `--json` on any command prints structured results or errors to stdout while progress goes to stderr; supports `NO_COLOR=1`; uniform exit codes (`0` success, `1` op failed, `2` usage error, `3` build failed, `130` cancelled).
- **Offline test suite:** `tests/all.sh` runs offline tests against loopback HTTPS servers and disposable keys, ignoring inherited `THORN_*` env vars (`tests/lib.sh`); platform-specific skips exit `77`.

### `bpack` — daemonless Dockerfile-to-OCI image builder

Source: `anomalyco/bpack` `README.md` (`21` stars, MIT license, pushed 2026-12-18).

- **Purpose:** Statically linked Linux binary written in Blood that builds OCI layouts or tar archives from Dockerfiles without Docker, BuildKit, a daemon, or a separate container runtime. Executes `RUN` inside Linux user/mount/PID/UTS/IPC namespaces with optional `--network=none` and read-only OverlayFS lower layers.
- **Concurrency and verification:** Fetches up to 6 registry blobs concurrently (largest first, 256 MiB in-flight budget) and verifies every blob digest before publishing references.
- **Published benchmarks (Linux amd64, 5 base images: Caddy, Redis, Nginx, PostgreSQL, Apache; `anomalyco/bpack` README, 2026-12-18):**
  - **Cold pulls vs Docker Buildx (`--pull --no-cache`):** `bpack` won 27 of 30 alternating pairs and took **39% less time** (geometric mean of median ratios; `1.28x` to `1.76x` faster across the 5 bases).
  - **Rootless Podman 6.1.4 (`--no-cache`, `--network=none`):** **41% less time** starting from empty stores and **91% less time** with pre-pulled bases (`0.044s–0.096s` vs `0.662s–0.841s` local Podman).
  - **Rootless Buildah 1.46.0 (`--no-cache`, `--network=none`):** **16% less time** empty (`29%` OCI-to-OCI) and **74% less time** pre-pulled (`71%` OCI-to-OCI).
