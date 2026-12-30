# Structured logging, redaction types, and log-injection mechanics

Snapshot date: 2026-12-30. Basis, registry queries, and source tags are recorded in [README.md](README.md).

## Cross-language summary

| Language | Structured logger (snapshot) | Redaction / secret wrapper | Default redaction output | Boundary enforced | Newline / control-char handling |
| --- | --- | --- | --- | --- | --- |
| TypeScript | `pino` `10.4.0`; `effect` `4.2.2` `Logger`; Workers Logs | `@pinojs/redact` `0.4.0` path config; `effect` `Redacted<A>` | `"[Redacted]"` (`pino`); `"<redacted>"` (`effect`) | Runtime path traversal (`pino`); runtime `WeakMap` wrapper (`effect`) | JSON encoders escape U+0000–U+001F; `hono/logger` `5.0.6` and `effect` `formatSimple` do not escape `\n`/`\r` |
| Go | `log/slog` (`go1.27.5`) | `slog.LogValuer` interface; custom secret types | Caller-defined `slog.Value` (stdlib example: `"REDACTED_TOKEN"`) | Interface dispatch at handler time (`Resolve`, max depth `100`) | `JSONHandler` escapes per RFC 8259 (`SetEscapeHTML(false)`); `TextHandler` quotes non-printing chars via `strconv.Quote` |
| Python | `structlog` `26.1.0`; stdlib `logging` | `pydantic` `2.14.4` `SecretStr`, `SecretBytes`, `Secret[T]` | `'**********'` (non-empty) or `''` (empty) | Runtime wrapper (`str`, `repr`, JSON dump); processors filter event dicts | `structlog.processors.JSONRenderer` escapes via `json.dumps`; `LogfmtRenderer` escapes `"` and `\n` only; stdlib `logging` writes raw `\n`/`\r` |
| Rust | `tracing` `0.1.45` + `tracing-subscriber` `0.3.24` | `secrecy` `0.10.3` `SecretBox<T>` / `SecretString` | `SecretBox<T>([REDACTED])` in `Debug` | Type system: no `Display`, no `Serialize` without `SerializableSecret`, zeroize on drop | `tracing_subscriber::fmt::format::Json` escapes via `serde_json`; plain `Full`/`Compact` writes formatted text |
| Blood | `std.Log` + `pkg/log` (`v0.0.26`) | `std.Redacted<T>`; linear `std.crypto.Secret` | `"<REDACTED>"` in `Show`, `dbg`, `Json` | Compile-time exclusion: `std.log.Field` has 5 primitive variants only; no `std.Eq` | `pkg/log` JSONL escapes via `std.json.push_str`; text formatter SIMD-checks `< 0x20` and `0x7f` and quotes/escapes |
| Swift | `os.Logger` (Apple Unified Logging); `apple/swift-log` `1.18.0` | `OSLogPrivacy` (`.auto`, `.private`, `.sensitive`, `.public`) | `<private>` or salted hash (`mask: .hash`) | Compile-time `OSLogMessage` interpolation (`os.Logger`); none in `swift-log` | Binary unified log store (`os.Logger`); backend-defined in `swift-log` |
| Kotlin | `slf4j-api` `2.0.20` + `kotlin-logging` `8.0.7`; `android.util.Log` | No stdlib secret wrapper; Android R8 log stripping (`-assumenosideeffects` / `-maximumremovedandroidloglevel`) | Stripped call site at shrink/optimize time (Android) | Build-time bytecode removal (Android R8); runtime encoder rules on JVM | Logback/Log4j2 JSON encoders escape U+0000–U+001F; default pattern layouts pass `\n`/`\r` verbatim unless filtered |
| C# (.NET) | `Microsoft.Extensions.Logging` `[LoggerMessage]` (`.NET 11.0.1`) | `Microsoft.Extensions.Compliance.Redaction` `v11.1.0` (`DataClassificationAttribute`, `Redactor`) | `""` (`ErasingRedactor` fallback) or HMAC-SHA256 (`HmacRedactor`) | Compile-time source generator (`[LoggerMessage]`, `[LogProperties]`) + DI redactor lookup | `JsonConsoleFormatter` escapes via `Utf8JsonWriter`; `SimpleConsoleFormatter` replaces `Environment.NewLine` only |

## Log-injection and secret-leakage mechanics

