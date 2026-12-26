package platforms

import "testing"

var tests = []struct{ in, want string }{{"1", "1"}}

func TestHere(t *testing.T) {
	for _, tt := range tests {
		t.Log(tt.in)
	}
}

func TestLocal(t *testing.T) {
	for _, tt := range []struct {
		in   string
		want string // want `the test never reads want`
	}{{"1", "1"}} {
		t.Log(tt.in)
	}
}
