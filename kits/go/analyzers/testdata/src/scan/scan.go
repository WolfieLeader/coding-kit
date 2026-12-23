package scan

import (
	"bufio"
	"io"
)

func count(r io.Reader) int {
	lines := 0
	scanner := bufio.NewScanner(r) // want "bufio.Scanner"
	for scanner.Scan() {
		lines++
	}

	return lines
}
