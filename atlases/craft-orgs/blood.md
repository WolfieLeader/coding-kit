# Blood (`blood-lang.org` / `anomalyco/blood`)

Facts gathered on 2026-12-18 from `https://blood-lang.org/`, `https://github.com/anomalyco/blood`, and the public Blood-authored repositories `anomalyco/thorn`, `anomalyco/casket`, and `anomalyco/bpack`. The compiler came out on 2026-12-22, and the `0.0.19` section is about it. The `thorn` section was read again on 2026-12-26. Compiler releases `0.0.24` to `0.0.28` were read on 2026-12-30, and `0.0.29`, `0.0.30` and tracked issue statuses on 2027-01-01. What other programs were rewritten in Blood is in [blood-ports.md](blood-ports.md).

## Compiler releases 0.0.29 and 0.0.30 (2027-01-01)

Sources: `anomalyco/blood` tags [`v0.0.29`](https://github.com/anomalyco/blood/tree/e81cbcb1b714fe58b5f7105029795fb684385674) (2026-12-31, 20:45 UTC) and [`v0.0.30`](https://github.com/anomalyco/blood/tree/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309) (2027-01-01, 02:42 UTC), their release notes, `UPGRADE.md`, `api-diff.txt` and `SHA256SUMS.txt`. The macOS arm64 build of `0.0.30` was run. The repository had `34,576` stars.

- **Size of the change:** `0.0.29` lists 193 removed, 182 changed and 545 added signatures, and `0.0.30` lists none. `0.0.29` ships 365 migration rules for `blood rewrite`, 103 that rename and 262 that only tell. The `0.0.30` Unix archives are 130.7 to 136.2 MB and the Windows `.zip` is 117.2 MB. Both releases still say "early pre-alpha", with unaudited cryptography and TLS.
- **Oldest pin (`0.0.30`):** a project whose `toolchain` is older than `0.0.30` is refused with exit code 2. `BLOOD_TOOLCHAIN=local` runs one command anyway ([`UPGRADE.md`](https://github.com/anomalyco/blood/releases/download/v0.0.30/UPGRADE.md)).
- **Clang (`0.0.30`):** Linux arm64 and macOS arm64 need Clang 18, or Apple Clang 17. Linux x86-64 and Windows stay at Clang 16. Debian 12 has no `clang-18`, so the notes name `clang-19` ([release notes](https://github.com/anomalyco/blood/releases/tag/v0.0.30)).
- **Ownership (`0.0.30`):** a borrowed local can't get a new value while a borrow of a slot in it is in use. A function can't return or store a `view buf<T>` of a borrowed local.
- **`@sealed` (`0.0.29`):** closes a trait, a service or a struct. Other packages can't implement it, provide a layer for it, or build and take apart its values ([release notes](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/releases/v0.0.29.md#L10-L12)).
- **`std.Log.Sim` (`0.0.29`):** keeps log lines and spans in memory, so that a test can read them ([release notes](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/releases/v0.0.29.md#L35-L37)).
- **RSA and ECDSA (`0.0.29`):** `crypto.Crypto` and `crypto.awslc` got nine operations for RSA, P-256 and P-384. `crypto.Unaudited` answers `Error.Unsupported` for them ([release notes](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/releases/v0.0.29.md#L62-L64)).
- **`std.url.QueryParams` (`0.0.29`):** reads a query string by name, with `get`, `get_all` and `entries` ([`std/url/query_params.blood`](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/std/url/query_params.blood)).
- **`jwt` (`0.0.29`):** `Validation.audience` is an `AudiencePolicy`, `.Absent` unless the program sets it. `require_aud` is gone ([`pkg/jwt/types.blood`](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/pkg/jwt/types.blood#L513-L526)).
- **Brackets in `sql` (`0.0.29`):** `and_all`, `or_all`, `where_all` and `where_any` put brackets around the whole group, so a test that compares the exact SQL changes ([`UPGRADE.md`](https://github.com/anomalyco/blood/releases/download/v0.0.29/UPGRADE.md)).
- **`blood lint` (`0.0.29`):** the table has 85 ordinals, 79 of them active: 25 warnings and 60 advice. Of the 15 new rules, 11 need `{"lexicon": true}` and 3 need `{"blood_repo": true}`. `omitted_default_field` needs neither. `0.0.30` changed none ([`compiler/lint/types.blood`](https://github.com/anomalyco/blood/blob/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/compiler/lint/types.blood#L111)).
- **Issues:** [#717](https://github.com/anomalyco/blood/issues/717), [#917](https://github.com/anomalyco/blood/issues/917) and [#1482](https://github.com/anomalyco/blood/issues/1482) are still open. The programs of the first two still give the wrong result on `0.0.30`.

## Compiler releases 0.0.27 and 0.0.28 (2026-12-30)

Sources: `anomalyco/blood` tags [`v0.0.27`](https://github.com/anomalyco/blood/tree/635fdfc3b31d20361847ba01d5da6d3fd8193937) and [`v0.0.28`](https://github.com/anomalyco/blood/tree/c3b7430d145ebedb7248e0b92a86780d14c8c211), both published on 2026-12-30 (03:19 and 09:29 UTC), their release notes, `UPGRADE.md`, `api-diff.txt` and `SHA256SUMS.txt`. The macOS arm64 build of `0.0.28` was run. The repository had `25,446` stars.

- **Size of the change:** `0.0.27` lists 41 removed, 297 changed and 757 added signatures, and `0.0.28` lists 4, 3 and 46. The `0.0.28` Unix archives are 144.5 to 149.7 MB and the Windows `.zip` is 129.4 MB. Both releases still say "early pre-alpha", with unaudited cryptography and TLS.
- **TLS and cryptography in `needs` (`0.0.27`):** `http`, `grpc`, `otel.grpc`, `pg`, `redis` and `ui.terminal` now need `tls.Tls`. `jwt` signing and verification and the `pg` login need `crypto.Crypto`. The program picks the backend once, in `main` or a test. The new layer `tls.Disabled` refuses every TLS call ([release notes](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/releases/v0.0.27.md#L12-L18)).
- **AWS-LC instead of OpenSSL (`0.0.28`):** `crypto.awslc` and `tls.awslc` replace `crypto.openssl` and `tls.openssl`, which ran on Linux only. They link static archives of AWS-LC `v5.19.0` and Argon2 `20190702` for eight targets: Linux x64 and arm64, macOS arm64 and x64, Windows x64, iOS arm64 and its simulator, and Android arm64. `tls.awslc` is a TLS 1.3 client and server. The bindings are unaudited and claim no FIPS validation ([`pkg/crypto/awslc/README.md`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/pkg/crypto/awslc/README.md#L3-L6)). `pkg/quic` still uses OpenSSL.
- **`Ffi.archives` (`0.0.27`):** a package names one prebuilt native archive per target, with its URL and SHA-256. Blood downloads only the archive of the target it builds, and checks the hash before it unpacks ([`pkg/crypto/awslc/package.blood`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/pkg/crypto/awslc/package.blood#L32-L73)). `--frozen`, `--offline` and `BLOOD_OFFLINE=1` download nothing.
- **Grants name their source (`0.0.27`):** a root `Grant` needs `source: .Blood` or `source: .Git { url, path? }`. `bsqlite` and `sql.sqlite` now need the `.Random` capability.
- **Package catalog:** 128 entries, up from 119. `0.0.27` added eight under `pkg/mcp/`: `client`, `testing`, `http`, `oauth`, `process`, `skills`, `events` and `tasks`. `mcp` and `mcp.stdio` were there before.
- **Fonts and Parquet (`0.0.27`):** [`pkg/text/font/README.md`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/pkg/text/font/README.md) reads TrueType and OpenType files with `caps: []`, no FFI and no `unsafe`. [`pkg/parquet/README.md`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/pkg/parquet/README.md) gained a writer beside its reader.
- **Linear values in `std.Box` (`0.0.27`):** `Box<T: ?Discard>` holds a value that must be used up, and `into_inner` moves it out ([`std/mem/box.blood`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/std/mem/box.blood)). Service operations can have default parameters.
- **`blood-lint.json`:** since `0.0.27`, the naming rules for `std/` and `pkg/` need `{"lexicon": true}`, and the path rules for Blood's own repository need `{"blood_repo": true}` ([`docs/style.md`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/docs/style.md#L216)). In `0.0.28`, `banned_knob_name` also reports the suffixes `Ctx`, `Ctrl` and `Err`. The table still has 70 ordinals, 64 of them active ([`compiler/lint/types.blood`](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/compiler/lint/types.blood)).
- **Changes without a compile error (`0.0.27`):** `http.serve_file` answers 404 for a path with a dot-prefixed part. A redirect to another origin no longer gets stripped sensitive headers back. A `wasm32` instance refuses calls after a trap ([release notes](https://github.com/anomalyco/blood/blob/c3b7430d145ebedb7248e0b92a86780d14c8c211/releases/v0.0.27.md#L100-L116)).
- **Issues:** [#717](https://github.com/anomalyco/blood/issues/717), [#917](https://github.com/anomalyco/blood/issues/917) and [#1482](https://github.com/anomalyco/blood/issues/1482) are still open.

## Public Blood code, counted by `blood-watch`

Source: [`anomalyco/blood-watch`](https://github.com/anomalyco/blood-watch/tree/405932fd8ca80c6b254bff035e17442fb6856058), a tracker by `anomalyco` that finds public repositories through GitHub, and counts a `.blood` file that several repositories share once.

| Snapshot | Repositories | Owners | `.blood` lines, shared files once | Files, shared once |
| --- | ---: | ---: | ---: | ---: |
| 2026-12-24 ([committed](https://github.com/anomalyco/blood-watch/blob/405932fd8ca80c6b254bff035e17442fb6856058/data/snapshots/2026-12-24.json)) | 1,362 | 878 | 41,476,000 | 134,971 |
| 2026-12-30, 09:18 UTC ([live data](https://blood-watch.kit-langton.workers.dev/data/latest.json)) | 4,966 | 3,065 | 162,503,693 | 518,188 |

- On 2026-12-30, shared files were 53,800,784 of 216,304,477 lines. `anomalyco/blood` had 4,768,945 lines, and 15 other `anomalyco` repositories had 1,536,920.
- Of the 4,966 repositories, 4,634 were created after the compiler came out.

## `bandage`: a linter that doesn't compile

Source: [`anveld-dev/bandage`](https://github.com/anveld-dev/bandage/tree/f55bd287b3ea0f811ecdce379df4c20d2ca9ae05) `0.3.0` for Blood `0.0.26` (`76` stars, MIT, 80,533 lines of Blood), read on 2026-12-30 and not run. The speeds are its own.

| | `blood lint` `0.0.28` | `bandage` `0.3.0` | [`kits/blood`](../../kits/blood/RULES.md) in this repository |
| --- | --- | --- | --- |
| **Looks for** | Correctness, style and speed | The same 64 rules, plus dead code, unused dependencies, import cycles, repeated code and high complexity | 36 checks for SQL, web, secret and shutdown mistakes |
| **Reads** | Typed code | Source text, also when the project doesn't compile | Source text and SQL |
| **Fixes** | `--fix` | `--fix`, tried on a copy with `blood check` first | None |
| **Settings** | `blood-lint.json` | `bandage.toml`, and reads `blood-lint.json` | `--allow check` or `--allow check:file` |

- **No shared rules:** none of the 92 rule names in [`src/rules.blood`](https://github.com/anveld-dev/bandage/blob/f55bd287b3ea0f811ecdce379df4c20d2ca9ae05/src/rules.blood) is one of the kit's 36.
- **Same findings as Blood:** on the sources of Blood `0.0.26`, `bandage` matched all 22,223 findings of `blood lint` ([`README.md`](https://github.com/anveld-dev/bandage/blob/f55bd287b3ea0f811ecdce379df4c20d2ca9ae05/README.md#L49-L51)).
- **Speed:** there, after an edit, `bandage` took 358 ms and `blood lint` 60.94 s. With nothing changed, `blood lint` was faster, at 61.7 ms ([`docs/benchmarks.md`](https://github.com/anveld-dev/bandage/blob/f55bd287b3ea0f811ecdce379df4c20d2ca9ae05/docs/benchmarks.md#L13-L17)).

## Compiler releases 0.0.24 to 0.0.26 (2026-12-30)

Sources: `anomalyco/blood` tags [`v0.0.24`](https://github.com/anomalyco/blood/tree/41b020de0f8213cccfbd1d538d937ca0eb4b9c1a) (2026-12-26), [`v0.0.25`](https://github.com/anomalyco/blood/tree/427981f4d5a53da52eaa1f70b75170bd23c2de46) (2026-12-27), and [`v0.0.26`](https://github.com/anomalyco/blood/tree/5e39bf1df33b6f948a10ad29dc8060682bf0233d) (2026-12-28), their GitHub Releases (`UPGRADE.md` and `SHA256SUMS.txt`), and repository metadata (`22,903` stars on 2026-12-30, up from `2,451` on 2026-12-18).

- **Archives & platforms:** `v0.0.21` added experimental Windows x86-64 `.zip` archives alongside Linux x86-64, Linux arm64, and macOS arm64 `.tar.gz` archives. In `v0.0.26`, the three Unix tarballs are 139.7 to 144.2 MB compressed (Windows `.zip` 127.5 MB), shipped with `UPGRADE.md`, `api-diff.txt`, `api-sigs.tar.gz`, and `SHA256SUMS.txt`.
- **Release cadence:** `v0.0.24` shipped breaking ownership, lint, HTTP, and stdlib changes; `v0.0.25` was a targeted patch release on `v0.0.24` with no new breaking changes (fixing five regressions including loop-body `view_escapes` in `#8147`, cold-check performance in `#8148`, `test_caps` for `test_deps` derives in `#8143`, ThinLTO cold trap globals in `#8352`, and batched layout demands in `#8367`); `v0.0.26` raised the minimum checkout pin to `0.0.26`, bumped `CACHE_FORMAT` to 43, dropped `blood daemon`/`BLOOD_DAEMON*` (`#9314`) and `bytes.Writer` (`#8654`), rejected undeclared package references (`#8925`) and external imports of `internal/` packages (`#8533`), and changed `wyhash`/`WyHash` digests on non-zero input.
- **Automated migrations (`blood rewrite`):** `v0.0.23` introduced surface passes (`blood rewrite --pass`); `v0.0.24` added versioned release migrations (`blood rewrite --to 0.0.24 --from 0.0.23`, `#6254`), typed `.Replace` rules (`#6641`), and a `leading-dot` pass (`#6848`), shipping 135 rules (57 `.Rename`, 78 `.Note`) for `0.0.23 -> 0.0.24`. `v0.0.26` added `--pass drop-batches` and `to-0.0.26.blood`.
- **Silent pattern-binding rule (`#7118`):** in `v0.0.26`, `{ CONST }` shorthand in struct and variant patterns (`match`, `is`, `let`, `catch`, `quote`) always binds a new local variable named `CONST` instead of matching an in-scope `const` or unit variant. Matching a constant or unit variant requires explicit `{ CONST: CONST }` ([PR #7118](https://github.com/anomalyco/blood/pull/7118)).
- **Swappable TLS and cryptography (`tls.Tls`, `crypto.Crypto`):** `v0.0.26` added sans-I/O client `tls.Tls` with an issuer-checked linear `Conn` handle ([`pkg/tls/service.blood`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/pkg/tls/service.blood)) and capability-free (`caps: []`) `crypto.Crypto` ([`pkg/crypto/README.md`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/pkg/crypto/README.md)). Neither declares a `default` layer or belongs to `std.sys.Host`: entry points must wire an explicit backend (`tls.Unaudited`/`crypto.Unaudited`, or the new Linux-only OpenSSL 3.0+ FFI backends [`pkg/tls/openssl`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/pkg/tls/openssl/README.md) and [`pkg/crypto/openssl`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/pkg/crypto/openssl/README.md), which require `allow_ffi: true` and do not fall back to unaudited pure Blood). [`SECURITY.md`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/.github/SECURITY.md#L36-L48) at `v0.0.26` still classifies `std.crypto`, `pkg/tls`, `pkg/jwt`, and related crypto packages as early pre-alpha and unaudited, and recommends Caddy, nginx, HAProxy, Cloudflare, or an audited native library for production TLS. `std.crypto` types gained redacted JSON and `Show` output in `v0.0.26`.
- **HTTP client error surface (`http.RequestError.PrivateAddress`):** `v0.0.24` removed `http.Pool` and `http.FetchRequest` (`#6157`) and added `http.RequestError.PrivateAddress { host, addr }` ([`pkg/http/client/error.blood`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/pkg/http/client/error.blood#L31-L36)) for resolved non-global (RFC 6890) addresses rejected when private IPs are disallowed (non-retryable).
- **Offline package catalog (`blood pkg search`):** `v0.0.26` added `blood pkg search` ([`compiler/drive/packages/search.blood`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/compiler/drive/packages/search.blood)) to search the embedded first-party package catalog offline (91 subdirectories under `pkg/` at `v0.0.26`) and added automatic dependency fetching. There is still no central third-party registry; community catalogs [`hashgraph-online/awesome-blood`](https://github.com/hashgraph-online/awesome-blood/tree/c41bdf084727961643f0839309c35d7aedec30b9) (223 bullet entries on 2026-12-30) and [`neiii/awesome-blood`](https://github.com/neiii/awesome-blood/tree/1a1cb6de5c8eec8c8e5d2bacfc30a4d6e7fbb6c8) (204 projects on 2026-12-30) index public packages.
- **`blood lint` inventory changes:** [`compiler/lint/types.blood`](https://github.com/anomalyco/blood/blob/5e39bf1df33b6f948a10ad29dc8060682bf0233d/compiler/lint/types.blood#L106-L187) at `v0.0.26` holds 70 `RULE_META` ordinals (25 warnings, 45 advice), up from 60 in `0.0.19`–`0.0.23`:
  - **10 added rules:** two warnings — `bare_interp_access` (unbraced `"$user.name"` or `"$items[0]"` interpolation holes) and `diverging_binary_operand` (binary operations with a diverging operand such as `a ?? return b * c`) — plus eight opt-in compiler-repo advice rules (`cache_key_domain_literal`, `cache_key_duplicate_domain`, `cache_key_push_str_in_hash`, `cache_key_raw_blake3`, `cache_key_silent_some_pack`, `cache_key_sort_in_hash`, `cache_key_truncated_digest`, `cache_key_zero_hash_in_hash`, gated on `{"cache_keys": true}`).
  - **5 newly retired ordinals** (kept in `RuleId` only for append-only wire stability, joining `silent_vec_append` for 6 retired ordinals and 64 active rules): `is_and_fallthrough` (retired in `v0.0.24`), `indexed_for_mut`, `ui_paired_open_end`, `ui_hoisted_style`, and `ui_empty_button_box`.
  - **JSON and config strictness (`v0.0.24`):** `blood lint --json` emits `schema_version: 1` with `findings` instead of `diagnostics`, and unknown keys in `blood-lint.json` exit 2.
- **Tracked issue status (checked 2026-12-30):** [#717](https://github.com/anomalyco/blood/issues/717) (last-use `Vec`/`Bytes` free before C reads pointer), [#917](https://github.com/anomalyco/blood/issues/917) (`f(v, g(mut v))` aliasing), and [#1482](https://github.com/anomalyco/blood/issues/1482) (no lint for predictable-hash `Map`/`Set` on untrusted input) remain open. [#308](https://github.com/anomalyco/blood/issues/308) and [#1769](https://github.com/anomalyco/blood/issues/1769) were closed on 2026-12-23.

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
