package flagged

import (
	"net/http"
	"strings"
	"sync"
	"time"

	"golang.org/x/exp/constraints"
)

// Color is an enum.
type Color int

// The colors.
const (
	Red Color = iota
	Green
	Blue
)

// The sizes. An explicit value in an iota block is easy to get wrong.
const ( // want iotamixing
	Small = iota
	Medium
	Large = 10
)

// Hex has a switch that misses a color.
func Hex(c Color) string {
	switch c { // want exhaustive
	case Red:
		return "#f00"
	case Green:
		return "#0f0"
	default:
		return ""
	}
}

// names is a map that misses a color.
var names = map[Color]string{ // want exhaustive
	Red:   "red",
	Green: "green",
}

// NameOf uses the map.
func NameOf(c Color) string { return names[c] }

// Shape is a sum type.
//
//sumtype:decl
type Shape interface{ shape() }

// Circle is a shape.
type Circle struct{ Radius float64 }

// Square is a shape.
type Square struct{ Side float64 }

// Triangle is a shape.
type Triangle struct{ Base, Height float64 }

func (Circle) shape()   {}
func (Square) shape()   {}
func (Triangle) shape() {}

// Area has a type switch that misses a variant.
func Area(s Shape) float64 {
	switch s := s.(type) { // want gochecksumtype
	case Circle:
		return s.Radius * s.Radius
	case Square:
		return s.Side * s.Side
	}

	return 0
}

// Sides has a default branch, which does not excuse the variant it misses.
func Sides(s Shape) int {
	switch s.(type) { // want gochecksumtype
	case Circle:
		return 0
	case Square:
		return 4
	default:
		return -1
	}
}

// Wait multiplies two durations.
func Wait(d time.Duration) time.Duration {
	return d * time.Second // want durationcheck
}

// Pad appends to a slice that already has three zero values.
func Pad() []int {
	padded := make([]int, 3)
	padded = append(padded, 1) // want makezero

	return padded
}

// Overwrite assigns a value that is never read.
func Overwrite() int {
	n := 1 // want ineffassign
	n = 2

	return n
}

// Count loops the way Go did before it could range over an integer.
func Count(n int) int {
	total := 0
	for i := 0; i < n; i++ { // want modernize
		total += i
	}

	return total
}

// Label never uses its second parameter.
func Label(c Color) string { return label(c, "unused") }

func label(c Color, prefix string) string { // want unparam
	return NameOf(c)
}

func forgotten() {} // want unused

// Patch replaces another package's variable for the whole program.
func Patch() {
	http.DefaultTransport = nil // want reassign
}

// Twice has two identical cases, so the second can never run.
func Twice(n int) string {
	switch {
	case n > 1:
		return "many"
	case n > 1: // want gocritic
		return "more"
	}

	return "few"
}

// Trim cuts a set of characters, not a suffix.
func Trim(name string) string {
	return strings.TrimRight(name, ".go.go") // want staticcheck
}

// Guarded holds a lock.
type Guarded struct {
	mu sync.Mutex
	n  int
}

// Inc adds one under the lock.
func (g *Guarded) Inc() {
	g.mu.Lock()
	g.n++
	g.mu.Unlock()
}

// Snapshot copies the struct, and the lock with it.
func Snapshot(g *Guarded) Guarded {
	return *g // want govet
}

// Résumé has a letter outside ASCII in its name.
type Résumé struct{} // want asciicheck

func init() { // want gochecknoinits
	_ = Red
}

//go:generat stringer -type=Color // want gocheckcompilerdirectives

// Fail ends the process from inside WaitGroup.Go.
func Fail(wg *sync.WaitGroup) {
	wg.Go(func() {
		panic("failed") // want revive,forbidigo
	})
}

// SameTime compares two times with ==, which also compares the clock reading and the location.
func SameTime(a, b time.Time) bool {
	return a == b // want staticcheck
}

// Classify is hard to follow: it nests and branches too much.
func Classify(a, b, c int, s string) string { // want gocognit
	if a > 0 {
		if b > 0 {
			if c > 0 {
				if s != "" {
					return "all"
				}

				return "numbers"
			}

			if s == "x" || s == "y" {
				return "pair"
			}
		} else if c > 0 {
			for i := range c {
				if i%2 == 0 && s != "" {
					return "even"
				}
			}
		}
	}

	for i := range a {
		switch {
		case i > b && i > c:
			if s == "" {
				return "big"
			}
		case i < b || i < c:
			if s != "" {
				return "small"
			}
		}
	}

	return ""
}

// Smaller uses a constraint the standard library has under another name.
// Its package marks it //go:fix inline, so govet inline owns it, not exptostd.
func Smaller[T constraints.Ordered](a, b T) T { // want govet
	if a < b {
		return a
	}

	return b
}
