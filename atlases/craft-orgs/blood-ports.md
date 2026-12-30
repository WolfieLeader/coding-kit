# Programs rewritten in Blood

Dated facts about 37 programs and tools that were rewritten from another language, built as Blood replacements, or ported from Blood to another language, and how each shows that it behaves like the original.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- **2026-12-23 wave (17 programs):** one day after Blood `0.0.19` made the compiler public. Each repository was read at the commit linked below.
- **2026-12-30 wave (13 programs & verification tools):** seven days later, after Blood `0.0.24`–`0.0.26`. Each repository was read at the exact commit linked below.
- **2026-12-30, third read (7 programs):** the same day, after Blood `0.0.28`.
- The counts, pass rates and speeds are the projects' own. None was run again here.
- Lines are those of the tracked `.blood` files, with blanks, comments, tests and generated code (counted directly from `git ls-files '*.blood'` at the linked commit).

## First wave (2026-12-23)

| Project | Rewritten from | How it is compared | Lines |
| --- | --- | --- | ---: |
| [bsqlite](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L95-L229) | SQLite | Random SQL against the real SQLite, sqllogictest, SQLite's own Tcl tests, simulated crashes | 191,518 |
| [bgrep](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bconform/README.md#L1-L30), bjq, bfd, bawk | ripgrep, jq, fd, awk | The same command through both, with bytes and exit codes compared | 147,168 |
| [bsed](https://github.com/smrdotgg/bsed/blob/2f4f6aa1c0d52c9280f334ec3f6e4786fbf5f860/README.md#L20-L37) | GNU sed 4.9 | On each push: GNU sed's own tests, 4,816 recorded command lines, and random scripts against the GNU sed on the same computer | 9,773 |
| [bloody-tsc](https://github.com/smolcars/bloody-tsc/blob/6be2d7bec3648868348094c768446a1dc74b072c/README.md#L20-L30) | TypeScript 7 | 139,974 of the compiler's own tests, and the messages and files of `tsc` 7.1.2 on nine projects | 482,705 |
| [bgpu](https://github.com/Joseluk/bgpu/blob/1a982de5dfd12269c511155e347de4b1f748c0bf/tools/parity.sh#L19-L155) | wgpu and naga | The original library at a pinned commit, layer by layer, on every pull request | 149,875 |
| [thermite](https://github.com/anomalyco/thermite/blob/60ed9e120c38e2397e4ee382671e5aa6acf983e4/blood/PARITY.md#L41-L83) | Its own Rust version, now removed | Recorded calls, then frozen expected files | 138,094 |
| [psychoscript](https://github.com/anomalyco/psychoscript/blob/430022e57b26604c9ea329e3c05abd0f8b3e83ba/blood/crates/psychoscript-blood/tests/conformance.rs#L1-L13) | TypeScript, then Rust | One set of recorded cases through every version | 99,885 |
| [temporal-blood](https://github.com/jmeyers35/temporal-blood/blob/ace864fc64998ebbe988abcede509cba70a68861/README.md#L153-L187) | Judged by the Rust SDK 1.4.0 | 29 scenarios, with the order of the events compared | 17,038 |
| [php-blood](https://github.com/artisan-build/php-blood/blob/83883220e88bb228ef70b12d0f068749bb6fc38d/README.md#L125-L129) | A part of PHP 8.5.7 | Real PHP twice, then raw bytes. A case where PHP disagrees with itself fails | 11,878 |
| [uap-blood](https://github.com/Siemko/uap-blood/blob/63da48a389ea7472069527cd31a95c384b9ccb68/bench/run.sh#L11-L17) | uap-go | 193,002 inputs, every field, before any timing | 7,065 |
| [blood-transfusion](https://github.com/robzilla1738/blood-transfusion/blob/59005777c83672006a8a60525242790e2c6adf77/README.md#L150-L160) | magic-wormhole's protocol | CI installs `magic-wormhole==0.21.1` and sends in each direction. A test sender made to be hostile offers bad archives | 5,345 |
| [blood-xxh3](https://github.com/vercel-labs/blood-xxh3/blob/abbd0d5bb3bc08c52fa6092bf0a2f37f0d72520e/README.md#L1-L12) | xxHash's C | The official vectors, and the C version at each length from 0 to 2,500 | 5,221 |
| [bloom](https://github.com/R44VC0RP/bloom/blob/18a62818bd911354dfeb159e6ab0f2c1d4730620/README.md#L1-L20) | DOOM's shareware episode | None described. The engine is 34,692 bytes of WebAssembly with no imports | 2,363 |
| [rebound](https://github.com/kkondaurov/rebound/blob/dda98ede495e9864e20ffb2e3a3846547a121692/rust/compare/README.md#L11-L22) | The other way: Blood to Rust | Equal audio, 4,855,935 stereo frames | 1,172 |

## Second wave (2026-12-30)

| Project | Rewritten from / replaces | How it is compared or verified | Lines |
| --- | --- | --- | ---: |
| [Blood Browser](https://github.com/context-dot-dev/blood-browser/blob/ffd5efa8f0cfba6b58e37a28cc61d596fa66c7dd/docs/CONFORMANCE.md#L1-L100) | Headless Chromium (`chrome-headless-shell` 151) | WPT (`15,399/21,686` testharness, `18,239/27,375` reftests, `1,682/1,682` crash), test262 (`103,338/103,970`, 99.39%), and 15 Playwright/Puppeteer/Selenium/WebDriver/chromedp suites against Chrome 151.0.7922.108 with bitmask regression tracking (`90.20%`–`100.00%` of Chrome passes) | 369,989 |
| [Bleed](https://github.com/R44VC0RP/bleed/blob/829857680cb7b44e46030ed895c3172f0ae217e0/README.md#L21-L90) (`bleed.build`) | Browser & desktop design, photo, shader, and code tool (Wasm 3.4 MiB Brotli + native desktop) | Compile-time exhaustive UI-to-agent parity lock over every editor `Msg` variant ([`agent_parity.blood`](https://github.com/R44VC0RP/bleed/blob/829857680cb7b44e46030ed895c3172f0ae217e0/apps/editor/agent_parity.blood#L1-L20), zero wildcards), 157-rule 3-tier agent-only design linter ([`rules_math.blood`](https://github.com/R44VC0RP/bleed/blob/829857680cb7b44e46030ed895c3172f0ae217e0/pkg/lint/rules_math.blood#L64): 19 Hard, 80 Justifiable, 58 Advisory; `rules.set` refused as `human_only`), 421 Blood tests across 110 files, and zero-dependency headless browser audit CLI ([`tools/ui-audit/run.ts`](https://github.com/R44VC0RP/bleed/blob/829857680cb7b44e46030ed895c3172f0ae217e0/tools/ui-audit/run.ts#L1-L5)) | 293,783 |
| [Blood Runes](https://github.com/aewing/blood-runes/blob/2033f4140a86f562513356fbc7a013a97a2b1af7/docs/checks.md#L1-L30) | Svelte 5.63.0 compiler, `svelte-check`, and Svelte LSP | Character-for-character diff on every PR against `svelte/compiler`, `svelte2tsx`, `svelte-check`, Svelte's own suites, >70 npm packages, and an offline corpus of 191,944 components from 3,225 npm packages (zero diffs outside [`differences.md`](https://github.com/aewing/blood-runes/blob/2033f4140a86f562513356fbc7a013a97a2b1af7/docs/differences.md#L1-L25)) | 83,613 |
| [bloodpdf](https://github.com/ilyasakin/bloodpdf/blob/edbdaf65876203594ce58a3361c6d46f89c383ad/README.md#L27-L48) | Headless Chrome / Puppeteer HTML-to-PDF (`caps: []`, 0 Wasm imports) | Pixel-by-pixel against Headless Chrome 159 across 29 cases (`0.9983` mean SSIM, `0.11` MAE, 100% page count match), plus bit-for-bit SHA-256 identity across native CLI, Wasm, Python, and .NET SDKs | 72,908 |
| [bloodkit](https://github.com/ilyasakin/bloodkit/blob/02c6b14a22cc6f35a27f5b64b3ff8ca2bc522f30/README.md#L40-L60) | Virtual Bash + in-memory VFS (`caps: []`, 0 Wasm imports) | 371/371 parity against GNU Bash (Debian bookworm Docker oracle) plus 4,000+ seeded fuzz runs | 38,944 |
| [llama.blood](https://github.com/Heman10x-NGU/llama.blood/blob/c2ef2936abc53249d532e12abf95fe712cab35d7/README.md#L369-L384) | `llama.cpp` (`b13707`) on Apple Metal and NVIDIA CUDA | 269/269 kernels against NumPy (Metal; 86/136 within `1e-3` on CUDA 16-bit tensor cores), 537/537 texts vs `llama-tokenize`, 20×64 greedy tokens vs `llama-server`, `compute-sanitizer`, and `tests/check_seal.sh` scanning the CLI binary for 0 network symbols | 15,032 |
| [bloodywasm](https://github.com/ilyasakin/bloodywasm/blob/4fee4dc7b3d6616bc01db1a7774dc589b1f6ba28/README.md#L24-L31) | WebAssembly 1.0 + WASI Preview 1 runtime (`caps: []`, 0 Wasm imports) | `18,367/18,367` official `WebAssembly/spec` (`w3c-1.0`) assertions across 71 files, `2,253/2,253` Native == Wasm-in-Wasm + `21/21` V8 3-way differential checks, and Wasm-in-Wasm inception running `bloodkit.wasm` and `blooddoom.wasm` | 12,888 |
| [bfff](https://github.com/ManzoliW/bfff/blob/ad4afdf7647fffcffc33074ff0f527a09b4b519a/README.md#L12-L24) | Search core of `fff` (Rust) | Byte-identical output against `fff` on VS Code and Linux kernel trees via `bench/verify.sh` before every timed round | 7,652 |
| [batatui](https://github.com/orhun/batatui/blob/95bb3ad728ccc5aeb2da0637367935da30db513e/REPORT.md#L1-L15) | Ratatui `v0.30.2` (Rust) | Frame-by-frame across 5,120 comparisons at 80×24 and 120×40; kept close to Ratatui to port speedups back | 6,691 |
| [holidays-blood](https://github.com/dazaun/holidays-blood/blob/98c44c2c0a898d1a1271cc9f4d07ccb76b4040d3/README.md#L86-L105) | Python `vacanza/holidays` `0.111` (36 countries, `caps: []`) | `compare.py` line-by-line against Python `0.111`: 3,920,370 holiday lines (1900–2100), 172,056 working-day lines, 538,248 pre-1900 lines, and 4,327,652 PyPI cross-check lines with 0 differences | 6,634 |
| [Transfuse](https://github.com/s-kris/transfuse/blob/60132116ab0f15e59dad4846bf91b7b789120ee9/README.md#L96-L197) | Postman / Bruno desktop API client (1.7 MB macOS / 1.8 MB Windows / 9.3 MB Linux; MCP server) | 49 Blood tests across 12 files (`TRANSFUSE_LIVE=1` against `tests/server.py`), `tests/mcp.py`, and GitHub Actions GUI automation ([`platforms.yml`](https://github.com/s-kris/transfuse/blob/60132116ab0f15e59dad4846bf91b7b789120ee9/.github/workflows/platforms.yml)) driving requests, clipboard, and Postman/Bruno imports while measuring Postman 12.42.3 side by side; delegates HTTPS to system `curl -q --config -` over stdin pipe ([`src/net.blood`](https://github.com/s-kris/transfuse/blob/60132116ab0f15e59dad4846bf91b7b789120ee9/src/net.blood#L31-L45)) rather than Blood's unaudited TLS | 5,577 |
| [zoxblood](https://github.com/isturiz/zoxblood/blob/f620f47fddb78ae1a1ebf54fdfaec240641fa11e/README.md#L84-L115) | `zoxide` `0.11.0` (Rust) | Shares zoxide's on-disk database; `_ZB_STRICT=1` disables intentional ranking/typo differences; `tests/bench.py` measures speed and memory | 3,207 |
| [Blood Hex](https://github.com/anomalyco/hex/blob/0bfadc4d84665c1387b955b8c0b884a7694f4d15/site/public/blood/numbers.js#L1-L26) (`4.0.0-beta.27`) | Rust Hex `3.9.1` (macOS, Windows, Linux voice dictation) | Published comparison page at `/hex/blood/` (`numbers.js`), checked by [`site/blood.test.ts`](https://github.com/anomalyco/hex/blob/0bfadc4d84665c1387b955b8c0b884a7694f4d15/site/blood.test.ts#L69-L97) so all 51 `data-n` DOM values stay synced with `numbers.js` and shipped static assets stay under 350 KB (desktop Blood source is not in the public `anomalyco/hex` repo) | — |

Published Blood Hex `4.0.0-beta.27` vs Rust Hex `3.9.1` measurements on macOS Apple Silicon (Apple M5 Max, Parakeet 0.6B, [`site/public/blood/numbers.js`](https://github.com/anomalyco/hex/blob/0bfadc4d84665c1387b955b8c0b884a7694f4d15/site/public/blood/numbers.js#L10-L24), 2026-12-30; Blood Hex links a prebuilt `transcribe.cpp`):

| Metric | Rust Hex `3.9.1` | Blood Hex `4.0.0-beta.27` | Published ratio |
| --- | ---: | ---: | ---: |
| App bundle | 125.4 MB | 26.6 MB | 4.7× smaller |
| Main binary | 124.1 MB | 17.0 MB | 7.3× smaller |
| DMG | 49.8 MB | 10.7 MB | 4.7× smaller |
| Linked system libraries | 70 | 32 | 2.2× fewer |
| Idle RAM (model unloaded) | 46.4 MB | 21.9 MB | 2.1× less |
| Startup peak RAM | 187.2 MB | 22.1 MB | 8.5× less |
| Cold CLI transcription (11.8 s / 58.8 s) | 529.3 ms / 831.3 ms | 132.9 ms / 246.0 ms | 4.0× / 3.4× faster |
| History search (hit / miss) | 103.3 ms / 104.2 ms | 16.8 ms / 10.9 ms | 6.1× / 9.6× faster |
| Uncached release build | 351 s | 54 s | 6.5× faster |

## Third read (2026-12-30, after Blood `0.0.28`)

| Project | Rewritten from / replaces | How it is compared or verified | Lines |
| --- | --- | --- | ---: |
| [sTLA+](https://github.com/vjeux/stlaplus/blob/65146db3181dfb9a5962b5a239f9effe9fba916a/README.md#L116-L133) | The TLA+ tools (Java), file by file | `tests/compare` runs both and compares output, exit codes and written files. 167 of 167 public models, 5,499 of 5,499 random specifications, and 855 JUnit classes with Java's results | 4,364,164 |
| [Marrow](https://github.com/MarrowMC/marrow/blob/1a3454980f7a91b6b78a7228c8869e4136fd3031/README.md#L65) | Java mod loaders for Minecraft | Tests without a JVM (`marrow.SimHost`), and pictures compared by `marrow parity` | 1,489,409 |
| [DuckBlood](https://github.com/adonm/duckblood/blob/5522d01ace397c2b1c35335daeebc22ccb58e185/README.md#L84-L95) | DuckDB 2.0.1 | 27 of 27 conformance cases, 124 of 124 built-in SQLLogicTests, 161 cases against the real DuckDB, and a runner for DuckDB's own test files | 533,341 |
| [Crypt](https://github.com/anomalyco/crypt/blob/7e1e389d61b0a57fd1b8aa46f5718e2f4772e442/changelog/0.2.0.md#L6-L7) | Its own Rust version, now removed | Old mailboxes move over. No comparison of the two programs is described | 222,707 |
| [btorrent](https://github.com/nexxeln/btorrent/blob/7828780da8e6353cfdbbc596cf0b4060558f17ac/README.md#L143-L160) | libtorrent 2.1.2 (C++) | Both libraries get the same calls. `parity/` lists 7,350 names, settings and tests, and a test proves 7,329 of them. The README also lists what isn't proven | 165,105 |
| [firecrawl-blood](https://github.com/kllymx/firecrawl-blood/blob/9708612420c351c671ec5fa8af57cafb657bdc19/BENCHMARKS.md#L11-L46) | Firecrawl Local 0.1.1 (Rust) | Speed side by side, and tests with hostile servers. No comparison of the Markdown is described | 58,126 |
| [bpip](https://github.com/tryalan-ai/bpip/blob/6de5a77c871899b54a0e2d796c63e69df7d45c21/README.md#L20) | pip 26.1.2 (Python) | `diff -u` against pip for `list`, `freeze`, `check`, `show`, `hash` and `uninstall` | 22,102 |

`batatui`, in the second wave, had not changed. The lines of sTLA+ and Marrow include generated code.

**Where the original still wins, by the projects' own numbers:**

- firecrawl-blood opened 147 of 300 homepages, and the Rust version 167. It doesn't render JavaScript ([`BENCHMARKS.md`](https://github.com/kllymx/firecrawl-blood/blob/9708612420c351c671ec5fa8af57cafb657bdc19/BENCHMARKS.md#L36-L46)).
- `bpip` is slower than `uv` at first installs on GitHub's Linux machines: 0.60 s against 0.53 s on x86-64, and 0.61 s against 0.42 s on arm64 ([`README.md`](https://github.com/tryalan-ai/bpip/blob/6de5a77c871899b54a0e2d796c63e69df7d45c21/README.md#L108)).
- sTLA+ without its compiler took 1.26 times as long as Java's TLC on 1,336 models, and with it 457 seconds against 18,420 ([`README.md`](https://github.com/vjeux/stlaplus/blob/65146db3181dfb9a5962b5a239f9effe9fba916a/README.md#L74-L76)).

**New programs, not rewrites:** `switchblade`, `bloodshot`, `blood-web` and `blood-watch` have no original to compare with. They are in [blood-runtimes-and-ui.md](blood-runtimes-and-ui.md#ui-and-runtime-programs-read-on-2026-12-30).

## How differences are recorded

- **A list with a reason per line:** Blood's TLS tests hold `xfail.tsv` and `skips.tsv`, each line with a reason and a direction (accepts too much, or refuses too much). The run [exits 1](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/tls-limbo/README.md#L116-L120) when a listed case starts to pass, or a line matches nothing.
- **"Unsupported" apart from "passed":** bsqlite's runner sorts results into pass, unsupported, wrong result, wrong error, crash and timeout. Only an explicit message counts as [unsupported](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L130-L139).
- **In the README or a named difference registry:** bsed lists five differences, "all of it on purpose". Two of them are cases where GNU sed 4.9 breaks a character or crashes. Blood Runes recognises each accepted divergence by name in [`docs/differences.md`](https://github.com/aewing/blood-runes/blob/2033f4140a86f562513356fbc7a013a97a2b1af7/docs/differences.md#L1-L25) and prints how often each occurred. Blood Browser records per-suite `referenceMask` and `passMask` bitmasks against Chrome in [`tests/suites/history/`](https://github.com/context-dot-dev/blood-browser/blob/ffd5efa8f0cfba6b58e37a28cc61d596fa66c7dd/docs/CONFORMANCE.md#L87-L93) so lost passes are detected directly.
- **Bugs found in the original:** uap-go reports Roku players as [Mac OS X](https://github.com/Siemko/uap-blood/blob/63da48a389ea7472069527cd31a95c384b9ccb68/README.md#L48-L52), naga drops digits of long [hexadecimal floats](https://github.com/Joseluk/bgpu/blob/1a982de5dfd12269c511155e347de4b1f748c0bf/pkg/bnaga/README.md#L25-L27), and Blood Runes documents Svelte 5.63.0 crashes on invalid casts and comment drops on lone `\r` line breaks.

## How a check is checked

- Each bsqlite fuzzer first has to catch a [planted crash](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L31-L46), and the crash simulator has to fail when `sync` is [dropped on purpose](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L193-L214).
- rebound adds the same two mistakes to both languages. A file read in a pure function: Blood's check refuses it, and Rust's accepts it. A needless buffer copy: both checks accept it, and [only the tests catch it](https://github.com/kkondaurov/rebound/blob/dda98ede495e9864e20ffb2e3a3846547a121692/rust/compare/data/guards.json).
- Four tools named `blood-anything` compare code in another language with its Blood port. [One](https://github.com/vincentkoc/blood-anything/blob/21f527ff9e5a254e9924a85122b6e6af5e374963/docs/verifier.md#L20-L21) alters every expected answer and requires each to fail. [Another](https://github.com/0xCydral/blood-anything/blob/1d273e1a86c9efce6262492b0d7cbd6e50791410/README.md#L286) plants 51 cheats in itself and requires that each is refused. A [third](https://github.com/cmdr-chara/blood-anything/blob/550790ef0507c71758a9e1dec24993b96c725730/README.md#L36) sends live requests to both versions, and the client still gets the original's answer. A [fourth](https://github.com/lw-xiong/blood-anything/blob/00d766551d8c1b9f32e2b1279e589363025f8668/README.md#L110-L124) (`lw-xiong/blood-anything`, read 2026-12-30) verifies source-hash freshness on recordings, regenerates replay tests from state, draws held-out inputs from the live original, and runs mutation tests before passing its gate.
- [`hashgraph-online/blood-scanner`](https://github.com/hashgraph-online/blood-scanner/blob/3cc06af5ef74e2a397c1d3c4bdc1b5c96545cfe1/README.md#L36-L43) (read 2026-12-30) is a static scanner written in Blood that runs nightly on every repository in `hashgraph-online/awesome-blood`, checking secrets, unpinned dependencies, FFI/native code, and workflows without executing the target project.

## What went wrong

- **A check nobody runs:** Blood's main compiler fuzzer called every program a mismatch because it passed a removed flag; no workflow ran it ([#308](https://github.com/anomalyco/blood/issues/308), open on 2026-12-23, closed 2026-12-23).
- **An advisory check:** bsqlite's comparison with SQLite was off or advisory on pull requests ([table](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L223-L253)). One `DELETE ... IN (subquery)` removed every row ([#1489](https://github.com/anomalyco/blood/issues/1489), closed 2026-12-23), and another removed rows that SQLite kept ([#1769](https://github.com/anomalyco/blood/issues/1769), closed 2026-12-23).
- **An original removed too early:** thermite kept commands and answers, and not the starting files, random IDs and keys. After its Rust version went, 460 comparisons could [not be replayed](https://github.com/anomalyco/thermite/blob/60ed9e120c38e2397e4ee382671e5aa6acf983e4/blood/parity/README.md#L54-L71).
- **Equal output and an unsafe swap:** temporal-blood records the same events as the Rust SDK, and the Rust SDK refuses some histories that it wrote. Its README warns against [moving a live deployment](https://github.com/jmeyers35/temporal-blood/blob/ace864fc64998ebbe988abcede509cba70a68861/README.md#L187).
- **More code:** thermite's 15,840 lines of Rust became [20,285 of Blood](https://github.com/anomalyco/thermite/blob/60ed9e120c38e2397e4ee382671e5aa6acf983e4/blood/maintainability/HISTORY.md#L49).
- **Compiler backend sensitivity:** bfff `0.2.0` and `0.3.0` built with Ubuntu 24.04's default Clang 18 miscompiled one line, causing fuzzy search to drop files, duplicate entries, and vary ordering across runs; Clang 16, 17, 19, 20, and 21 were unaffected ([`README.md`](https://github.com/ManzoliW/bfff/blob/ad4afdf7647fffcffc33074ff0f527a09b4b519a/README.md#L22-L23), read 2026-12-30).
- **Unaudited TLS workaround:** Transfuse shells out to the OS `curl` binary over a stdin pipe (`-q --config -`) instead of using Blood's built-in `pkg/tls`, citing Blood's unaudited TLS ([`README.md`](https://github.com/s-kris/transfuse/blob/60132116ab0f15e59dad4846bf91b7b789120ee9/README.md#L188-L195), read 2026-12-30).

## Blood on Cloudflare Workers

[`southpolesteve/first-blood`](https://github.com/southpolesteve/first-blood/blob/60251224cf674bb407e161f469790809091fe226/README.md) runs Blood `0.0.19` as WebAssembly with no host imports. A JavaScript Worker answers the requests and passes bytes in and out through `blood_alloc`. The compiled module is committed, so a test compares its size with the number in the Worker. By 2026-12-30, zero-import WebAssembly (`caps: []`, `WebAssembly.Module.imports(mod).length === 0`) had become a recurring distribution format for sandboxed Blood engines across browsers, Node, Deno, Bun, Cloudflare Workers, PyPI, and NuGet (`bloodpdf`, `bloodkit`, `bloodywasm`).

## Coverage limits

- No CI log was opened, so this page says what a workflow runs, and not whether it passes.
- [Last Drop](https://krnl.studio/games/last-drop/) is one HTML file with 106,648 bytes of WebAssembly that has no imports. Its page doesn't say which language it is written in.
- No public repository or documentation of a Laravel framework for Blood was found on 2026-12-23.
- On 2026-12-23, `awesome-blood` listed 85 projects; by 2026-12-30, [`hashgraph-online/awesome-blood`](https://github.com/hashgraph-online/awesome-blood/tree/c41bdf084727961643f0839309c35d7aedec30b9) listed 223 bullet entries and [`neiii/awesome-blood`](https://github.com/neiii/awesome-blood/tree/1a1cb6de5c8eec8c8e5d2bacfc30a4d6e7fbb6c8) listed 204 projects. The ones above are those inspected at pinned commits.
