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

type Inner struct {
	Retry time.Duration `json:"retry"`
}

// Custom encodes itself, so v2 reads its fields only to fill one.
type Custom struct {
	Wait time.Duration `json:"wait"`
}

func (c Custom) MarshalJSON() ([]byte, error) { return []byte(`"` + c.Wait.String() + `"`), nil }
