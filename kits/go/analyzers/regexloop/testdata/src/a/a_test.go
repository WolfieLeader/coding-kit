package a

import (
	"regexp"
	"testing"
)

func TestLoop(t *testing.T) {
	for range 3 {
		if regexp.MustCompile("a") == nil {
			t.Fatal("nil")
		}
	}
}
