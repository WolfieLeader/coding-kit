# mainrootctx

Make the root context in `main()` and pass it on.

**Severity:** ⚪ Low · **Stack:** Contexts · **Runs:** In `main.go`

## Why

A new `context.Background()` further down is never cancelled, so that work goes on after the program was told to stop.

## ❌ Bad

```go
package main

import "context"

func main() {
	run()
}

func run() {
	serve(context.Background())
}

func serve(ctx context.Context) { <-ctx.Done() }
```

## ✅ Good

```go
package main

import (
	"context"
	"os/signal"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	serve(ctx)
}

func serve(ctx context.Context) { <-ctx.Done() }
```

## Details

`context.Background()` / `context.TODO()` in `package main`'s `main.go` outside `func main()` (closes `forbidigo`'s `main.go` allow-list loophole; `forbidigo` reports the other files). `signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)`, or with the signals in a list, passes in a function that gets no context, such as a `run()` that returns the exit code: it is the root, and the signal ends it. Shutdown work that must outlive the signal context uses `context.WithTimeout(context.WithoutCancel(ctx), d)`.
