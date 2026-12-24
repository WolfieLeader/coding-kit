// Package dep declares types without importing encoding/json/v2; package use
// marshals them with it.
package dep

import "time"

type Settings struct {
	Timeout  time.Duration  `json:"timeout"`
	Grace    *time.Duration // v2 encodes untagged exported fields too
	Hidden   time.Duration  `json:"-"`
	Nano     time.Duration  `json:"nano,format:nano"`
	Inner    Inner          `json:"inner"`
	Skipped  Inner          `json:"-"`
	Custom   Custom         `json:"custom"`
	internal time.Duration
}

// Stamped has a time that v2 can write, and one that it refuses.
type Stamped struct {
	At  time.Time  `json:"at"`
	Day *time.Time `json:"day,format:DateOnly"`
}

type Inner struct {
	Retry time.Duration `json:"retry"`
}

// Custom encodes itself, so v2 reads its fields only to fill one.
type Custom struct {
	Wait time.Duration `json:"wait"`
}

func (c Custom) MarshalJSON() ([]byte, error) { return []byte(`"` + c.Wait.String() + `"`), nil }

type Lists struct {
	Array [2]Item         `json:"array"`
	Map   map[string]Kept `json:"map"`
	*Base
	Named  Outer
	anonym struct{ Wait time.Duration }
}

type Item struct {
	Every time.Duration `json:"every"`
}

type Kept struct {
	Until time.Duration `json:"until"`
}

type Base struct {
	Since time.Duration `json:"since"`
}

type Outer = struct {
	Limit time.Duration `json:"limit"`
}

type Old struct {
	Every time.Duration `json:"every,format:units"`
	Since time.Duration `json:"-"`
}
