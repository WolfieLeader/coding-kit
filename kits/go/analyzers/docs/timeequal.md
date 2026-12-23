# timeequal

Compare two times with `Equal`.

**Severity:** 🟡 Medium · **Stack:** Standard library · **Runs:** Always

## Why

`!=` also compares the time zone and the monotonic clock, so the same moment can be "different".

## ❌ Bad

```go
import "time"

func moved(before, after time.Time) bool {
	return before != after
}
```

## ✅ Good

```go
import "time"

func moved(before, after time.Time) bool {
	return !before.Equal(after)
}
```

## Details

`time.Time` compared with `!=` (closes `staticcheck QF1009`'s `==`-only blind spot). `t != t.UTC()`, which asks whether `t` is already in UTC, passes, and so do the times of two files (`a.ModTime() != b.ModTime()`), which hold no monotonic clock.
