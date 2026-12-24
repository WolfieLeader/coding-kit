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

// A driver fills these in, and the package encodes what holds them.
type row struct {
	Count int `json:"count,omitempty"` // want "omitempty does not omit zero numeric values"
	Next  *row
}

type page struct {
	Rows  []row        `json:"rows"`
	ByID  map[int]cell `json:"by_id"`
	Total int          `json:"total,omitempty"` // want "omitempty does not omit zero numeric values"
}

type cell struct {
	Size int `json:"size,omitempty"` // want "omitempty does not omit zero numeric values"
}

type envelope struct {
	Lines []line `json:"lines"`
}

type line struct {
	Size int `json:"size,omitempty"` // want "omitempty does not omit zero numeric values"
}

func encodeEnvelope(lines []line) ([]byte, error) {
	e := envelope{Lines: lines}

	return json.Marshal(e)
}

type only struct {
	Size int `json:"size,omitempty"` // want "omitempty does not omit zero numeric values"
}

func encodeRows(p *page, list [][]*only) ([]byte, []byte) {
	a, _ := json.Marshal(p)
	b, _ := json.Marshal(list)

	return a, b
}

// None of these three reaches the output.
type ignored struct {
	Size int `json:"size,omitempty"`
}

type unexported struct {
	Size int `json:"size,omitempty"`
}

type inside struct {
	Size int `json:"size,omitempty"`
}

type custom struct {
	in inside
}

func (custom) MarshalJSON() ([]byte, error) { return []byte("1"), nil }

type embedded struct {
	Size int `json:"size,omitempty"` // want "omitempty does not omit zero numeric values"
}

type partly struct {
	embedded

	Ignored ignored `json:"-"`
	Custom  *custom `json:"custom"`
	hidden  unexported
}

func encodePartly(p partly) ([]byte, error) {
	return json.Marshal(p)
}

// plain is wrapped without its method, so its fields are written after all.
type wrapped struct {
	Count int `json:"count,omitempty"` // want "omitempty does not omit zero numeric values"
}

func (w wrapped) MarshalJSON() ([]byte, error) {
	type plain wrapped

	return json.Marshal(struct {
		plain
		Kind string `json:"kind"`
	}{plain(w), "x"})
}
