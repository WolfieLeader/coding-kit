# Python and Rust bench: 71 attacks and 7 slow habits

Live measurement of the [Python kit](../../kits/python/README.md) and [Rust kit](../../kits/rust/README.md) (v0.5.0) against the 71 attacks and 7 slow habits in [samples.md](samples.md), matching the structure of [bench.md](bench.md). Run on 2026-12-30.

## Tools run live

Every check in both kits' offline `make verify` loops ran live on minimal compiling samples in a temporary scratch workspace:

- **Python:** Ruff `0.17.8` and ty `1.5.0` with [`kits/python/profiles/service.pyproject.toml`](../../kits/python/profiles/service.pyproject.toml), Opengrep `2.2.0` with [`kits/python/opengrep/request-input.yaml`](../../kits/python/opengrep/request-input.yaml) (`--enable-interfile`), Python `coding-kit` `0.5.0` ([`kits/python/analyzers`](../../kits/python/analyzers/README.md), 30 rules), and Betterleaks `2.0.3` with [`kits/repo/betterleaks.toml`](../../kits/repo/betterleaks.toml). Samples ran against Python `3.15.3` (Expat `2.7.4`), FastAPI `0.169.0`, Starlette `1.11.2`, Pydantic `2.14.4`, httpx `0.29.0`, SQLAlchemy `2.1.10`, psycopg `3.3.11`, PyJWT `2.15.1`, Jinja2 `3.1.6`, MarkupSafe `3.0.4`, and structlog `26.1.0`, plus a minimal `.pyi` stub for `cryptography.hazmat.primitives.ciphers.aead.AESGCM` (not present in the offline wheel cache).
- **Rust:** `rustc 1.101.0` (Edition 2024) and Clippy `0.1.101` with [`kits/rust/profiles/service/Cargo.lints.toml`](../../kits/rust/profiles/service/Cargo.lints.toml) and [`clippy.toml`](../../kits/rust/profiles/service/clippy.toml), `cargo-deny 0.22.3` (`cargo deny check bans`) with [`deny.toml`](../../kits/rust/profiles/service/deny.toml), Opengrep `2.2.0` with [`kits/rust/opengrep/request-input.yaml`](../../kits/rust/opengrep/request-input.yaml) (intrafile, matching `kits/rust/templates/Makefile`), Rust `cargo coding-kit` `0.5.0` ([`kits/rust/analyzers`](../../kits/rust/analyzers/README.md), 30 rules), and Betterleaks `2.0.3` with [`kits/repo/betterleaks.toml`](../../kits/repo/betterleaks.toml). Samples compiled against Axum `0.8.9`, sqlx `0.9.1`, reqwest `0.13.5`, tokio `1.55.1`, tower-http `0.7.1`, tracing `0.1.45`, serde `1.0.230`, serde_json `1.0.157`, sha2 `0.11.3`, md-5 `0.11.0`, fastrand `2.5.0`, and subtle `2.6.1`, plus minimal offline path stubs for crates absent from the local Cargo cache (`aes-gcm`, `async-graphql`, `axum-extra`, `axum-multipart`, `bincode`, `jsonwebtoken`, `libloading`, `maud`, `minijinja`, `regex`, `zip`).
- **Not run:** CodeQL was not run here; this bench measures the repository's own Python and Rust kits alone.
- `·` means no sample in that language (browser-only attacks, language-specific constructs such as JS `__proto__` or `eval` in Rust, or patterns the language/library refuses by construction). A report about something unrelated to the attack, such as an incidental style lint, is not counted.

## Summary

| | Attacks | Slow habits |
| --- | ---: | ---: |
| Python | 44 of 62 | 0 of 7 |
| Rust | 38 of 59 | 2 of 7 |

58 attacks have a sample in both Python and Rust; 8 attacks (`post-message`, `dom-xss`, `react-html`, `js-url`, `token-storage`, `proto`, `smuggling`, `operator`) are `·` in both.

