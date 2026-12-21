---
name: go-service-engineering
description: Go 1.27 service engineering discipline covering stdlib-first architecture, slog redaction, context propagation, graceful shutdown, the coding-kit Go analyzers, and package boundary tests.
license: MIT
---

# Go 1.27 Service Engineering

Pair this skill with `go/STACK.md`, `golangci-lint`, and the Go analyzers (24 custom Go analyzers in `go/vet/`, run as `go tool coding-kit`).

## 1. Stdlib-First Go 1.27

- Prefer the Go 1.27 standard library before adding dependencies: `net/http` enhanced routing (`GET /items/{id}`), `log/slog`, `encoding/json/v2`, `errors.Join`, `slices`, `maps`, `testing/synctest` for deterministic concurrency tests.
- Keep `main.go` thin: parse config once at startup, wire dependencies explicitly (constructor injection, no package-level mutable globals or `init()` side effects), and start the server.

## 2. Timeouts, Contexts & Graceful Shutdown

- Pass `ctx context.Context` as the first parameter of every I/O function; never call `context.Background()` or `context.TODO()` inside request handlers (the Go analyzers enforce this).
- Set explicit `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout`, `IdleTimeout`, and `MaxHeaderBytes` on every `http.Server`, and explicit timeouts on every `http.Client`.
- Handle `SIGINT` and `SIGTERM` with `signal.NotifyContext`, call `srv.Shutdown(shutdownCtx)` with a bounded deadline, and drain background workers via `errgroup.WithContext` before exiting.
- Bound every untrusted reader with `io.LimitReader` / `http.MaxBytesReader` (including compressed streams).

## 3. Security, Logging & Architecture Boundaries

- Use `crypto/subtle.ConstantTimeCompare` for secret/HMAC comparisons (never `==`, `bytes.Equal`, or `strings.EqualFold`).
- Log structured fields with `log/slog`; never log raw `req.URL.String()`, query strings, `Authorization`/`Cookie` headers, or secret struct fields (implement `slog.LogValuer` returning `"[REDACTED]"`).
- Enforce package folder discipline and required `doc.go` package comments mechanically with `templates/go/architecture_test.go`.
- Always run `go test -race -count=1 ./...` and `go vet ./...` before pushing.
