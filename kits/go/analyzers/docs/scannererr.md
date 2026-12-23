# scannererr

Ask a `bufio.Scanner` for its error after the loop.

**Severity:** 🟡 Medium · **Stack:** Standard library · **Runs:** Always

## Why

`Scan` returns false both at the end and on an error, such as a line over 64 KB. Without `Err()` a half-read file looks complete. This pass comes from `golang.org/x/tools`.

## ❌ Bad

```go
import (
	"bufio"
	"io"
)

func count(r io.Reader) int {
	lines := 0
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		lines++
	}

	return lines
}
```

## ✅ Good

```go
import (
	"bufio"
	"io"
)

func count(r io.Reader) (int, error) {
	lines := 0
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		lines++
	}

	return lines, scanner.Err()
}
```

## Details

`bufio.Scanner` loop missing a final `sc.Err()` check. Test files are left out: a test whose scan was cut short misses the line that it asks for, and fails.