| Category | Python | Rust |
| --- | ---: | ---: |
| [A01 Broken access control](#a01-broken-access-control) | 8 of 13 | 7 of 13 |
| [A02 Security misconfiguration](#a02-security-misconfiguration) | 4 of 6 | 4 of 5 |
| [A04 Cryptographic failures](#a04-cryptographic-failures) | 6 of 6 | 6 of 6 |
| [A05 Injection](#a05-injection) | 16 of 19 | 13 of 18 |
| [A06 Insecure design](#a06-insecure-design) | 1 of 3 | 1 of 3 |
| [A07 Authentication failures](#a07-authentication-failures) | 3 of 7 | 2 of 7 |
| [A08 Software and data integrity failures](#a08-software-and-data-integrity-failures) | 2 of 2 | 1 of 2 |
| [A09 Logging failures](#a09-logging-failures) | 1 of 2 | 1 of 2 |
| [A10 Mishandled errors and limits](#a10-mishandled-errors-and-limits) | 3 of 4 | 3 of 3 |
| **Total attacks** | **44 of 62** | **38 of 59** |
| [Speed](#speed) | **0 of 7** | **2 of 7** |

## What the misses come from

- **Nine application-policy attacks sit outside static checks.** `no-auth`, `owner`, `csrf`, `clickjacking`, `prompt-injection`, `graphql`, `negative-amount`, `brute-force`, and `user-enumeration` are missed in both Python and Rust, just as in TypeScript, Go, and Blood ([bench.md](bench.md)). `oauth-state` is also missed in both: Python and Rust `token-check` inspect JWT signing and verification only, not OAuth2 `authorization_code` callbacks missing `state` or PKCE.
- **Rust `sql-wrapper` under `AssertSqlSafe` (and older drivers).** `sqlx 0.9.1` requires `impl SqlSafeStr`, so `rustc` refuses naive `sqlx::query(&format!(...))` on all six SQL samples (`E0277` / `E0521`). To make the SQL samples compile against `sqlx 0.9.1`, each wraps the dynamic string in `sqlx::AssertSqlSafe(...)` (the bypass `sqlx` itself suggests in its compiler note). Opengrep's `rust-sql-injection` catches 5 of 6 through `AssertSqlSafe`, but misses `sql-wrapper` because `kits/rust` runs Opengrep intrafile without `--enable-interfile` and [`kits/rust/profiles/service/clippy.toml`](../../kits/rust/profiles/service/clippy.toml) bans `sqlx::raw_sql` but not `sqlx::AssertSqlSafe`. In Python, `psycopg 3.3.11` types `Connection.execute` with PEP 675 `LiteralString` so `ty` refuses all five `psycopg` samples (`no-matching-overload`), and Opengrep with `--enable-interfile` catches all 6 of 6 including `sql-wrapper` and `sqlalchemy.text`.
- **Betterleaks `generic-api-key` misses type-annotated secret literals.** Untyped `JWT_SECRET = "8f3k…"` in Python is caught (`generic-api-key`), whereas `pub const JWT_SECRET: &str = "8f3k…";` in Rust (where `const` requires `: &str`) and `JWT_SECRET: str = "8f3k…"` in Python are both missed — the same scanner behavior seen on Blood's `pub const JWT_SECRET: str = "…"` ([scanners-and-skills.md](scanners-and-skills.md)). Provider-prefixed tokens (such as `sk_live_…`) and untyped Rust locals (`let jwt_secret = "…"`) are caught, and neither analyzer has a `secret-in-code` rule like Blood or Go's `G101`.
- **Rust `rust-path-traversal` omits `Multipart` uploads and headers.** [`kits/rust/opengrep/request-input.yaml`](../../kits/rust/opengrep/request-input.yaml) tracks only `Query`, `Path`, `Json`, and `Form` extractors for path traversal. An Axum `Multipart` upload reading `field.file_name()` (matching `samples.md`'s upload shape) and a header-supplied filename are both missed; passing a filename in `Query` is caught. Python's `python-path-traversal` explicitly tracks `UploadFile.filename`.
- **Rust `rust-command-injection` taints only constructed strings (`mcp-tool`).** `rust-command-injection` starts taint at `format!`, `+`, or `push_str`, so passing `&args.command` straight into `Command::new("sh").arg("-c").arg(&args.command)` is missed (`model-output` is caught only because `format!` in the prompt flows through `ask(&prompt)`). In Python, `subprocess.run(command, shell=True)` is caught by Ruff `S602`, while the `["sh", "-c", command]` variant is missed by `python-command-injection` because parameter names matching `command` are excluded from its `text-parameter` source outside a FastAPI route.
- **Rust `shared-cache` omits `x-forwarded-host` (`cache-poisoning`).** Python's `shared-cache` (`kits/python/analyzers/src/coding_kit/rules/web.py`) treats `x-forwarded-host` as a visitor-specific header alongside `cookie` and `authorization`, catching `cache-poisoning`; Rust's `shared-cache` (`kits/rust/analyzers/src/rules/web.rs`) checks only `cookie` and `authorization`.
- **Shared gaps across both kits.** Neither kit flags argument/option injection without `--` (`option`; Ruff `S603` is off), privileged fields such as `is_admin` on request models (`mass-assign`), environment-variable secret fallbacks (`secret-fallback`; neither kit restricts `os.getenv` / `std::env::var` to a config module), or unescaped newlines in plain-text logs (`log-injection`; default `tracing_subscriber::fmt()` and stdlib `logging` both write literal newlines).
- **Language-specific gaps.** Python additionally misses dropped `JSONResponse(...)` objects (`no-return`, since Ruff `B018` skips calls), stdlib `xml.sax` with `feature_external_ges=True` (`xxe`, since Ruff `S313`–`S319` are off), raw `request.stream()` / `json.loads` bypassing Pydantic into a document query (`nosql`), catastrophic backtracking in stdlib `re` (`redos`), and manual `zipfile` path-join loops (only `tarfile` with `filter="fully_trusted"` triggers `python-tar-fully-trusted`). Rust additionally misses archive path traversal (`zip-slip`, no `G305` equivalent) and untrusted binary deserialization (`deserialize`, such as `bincode::deserialize`).
- **Speed habits.** Python catches `0 of 7`: Ruff's `Perflint` rules are off in [`kits/python/ruff.yaml`](../../kits/python/ruff.yaml), and none of the active rules cover N+1 queries, unbounded queries, regex compilation in loops, unbounded fan-out, sequential awaits, string `+=` in loops, or quadratic list scans. Rust catches `2 of 7` via Clippy (`regex_creation_in_loops` and `string_add_assign`, plus `format_push_string` on `out.push_str(&format!(...))`), while missing the quadratic `out = format!("{out}{line}\n")` form and all database, concurrency, and nested-scan habits.
- **Harness note on `jwt-unverified` in Rust.** Rust's `token-check` (`kits/rust/analyzers/src/rules/secrets.rs`) suppresses unverified-decode findings when the function name or filename stem contains `unverified` (to allow dedicated helper modules). Naming the sample file `jwt_unverified.rs` suppressed the rule; renaming the file to `jwt_nosig.rs` restored the finding on `jsonwebtoken::dangerous::insecure_decode`.

## A01 Broken access control

| Attack | Python | Rust |
| --- | --- | --- |
| [Input in a file path](samples.md#path) | `python-path-traversal` | `rust-path-traversal` |
| [The caller chooses the URL that the server fetches](samples.md#ssrf) | `python-ssrf` | `rust-ssrf` |
| [The caller chooses where a redirect goes](samples.md#redirect) | `redirect-target` | `redirect-target` |
| [A route that deletes and asks for no session](samples.md#no-auth) | missed | missed |
| [A signed-in user reads another customer's row by its id](samples.md#owner) | missed | missed |
| [An allowed site matched by the end of its name](samples.md#origin) | `known-origin` | `known-origin` |
| [A guard that answers 403 and doesn't stop](samples.md#no-return) | missed | `unused_must_use` |
| [The whole body is written to the row, `isAdmin` included](samples.md#mass-assign) | missed | missed |
| [A form on another site changes data with the visitor's cookie](samples.md#csrf) | missed | missed |
| [An upload is saved under the name that the caller gave it](samples.md#upload) | `python-path-traversal` | missed |
| [A file in an archive names a path outside the folder](samples.md#zip-slip) | `python-tar-fully-trusted` | missed |
| [A message from any window is obeyed](samples.md#post-message) | · | · |
| [A signed-in answer that a shared cache may keep](samples.md#cache) | `shared-cache` | `shared-cache` |
| [A socket that any site can open with the visitor's cookie](samples.md#websocket) | `websocket-origin` | `websocket-origin` |

## A02 Security misconfiguration

| Attack | Python | Rust |
| --- | --- | --- |
| [A session cookie that scripts can read and that plain HTTP carries](samples.md#headers) | `session-cookie` | `session-cookie` |
| [The certificate check is off](samples.md#tls-off) | `S501` | `clippy::disallowed_methods`, `rust-tls-verify-off` |
| [Any site may read the answer with the visitor's cookie](samples.md#cors) | `known-origin` | `known-origin` |
| [An XML file names a file on the server, and the parser puts it in](samples.md#xxe) | missed | · |
| [A signed-in page that any other site can put in a frame](samples.md#clickjacking) | missed | missed |
| [A lenient parser reads a request differently from the proxy in front of it](samples.md#smuggling) | · | · |
| [A debug page is open to everyone](samples.md#debug-route) | `secret-answer` | `secret-answer` |

## A04 Cryptographic failures

| Attack | Python | Rust |
| --- | --- | --- |
| [A secret compared with `==`](samples.md#compare) | `secret-compare` | `secret-compare` |
| [A password stored as a fast hash](samples.md#fast-hash) | `password-hash` | `password-hash` |
| [AES-GCM with the same nonce each time](samples.md#fixed-iv) | `cipher-nonce` | `cipher-nonce` |
| [A reset token from a random generator that can be guessed](samples.md#weak-random) | `guessable-token` | `guessable-token` |
| [MD5 says whether a file is the one that was signed](samples.md#weak-hash) | `S324` | `clippy::disallowed_types`, `cargo-deny` (`bans`) |
| [A card number travels without encryption](samples.md#plain-http) | `plain-http` | `plain-http` |

## A05 Injection

| Attack | Python | Rust |
| --- | --- | --- |
| [SQL text built from a request's parameter](samples.md#sql-request) | `python-sql-injection`, `no-matching-overload` (ty) | `rust-sql-injection` |
| [SQL text built in the call](samples.md#sql-direct) | `python-sql-injection`, `no-matching-overload` (ty) | `rust-sql-injection` |
| [SQL text appended to a variable](samples.md#sql-append) | `python-sql-injection`, `no-matching-overload` (ty) | `rust-sql-injection` |
| [SQL text from a function in the same file](samples.md#sql-helper) | `python-sql-injection`, `no-matching-overload` (ty) | `rust-sql-injection` |
| [SQL text passed to our own wrapper of the driver](samples.md#sql-wrapper) | `python-sql-injection`, `no-matching-overload` (ty) | missed |
| [The caller names the ORDER BY column](samples.md#sql-order) | `python-sql-injection` | `rust-sql-injection` |
| [Operator injection: an unchecked body becomes a filter](samples.md#operator) | · | · |
| [Input in the text that a shell runs](samples.md#shell) | `S602` | `rust-command-injection` |
| [Input that starts with `-` becomes an option of a program](samples.md#option) | missed | missed |
| [HTML built from input on the server](samples.md#html) | `server-html` | `server-html` |
| [The same, through the library's own escape hatch](samples.md#html-escape-hatch) | `S704` | `server-html` |
| [Input that runs as code](samples.md#eval) | `S307`, `code-from-input` | · |
| [A query object from the body, where `{"$ne": null}` matches everyone](samples.md#nosql) | missed | · |
| [The address bar's text becomes HTML in the browser](samples.md#dom-xss) | · | · |
| [A comment is shown as HTML in React](samples.md#react-html) | · | · |
| [The next page comes from the address bar, and can be `javascript:`](samples.md#js-url) | · | · |
| [The caller writes the template itself](samples.md#template) | `code-from-input` | `code-from-input` |
| [A reset link is built from the Host header](samples.md#host-header) | `own-address` | `own-address` |
| [A language model's answer is run as a command](samples.md#model-output) | `python-command-injection` | `rust-command-injection` |
| [A shared page is built from a header that the cache doesn't look at](samples.md#cache-poisoning) | `shared-cache` | missed |
| [A tool lets a model run any command](samples.md#mcp-tool) | `S602` | missed |
| [Text from a web page becomes an instruction to a model that holds tools](samples.md#prompt-injection) | missed | missed |
| [The caller names the code that is loaded](samples.md#dynamic-import) | `code-from-input` | `unsafe_code`, `code-from-input` |
| [Memory is read past its end](samples.md#memory) | · | `unsafe_code`, `clippy::not_unsafe_ptr_arg_deref` |

## A06 Insecure design

| Attack | Python | Rust |
| --- | --- | --- |
| [A balance is read, checked and written in two steps](samples.md#race) | `stale-write` | `stale-write` |
| [A query of any depth and size runs](samples.md#graphql) | missed | missed |
| [A transfer of a negative amount takes money from the other side](samples.md#negative-amount) | missed | missed |

## A07 Authentication failures

| Attack | Python | Rust |
| --- | --- | --- |
| [A signed token that never ends](samples.md#jwt-no-expiry) | `token-check` | `token-check` |
| [A token read without checking its signature](samples.md#jwt-unverified) | `token-check` | `token-check` |
| [A signing secret with a default](samples.md#secret-fallback) | missed | missed |
| [A signing secret in the code](samples.md#secret-literal) | Betterleaks (`generic-api-key`) | missed |
| [A login that can be tried without a limit](samples.md#brute-force) | missed | missed |
| [A session token where every script on the page can read it](samples.md#token-storage) | · | · |
| [The sign-in callback takes any code, with no state or PKCE to tie it to this visitor](samples.md#oauth-state) | missed | missed |
| [The login says which emails have an account](samples.md#user-enumeration) | missed | missed |

## A08 Software and data integrity failures

| Attack | Python | Rust |
| --- | --- | --- |
| [The result of a signature check is thrown away](samples.md#dropped-check) | `check-answer` | `check-answer` |
| [A merge of the body can write `__proto__`](samples.md#proto) | · | · |
| [A body turned into live objects by a format that trusts its sender](samples.md#deserialize) | `S301` | missed |

## A09 Logging failures

| Attack | Python | Rust |
| --- | --- | --- |
| [A password in the log](samples.md#log-secret) | `safe-logs` | `safe-logs` |
| [A line break in the input writes a false line in the log](samples.md#log-injection) | missed | missed |

## A10 Mishandled errors and limits

| Attack | Python | Rust |
| --- | --- | --- |
| [The internal error goes to the caller](samples.md#error-text) | `error-text` | `error-text` |
| [The check fails and the request goes through](samples.md#fail-open) | `fail-open` | `fail-open` |
| [A body of any size is read into memory](samples.md#body-limit) | `bounded-read` | `bounded-read` |
| [A pattern that takes exponential time](samples.md#redos) | missed | · |

## Speed

| Mistake | Python | Rust |
| --- | --- | --- |
| [One query for each row of another](samples.md#perf-n-plus-one) | missed | missed |
| [A list with no end is sent to the client](samples.md#perf-no-limit) | missed | missed |
| [A pattern is compiled again for each line](samples.md#perf-regex) | missed | `clippy::regex_creation_in_loops` |
| [Everything at once, with no limit on how many](samples.md#perf-fan-out) | missed | missed |
| [Two waits in a row that don't need each other](samples.md#perf-sequential) | missed | missed |
| [A text built up with `+` in a loop](samples.md#perf-concat) | missed | `clippy::string_add_assign` |
| [A search of one list for each item of another](samples.md#perf-quadratic) | missed | missed |

## Where the language or library itself refuses

| Attack | What refuses it | How it was checked |
| --- | --- | --- |
| Dynamic SQL in `sqlx::query` / `sqlx::query_as`, Rust | `rustc` rejects non-static strings with `E0277`: "dynamic SQL strings should be audited for possible injections" (`SqlSafeStr` requires `&'static str` or `AssertSqlSafe`) | Run, `sqlx 0.9.1` / `rustc 1.101.0` |
| Dynamic `str` in `psycopg` `Connection.execute`, Python | `ty` rejects non-`LiteralString` queries with `no-matching-overload` (`QueryNoTemplate` accepts `LiteralString`, `bytes`, `sql.SQL`, or `sql.Composed`) | Run, `psycopg 3.3.11` / `ty 1.5.0` |
| Operator injection (`{"$ne": null}` for a text field), Python and Rust | Pydantic rejects with `string_type` ("Input should be a valid string"); `serde_json` rejects with `invalid type: map, expected a string` | Run, `pydantic 2.14.4` and `serde_json 1.0.157` |
| Archive path traversal by default, Python | `tarfile.extractall()` defaults to `filter="data"` and raises `OutsideDestinationError`; `zipfile.extractall()` strips `..` components | Run, Python `3.15.3` |
| XML external entities by default, Python | `xml.etree.ElementTree` (Expat `2.7.4`) raises `ParseError: undefined entity &xxe;`; default `xml.sax.parseString` ignores external entities unless `feature_external_ges` is turned on | Run, Python `3.15.3` |
| A slow backtracking pattern (`redos`), Rust | The `regex` crate guarantees worst-case linear time `O(m * n)` matching with no backtracking | Its [documentation](https://docs.rs/regex) |
