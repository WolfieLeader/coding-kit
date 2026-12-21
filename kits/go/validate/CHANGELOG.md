# Changelog

All notable changes to the `validate` Go module (`github.com/WolfieLeader/coding-kit/kits/go/validate`) are documented in this file. A tag `kits/go/validate/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.1.0

### Added
- **`Decode[T]` and `Parse[T]`:** decode one JSON value into `T` with `encoding/json/v2` (no unknown or repeated keys, at most `MaxBody`, `application/json` only), require every field that is not a pointer, an interface, `omitzero` or `omitempty` (only the fields `encoding/json/v2` fills: of two that share a JSON name, the shallower, then the tagged one, and neither when they tie; a `case:ignore` field is not found under another field's exact name; a field behind a nil pointer to an unexported embedded struct, which v2 cannot set, may be missing; an unexported embedded struct with a JSON name is a member), then run the application's own `*validator.Validate`. Each problem is a JSON Pointer and a code, never the value sent.
- **`MaxIssues`:** an `Error` holds at most 100 issues, which keeps the work linear: a 1 MiB body of bad list items answers in under 100 ms. One input always gets the same issues in the same order: validator walks a map in random order, so a map's issues are sorted by path.
- **Lists and maps:** a slice, array or map `T` runs each struct element's tags.
- **Go 1.27.0:** the module asks for `go 1.27.0`, the first release with `encoding/json/v2` on by default, so adding it leaves a consumer's `go` line alone.
- **XML, YAML, TOML and TOON:** `ParseXML[T]` (standard library) and the `yaml`, `toml` and `toon` sub-packages turn a document into the JSON it means and run every check on it, with the same `json` tags, paths and codes. YAML is read as 1.2 (`no` is a string), and its dates, like TOML's local ones, stay the text written. A repeated key, a second YAML document, an alias bomb, a TOON row count that does not match, and an XML DOCTYPE are `malformed`. In XML a list member is its element repeated, and a lone empty element is the empty list.
- **`ParseValue[T]`:** runs the checks on any decoder's output. A `float64` or `float32` fills only a float field, so `8080.0` is `invalid_type` for an `int`. TOON has one number type, so its whole numbers up to 2^53 - 1 fill integer fields, and one past it, which may have been rounded, fills only a float.
- **`WriteError`:** answers an `*Error` as RFC 9457 problem details (`application/problem+json`) with its status, and any other error with a bare 500.
