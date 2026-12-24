package scan

import (
	"bufio"
	"io"
	"strings"
	"testing"
)

// A cut read fails the assertion.
func TestLines(t *testing.T) {
	last := ""
	scanner := bufio.NewScanner(io.MultiReader(strings.NewReader("a\nb")))
	for scanner.Scan() {
		last = scanner.Text()
	}

	if last != "b" {
		t.Fatal(last)
	}
}