- **CWE-117 (Improper Output Neutralization for Logs):** occurs when untrusted input containing record delimiters or control bytes is written directly into a log stream ([CWE-117](https://cwe.mitre.org/data/definitions/117.html)). In line-delimited text logs, embedded LF (`0x0A`, `\n`) or CRLF (`0x0D 0x0A`, `\r\n`) characters split one event into multiple lines, allowing forged timestamps, levels, or audit entries ([OWASP Log Injection](https://owasp.org/www-community/attacks/Log_Injection)).
- **CWE-532 (Insertion of Sensitive Information into Log File):** covers credentials, session tokens, private keys, and regulated personal data written to log sinks, which typically have broader read access, longer retention, and wider third-party replication than primary databases ([CWE-532](https://cwe.mitre.org/data/definitions/532.html); [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)).
- **Terminal and parser control characters:** ANSI escape sequences beginning with ESC (`0x1B`) or CSI (`0x9B`) alter terminal state, overwrite prior characters, or trigger OSC terminal features when logs are viewed in a terminal. Embedded NUL (`0x00`) bytes truncate C-string log APIs such as POSIX `syslog(3)` and Android `liblog`.
- **RFC 8259 JSON escaping:** [RFC 8259 §7](https://datatracker.ietf.org/doc/html/rfc8259#section-7) requires all Unicode control characters from `U+0000` through `U+001F` (including `\n`, `\r`, `\t`, `\x00`, and `\x1b`) inside JSON strings to be escaped (`\n`, `\r`, `\u001b`, etc.). Serializing structured log records with a compliant JSON encoder eliminates raw newline-based line splitting in NDJSON streams while preserving the unescaped characters only when decoded downstream.
- **Recurring secret-leakage vectors across languages:**
  - **Whole request headers and cookies:** logging `req.headers`, `r.Header`, `request.headers`, or `c.req.header()` captures `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, and custom API-key headers.
  - **Full URLs and query strings:** logging full URLs or raw queries captures OAuth codes, signed URLs, password-reset tokens, and API keys carried in query parameters.
  - **Whole objects and struct evolution:** serializing a domain model (`User`, `Account`, `Config`) by `JSON.stringify`, `encoding/json`, `Debug`, or `repr` exposes every field added to the type later unless the type defines an explicit allowlist serializer or wraps sensitive fields in a redacting type.
  - **Format-string and exception interpolation:** embedding user values in format templates (`fmt.Sprintf`, `printf`, `%`-formatting, or exception messages) bypasses key-based redactors that operate only on structured field names.

## TypeScript

### `pino` (`10.4.0`) and `@pinojs/redact` (`0.4.0`)

Sources: [`pinojs/pino` `v10.4.0`](https://github.com/pinojs/pino/blob/v10.4.0/lib/redaction.js) (published 2026-10-02, MIT; `lib/redaction.js`, `docs/redaction.md`), [`@pinojs/redact` `0.4.0`](https://github.com/pinojs/redact) (MIT; `index.js`, `README.md`), and `pinojs/pino-std-serializers` (`7.1.0`, MIT; `lib/req.js`).

- **Redaction engine shift:** `pino` `10.4.0` depends on `@pinojs/redact` (`^0.4.0`) rather than `fast-redact` (`package.json`), though `pino`'s `docs/redaction.md` still references `fast-redact`. `@pinojs/redact` parses paths with a pure-JavaScript scanner (`parsePath` in `index.js`, without `vm` or `Function` evaluation) and selectively clones target objects instead of mutating caller-owned objects in place (`@pinojs/redact` `README.md`).
- **Configuration and defaults:** `pino`'s `redact` option accepts an array of path strings or `{ paths, censor, remove }` (`lib/redaction.js`). In `pino`, `CENSOR` defaults to `"[Redacted]"` (standalone `@pinojs/redact` defaults to `"[REDACTED]"`). Setting `remove: true` omits the matched key and value from serialized JSON instead of emitting the censor string. `censor` also accepts a function `(value, path) => replacement`.
- **Path syntax and structural limits:** paths are **case sensitive** and support dot notation (`a.b.c`), bracket notation for hyphens or special keys (`req.headers["x-api-key"]`, `["a-b"].c`), array indices (`users[0].password`), and single-segment wildcards (`*.password`, `a.b.*`, `stuff.thats[*].secret`). Redaction matches declared object paths only; it does not scan free-form message strings (`logger.info("token=" + token)`), does not perform recursive arbitrary-depth `**` matching, and depends on exact key casing.
- **Null-prototype path table:** `pino`'s `lib/redaction.js` constructs its internal shape table with `Object.create(null)` so paths starting with inherited `Object.prototype` names such as `constructor.secret` do not collide with prototype properties.
- **Default request serializer exposure:** `pino-std-serializers` `7.1.0` `reqSerializer` / `whatwgReqSerializer` (`lib/req.js`) copies `id`, `method`, `url`, `query`, `params`, `headers` (every request header via `forEach`), `remoteAddress`, and `remotePort`. Enabling `pino.stdSerializers.req` without matching `redact` paths (such as `req.headers.authorization`, `req.headers.cookie`, and `req.url`) emits all headers and query strings in JSON output.
- **JSON escaping:** `pino` emits NDJSON using `JSON.stringify` / `safe-stable-stringify`, escaping RFC 8259 control characters (`\n`, `\r`, `\x1b`).

### `Effect.Logger` and `Redacted` (`effect` `4.2.2`)

Sources: `Effect-TS/effect` tag `effect@4.2.2` (published 2026-12-23, MIT; [`Redacted.ts`](https://github.com/Effect-TS/effect/blob/effect@4.2.2/packages/effect/src/Redacted.ts), [`Logger.ts`](https://github.com/Effect-TS/effect/blob/effect@4.2.2/packages/effect/src/Logger.ts), `Config.ts`).

- **`Redacted<A>` storage model:** `Redacted.make(value, { label? })` creates an opaque wrapper (`TypeId = "~effect/Redacted"`) whose inner value is stored in a module-private `WeakMap` (`redactedRegistry`), not as a property on the wrapper object (`Redacted.ts`). `Config.Redacted(name)` (`Config.ts:1504`, shortcut for `Config.schema(Schema.Redacted(Schema.String), name)`) loads configuration values directly into `Redacted<string>`.
- **Serialization and inspection output:** `toString()` and `toJSON()` return `"<redacted>"` (or `"<redacted:label>"` when a `label` option is provided), and `PipeInspectableProto` hides the payload from `util.inspect` and console formatting.
- **Recovery, wiping, and equality:**
  - `Redacted.value(self)` returns the underlying `A`, throwing `"Unable to get redacted value"` if the wrapper has been wiped.
  - `Redacted.wipeUnsafe(self)` (`@since 4.0.0`) deletes the `WeakMap` entry; `Redacted.ts` documents that it "does not zero memory and does not affect other references to the original value."
  - `Redacted` implements `Equal.Equal` and `Hash.Hash` by delegating to `Equal.equals` / `Hash.hash` on the unwrapped values (standard JS equality, not constant-time byte comparison). `Redacted.makeEquivalence(isEquivalent)` (`@since 4.0.0`) lifts a custom equivalence relation onto `Redacted<A>`.
- **Built-in loggers and escaping differences (`Logger.ts`):**
  - `Logger.formatSimple` quotes non-plain values using `escapeDoubleQuotes` (`s.replace(/\\([\s\S])|(")/g, "\\$1$2")`, `Logger.ts:419`), which escapes `\` and `"` only and leaves literal `\n` and `\r` unescaped.
  - `Logger.formatLogFmt` (`Logger.ts:597`) quotes values with `JSON.stringify`, escaping control characters including `\n` and `\r`.
  - `Logger.formatStructured` builds `{ level, fiberId, timestamp, message, cause, annotations, spans }`, and `Logger.formatJson` / `Logger.consoleJson` serialize that object via `Formatter.formatJson`.
- **Plain-object boundary:** `Logger.consoleJson` redacts `Redacted<A>` values automatically via `toJSON()`, but does not inspect or redact plain JavaScript object properties named `password`, `token`, `apiKey`, `authorization`, or `cookie` unless wrapped in `Redacted` or transformed with `Logger.map`.

### Cloudflare Workers Logs and Hono (`5.0.6`)

Sources: [Cloudflare Workers Logs documentation](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) (`cloudflare/cloudflare-docs`, `workers-logs.mdx`) and [`honojs/hono` `v5.0.6`](https://github.com/honojs/hono/blob/v5.0.6/src/middleware/logger/index.ts) (MIT; `src/middleware/logger/index.ts`).

- **Workers Logs indexing and limits:** Cloudflare Workers Logs automatically parses JSON objects passed to `console.log` / `console.error` and indexes individual fields for query filtering (`workers-logs.mdx`). Published limits:
  - Maximum log size per invocation: **256 KB**; exceeding this truncates output and sets `$cloudflare.truncated = true`.
  - Maximum retention in Workers Logs: **7 days**.
  - Daily Observability ingestion per account: **0.5 GB (500 MB)** on Free; **5 TB (5,000 GB)** on Workers Paid and Enterprise.
- **Workers query-string redaction default:** `observability.redact_query_string` removes query strings from request URLs in Workers Logs and Workers Traces, and defaults to **`false`** (`workers-logs.mdx`).
- **Hono built-in `hono/logger` behavior (`v5.0.6`):** `src/middleware/logger/index.ts:65-80` computes `const path = url.slice(url.indexOf('/', 8))` from `c.req.url` and writes plain text lines (`<-- GET /path?...` and `--> GET /path?... 200 12ms`) to `console.log` with ANSI color escape codes on the status code when color is enabled. Because `c.req.url` contains the full request URL, `path` retains the raw query string and writes it unescaped into plain text logs. In addition, `c.req.header()` with no arguments returns a record of all incoming request headers.

## Go

Sources: Go `go1.27.5` standard library ([`log/slog`](https://pkg.go.dev/log/slog): `log/slog/value.go`, `log/slog/handler.go`, `log/slog/json_handler.go`, `log/slog/text_handler.go`, `log/slog/example_logvaluer_secret_test.go`; `net/url/url.go`).

- **`slog.LogValuer` resolution (`value.go:487-516`):** any type implementing `LogValue() slog.Value` controls how `log/slog` handlers format it. `Value.Resolve()` calls `LogValue()` iteratively while the returned value has `KindLogValuer`, capped at `const maxLogValues = 100` to stop infinite recursion. `LogValue()` is called only when the log level is enabled.
- **Handler dispatch asymmetry (`json_handler.go` vs `text_handler.go`):**
  - `slog.JSONHandler` formats `KindAny` values via `encoding/json.Encoder` with `SetEscapeHTML(false)`, with one top-level exception: if a top-level attribute implements `error` and does **not** implement `json.Marshaler`, `JSONHandler` writes `err.Error()` as a string (`json_handler.go:130-136`). `JSONHandler` **never** calls `fmt.Stringer` (`String()`); a struct that hides a secret in `String()` still serializes every exported field via `encoding/json` unless it also implements `slog.LogValuer`, `json.Marshaler`, or `encoding.TextMarshaler`.
  - `slog.TextHandler` checks `encoding.TextAppender`, then `encoding.TextMarshaler`, then `[]byte` (via `strconv.Quote`), and falls back to `fmt.Sprintf("%+v", v.Any())` (`text_handler.go:100-124`). `TextHandler` **never** calls `json.Marshaler`.
  - **Pointer receivers and containers:** a `LogValue()` method with a pointer receiver (`func (s *Secret) LogValue()`) is not invoked when a value `Secret` is logged. Inside slices or maps (`[]Account`, `map[string]*Account`), `slog` hands the container to `encoding/json` (in `JSONHandler`) or `fmt.Sprintf("%+v", ...)` (in `TextHandler`), neither of which calls element-level `LogValue()` methods.
- **`HandlerOptions.ReplaceAttr` (`handler.go:147-172,477-485`):** called once per non-group attribute with `groups []string` naming enclosing groups, **after** `a.Value` has been resolved through `LogValuer`. Returning a zero `slog.Attr{}` drops the attribute. `ReplaceAttr` is never invoked for group attributes themselves, and does not traverse into struct fields or map entries inside a `KindAny` value.
- **Control-character escaping:** `JSONHandler` escapes JSON string control characters (`\n`, `\r`, `\x00`–`\x1f`) per RFC 8259. `TextHandler` quotes keys and values with `strconv.Quote` whenever they contain Unicode whitespace, non-printing characters (including `\n`, `\r`, `\x1b`), `"`, or `=` (`text_handler.go:78-79`).
- **Redacted wrapper and `net/url.URL.Redacted()` nuances:**
  - The standard library's `ExampleLogValuer_secret` (`example_logvaluer_secret_test.go`) defines `type Token string` with `func (Token) LogValue() slog.Value { return slog.StringValue("REDACTED_TOKEN") }`. Because `LogValue` applies only to `slog`, complete masking across `fmt`, `encoding/json`, and `slog` requires implementing `LogValuer`, `fmt.Stringer`, `fmt.GoStringer`, `encoding.TextMarshaler`, and `json.Marshaler` (or wrapping the field unexported).
  - `(*net/url.URL).Redacted()` (`net/url/url.go:876-886`) replaces **only** the userinfo password with `"xxxxx"` (`https://user:xxxxx@host/path?token=...`) and preserves `RawQuery` and all query parameters intact.

## Python

Sources: [`structlog` `26.1.0`](https://github.com/hynek/structlog/blob/26.1.0/src/structlog/processors.py) (uploaded 2026-06-06, MIT OR Apache-2.0; `src/structlog/processors.py`), [`pydantic` `2.14.4`](https://github.com/pydantic/pydantic/blob/v2.14.4/pydantic/types.py) (uploaded 2026-11-19, MIT; `pydantic/types.py`), `pydantic-settings` `2.16.4` (uploaded 2026-12-03, MIT), and CPython standard library `logging`.

- **`structlog` processor pipeline (`26.1.0`):** every log event passes as a mutable `event_dict` through an ordered list of callable processors `(logger, method_name, event_dict) -> event_dict | str | bytes`. Raising `structlog.DropEvent` halts the chain and discards the record. Context-local fields are bound across async tasks via `structlog.contextvars.bind_contextvars` / `clear_contextvars` and merged by `merge_contextvars`.
- **No built-in secret-key redactor:** `structlog.processors` ships renderers (`JSONRenderer`, `KeyValueRenderer`, `LogfmtRenderer`), timestampers, callsite adders, exception renderers, and event renamers, with no built-in key-based secret scrubbing processor; key/value scrubbing is supplied as a user-defined processor in the pipeline before rendering.
- **Renderer escaping and fallback mechanics (`processors.py`):**
  - `JSONRenderer` defaults to `json.dumps` (escaping all `U+0000`–`U+001F` control characters) with `_json_fallback_handler`, which tries `obj.__structlog__()` and falls back to `repr(obj)` (disabled if caller overrides `default=` in `dumps_kw`).
  - `LogfmtRenderer` (`processors.py:165-190`) rejects keys with characters `<= " "`, escapes `"` and `\n` in values (`value.replace('"', '\\"').replace("\n", "\\n")`), and does **not** escape `\r` or `\x1b`.
  - `KeyValueRenderer` renders `Key=repr(Value)` pairs (strings are quoted with `repr()` when `repr_native_str=True`, which is the default).
  - `ExceptionRenderer` formats `exc_info`; enabling local-variable capture in rich/dict traceback formatters serializes frame locals into log records.
- **Stdlib `logging` newline behavior:** CPython's `logging.Formatter.format` and `logging.StreamHandler.emit` write `record.getMessage()` verbatim to `stream.write(msg + self.terminator)` without escaping `\n`, `\r`, or ANSI escape bytes.
- **`pydantic` secret types (`2.14.4`, `pydantic/types.py:1577-1827`):**
  - `Secret[T]` (generic), `SecretStr`, and `SecretBytes` override `_display()` to return `'**********'` when non-empty and `''` when empty, used by both `str()` and `repr()`.
  - `SecretStr` equality uses constant-time `secrets.compare_digest()`.
  - Calling `.get_secret_value()` returns the unwrapped value.
  - Serialization (`_serialize_secret`, `types.py:1577-1581`): `model.model_dump(mode="json")` and `model.model_dump_json()` call `str(value)` and output `"**********"`; `model.model_dump()` (default Python mode) preserves the `SecretStr` object, whose `repr()` (including via `structlog`'s `_json_fallback_handler`) renders as `SecretStr('**********')`.
  - `pydantic-settings` `2.16.4` loads environment variables and secret files into Pydantic models, supporting `SecretStr` / `SecretBytes` fields directly.

## Rust

Sources: [`tracing` `0.1.45`](https://github.com/tokio-rs/tracing/blob/tracing-0.1.45/tracing-attributes/src/lib.rs) (published 2026-12-14, MIT; `tracing-attributes/src/lib.rs`), `tracing-subscriber` `0.3.24` (published 2026-12-14, MIT; `src/fmt/format/json.rs`), and [`secrecy` `0.10.3`](https://github.com/iqlusioninc/crates/blob/main/secrecy/src/lib.rs) (published 2024-10-09, Apache-2.0 OR MIT; `secrecy/src/lib.rs`).

- **`tracing` structured fields and `#[instrument]` default:**
  - `tracing` events and spans record typed key-value fields using `Value` primitives, `%expr` (`fmt::Display`), `?expr` (`fmt::Debug`), or the `valuable` trait (unstable feature).
  - `#[tracing::instrument]` (`tracing-attributes/src/lib.rs`) records **all function arguments by default** using `Value` if implemented and `fmt::Debug` otherwise, unless arguments are excluded with `skip(...)` or `skip_all`. Any secret argument typed as `String`, `&str`, or a `#[derive(Debug)]` struct is captured into the span when `#[instrument]` is applied without `skip`.
- **`tracing-subscriber` formatters (`0.3.24`):**
  - `fmt::format::Json` (`fmt/format/json.rs`) serializes records as NDJSON via `serde_json::Serializer`, escaping control characters U+0000–U+001F per RFC 8259.
  - `fmt::format::Full` and `Compact` emit human-readable text with optional ANSI color codes; multi-line `Display` values or embedded control bytes are written as formatted by the `Visit` implementation unless sanitized.
- **`secrecy` (`0.10.3`, `secrecy/src/lib.rs`):**
  - `#![no_std]` (using `alloc`) and `#![forbid(unsafe_code)]`.
  - `SecretBox<S: Zeroize + ?Sized>` heap-boxes the inner value and wipes it on `Drop` via `zeroize::Zeroize` / `ZeroizeOnDrop`. `SecretString` is `type SecretString = SecretBox<str>`, and `SecretSlice<S>` is `type SecretSlice<S> = SecretBox<[S]>`.
  - `Debug` is implemented as `write!(f, "SecretBox<{}>([REDACTED])", any::type_name::<S>())` (`lib.rs:143-147`). `Display` is **not** implemented, so `tracing::info!(%secret)` fails to compile while `tracing::info!(?secret)` emits `SecretBox<str>([REDACTED])`.
  - Unwrapping requires explicit trait methods `ExposeSecret::expose_secret(&self)` or `ExposeSecretMut::expose_secret_mut(&mut self)`.
  - `Clone` requires the opt-in marker trait `CloneableSecret` (implemented by default for integer primitives, fixed-size arrays thereof, and `SecretString`).
  - Under the `serde` feature, `Deserialize` is implemented for `SecretString` and `SecretBox<T: DeserializeOwned>`, while `Serialize` is **omitted by default** and requires implementing the opt-in marker trait `SerializableSecret`.
  - `secrecy` does not lock pages with `mlock(2)`/`mprotect(2)` and does not prevent intermediate stack copies when constructing via `SecretBox::from` or `init_with`.

## Blood `v0.0.26`

Sources: `anomalyco/blood` tag `v0.0.26` (published 2026-12-28, commit `5e39bf1df33b6f948a10ad29dc8060682bf0233d`, MIT; [`std/crypto/redacted.blood`](https://github.com/anomalyco/blood/blob/v0.0.26/std/crypto/redacted.blood), [`std/log.blood`](https://github.com/anomalyco/blood/blob/v0.0.26/std/log.blood), `pkg/log/README.md`, `pkg/log/record.blood`, `pkg/log/format.blood`). Note: Blood `v0.0.26` labels its standard library and cryptography as early pre-alpha and unaudited.

- **`std.Redacted<T>` (`std/crypto/redacted.blood`):**
  - Inline, zero-allocation wrapper (`pub struct std.Redacted<T> { priv value: T }`), distinct from `std.crypto.Secret` (which is `linear`, heap-boxed, and explicitly zeroized). `std.Redacted<T>` does not zeroize memory on drop.
  - Implements `std.Show` by unconditionally pushing `"<REDACTED>"`, covering string interpolation and `std.dbg`.
  - Implements one-way `std.Json`: `to_json` unconditionally writes `"<REDACTED>"` without calling `T`'s encoder; `from_json_at` decodes `T` and wraps it, clearing `field: Option.None` and replacing `expected` with `"std.Redacted"` on `std.json.Bad` so decode errors cannot echo secret text; `absent()` fails closed with `Token.Missing`.
  - Deliberately omits `std.Eq`, preventing short-circuit `==` comparisons. Exposes `.expose()` (scoped `view T`), `.into_inner()` (moves `T`), and constant-time `.eq_bytes()` / `.eq_str()` backed by `std.crypto.ct_eq` (passing `candidate` first so iteration count tracks `candidate.len()` rather than secret length).
- **Compile-time exclusion from `std.Log` (`std/log.blood`):**
  - `std.Log` is a `shareable service` (defaulting to zero-cost `std.Log.Null`) with five severity levels matching OTLP `SeverityNumber` bases (`Trace` 1, `Debug` 5, `Info` 9, `Warn` 13, `Error` 17) and linear, `Pinned` `Span` handles.
  - Structured fields use a closed 5-variant enum `std.log.Field`: `Str(view str, view str)`, `Int(view str, i64)`, `Uint(view str, u64)`, `Float(view str, f64)`, and `Bool(view str, bool)`. Because there is no generic `Any` or `Show` variant, a `std.Redacted<T>` cannot be passed directly as a `std.log.Field` at compile time without an explicit `.expose()` or `.into_inner()` call (which static checks such as `kits/blood`'s `secret-type` target).
- **`pkg/log` sinks and log-injection escaping (`pkg/log/format.blood`, `record.blood`):**
  - Provides `OwnedRecord` (`Event`, `SpanBegin`, `SpanEnd`), in-memory `ring`, `stderr`, and JSONL `file` sinks, `filter` and `with` contextual combinators, and `SpanTracker` (with 16-byte W3C `TraceId` and 8-byte `SpanId` reused from `std.log`).
  - JSONL output (`push_jsonl`) serializes every string via `std.json.push_str` (RFC 8259) and converts non-finite `f64` values to `null`.
  - Human-readable text output (`push_safe_text`, `push_safe_key_bytes` in `format.blood`) uses 32-byte SIMD scans (`std.simd.u8x32`) to detect any control byte `< 0x20` or `0x7f` (DEL), automatically quoting and JSON-escaping any message, key, or value containing newlines, carriage returns, NUL, or ANSI ESC (`0x1b`).

## Swift

Sources: Apple Developer Documentation for [`OSLogPrivacy`](https://developer.apple.com/documentation/os/oslogprivacy) and `os.Logger` (iOS 14+ / macOS 11+ / watchOS 7+ / tvOS 14+), and [`apple/swift-log` `1.18.0`](https://github.com/apple/swift-log/releases/tag/1.18.0) (published 2026-12-09, Apache-2.0).

- **Apple `os.Logger` and `OSLogPrivacy` defaults:**
  - `os.Logger` accepts `OSLogMessage`, an `ExpressibleByStringInterpolation` type evaluated by compiler-assisted string interpolation. Format strings must be compile-time literals; dynamic values are supplied via interpolation segments `\(value, privacy: ...)`.
  - The default privacy specifier is **`.auto`**, which selects privacy by static type:
    - **Dynamic `String`, `NSObject`, `URL`, and arbitrary `CustomStringConvertible` types** default to **`.private`**: when collected outside an attached debugger (e.g., Console, `log collect`, sysdiagnose), the unified logging subsystem redacts them as `<private>`.
    - **Static string literals and scalar numeric/boolean types** (`Int`, `UInt`, `Float`, `Double`, `Bool`, etc.) default to **`.public`** under `.auto` and appear in plaintext unless annotated `privacy: .private` or `privacy: .sensitive`.
  - **Explicit specifiers:** `.public` logs plaintext; `.private` always redacts unless a private-data configuration profile is installed; `.sensitive` redacts identically to `.private` and semantically tags high-risk data; `.private(mask: .hash)`, `.sensitive(mask: .hash)`, and `.auto(mask: .hash)` emit a per-boot salted hash so repeated occurrences of the same secret can be correlated without storing the cleartext.
  - Because unified logs are stored in a compressed binary format (`tracev3`) rather than line-delimited text files, embedded `\n` characters inside an interpolated string do not split separate unified log records at the storage layer.
- **Server-side Swift (`apple/swift-log` `1.18.0`):**
  - `swift-log` defines a pluggable `LogHandler` protocol with `Logger.Message` and `Logger.Metadata` (`[String: MetadataValue]`). Unlike Apple's `os.Logger`, `swift-log` provides **no built-in `.private` default or type-based redaction**; every message and metadata value is passed verbatim to the configured backend (`LogHandler`), and newline/control-character escaping depends on the chosen backend formatter.

## Kotlin

Sources: `qos-ch/slf4j` `v_2.0.20` (tagged 2026-09-22, MIT), [`oshai/kotlin-logging` `8.0.7`](https://github.com/oshai/kotlin-logging/releases/tag/8.0.7) (published 2026-11-10, Apache-2.0), [`Kotlin/kotlinx.coroutines` `1.11.0`](https://github.com/Kotlin/kotlinx.coroutines/blob/1.11.0/integration/kotlinx-coroutines-slf4j/src/MDCContext.kt) (published 2026-05-08, Apache-2.0; `MDCContext.kt`), `qos-ch/logback` `v_1.6.10` (2026-12-17), `logfellow/logstash-logback-encoder` `9.0` (2025-10-26), `apache/logging-log4j2` `2.26.1` (2026-07-02), and Android R8 / `liblog` documentation.

- **`SLF4J` (`2.0.20`) and `kotlin-logging` (`8.0.7`):**
  - `kotlin-logging-jvm` wraps `slf4j-api` (`compileOnly` since v5, supporting SLF4J 2.x and 1.7.x) and provides Multiplatform support across 20+ targets.
  - Lambda methods (`logger.debug { "msg $x" }`) defer string interpolation until the level check succeeds. SLF4J 2.x adds a fluent structured API (`logger.atInfo().addKeyValue("k", v).log("msg")`), mirrored by `kotlin-logging`'s `logger.atWarn { message = ...; payload = mapOf(...) }`.
  - Neither `slf4j-api` nor `kotlin-logging` ships a built-in secret wrapper type or automatic key redactor; redaction is implemented in backend encoders (e.g., `logstash-logback-encoder` `9.0` `MaskingJsonGeneratorDecorator` or Log4j2 `JsonTemplateLayout` / `RewriteAppender`).
- **Coroutines and `MDC` hazard (`kotlinx-coroutines-slf4j` `1.11.0`):**
  - SLF4J's `MDC` (`Mapped Diagnostic Context`) uses a JVM `ThreadLocal`. When a Kotlin coroutine suspends and resumes on another dispatcher thread, `ThreadLocal` MDC entries do not follow the coroutine automatically, and stale MDC entries from prior tasks on that worker thread can leak into subsequent log lines unless `kotlinx.coroutines.slf4j.MDCContext` is installed in the `CoroutineContext`.
  - As documented in `MDCContext.kt`, calling `MDC.put(...)` directly inside a coroutine is lost on the next suspension and overwritten with the snapshot captured when `MDCContext()` was created unless re-captured via `withContext(MDCContext())`.
- **JVM encoder log-injection behavior:**
  - Standard Logback `PatternLayout` and Log4j2 `PatternLayout` write `%msg` verbatim including `\n` and `\r` unless configured with `%replace(%msg){'[\r\n]',' '}` or `%encode{...}{CRLF}` (Log4j2). JSON encoders (`logstash-logback-encoder`, Log4j2 `JsonTemplateLayout`) escape RFC 8259 control characters.
  - Historically, Log4j2 `< 2.15.0` (fully resolved for message lookups in `2.17.1`, CVE-2021-44228) evaluated `${jndi:...}` lookups inside logged messages; message lookups remain disabled by default in `2.26.1`.
- **Android `android.util.Log` and ProGuard/R8 stripping:**
  - Android's native `liblog`/`logd` enforces `LOGGER_ENTRY_MAX_PAYLOAD = 4068` bytes per entry (reduced from 4,076 in earlier Android releases); messages exceeding the ceiling (including priority and tag overhead) are silently truncated without throwing.
  - Release builds strip `android.util.Log` calls using ProGuard/R8 rules when optimization is enabled (`proguard-android-optimize.txt`):
    - Legacy rule: `-assumenosideeffects class android.util.Log { public static int v(...); public static int d(...); public static int i(...); }`.
    - R8 native rule: `-maximumremovedandroidloglevel 3` (where `2`=VERBOSE, `3`=DEBUG, `4`=INFO, `5`=WARN, `6`=ERROR).
  - **R8 Full Mode vs Compatibility Mode:** R8 Full Mode (default in modern Android Gradle Plugin releases) performs dead-code analysis on argument expressions passed to stripped `Log.*` calls. Pure string-template concatenation and formatting expressions (`"user=" + email`) are eliminated when the call is removed, whereas argument expressions with observable side effects (non-pure method calls) remain evaluated even after the `Log.*` call itself is stripped. Stripping removes the call only in optimized release builds (`minifyEnabled = true`), leaving debug builds and unstripped levels (`w`, `e`, `wtf`) active.

## C# (.NET)

Sources: [`dotnet/runtime` `v11.0.1`](https://github.com/dotnet/runtime/blob/v11.0.1/src/libraries/Microsoft.Extensions.Logging.Abstractions/src/LoggerMessageAttribute.cs) (published 2026-12-09; `.NET 10.0.16` LTS published 2026-12-08, MIT; `LoggerMessageAttribute.cs`, `SimpleConsoleFormatter.cs`, `JsonConsoleFormatter.cs`) and [`dotnet/extensions` `v11.1.0`](https://github.com/dotnet/extensions/tree/v11.1.0/src/Libraries/Microsoft.Extensions.Compliance.Redaction) (published 2026-12-09, MIT; `ErasingRedactor.cs`, `HmacRedactorOptions.cs`, `RedactorProvider.cs`, `LoggingRedactionExtensions.cs`, `LoggerRedactionOptions.cs`).

- **`[LoggerMessage]` compile-time source generator (`LoggerMessageAttribute.cs`):**
  - Applied to `partial void` methods with access to an `ILogger` (as a parameter or instance field/primary constructor parameter). Generates level-guarded (`IsEnabled`) strongly typed logging code at compile time, pre-parsing message templates and avoiding boxing of value-type parameters.
  - Compile-time constraints documented in `LoggerMessageAttribute.cs`: method must return `void`, neither method nor parameter names may start with `_`, parameters cannot use `params`, `scoped`, `out`, or `ref struct`, and generic type parameters cannot carry `allows ref struct`. When `Message` is omitted or empty, parameters are emitted as structured state only.
  - Extended source generation in `Microsoft.Extensions.Telemetry.Abstractions` adds `[LogProperties]` (recursively emitting public properties of complex objects as structured tags) and `[TagProvider]`.
- **`Microsoft.Extensions.Compliance.Redaction` (`v11.1.0`):**
  - Redaction is driven by `DataClassificationAttribute` subclasses applied to `[LoggerMessage]` parameters or properties of `[LogProperties]` objects, paired with `builder.Services.AddRedaction(...)` and `builder.Logging.EnableRedaction()` (`LoggingRedactionExtensions.cs`).
  - **Redactor lookup (`RedactorProvider.cs`):** maps each `DataClassificationSet` to a registered `Redactor`. `DataClassification.None` automatically maps to `NullRedactor.Instance` (pass-through) unless overridden. Any classified value whose classification has no explicit registration falls back to `FallbackRedactor`, which defaults to `ErasingRedactor.Instance`.
  - **Built-in redactors:**
    - `ErasingRedactor` (`ErasingRedactor.cs`): returns `0` characters (empty string `""`).
    - `HmacRedactor` (`HmacRedactorOptions.cs`): hashes values with HMAC-SHA256 using a Base64-encoded `Key` validated to a minimum length of **44 characters** (32 bytes decoded) and an optional `KeyId` appended for key rotation.
    - `NullRedactor`: copies input unchanged.
  - **Cross-tag correlation discriminator (`LoggerRedactionOptions.cs`):** `ApplyDiscriminator` defaults to **`true`**, mixing the log tag name into the redaction input so identical secrets logged under different field names produce different HMAC outputs.
  - **Coverage boundary:** `EnableRedaction()` applies to classified parameters and properties generated through `[LoggerMessage]` / `[LogProperties]` (via the extended logger factory). Direct unstructured or ad-hoc calls such as `logger.LogInformation("token={Token}", token)` without classification metadata bypass `Microsoft.Extensions.Compliance.Redaction`.
- **Console formatter newline behavior (`v11.0.1`):**
  - `JsonConsoleFormatter` (`JsonConsoleFormatter.cs:62`) writes records via `System.Text.Json.Utf8JsonWriter`, escaping RFC 8259 control characters (`\n`, `\r`, `\t`, `\u001b`).
  - `SimpleConsoleFormatter` (`SimpleConsoleFormatter.cs:136-158`) replaces only `Environment.NewLine` (with `" "` when `SingleLine = true`, or with `Environment.NewLine + _messagePadding` when `SingleLine = false`). On Linux (`Environment.NewLine == "\n"`), bare `\r` is left unescaped; on Windows (`Environment.NewLine == "\r\n"`), bare `\n` is left unescaped.
