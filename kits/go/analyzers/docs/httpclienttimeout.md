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

`http.Client{}` / `new(http.Client)` / `new(http.Client{})` / `new(*http.DefaultClient)` / zero-value `http.Client` with no `Timeout`.

These pass:

- A custom `Transport`. An `http.Transport` counts when it sets a limit, such as `DialContext`, `TLSHandshakeTimeout` or `ResponseHeaderTimeout`. One with only a `TLSClientConfig` has none, and lost the dial limit of `http.DefaultTransport` too.
- An explicit `Timeout: 0` (a stream that must stay open).
- A local client, when each request that it sends carries a context with a deadline.
- A client that gets its `Timeout` on a later line, or that is only copied, when each copy gets one.
- `if client == nil { client = &http.Client{} }`, when the requests carry a context of the caller.

For a client in a field, `s.client`, that line must be in the same function: another function sets it for some of them.
