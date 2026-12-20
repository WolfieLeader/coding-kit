package a

import "time"

func bad(a, b time.Time) bool {
	return a != b // want "do not compare time.Time with !="
}

func good(a, b time.Time, pa, pb *time.Time) bool {
	if !a.Equal(b) {
		return true
	}

	return pa != pb && pa != nil
}
