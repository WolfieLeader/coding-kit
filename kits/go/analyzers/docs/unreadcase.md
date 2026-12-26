# unreadcase

Read each field that a test's cases set.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only

## Why

A case that says `wantErr: true` looks checked. When no line reads `wantErr`, it passes whether the code fails or not.

## ❌ Bad

```go
// port_test.go
import (
	"strconv"
	"testing"
)

func TestAtoi(t *testing.T) {
	for _, tt := range []struct {
		in      string
		want    int
		wantErr bool
	}{
		{"8080", 8080, false},
		{"http", 0, true},
	} {
		got, _ := strconv.Atoi(tt.in)
		if got != tt.want {
			t.Errorf("Atoi(%q) = %d, want %d", tt.in, got, tt.want)
		}
	}
}
```

## ✅ Good

```go
// port_test.go
import (
	"strconv"
	"testing"
)

func TestAtoi(t *testing.T) {
	for _, tt := range []struct {
		in      string
		want    int
		wantErr bool
	}{
		{"8080", 8080, false},
		{"http", 0, true},
	} {
		got, err := strconv.Atoi(tt.in)
		if got != tt.want || (err != nil) != tt.wantErr {
			t.Errorf("Atoi(%q) = %d, %v, want %d, error %v", tt.in, got, err, tt.want, tt.wantErr)
		}
	}
}
```

## Details

A field of a test table that no line of the package reads: `wantErr` set in the cases and never compared, or an input such as `percentage` that never reaches the code. A table is a slice, an array or a map literal of structs, with the struct written in place or declared in the same function. It is followed through its variable, `range`, `tests[i]` and copies such as `tt := tt`.

Left out, because something else can read the field:

- a case or a table that is used whole, as in `run(t, tt)`, `t.Logf("%+v", tt)` or `append(tests, …)`
- a struct type that the package declares, or that holds cases outside the table
- a table that other packages see, and a package's table when a file for another platform can use it

An embedded field is left out too: its methods can use it. Writing `tt.want = 1` counts as a read.
