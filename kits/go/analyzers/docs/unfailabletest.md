# unfailabletest

Write a test that can fail.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only

## Why

A test that runs no code, or compares two constants, stays green when the code breaks.

## ❌ Bad

```go
// config_test.go
import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

const DefaultTimeout = 30 * time.Second

func TestDefaultTimeout(t *testing.T) {
	assert.Equal(t, 30*time.Second, DefaultTimeout)
}
```

## ✅ Good

```go
// config_test.go
import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func load(text string) (time.Duration, error) { return time.ParseDuration(text) }

func TestLoad(t *testing.T) {
	timeout, err := load("30s")
	assert.NoError(t, err)
	assert.Equal(t, 30*time.Second, timeout)
}
```

## Details

A `TestXxx` that calls nothing but conversions and `t` methods that cannot fail it (an empty test, or `var _ I = (*T)(nil)` inside a test), and an assertion that compares two constants (`assert.Equal(t, 30*time.Second, DefaultTimeout)`, or an `if` on two constants whose body only fails `t`). `unsafe` sizes, `runtime.GOOS`/`GOARCH` and enums of the package under test (`int(StatusPaid)`, a wire value pinned on purpose), named string constants and two named constants are left out.
