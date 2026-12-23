package intest

import "encoding/json/v2"

type input struct {
	Limit int `json:"limit,omitempty"`
}

// The package only decodes it, whatever a test does.
func read(data []byte) (int, error) {
	var in input
	err := json.Unmarshal(data, &in)

	return in.Limit, err
}

type output struct {
	Limit int `json:"limit,omitempty"` // want "omitempty does not omit zero numeric values"
}

func write(n int) ([]byte, error) { return json.Marshal(output{Limit: n}) }

type passed struct {
	Limit int `json:"limit,omitempty"` // want "omitempty does not omit zero numeric values"
}

func passOn(data []byte) ([]byte, error) {
	var in passed
	if err := json.Unmarshal(data, &in); err != nil {
		return nil, err
	}

	return json.Marshal(in)
}

// tree holds itself, and only a test encodes it.
type tree struct {
	Size int `json:"size,omitempty"`
	Left *tree
}
