package a

import (
	"strings"
	"testing"
)

// The comment is what this test should strip, and the loop forgot it. A name beside it says nothing of that.
func TestStrip(t *testing.T) {
	for _, tt := range []struct {
		name    string
		comment string // want `the test never reads comment`
		want    string
	}{
		{"line", "// a", ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := strings.TrimPrefix("", "//"); got != tt.want {
				t.Error(got)
			}
		})
	}
}
