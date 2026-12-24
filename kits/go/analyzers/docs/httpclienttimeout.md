# httpclienttimeout

Give every `http.Client` a time limit.

**Severity:** 🟠 High · **Stack:** HTTP · **Runs:** Always

## Why

A client with no `Timeout` waits as long as the other side likes, so one slow server can hold all your goroutines.

## ❌ Bad

```go
import "net/http"

func newClient() *http.Client {
	return &http.Client{}
}
```

## ✅ Good

```go
import (
	"net/http"
	"time"
)

func newClient() *http.Client {
	return &http.Client{Timeout: 10 * time.Second}
}
```

## Details

`http.Client{}` / `new(http.Client)` / `new(http.Client{})` / `new(*http.DefaultClient)` / zero-value `http.Client` with no `Timeout`. A custom `Transport`, an explicit `Timeout: 0` (a stream that must stay open), a local client whose requests carry a context with a deadline, and a client that gets its `Timeout` on a later line pass. For a client in a field, `s.client`, that line must be in the same function: another function sets it for some of them.
