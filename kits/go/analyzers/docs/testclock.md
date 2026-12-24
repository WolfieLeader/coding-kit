# testclock

Don't let a unit test wait for real time.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Unit tests only

## Why

A fixed wait is too short on a slow day, so the test fails at random. Inside `synctest` time passes at once.

## ❌ Bad

```go
// retry_test.go
import (
	"testing"
	"time"
)

func TestRetry(t *testing.T) {
	calls := 0
	time.AfterFunc(10*time.Millisecond, func() { calls++ })
	<-time.After(20 * time.Millisecond)
	if calls != 1 {
		t.Fatal(calls)
	}
}
```

## ✅ Good

```go
// retry_test.go
import (
	"testing"
	"testing/synctest"
	"time"
)

func TestRetry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		calls := 0
		time.AfterFunc(10*time.Millisecond, func() { calls++ })
		time.Sleep(20 * time.Millisecond)
		synctest.Wait()
		if calls != 1 {
			t.Fatal(calls)
		}
	})
}
```

## Details

Wall-clock sleep/ticker disguises in unit `*_test.go` (`<-time.After`, `<-time.NewTimer(d).C`, `time.Tick`) outside `testing/synctest` bubbles and integration/e2e tests (an `integration` or `e2e` build tag, or one built on it such as `integration_tests` or `e2e_test`, but not `!integration`, file suffix, or folder below the module root). A pause between two looks at a condition passes, unless the loop looks only at the clock, its own counter or a table's row. So does a constant wait of 10 minutes or more: `go test` has killed the test by then, so it is a process that hangs on purpose.
