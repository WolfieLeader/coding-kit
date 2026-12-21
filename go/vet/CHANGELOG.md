# Changelog

All notable changes to the `kit-vet` Go module (`github.com/WolfieLeader/coding-kit/go/vet`) are documented in this file. A tag `go/vet/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

### Breaking
- **New module path:** `github.com/WolfieLeader/coding-kit/go/vet`, moved from `kits/go/analyzers`. Install with `go get -tool github.com/WolfieLeader/coding-kit/go/vet/cmd/kit-vet@<tag>`; tags are now `go/vet/vX.Y.Z`. The old path stops at v0.2.0.
- **`CODING_KIT_ROLE`** replaces `AGENTIC_KIT_ROLE`, the old name of the repository.

### Added
- **`connectvalidate`:** flags `connect.NewServer()` (connect-go v2) with no interceptors in a package that never imports `connectrpc.com/validate` or `buf.build/go/protovalidate`, so each handler gets its request message unchecked and the `buf.validate` rules never run. Fix: `connect.NewServer(validate.NewServerInterceptor())`.
- **`httperrortext`:** flags `http.Error` with a constant 5xx status and a message built from an error's text (`err.Error()`, or an error in `fmt.Sprint`/`Sprintf`/`Sprintln`). A server error's text can name hosts, users, paths, SQL or secrets. Fix: log the error and send `http.StatusText(code)`. The TypeScript kit's `no-sensitive-output` holds the same line for responses.
- **`invisiblechar`:** flags characters that render as nothing in Go source: zero-width space, soft hyphen, direction marks, Hangul fillers, invisible operators, tag characters and stacked variation selectors. It reads the characters bidichk, asciicheck and the Go scanner leave out, the same set as the TypeScript kit's `no-invisible-characters`.
- **`websocketorigin`:** flags `github.com/coder/websocket` `AcceptOptions` with `InsecureSkipVerify: true` or an `OriginPatterns` entry `"*"`, which let any web page open the socket with a visitor's cookies (cross-site WebSocket hijacking).

## 0.2.0

### Added
- **First tagged release.** `kit-vet` runs 20 passes: 18 custom analyzers (`boundedio`, `connstream`, `franzgo`, `httpclienttimeout`, `jsonduration`, `jsonv2omitempty`, `mainrootctx`, `pgxrowsaffected`, `protojson`, `secretequal`, `shutdown`, `slogsafe`, `telemetrykeys`, `testclock`, `timeequal`, `txscope`, `unfailabletest`, `wirealloc`) and the upstream `scannererr` and `sqlrowserr` passes from `golang.org/x/tools`, which `golangci-lint`'s `govet` does not run yet.
