package a

import (
	"fmt"
	"os"
	"slices"
	"strconv"
	"testing"
)

func TestInPlace(t *testing.T) {
	for _, tt := range []struct {
		in      string
		want    int
		wantErr bool // want `the test never reads wantErr, so a case that sets it changes nothing: use it, or delete the field`
	}{
		{"1", 1, false},
		{"x", 0, true},
	} {
		if got, _ := strconv.Atoi(tt.in); got != tt.want {
			t.Error(got)
		}
	}
}

func TestVariable(t *testing.T) {
	tests := map[string]struct {
		in         string
		want, code int // want `the test never reads code`
	}{
		"one": {in: "1", want: 1, code: 3},
	}

	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			tt := tt
			if got, _ := strconv.Atoi(tt.in); got != tt.want {
				t.Error(got, len(tests))
			}
		})
	}
}

func TestIndex(t *testing.T) {
	var tests = [...]*struct {
		in   string
		want int // want `the test never reads want`
		last bool
	}{{in: "1", want: 1}}

	for i := range tests {
		tt := (tests[i])
		_, _ = strconv.Atoi((*tt).in)
	}

	if first := &tests[0]; (*first).last {
		t.Error(tests[0].in)
	}
}

func TestLocalType(t *testing.T) {
	type testCase struct {
		in   string
		want int // want `the test never reads want`
	}

	for _, tt := range []testCase{testCase{"1", 1}, {"2", 2}} {
		_, _ = strconv.Atoi(tt.in)
	}
}

var shared = []struct {
	in   string
	note string // want `the test never reads note`
	want int
}{{"1", "one", 1}}

func TestShared(t *testing.T) {
	for _, tt := range shared {
		_, _ = strconv.Atoi(tt.in)
	}
}

func TestSharedToo(t *testing.T) {
	for _, tt := range shared {
		if tt.want != 1 {
			t.Error(tt.want)
		}
	}
}

// A shared table that other packages see can be read there.
var Exported = []struct{ in, want string }{{"1", "1"}}

func TestExported(t *testing.T) {
	for _, tt := range Exported {
		t.Log(tt.in)
	}
}

func check(any) {}

// Whatever gets a whole case or a whole table can read each field.
func TestWhole(t *testing.T) {
	for _, tt := range []struct{ in, want string }{{"1", "1"}} {
		t.Logf("%+v", tt)
		check(tt.in)
	}

	for _, tt := range []struct{ in, want string }{{"1", "1"}} {
		check(&tt)
	}

	for _, tt := range []struct{ in, want string }{{"1", "1"}} {
		tt := tt
		check(tt)
	}

	passed := []struct{ in, want string }{{"1", "1"}}
	check(passed)
	for _, tt := range passed {
		check(tt.in)
	}

	sorted := []struct{ in, want string }{{"1", "1"}}
	slices.Reverse(sorted)
	for _, tt := range sorted {
		check(tt.in)
	}

	kept := []struct{ in, want string }{{"1", "1"}}
	all := kept
	check(all)
	for _, tt := range kept {
		check(tt.in)
	}

	indexed := []struct{ in, want string }{{"1", "1"}}
	for i := range indexed {
		check(indexed[i])
	}

	changed := []struct{ in, want string }{{"1", "1"}}
	for _, tt := range changed {
		tt = changed[0]
		check(tt.in)
	}

	check([]struct{ in, want string }{{"1", "1"}})

	var tt struct{ in, want string }
	for _, tt = range []struct{ in, want string }{{"1", "1"}} {
		check(tt.in)
	}
	check(tt)
}

// The type holds cases of another table, which are used whole.
func TestTypeOfTwo(t *testing.T) {
	type testCase struct{ in, want string }

	run := func(tt testCase) { check(tt.want) }

	for _, tt := range []testCase{{"1", "1"}} {
		check(tt.in)
	}

	run(testCase{"2", "2"})
}

type declared struct{ in, want string }

// Other code can read the fields of a type that the package declares.
func TestDeclaredType(t *testing.T) {
	for _, tt := range []declared{{"1", "1"}} {
		check(tt.in)
	}
}

type base struct{ in string }

func (b base) text() string { return b.in }

// An embedded struct is read through what it brings.
func TestEmbedded(t *testing.T) {
	for _, tt := range []struct {
		base
		_    int
		want string
	}{{base{"1"}, 0, "1"}} {
		if tt.text() != tt.want {
			t.Error(tt.in)
		}
	}
}

// No loop goes over the cases, so this is no table of tests.
func TestNoLoop(t *testing.T) {
	for range []struct{ in string }{{"1"}} {
		check(nil)
	}

	counted := []struct{ in string }{{"1"}}
	for range counted {
		check(len(counted))
	}

	for _, n := range []int{1} {
		check(n)
	}

	for _, env := range os.Environ() {
		check(fmt.Sprint(env))
	}
}
