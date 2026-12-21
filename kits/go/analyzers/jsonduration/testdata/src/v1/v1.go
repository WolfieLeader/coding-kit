// Package v1 marshals with encoding/json, which writes a time.Duration as
// nanoseconds, so a field without a format option works.
package v1

import (
	"encoding/json"
	"time"
)

type Config struct {
	Timeout time.Duration  `json:"timeout"`
	Grace   *time.Duration `json:"grace,omitempty"`
}

func encode(c Config) ([]byte, error) { return json.Marshal(c) }
