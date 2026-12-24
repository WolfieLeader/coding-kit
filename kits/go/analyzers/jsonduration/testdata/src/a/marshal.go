package a

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"time"
)

// encode marshals Config, declared in another file, with encoding/json/v2.
func encode(c Config) ([]byte, error) { return json.Marshal(c) } // want `so Config.NoJSONTag fails`

// Job's untagged field is reported where v2 reaches it.
type Job struct {
	Every time.Duration
	Name  string
}

func decode(b []byte) (Job, error) {
	var j Job
	err := json.Unmarshal(b, &j) // want `so Job.Every fails`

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
	return json.MarshalEncode(out, rawJSON(r)) // want `so rawJSON.Wait fails`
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

	return json.Unmarshal(data, &batch) // want `so Batch.Wait fails`
}

// Wrap hands its fields to v2 inside a struct with no name.
type Wrap struct {
	Every time.Duration `json:"every"`
}

type plainWrap Wrap

func (w Wrap) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct { // want `so plainWrap.Every fails`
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
	return json.Marshal(struct { // want `so plainGap.Every fails`
		plainGap

		Unit string `json:"unit"`
	}{plainGap(g), "ns"})
}

// Shadow replaces the field in JSON, and v2 still refuses it for the option.
type Shadow struct {
	shadowed

	Every int64 `json:"every"`
}

func shadow(s Shadow) ([]byte, error) {
	return json.Marshal(s)
}

type shadowed struct {
	Every time.Duration `json:"every,format:nano"` // want `refuses a struct with a format: tag option, so Every fails`
}

// Text writes itself, so v2 never sees a time.Duration.
type Text time.Duration

func (d Text) MarshalText() ([]byte, error) { return []byte(time.Duration(d).String()), nil }

func (d *Text) UnmarshalText(text []byte) error {
	parsed, err := time.ParseDuration(string(text))
	*d = Text(parsed)

	return err
}

// Pause writes and reads itself as a text, so v2 never sees its field.
type Pause struct {
	Length time.Duration `json:"length"`
}

func (p Pause) MarshalText() ([]byte, error) { return []byte(p.Length.String()), nil }

func (p *Pause) UnmarshalText(text []byte) (err error) {
	p.Length, err = time.ParseDuration(string(text))

	return err
}

type Break struct {
	After Pause `json:"after"`
}

func pause(data []byte) (Break, error) {
	var b Break
	if err := json.Unmarshal(data, &b); err != nil {
		return b, err
	}

	_, err := json.Marshal(b)

	return b, err
}

// Appended writes itself as a text, and cannot read it back.
type Appended struct {
	Length time.Duration
}

func (a Appended) AppendText(text []byte) ([]byte, error) {
	return append(text, a.Length.String()...), nil
}

func appended(data []byte) error {
	var a Appended
	if _, err := json.Marshal(a); err != nil {
		return err
	}

	return json.Unmarshal(data, &a) // want `so Appended.Length fails`
}

// WithMarshalers only shares its name with the option.
func WithMarshalers() string { return "" }

func message(err error) string { return WithMarshalers() + err.Error() }
