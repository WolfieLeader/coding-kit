# shutdown

Stop a server cleanly on `SIGTERM`, within a time limit.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Always, its signal check not with `CODING_KIT_ROLE=cli`

## Why

Docker and Kubernetes send `SIGTERM`, not Ctrl-C. A server that doesn't handle it is killed a few seconds later, with its open requests.

## ❌ Bad

```go
import (
	"context"
	"os/signal"
	"syscall"
)

func untilStopped(ctx context.Context) (context.Context, context.CancelFunc) {
	return signal.NotifyContext(ctx, syscall.SIGINT)
}
```

This waits for ever for the slowest request.

```go
import (
	"context"
	"net/http"
)

func stop(server *http.Server) error {
	return server.Shutdown(context.Background())
}
```

## ✅ Good

```go
import (
	"context"
	"net/http"
	"os/signal"
	"syscall"
	"time"
)

func serve(ctx context.Context, server *http.Server) error {
	ctx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	<-ctx.Done()

	limit, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()

	return server.Shutdown(limit)
}
```

## Details

`signal.Notify`/`NotifyContext` catching `SIGINT`/`os.Interrupt` when no call in the package's non-test files catches `SIGTERM` (skipped for the `cli` role, and when a call gets its signals from elsewhere, so that `SIGTERM` can be one of them), `http.Server.Shutdown(context.Background()/TODO())`, also through a variable, and `http.Server.Close()` without `Shutdown` in the same function or in another method of the same type (a wrapper's `Close` beside its `Shutdown`).
