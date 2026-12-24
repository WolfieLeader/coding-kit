# jsonduration

Say how `encoding/json/v2` writes a `time.Duration`.

**Severity:** 🟡 Medium · **Stack:** JSON v2 · **Runs:** Always

## Why

Version 2 has no way of its own to write a duration, so the call fails when it runs. The `format:` tag option doesn't help: Go 1.27 [dropped it before the release](https://go.dev/issue/79071), and refuses the whole struct for it.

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

```go
import (
	"encoding/json/v2"
	"time"
)

type Invoice struct {
	Due time.Time `json:"due,format:DateOnly"`
}

func encode(invoice Invoice) ([]byte, error) {
	return json.Marshal(invoice)
}
```

## ✅ Good

A type of your own that reads and writes `"1m30s"`:

```go
import (
	"encoding/json/v2"
	"time"
)

type Duration time.Duration

func (d Duration) MarshalText() ([]byte, error) {
	return []byte(time.Duration(d).String()), nil
}

func (d *Duration) UnmarshalText(text []byte) error {
	parsed, err := time.ParseDuration(string(text))
	*d = Duration(parsed)

	return err
}

type Config struct {
	Timeout Duration `json:"timeout"`
}

func encode(config Config) ([]byte, error) {
	return json.Marshal(config)
}
```

A number that names its unit:

```go
import (
	"encoding/json/v2"
	"time"
)

type Config struct {
	TimeoutMS int64 `json:"timeout_ms"`
}

func encode(timeout time.Duration) ([]byte, error) {
	return json.Marshal(Config{TimeoutMS: timeout.Milliseconds()})
}
```

An option of the call, when the struct isn't yours to change:

```go
import (
	"encoding/json/v2"
	"strconv"
	"time"
)

type Config struct {
	Timeout time.Duration `json:"timeout"`
}

var milliseconds = json.WithMarshalers(json.MarshalFunc(func(d time.Duration) ([]byte, error) {
	return strconv.AppendInt(nil, d.Milliseconds(), 10), nil
}))

func encode(config Config) ([]byte, error) {
	return json.Marshal(config, milliseconds)
}
```

To read it back, pass `json.WithUnmarshalers`.

## Details

- **What it reports:** an exported `time.Duration` or `*time.Duration` field with a `json` tag, in a package where a file imports `encoding/json/v2`. A struct from another package, and an untagged field of the package's own, are reported at the v2 `Marshal`/`Unmarshal` call that reaches them.
- **A `time.Time` is reported only with `format:`.** Without it, Go writes RFC 3339.
- **A type with JSON or text methods of its own** (`MarshalJSON`, `MarshalText` and the like) is checked only at those calls, in a direction it has no method for.
- **Options:** a call passes when an option may say how to write a duration: `json.WithMarshalers` to write, `json.WithUnmarshalers` to read, or `FormatDurationAsNano` and `DefaultOptionsV1` of `encoding/json`, also from a list that your code fills (`opts[0] = …`). So does one whose options come from out of sight, such as a parameter or another package. In a package with such a call, a tagged field is reported only at the calls without one.
- **`format:` is reported with every option.** Go refuses the struct before it asks your marshaler.
- **`encoding/json`, version 1,** writes nanoseconds, so a package with only that isn't checked. It refuses `format:` too.
