package a

import "encoding/json/v2"

// input is only decoded, so its tags for encoding change nothing.
type input struct {
	Limit int `json:"limit,omitempty"`
}

func Decode(b []byte) (int, error) {
	var in input
	err := json.Unmarshal(b, &in)

	return in.Limit, err
}

// relayed is decoded, and encoded again as it is.
type relayed struct {
	Limit int `json:"limit,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero numeric values; use omitzero"
}

func Relay(b []byte) ([]byte, error) {
	var r relayed
	if err := json.Unmarshal(b, &r); err != nil {
		return nil, err
	}

	return json.Marshal(r)
}

type built struct {
	Limit int `json:"limit,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero numeric values; use omitzero"
}

func Build(limit int) any {
	var b built
	b.Limit = limit

	return b
}
