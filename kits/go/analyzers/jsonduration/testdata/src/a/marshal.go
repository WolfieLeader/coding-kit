package a

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"time"
)

// encode marshals Config, declared in another file, with encoding/json/v2.
func encode(c Config) ([]byte, error) { return json.Marshal(c) } // want `fails at run time on Config.NoJSONTag`

// Job's untagged field is reported where v2 reaches it.
type Job struct {
	Every time.Duration
	Name  string
}

func decode(b []byte) (Job, error) {
	var j Job
	err := json.Unmarshal(b, &j) // want `fails at run time on Job.Every`

	return j, err
}

// Server never reaches v2, so its untagged field is fine.
type Server struct {
	Timeout time.Duration
}

// Limits writes its own JSON, so v2 never reads its fields.
type Limits struct {
	Wait time.Duration `json:"wait"`
}

func (l Limits) MarshalJSONTo(out *jsontext.Encoder) error {
	return out.WriteToken(jsontext.String(l.Wait.String()))
}

// Raw hands a type with no methods to v2 from its own method: v2 reads that one's fields.
type Raw struct {
	Wait time.Duration `json:"wait"`
}

type rawJSON Raw

func (r Raw) MarshalJSONTo(out *jsontext.Encoder) error {
	return json.MarshalEncode(out, rawJSON(r)) // want `fails at run time on rawJSON.Wait`
}

// Batch writes its own JSON, but v2 reads its fields to fill one.
type Batch struct {
	Wait time.Duration `json:"wait"`
}

func (b Batch) MarshalJSON() ([]byte, error) { return []byte(b.Wait.String()), nil }

func badOneWay(data []byte) error {
	var batch Batch
	if _, err := json.Marshal(batch); err != nil {
		return err
	}

	return json.Unmarshal(data, &batch) // want `fails at run time on Batch.Wait`
}

// Wrap hands its fields to v2 inside a struct with no name.
type Wrap struct {
	Every time.Duration `json:"every"`
}

type plainWrap Wrap

func (w Wrap) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct { // want `fails at run time on plainWrap.Every`
		Data plainWrap `json:"data"`
	}{plainWrap(w)})
}

// Span replaces the one field that v2 cannot write.
type Span struct {
	Every time.Duration `json:"every"`
}

type plainSpan Span

func (s Span) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		plainSpan

		Every int64 `json:"every"`
	}{plainSpan(s), int64(s.Every)})
}

type Gap struct {
	Every time.Duration `json:"every"`
}

type plainGap Gap

func (g Gap) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct { // want `fails at run time on plainGap.Every`
		plainGap

		Unit string `json:"unit"`
	}{plainGap(g), "ns"})
}
