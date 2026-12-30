# failopen

Refuse when the check itself fails.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

The database that holds the roles is down for a second, `isAdmin` answers `true`, and everyone is an admin. Whoever can make the check fail, with a strange ID or a flood of requests, gets in.

## ❌ Bad

```go
import "errors"

func isAdmin(id string) bool {
	ok, err := hasRole(id, "admin")
	if err != nil {
		return true
	}

	return ok
}

func hasRole(_, _ string) (bool, error) { return false, errors.New("down") }
```

```go
import "net/http"

func requireAdmin(next http.Handler, check func(*http.Request) (bool, error)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := check(r)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		if !ok {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}

		next.ServeHTTP(w, r)
	})
}
```

## ✅ Good

```go
import (
	"errors"
	"log/slog"
)

func isAdmin(id string) bool {
	ok, err := hasRole(id, "admin")
	if err != nil {
		slog.Error("read roles", "error", err)
		return false
	}

	return ok
}

func hasRole(_, _ string) (bool, error) { return false, errors.New("down") }
```

```go
import "errors"

type limiter struct{}

// A limiter may let callers through while its store is down.
func (limiter) Allow(id string) bool {
	left, err := count(id)
	if err != nil {
		return true
	}

	return left > 0
}

func count(string) (int, error) { return 0, errors.New("down") }
```

## Details

**A yes from a failed check.** `return true` on the lines that run only when the check gave an error, in a function that answers a `bool` and whose name asks about rights: a word such as `admin`, `allowed`, `access`, `verify` or `signature`, or `can` with what it lets you do, right after it (`canDelete`, `canRefundOrder`) or after who does it (`canUserEdit`). `canParseList` and `canRenderView` ask whether something works, and pass. A name whose yes keeps someone out (`isBlocked`, `isTokenExpired`) passes. It knows the error in an `if`, an `else`, a `switch`, `err != nil || !ok`, a named result (also `allowed = true` before a bare `return`) and a function in a variable.

These pass: a limiter, an error that is an answer (`sql.ErrNoRows`), and `return true, err`, whose caller sees the error.

**A middleware that goes on.** One that is named for what it requires (`requireAdmin`, `AdminOnly`, `AuthMiddleware`) and calls the next handler after an error, or only logs the error and goes on. One that only looks who is there (`withSession`), or gives everyone a session, may go on without.
