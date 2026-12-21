# Changelog

All notable changes to the `kit-vet` Go module (`github.com/WolfieLeader/coding-kit/go/vet`) are documented in this file. A tag `go/vet/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.3.0

### Breaking
- **New module path:** `github.com/WolfieLeader/coding-kit/go/vet`, moved from `kits/go/analyzers`. Install with `go get -tool github.com/WolfieLeader/coding-kit/go/vet/cmd/kit-vet@<tag>`; tags are now `go/vet/vX.Y.Z`. The old path stops at v0.2.0.
- **Package `vet`:** the root package is named `vet`, after its path, instead of `analyzers`: call `vet.All()` and `vet.Custom()`.
- **`CODING_KIT_ROLE`** replaces `AGENTIC_KIT_ROLE`, the old name of the repository.

### Added
- **`connectvalidate`:** flags `connect.NewServer()` (connect-go v2) with no interceptors in a package that never imports `connectrpc.com/validate` or `buf.build/go/protovalidate`, so each handler gets its request message unchecked and the `buf.validate` rules never run. Fix: `connect.NewServer(validate.NewServerInterceptor())`.
- **`gooselock`:** flags goose runs that take no lock: the package-level `Up`, `Down`, `Redo`, `Reset` and `Run` functions, and `NewProvider` without `WithSessionLocker` or `WithLocker`. Two deploys that migrate at once then both apply the same migration. Read-only `Run` commands and dialects goose has no locker for (all but PostgreSQL and MySQL), set in the package or one it imports, pass. Fix: `goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))`, with `locker` from `lock.NewPostgresSessionLocker`. It replaces the SQL kit's text check of Go files.
- **`httperrortext`:** flags `http.Error` with a constant 5xx status and a message built from an error's text (`err.Error()`, or an error in `fmt.Sprint`/`Sprintf`/`Sprintln`). A server error's text can name hosts, users, paths, SQL or secrets. Fix: log the error and send `http.StatusText(code)`. The TypeScript kit's `no-sensitive-output` holds the same line for responses.
- **`invisiblechar`:** flags characters that render as nothing in Go source: zero-width space, soft hyphen, direction marks, Hangul fillers, invisible operators, tag characters and stacked variation selectors. It reads the characters bidichk, asciicheck and the Go scanner leave out, the same set as the TypeScript kit's `no-invisible-characters`.
- **`validatetag`:** flags go-playground/validator `validate` struct tags that panic the first time validator checks the type, or that never check what they say. It reads typo'd rule names (`Required` for `required`) that neither the package nor one it imports registers, empty rules, spaces around a rule (`required, email`), `keys`/`endkeys` out of place, `dive` on a non-list, rules on a kind they panic on (`min` on a bool, `datetime` on a `time.Time`), numbers they cannot read (`max=1.5` on an int, `gte=-1` on a uint), `oneof` values an int never equals, cross-field rules (`eqfield`, `required_if`, `required_with`, …) that name a missing field, often its JSON name, `required_if=Count nil` on a number, which panics once `Count` is set, `required` after `omitempty` or `omitzero`, and tag keys one or two edits from `validate`. Each finding was checked against validator v10.30.6; on validator's own test suite it reports the 27 tags the suite expects to panic or never check, and nothing else.
- **`websocketorigin`:** flags `github.com/coder/websocket` `AcceptOptions` with `InsecureSkipVerify: true` or an `OriginPatterns` entry `"*"`, which let any web page open the socket with a visitor's cookies (cross-site WebSocket hijacking).

### Fixed
- **`slogsafe`:** reports a logged `url.URL`, `*url.URL` (`r.URL`) or `url.Values` (`r.Form`). A URL is a `fmt.Stringer`, so it passed as safe, yet `String` keeps the userinfo password and the query, and `slog.TextHandler` prints it.

## 0.2.0

### Added
- **First tagged release.** `kit-vet` runs 20 passes: 18 custom analyzers (`boundedio`, `connstream`, `franzgo`, `httpclienttimeout`, `jsonduration`, `jsonv2omitempty`, `mainrootctx`, `pgxrowsaffected`, `protojson`, `secretequal`, `shutdown`, `slogsafe`, `telemetrykeys`, `testclock`, `timeequal`, `txscope`, `unfailabletest`, `wirealloc`) and the upstream `scannererr` and `sqlrowserr` passes from `golang.org/x/tools`, which `golangci-lint`'s `govet` does not run yet.
