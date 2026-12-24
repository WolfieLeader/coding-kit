# droppedcheck

Use the answer of every check.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

A check only protects you when the code stops on a no. `hmac.Equal(got, want)` on a line of its own compares the two and goes on either way, so a forged webhook is handled like a real one.

## ❌ Bad

```go
import "crypto/hmac"

func handle(got, want []byte) {
	hmac.Equal(got, want)
	ship()
}

func ship() {}
```

```go
type user struct{ admin bool }

func (u user) IsAdmin() bool { return u.admin }

func deleteAll(u user) {
	u.IsAdmin()
	drop()
}

func drop() {}
```

## ✅ Good

```go
import "crypto/hmac"

func handle(got, want []byte) bool {
	if !hmac.Equal(got, want) {
		return false
	}

	ship()

	return true
}

func ship() {}
```

## Details

A check on a line of its own, also after `defer` and `go`. The checks are `hmac.Equal`, `subtle.ConstantTimeCompare`, `bytes.Equal`, the `Verify` functions of `crypto`, and a function of any package, or in a variable, that answers one `bool` and is named as a question: `Is…`, `Has…`, `Can…`, `Verify…`, `CheckAccess`, `ValidSignature` and the like.

A check that returns an error is left to `errcheck`, which the kit's lint config turns on. `_ = f()` passes: it says that the answer is dropped on purpose. An answer that is only logged, or asked in an `if` with an empty body, isn't seen.
