# Changelog

All notable changes to the `validate` Go module (`github.com/WolfieLeader/coding-kit/go/validate`) are documented in this file. A tag `go/validate/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.1.0

### Added
- **`Decode[T]` and `Parse[T]`:** decode one JSON value into `T` with `encoding/json/v2` (no unknown or repeated keys, at most `MaxBody`, `application/json` only), require every field that is not a pointer, an interface, `omitzero` or `omitempty` (only the fields `encoding/json/v2` fills: of two that share a JSON name, the shallower, then the tagged one, and neither when they tie; a `case:ignore` field is not found under another field's exact name; a field behind a nil pointer to an unexported embedded struct, which v2 cannot set, may be missing; an unexported embedded struct with a JSON name is a member), then run the application's own `*validator.Validate`. Each problem is a JSON Pointer and a code, never the value sent.
- **`MaxIssues`:** an `Error` holds at most 100 issues, which keeps the work linear: a 1 MiB body of bad list items answers in under 100 ms.
- **Lists and maps:** a slice, array or map `T` runs each struct element's tags.
- **Go 1.27.0:** the module asks for `go 1.27.0`, the first release with `encoding/json/v2` on by default, so adding it leaves a consumer's `go` line alone.
- **`WriteError`:** answers an `*Error` as RFC 9457 problem details (`application/problem+json`) with its status, and any other error with a bare 500.
