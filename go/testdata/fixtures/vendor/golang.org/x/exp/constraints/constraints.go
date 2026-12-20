// Written by hand: the two constraints the fixtures use, declared the way the
// real package declares them. The rest of the stand-in is generated.

package constraints

import "cmp"

// Integer is any integer type.
type Integer interface {
	~int | ~int8 | ~int16 | ~int32 | ~int64 | ~uint | ~uint8 | ~uint16 | ~uint32 | ~uint64 | ~uintptr
}

// Ordered is redundant since cmp.Ordered, and marked for the inliner.
//
//go:fix inline
type Ordered = cmp.Ordered
