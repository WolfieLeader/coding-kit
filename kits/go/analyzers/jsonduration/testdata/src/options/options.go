// Package options tells encoding/json/v2 how to write a time.Duration, call by
// call, so a tagged field is reported only at a call that doesn't.
package options

import (
	"bytes"
	jsonv1 "encoding/json"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"io"
	"time"

	"dep"
	"shared"
)

type Config struct {
	Timeout time.Duration `json:"timeout"`
	Grace   *time.Duration
}

func direct(data []byte) error {
	var c Config
	if err := json.Unmarshal(data, &c, json.WithUnmarshalers(shared.Unmarshalers)); err != nil {
		return err
	}

	if err := json.UnmarshalRead(bytes.NewReader(data), &c, json.JoinOptions(json.WithUnmarshalers(shared.Unmarshalers))); err != nil {
		return err
	}

	if _, err := json.Marshal(c, json.Deterministic(true), json.WithMarshalers(shared.Marshalers)); err != nil {
		return err
	}

	return json.MarshalWrite(io.Discard, c, shared.Options)
}

// OneWay has an option to write it, and none to read it.
type OneWay struct {
	Every time.Duration `json:"every"`
}

func oneWay(data []byte) error {
	var o OneWay
	if _, err := json.Marshal(o, json.WithMarshalers(shared.Marshalers)); err != nil {
		return err
	}

	return json.Unmarshal(data, &o) // want `so OneWay.Every fails`
}

// Wrong gets the option of the other direction, which v2 ignores.
type Wrong struct{ Every time.Duration }

func wrong(w Wrong) ([]byte, error) {
	return json.Marshal(w, json.WithUnmarshalers(shared.Unmarshalers)) // want `so Wrong.Every fails`
}

// Tagged is refused before v2 looks for a marshaler.
type Tagged struct {
	Every time.Duration `json:"every,format:nano"`  // want `refuses a struct with a format: tag option, so Every fails`
	At    time.Time     `json:"at,format:DateOnly"` // want `refuses a struct with a format: tag option, so At fails`
}

func tagged(t Tagged, s dep.Settings) error {
	if _, err := json.Marshal(t, json.WithMarshalers(shared.Marshalers)); err != nil {
		return err
	}

	_, err := json.Marshal(s, json.WithMarshalers(shared.Marshalers)) // want `refuses a struct with a format: tag option, so Settings.Nano fails`

	return err
}

// Held gets its options from variables, a list, and a caller.
type Held struct{ Every time.Duration }

var forAll = json.JoinOptions(json.Deterministic(true), json.WithMarshalers(shared.Marshalers))

func held(h Held, pretty bool, more ...json.Options) error {
	opts := []json.Options{json.WithMarshalers(shared.Marshalers)}
	if pretty {
		opts = append(opts, jsontext.Multiline(true))
	}

	if _, err := json.Marshal(h, opts...); err != nil {
		return err
	}

	if _, err := json.Marshal(h, more...); err != nil {
		return err
	}

	if _, err := json.Marshal(h, forAll); err != nil {
		return err
	}

	_, err := json.Marshal(h, shared.All()...)

	return err
}

// Added gets its options from append: to a list, and to what a caller gives.
type Added struct{ Every time.Duration }

func added(a Added) ([]byte, error) {
	opts := []json.Options{json.Deterministic(true)}
	opts = append(opts, json.WithMarshalers(shared.Marshalers))

	return json.Marshal(a, opts...)
}

func addedToGiven(a Added, opts ...json.Options) ([]byte, error) {
	opts = append(opts, json.Deterministic(true))

	return json.Marshal(a, opts...)
}

// Set gets its options from the elements of a list.
type Set struct{ Every time.Duration }

func set(s Set, pretty bool) ([]byte, error) {
	opts := make([]json.Options, 1)
	opts[0] = json.WithMarshalers(shared.Marshalers)

	if pretty {
		(opts)[0] = json.JoinOptions(opts[0], jsontext.Multiline(true))
	}

	return json.Marshal(s, opts...)
}

// Unset has a list with no option for it.
type Unset struct{ Every time.Duration }

func unset(u Unset) ([]byte, error) {
	opts := make([]json.Options, 1)
	opts[0] = json.Deterministic(true)

	return json.Marshal(u, opts...) // want `so Unset.Every fails`
}

func pair() ([]byte, any) { return nil, new(Added) }

func filledByOne() error { return json.Unmarshal(pair()) }

// Silent options say nothing about a time.Duration.
type Silent struct{ Every, Until, Since time.Duration }

var (
	strict       = json.RejectUnknownMembers(true)
	silent       = json.JoinOptions(strict, json.Deterministic(true))
	silentList   []json.Options
	_, _, unread = 1, 2, 3
)

func silentOptions(s Silent, pretty bool) ([]byte, error) {
	opts := silentList
	if pretty {
		opts = append(opts, silent, jsontext.Multiline(true))
	}

	return json.Marshal(s, opts...) // want `so Silent.Every fails` `so Silent.Until fails` `so Silent.Since fails`
}

// Coded gets its options from its encoder and its decoder.
type Coded struct{ Every time.Duration }

func coded(data []byte) error {
	var c Coded

	dec := jsontext.NewDecoder(bytes.NewReader(data), json.WithUnmarshalers(shared.Unmarshalers))
	if err := json.UnmarshalDecode(dec, &c); err != nil {
		return err
	}

	return json.MarshalEncode(jsontext.NewEncoder(io.Discard, forAll), c)
}

type stream struct{ enc *jsontext.Encoder }

func (s stream) send(c Coded) error { return json.MarshalEncode(s.enc, c) }

// Uncoded has an encoder with no option for it.
type Uncoded struct{ Every time.Duration }

func uncoded(u Uncoded) error {
	enc := jsontext.NewEncoder(io.Discard, jsontext.Multiline(true))

	return json.MarshalEncode(enc, u) // want `so Uncoded.Every fails`
}

// Nanos is written as encoding/json writes it.
type Nanos struct{ Every time.Duration }

func nanos(data []byte) error {
	var n Nanos
	if err := json.Unmarshal(data, &n, jsonv1.FormatDurationAsNano(true)); err != nil {
		return err
	}

	_, err := json.Marshal(n, jsonv1.DefaultOptionsV1())

	return err
}
