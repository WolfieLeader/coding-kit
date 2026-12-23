# jsonduration

Say how `encoding/json/v2` writes a `time.Duration`.

**Severity:** 🟡 Medium · **Stack:** JSON v2 · **Runs:** Always

## Why

Version 2 refuses a duration with no format, so the call fails when it runs. Version 1 writes nanoseconds.

## ❌ Bad

```go
import (
	"encoding/json/v2"
	"time"
)

type Config struct {
	Timeout time.Duration `json:"timeout"`
}

func encode(config Config) ([]byte, error) {
	return json.Marshal(config)
}
```

## ✅ Good

```go
import (
	"encoding/json/v2"
	"time"
)

type Config struct {
	Timeout time.Duration `json:"timeout,format:units"`
}

func encode(config Config) ([]byte, error) {
	return json.Marshal(config)
}
```

## Details

Exported `time.Duration` struct fields with a `json` tag missing `,format:`, in packages where a file imports `encoding/json/v2` (fails at run time there; `encoding/json` writes nanoseconds and is fine). A struct from another package, and an untagged field of the package's own, are reported at the v2 `Marshal`/`Unmarshal` call that reaches them. A type with its own JSON methods is checked only there, in a direction it has no method for.
