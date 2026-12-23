package a

import (
	"io/fs"
	"time"
)

func bad(a, b time.Time) bool {
	return a != b // want "do not compare time.Time with !="
}

func good(a, b time.Time, pa, pb *time.Time) bool {
	if !a.Equal(b) {
		return true
	}

	return pa != pb && pa != nil
}

// These check the location: Equal ignores it, so the check would never fire.
func goodLocation(t time.Time, loc *time.Location, r struct{ At time.Time }) bool {
	return t != t.UTC() || t.Local() != t || t != t.In(loc) || r.At != r.At.UTC()
}

func badOther(t, u time.Time) bool {
	return time.Now() != time.Now().UTC() || // want "do not compare time.Time with !="
		t != u.UTC() || // want "do not compare time.Time with !="
		t != t.Truncate(time.Second) // want "do not compare time.Time with !="
}

func goodFileTimes(before, after fs.FileInfo) bool { return after.ModTime() != before.ModTime() }

func badFileTime(file fs.FileInfo, seen time.Time) bool {
	return file.ModTime() != seen // want "do not compare time.Time with !="
}
