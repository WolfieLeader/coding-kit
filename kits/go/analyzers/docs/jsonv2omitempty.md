# jsonv2omitempty

Use `omitzero` to leave out a zero in `encoding/json/v2`.

**Severity:** 🟡 Medium · **Stack:** JSON v2 · **Runs:** Always

## Why

In version 2 `omitempty` looks at the JSON, and `0`, `false` and a zero time are not empty there. So they are written after all.

## ❌ Bad

```go
import "encoding/json/v2"

type Event struct {
	Count int `json:"count,omitempty"`
}

func encode(event Event) ([]byte, error) {
	return json.Marshal(event)
}
```

## ✅ Good

```go
import "encoding/json/v2"

type Event struct {
	Count int `json:"count,omitzero"`
}

func encode(event Event) ([]byte, error) {
	return json.Marshal(event)
}
```

## Details

`json:"...,omitempty"` on `bool`, numeric, or `time.Time` fields in packages where a file imports `encoding/json/v2` (does not omit zero values; suggests `omitzero`). A file that imports only `encoding/json` (v1) is left alone, and so is a private struct that the package neither fills in nor encodes, alone or in a list, a map or a field. In `package main` an exported struct counts as private, and under `internal/` one whose name says that the program takes it in, such as `ResetRequest`, `SearchInput` or `CallFilter`. A struct with a `toml` or `yaml` tag comes from a file of settings, and passes unless the package encodes it as JSON. What a `json:"-"` field or a type with its own JSON or text method holds isn't encoded. A test that does so doesn't count.
