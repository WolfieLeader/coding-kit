package a

import (
	"encoding/json/v2"
	"time"
)

type Event struct {
	Count     int       `json:"count,omitempty"`   // want "in encoding/json/v2, omitempty does not omit zero numeric values; use omitzero"
	Enabled   bool      `json:"enabled,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero bool values; use omitzero"
	CreatedAt time.Time `json:"created,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero time.Time values; use omitzero"
	GoodCount int       `json:"good_count,omitzero"`
	GoodFlag  bool      `json:"good_flag,omitzero"`
	GoodTime  time.Time `json:"good_time,omitzero"`
	Both      int       `json:"both,omitempty,omitzero"`
	Name      string    `json:"name,omitempty"`
	Tags      []string  `json:"tags,omitempty"`
	Ptr       *int      `json:"ptr,omitempty"`
}

type Pointed struct {
	Size int `json:"size,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero numeric values; use omitzero"
}

// The parts of a slice of pointers are pointers, though they are written without &.
func Point() []*Pointed { return []*Pointed{{Size: 1}} }

func Encode(e Event) ([]byte, error) {
	return json.Marshal(e)
}

func EncodeOrder(o Order) ([]byte, error) {
	return json.Marshal(o)
}
