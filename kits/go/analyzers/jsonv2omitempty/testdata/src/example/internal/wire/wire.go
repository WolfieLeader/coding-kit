// Package wire can be imported only by its own module.
package wire

import "encoding/json/v2"

// ResetRequest is only decoded.
type ResetRequest struct {
	Limit int `json:"limit,omitempty"`
}

func Decode(b []byte) (int, error) {
	var in ResetRequest
	err := json.Unmarshal(b, &in)

	return in.Limit, err
}

type Page struct {
	Next int `json:"next,omitempty"` // want "omitempty does not omit zero numeric values"
}

func Encode(next int) ([]byte, error) { return json.Marshal(Page{Next: next}) }

// Config comes from a TOML file, and no code here writes it as JSON.
type Config struct {
	Limit int  `json:"limit,omitempty" toml:"limit"`
	Debug bool `json:"debug,omitempty" yaml:"debug"`
}

func Default() Config { return Config{Limit: 1} }

type Shown struct {
	Limit int `json:"limit,omitempty" toml:"limit"` // want "omitempty does not omit zero numeric values"
}

func Show(limit int) ([]byte, error) { return json.Marshal(Shown{Limit: limit}) }

// Status is filled in by another package.
type Status struct {
	Checking bool `json:"checking,omitempty"` // want "omitempty does not omit zero"
}

type SearchFilter struct {
	Limit int `json:"limit,omitempty"`
}

type SnoozeInput struct {
	Body struct {
		All bool `json:"all,omitempty"`
	}
}
