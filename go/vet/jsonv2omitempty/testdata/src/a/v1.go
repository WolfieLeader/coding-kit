package a

import (
	"encoding/json"
	"time"
)

// Legacy v1 files do not import encoding/json/v2 and are left alone.
type Legacy struct {
	Count     int       `json:"count,omitempty"`
	Enabled   bool      `json:"enabled,omitempty"`
	CreatedAt time.Time `json:"created,omitempty"`
}

func EncodeLegacy(v Legacy) ([]byte, error) {
	return json.Marshal(v)
}
