# Programs rewritten in Blood

Dated facts about 17 programs that were rewritten from another language, or to it, and how each shows that it behaves like the original.

An atlas holds facts only. It makes no recommendation and records no decision.

## Snapshot

- Date: 2026-12-23, one day after Blood `0.0.19` made the compiler public. Each repository was read at the commit linked below.
- The counts, pass rates and speeds are the projects' own. None was run again here.
- Lines are those of the tracked `.blood` files, with blanks, comments, tests and generated code.

## What each compares itself with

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

## How differences are recorded

- **A list with a reason per line:** Blood's TLS tests hold `xfail.tsv` and `skips.tsv`, each line with a reason and a direction (accepts too much, or refuses too much). The run [exits 1](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/tls-limbo/README.md#L116-L120) when a listed case starts to pass, or a line matches nothing.
- **"Unsupported" apart from "passed":** bsqlite's runner sorts results into pass, unsupported, wrong result, wrong error, crash and timeout. Only an explicit message counts as [unsupported](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L130-L139).
- **In the README:** bsed lists five differences, "all of it on purpose". Two of them are cases where GNU sed 4.9 breaks a character or crashes.
- **Bugs found in the original:** uap-go reports Roku players as [Mac OS X](https://github.com/Siemko/uap-blood/blob/63da48a389ea7472069527cd31a95c384b9ccb68/README.md#L48-L52), and naga drops digits of long [hexadecimal floats](https://github.com/Joseluk/bgpu/blob/1a982de5dfd12269c511155e347de4b1f748c0bf/pkg/bnaga/README.md#L25-L27).

## How a check is checked

- Each bsqlite fuzzer first has to catch a [planted crash](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L31-L46), and the crash simulator has to fail when `sync` is [dropped on purpose](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L193-L214).
- rebound adds the same two mistakes to both languages. A file read in a pure function: Blood's check refuses it, and Rust's accepts it. A needless buffer copy: both checks accept it, and [only the tests catch it](https://github.com/kkondaurov/rebound/blob/dda98ede495e9864e20ffb2e3a3846547a121692/rust/compare/data/guards.json).
- Three tools named `blood-anything` compare a function in another language with its port. [One](https://github.com/vincentkoc/blood-anything/blob/21f527ff9e5a254e9924a85122b6e6af5e374963/docs/verifier.md#L20-L21) alters every expected answer and requires each to fail. [Another](https://github.com/0xCydral/blood-anything/blob/1d273e1a86c9efce6262492b0d7cbd6e50791410/README.md#L286) plants 51 cheats in itself and requires that each is refused. The [third](https://github.com/cmdr-chara/blood-anything/blob/550790ef0507c71758a9e1dec24993b96c725730/README.md#L36) sends live requests to both versions, and the client still gets the original's answer.

## What went wrong

- **A check nobody runs:** Blood's main compiler fuzzer calls every program a mismatch, because it passes a flag that was removed. No workflow runs it ([#308](https://github.com/anomalyco/blood/issues/308), open).
- **An advisory check:** bsqlite's comparison with SQLite is off or advisory on pull requests ([table](https://github.com/anomalyco/blood/blob/a8c7ce6ff357d75f3cebb35ce35b2744b13e9bd6/tools/bsqlite-trust/README.md#L223-L253)). One `DELETE ... IN (subquery)` removed every row ([#1489](https://github.com/anomalyco/blood/issues/1489), closed 2026-12-23), and another removes rows that SQLite keeps ([#1769](https://github.com/anomalyco/blood/issues/1769), open).
- **An original removed too early:** thermite kept commands and answers, and not the starting files, random IDs and keys. After its Rust version went, 460 comparisons could [not be replayed](https://github.com/anomalyco/thermite/blob/60ed9e120c38e2397e4ee382671e5aa6acf983e4/blood/parity/README.md#L54-L71).
- **Equal output and an unsafe swap:** temporal-blood records the same events as the Rust SDK, and the Rust SDK refuses some histories that it wrote. Its README warns against [moving a live deployment](https://github.com/jmeyers35/temporal-blood/blob/ace864fc64998ebbe988abcede509cba70a68861/README.md#L187).
- **More code:** thermite's 15,840 lines of Rust became [20,285 of Blood](https://github.com/anomalyco/thermite/blob/60ed9e120c38e2397e4ee382671e5aa6acf983e4/blood/maintainability/HISTORY.md#L49).

## Blood on Cloudflare Workers

[`southpolesteve/first-blood`](https://github.com/southpolesteve/first-blood/blob/60251224cf674bb407e161f469790809091fe226/README.md) runs Blood `0.0.19` as WebAssembly with no host imports. A JavaScript Worker answers the requests and passes bytes in and out through `blood_alloc`. The compiled module is committed, so a test compares its size with the number in the Worker.

## Coverage limits

- No CI log was opened, so this page says what a workflow runs, and not whether it passes.
- [Last Drop](https://krnl.studio/games/last-drop/) is one HTML file with 106,648 bytes of WebAssembly that has no imports. Its page doesn't say which language it is written in.
- No public repository or documentation of a Laravel framework for Blood was found.
- The awesome-blood list names 85 projects. The ones above are those read.
