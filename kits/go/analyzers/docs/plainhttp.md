# plainhttp

Call other machines over `https://` and `wss://`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

Everyone between you and the other machine can read and change what goes over `http://`: a Wi-Fi network, a provider, a proxy. That includes the token in the header and the card number in the body.

## ❌ Bad

```go
import (
	"context"
	"net/http"
)

func charge(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodPost, "http://payments.example.com/charge", nil)
}
```

## ✅ Good

```go
import (
	"context"
	"net/http"
)

func charge(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodPost, "https://payments.example.com/charge", nil)
}
```

```go
import (
	"context"
	"net/http"
)

func health(ctx context.Context) (*http.Request, error) {
	return http.NewRequestWithContext(ctx, http.MethodGet, "http://localhost:8080/health", nil)
}
```

## Details

An address that is written in the code, whole or up to the end of its host, and goes into a call of `net/http` or a WebSocket package. It follows constants, variables, `base + "/path"` and `fmt.Sprintf`, and reports `http://%s.example.com` too: every name under it is on the internet.

These pass: `localhost`, a name without a dot (`http://billing:8080`), private, link-local and carrier addresses, and names under `.internal`, `.local`, `.svc`, `.test` and the like. So does an address from the config: that is the choice of whoever runs the program.
