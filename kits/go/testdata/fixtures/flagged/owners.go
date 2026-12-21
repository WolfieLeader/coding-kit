package flagged

import (
	"fmt"
	"io"
	"sort"
	"strings"
	"sync"
)

// Two checks know each defect in this file. One of them owns it, so one
// linter reports it.

// Shift moves every bit out of the value. govet owns it, not staticcheck SA9006.
func Shift(n int8) int8 {
	return n << 8 // want govet
}

// SortArray sorts what is not a slice. staticcheck owns it, not govet sortslice.
func SortArray(a [2]int) {
	sort.Slice(a, func(i, j int) bool { return a[i]%2 < a[j]%2 }) // want staticcheck
}

// Extend appends nothing. gocritic owns it, not govet appends or staticcheck SA4021.
func Extend(xs []int) []int {
	xs = append(xs) // want gocritic

	return xs
}

// Dashes replaces nothing. gocritic owns it, not staticcheck SA1018.
func Dashes(s string) string {
	return strings.Replace(s, "-", "", 0) // want gocritic
}

// Kind has a case that never matches. gocritic owns it, not staticcheck SA4020.
func Kind(v any) string {
	switch v.(type) {
	case io.Reader:
		return "reader"
	case io.ReadCloser: // want gocritic
		return "closer"
	default:
		return ""
	}
}

// Same asserts to the type the value has. staticcheck owns it, not gocritic sloppyTypeAssert.
func Same(rc io.ReadCloser) io.Closer {
	return rc.(io.ReadCloser) // want staticcheck
}

// Sorted converts and sorts nothing. staticcheck owns it, not gocritic badSorting.
func Sorted(xs []int) []int {
	xs = sort.IntSlice(xs) // want staticcheck

	return xs
}

// Touch locks and unlocks at once. gocritic owns it, not staticcheck SA2001.
func Touch(mu *sync.Mutex) {
	mu.Lock()
	mu.Unlock() // want gocritic
}

// Narrower compares after a conversion that drops bits. gocritic truncateCmp owns it: gosec G115,
// which reports every conversion that drops bits, is off.
func Narrower(n int64, m int8) bool {
	return int8(n) < m // want gocritic
}

// Wrap formats with a string that is not constant. govet printf and staticcheck SA1006 report it, each with cases the other misses; gocritic dynamicFmtString adds none.
func Wrap(msg string) error {
	return fmt.Errorf(msg) // want govet,staticcheck
}

// Mute replaces another package's error. reassign owns it, not gocritic externalErrorReassign.
func Mute() {
	io.EOF = nil // want reassign
}
