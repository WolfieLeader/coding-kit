# Go kit analyzers (`go tool coding-kit`)

Custom `go/analysis` passes and upstream `golang.org/x/tools` passes not yet wired into `golangci-lint`'s `govet`. They ship as a standalone Go module (`github.com/WolfieLeader/coding-kit/kits/go/analyzers`), released by `kits/go/analyzers/vX.Y.Z` tags with notes in [`CHANGELOG.md`](CHANGELOG.md).

## Install

```sh
# Pinned in the project's go.mod as a tool (run via `go tool coding-kit ./...`)
go get -tool github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.3.1

# Or a standalone binary on PATH
go install github.com/WolfieLeader/coding-kit/kits/go/analyzers/cmd/coding-kit@v0.3.1
```

Run directly on any module:

```sh
go tool coding-kit ./...
# or
coding-kit ./...
```

Disable a single analyzer when investigating:

```sh
coding-kit -slogsafe=false ./...
```

Set `CODING_KIT_ROLE` (`service`, `library`, or `cli`) when a role skips an analyzer on purpose; `shutdown` skips `cli`:

```sh
CODING_KIT_ROLE=cli coding-kit ./...
```

## Included analyzers (26)

| Analyzer | Source | What it catches |
| --- | --- | --- |
| `scannererr` | `golang.org/x/tools` | `bufio.Scanner` loop missing a final `sc.Err()` check. |
| `sqlrowserr` | `golang.org/x/tools` | `sql.Rows` loop missing a final `rows.Err()` check. |
| `boundedio` | custom | Unbounded reads of `http.Request.Body` and `*gzip.Reader` (decompression bombs). The fix it names: `http.MaxBytesReader` for request bodies, which fails past the limit; for gzip, read at most n+1 bytes and fail when more than n arrive, since `io.LimitReader` alone cuts the data with no error. A response body is left out: the program picked who answers. |
| `connectvalidate` | custom | `connect.NewServer()` (connect-go v2) with no interceptors, in a package that never imports `connectrpc.com/validate` or `buf.build/go/protovalidate`: each handler gets its request message unchecked, and the `buf.validate` rules in the `.proto` files never run. Fix: `connect.NewServer(validate.NewServerInterceptor())`. A server with any interceptor is trusted, since a helper may validate. |
| `connstream` | custom | `json`, `jsontext`, `gob` or `xml` decoders and `io.ReadAll` reading straight from a `net.Conn` (or `bufio.NewReader` of one): the peer decides how much is buffered. Fix: a length-prefixed frame capped at a maximum, or `io.LimitReader` for one message per connection. |
| `franzgo` | custom | franz-go (the kit's Kafka pick): `Produce`/`TryProduce` with a nil promise, a dropped `ProduceSync` result, `Fetches` whose errors are never read, `CommitRecords` before the loop that applies the records, and `Close`/`LeaveGroup` in a partition callback or `Flush`/`ProduceSync`/`Produce` in a promise (both deadlock the client per franz-go v1.22.4's docs). Work started with `go` is skipped. |
| `gooselock` | custom | goose (the kit's migration runner) runs that take no lock, so two deploys that migrate at once both apply the same migration: the package-level `Up`, `Down`, `Redo`, `Reset` and `Run` functions (and their `To`, `ByOne` and `Context` forms), and `NewProvider` with no `WithSessionLocker` or `WithLocker` option ("If WithSessionLocker is not called, locking is disabled", goose v3.30.2). `Run` with a constant command that applies nothing (`status`, `version`, `create`, `fix`) passes, and so does a dialect goose has no locker for (only PostgreSQL and MySQL have one) or one set from a variable, in the package or one it imports. Options passed in a variable or a slice are trusted, and test files are skipped. Fix: `goose.WithSessionLocker(locker)`, with `locker` from `lock.NewPostgresSessionLocker`; on MySQL, `goose.WithLocker(locker)` with `lock.NewMySQLTableLocker`. |
| `httpclienttimeout` | custom | `http.Client{}` / `new(http.Client)` / zero-value `http.Client` with no `Timeout`. A custom `Transport`, an explicit `Timeout: 0` (a stream that must stay open), and a local client whose requests carry a context with a deadline pass. |
| `httperrortext` | custom | `http.Error(w, msg, code)` with a constant 5xx `code` and a `msg` that holds an error's text (`err.Error()`, or an error passed to `fmt.Sprint`, `Sprintf` or `Sprintln`): a server error's text can name hosts, users, paths, SQL or secrets. Fix: log the error and send `http.StatusText(code)`. A 4xx (the caller's own mistake) and a status known only at run time are not reported. |
| `invisiblechar` | custom | Characters that render as nothing, anywhere in a Go file: zero-width space, soft hyphen, LRM/RLM/ALM marks, Hangul fillers, invisible operators, tag characters (U+E0000-E007F) and two or more stacked variation selectors. In a string the program sees a byte the reviewer does not (`"admin\u200b"` is not `"admin"`). bidichk holds the bidi controls, asciicheck the identifiers and the Go scanner a misplaced BOM; zero-width joiners and one variation selector (emoji, Persian) are text, and so are the zero-width space between Thai, Lao, Khmer or Burmese letters and the flags of England, Scotland and Wales. Fix: delete it, or write it as an escape. |
| `jsonduration` | custom | Exported `time.Duration` struct fields with a `json` tag missing `,format:`, in packages where a file imports `encoding/json/v2` (fails at run time there; `encoding/json` writes nanoseconds and is fine). A struct from another package, and an untagged field of the package's own, are reported at the v2 `Marshal`/`Unmarshal` call that reaches them. A type with its own JSON methods is checked only there, in a direction it has no method for. |
| `jsonv2omitempty` | custom | `json:"...,omitempty"` on `bool`, numeric, or `time.Time` fields in packages where a file imports `encoding/json/v2` (does not omit zero values; suggests `omitzero`). A file that imports only `encoding/json` (v1) is left alone, and so is a private struct that the package only decodes. |
| `mainrootctx` | custom | `context.Background()` / `context.TODO()` in `package main`'s `main.go` outside `func main()` (closes `forbidigo`'s `main.go` allow-list loophole; `forbidigo` reports the other files). Shutdown work that must outlive the signal context uses `context.WithTimeout(context.WithoutCancel(ctx), d)`. |
| `pgxrowsaffected` | custom | Discarding `pgconn.CommandTag` or `sql.Result` (`_, err := ...`) on a one-row `UPDATE` (a `WHERE` that sets to a parameter the row's `id` or `uuid`, its version, or a token with an `IS NULL` or `= false` term beside it, with only `column = $n`, `column = 'literal'` or `column IS [NOT] NULL` terms joined by `AND`) or an `Update*` method. A bulk or sweeper `UPDATE` may match no row and passes. So does one by `id` alone inside a transaction, one whose `id` comes from a row already read (unless it moves that row on: `SET status = 'accepted' … AND status = 'pending'`), and one that sets what its `WHERE` says is still unset. An update by version or by a one-time token (`used_at IS NULL`) is reported everywhere: no row means that someone else was first. Deletes are left out: a delete that matches no row is usually the wanted, idempotent result. |
| `protojson` | custom | A protobuf message (a type with `ProtoReflect() protoreflect.Message`) passed to `encoding/json` v1 or v2: it writes proto field names, not lowerCamelCase, and breaks oneofs, enums and well-known types. Fix: `protojson`. A message with its own `MarshalJSON`/`UnmarshalJSON` (v2: `MarshalJSONTo`/`UnmarshalJSONFrom`) is skipped. |
| `secretequal` | custom | A secret compared with `==`, `!=`, `bytes.Equal` or `strings.EqualFold`, which stop at the first differing byte and leak timing (use `subtle.ConstantTimeCompare` or `hmac.Equal`). A secret is text or bytes in a name with a whole word `secret`, `token`, `password`, `passwd`, `signature`, `hmac` or `apikey` (words split at `_` and case changes: `apiToken`, `auth_token`, `APIKey`). An HMAC's `Sum` (from `hmac.New`), or a variable set from one, is a secret too, also through `hex`/`base64` `EncodeToString`, `string(...)` and a constant prefix (`"sha256="+…`); a plain hash's `Sum` is a checksum and passes. Plurals (`formatTokens`, `maxTokens`), page cursors (`nextPageToken`, `NextToken`), labels (`secretName`, `tokenType`, `APIKeyID`), settings and counts about a secret (`tokenUsage`, `tokenEndpoint`, `apiKeyEnv`), token hashes (`tokenHash`), a digest that a `Hash…` function makes of one value, `token` and `signature` in a file that imports neither a server package nor `crypto/hmac` or `crypto/subtle` (a lexer has tokens too, but no `resetToken`), two fields of one value (`r.Password != r.PasswordConfirm`), one field of two values both named as stored (`row.Token != current.Token`), constants and test files are skipped. |
| `shutdown` | custom | `signal.Notify`/`NotifyContext` catching `SIGINT`/`os.Interrupt` when no call in the package's non-test files catches `SIGTERM` (skipped for the `cli` role), `http.Server.Shutdown(context.Background()/TODO())`, and `http.Server.Close()` without `Shutdown` in the same function or in another method of the same type (a wrapper's `Close` beside its `Shutdown`). |
| `slogsafe` | custom | Logging raw URLs or queries (`r.URL`, `r.URL.String()`, `r.URL.Redacted()`, `r.URL.RawQuery`, `r.URL.Query()`, `r.URL.User`, `r.Form`, `r.Form.Encode()`, `r.RequestURI`), `net/http.Header`, structs without `slog.LogValuer`/`error`/`fmt.Stringer` (a struct of only numbers and flags passes), or a field whose name ends in a secret (`auth_token`, `x-api-key`) unless a redacting or hashing call hides the value. A `url.URL` is reported though it is a `fmt.Stringer`: `String` keeps the password and the query. |
| `telemetrykeys` | custom | An OpenTelemetry span attribute whose key names personal data or a secret (`user.email`, `card_number`, `cvv`, `password` ...), and a metric attribute or Prometheus label that holds an ID (`user_id`, `request_id`, `order_id` ...) or personal data. Keys are split into words at `.`, `_`, `-` and case changes; only constant keys are read. The key must end in the word: a fact about the data (`email.verified`, `password.length`, `next_page_token`) passes, and so does a `Bool` attribute. `promauto.With(reg)` labels are read too. |
| `testclock` | custom | Wall-clock sleep/ticker disguises in unit `*_test.go` (`<-time.After`, `<-time.NewTimer(d).C`, `time.Tick`) outside `testing/synctest` bubbles and integration/e2e tests (an `integration` or `e2e` build tag, or one built on it such as `integration_tests` or `e2e_test`, but not `!integration`, file suffix, or folder below the module root). A pause between two looks at a condition passes, unless the loop looks only at the clock, its own counter or a table's row. |
| `timeequal` | custom | `time.Time` compared with `!=` (closes `staticcheck QF1009`'s `==`-only blind spot). `t != t.UTC()`, which asks whether `t` is already in UTC, passes. |
| `txscope` | custom | Calling an outer DB/pool/queries handle inside a transaction callback closure (`pgx.BeginFunc`, `BeginTxFunc`, `InTx`-style helpers) instead of the callback's transaction parameter, or handing one to another function that doesn't get the transaction too. A handle is a type whose `Exec`/`Query` takes a context or the SQL first, or sqlc's `Queries`/`Querier`. |
| `unfailabletest` | custom | A `TestXxx` that calls nothing but conversions and `t` methods that cannot fail it (an empty test, or `var _ I = (*T)(nil)` inside a test), and an assertion that compares two constants (`assert.Equal(t, 30*time.Second, DefaultTimeout)`, or an `if` on two constants whose body only fails `t`). `unsafe` sizes, `runtime.GOOS`/`GOARCH` and enums of the package under test (`int(StatusPaid)`, a wire value pinned on purpose), named string constants and two named constants are left out. |
| `validatetag` | custom | go-playground/validator `validate` tags that panic the first time the type is checked, or never check what they say: a rule one edit from a built-in (`Required` for `required`), an empty rule or a space around one (`required, email`), `keys` or `endkeys` out of place, `dive` on a non-list, a rule on a kind it panics on (`min` on a bool, `datetime` on a `time.Time`), a number it cannot read (`max=1.5` on an int), `unique` on elements validator cannot hash (`[][]string`) or naming a missing field, `spicedb` with a parameter it does not know, a `oneof` value an int never equals, a cross-field rule naming a missing field (often the JSON name), `required` after `omitempty`, and a tag key one or two edits from `validate`. Unexported fields are skipped, as validator skips them. Rules follow validator v10.30.6; a test reads its source to keep them complete. |
| `websocketorigin` | custom | `github.com/coder/websocket` (the kit's WebSocket pick) `AcceptOptions` with `InsecureSkipVerify: true` or an `OriginPatterns` entry `"*"`: any web page can open the socket with a visitor's cookies (cross-site WebSocket hijacking). Fix: list the allowed origins in `OriginPatterns`; a client with no `Origin` header is accepted by default. |
| `wirealloc` | custom | A 32- or 64-bit length decoded with `encoding/binary` (`Uint32`, `Uint64`, `Uvarint`, `ReadUvarint`, `binary.Read`) that sizes `make` or `Grow` before it is compared with a maximum (a comparison with 0 does not count), passed to a function, or set again. `make([]byte, min(n, max))` is bounded. |

Every custom analyzer skips generated files (`ast.IsGenerated`).

## Tried and left out

Each was built or checked and then left out, because an agent that applies its message literally would make code worse, or because it needs a pick the kit does not have yet. The false-positive counts come from running the analyzers on caddy, pgx, go-task, redpanda-data/connect, redpanda-data/console and connect-go (and the OpenTelemetry demo's Go services) on 2026-12-15.

| Check | Why it is out |
| --- | --- |
| `Deprecated:` declarations and `V2`/`Legacy`/`Old` twins in a service or cli ("no second way") | 7 findings, 2 right. The rest marked user-facing compatibility that outlives code callers: config fields of a deprecated component, a template function users call in their Taskfiles, and enum values for stored data formats. Deleting them breaks users. |
| A test that runs code and asserts nothing | 6 findings, 1 right. The rest checked on purpose that code does not panic or race (`go test -race`), so an added assertion is noise. `unfailabletest` keeps the one case that was right: a test that runs no code. |
| A secret type revealed into a log or an error | The kit has no secret type to match. It needs a pick first. |
| A credential in a URL | The right fix depends on the other side: a partner API that takes only a query key, a presigned URL, a link in an e-mail that carries a token, a database DSN with `password=` in its query. The one hit in the projects above was a DSN. |
| The client IP read outside one helper | The kit has no client-IP helper, and which proxy hops to trust is deployment config the code does not show. The projects above read no forwarding header outside such code. |
| Money: a float in a money type, map-order leftovers | Needs a money pick first. |
