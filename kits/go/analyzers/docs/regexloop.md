# regexloop

Compile a pattern once, before the loop.

**Severity:** 🟡 Medium · **Stack:** Performance · **Runs:** Always

## Why

`regexp.Compile` parses the pattern and builds a program for it, which takes far longer than most matches. In a loop over 10,000 lines that happens 10,000 times, for the same program each time.

## ❌ Bad

```go
import "regexp"

func dates(lines []string) []string {
	var found []string
	for _, line := range lines {
		found = append(found, regexp.MustCompile(`\d{4}-\d{2}-\d{2}`).FindString(line))
	}

	return found
}
```

## ✅ Good

```go
import "regexp"

var date = regexp.MustCompile(`\d{4}-\d{2}-\d{2}`)

func dates(lines []string) []string {
	var found []string
	for _, line := range lines {
		found = append(found, date.FindString(line))
	}

	return found
}
```

## Details

`Compile`, `MustCompile`, `CompilePOSIX` and `MustCompilePOSIX` in the body, the condition or the last part of a `for`, when the pattern is the same on each round: a constant, or a text made of variables that the loop leaves as they are.

**These pass:** a pattern that comes from the list which the loop goes over, one that a function of yours returns, one that is compiled on the first round alone (`if re == nil`) or on the last one (it ends in `return`), a closure, and tests. `regexp.MatchString` in a loop is reported by staticcheck's SA6000, which the kit runs.
