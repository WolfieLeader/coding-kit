package jsonduration_test

import (
	"encoding/json/v2"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonduration"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), jsonduration.Analyzer, "a", "v1", "dep", "use", "options")
}

const length = 90 * time.Second

// text is the named type that a report recommends.
type text time.Duration

func (d text) MarshalText() ([]byte, error) { return []byte(time.Duration(d).String()), nil }

func (d *text) UnmarshalText(b []byte) error {
	parsed, err := time.ParseDuration(string(b))
	*d = text(parsed)

	return err
}

// inMilliseconds are the options that a report recommends.
var inMilliseconds = json.JoinOptions(
	json.WithMarshalers(json.MarshalFunc(func(d time.Duration) ([]byte, error) {
		return strconv.AppendInt(nil, d.Milliseconds(), 10), nil
	})),
	json.WithUnmarshalers(json.UnmarshalFunc(func(b []byte, d *time.Duration) error {
		ms, err := strconv.ParseInt(string(b), 10, 64)
		*d = time.Duration(ms) * time.Millisecond

		return err
	})),
)

// TestReportedFails holds the reports to what the installed Go does. When a Go
// release accepts one of these, the analyzer and its page have to change.
func TestReportedFails(t *testing.T) {
	t.Parallel()

	const (
		noDefault = "no default representation"
		noFormat  = "unsupported `format` tag option"
	)

	for _, test := range []struct {
		tag     string
		options json.Options
		want    string
	}{
		{tag: ``, want: noDefault},
		{tag: `json:"D"`, want: noDefault},
		{tag: `json:"D,format:nano"`, want: noFormat},
		{tag: `json:"D,format:iso8601"`, want: noFormat},
		{tag: `json:"D,format:units"`, want: noFormat},
		{tag: `json:"D,format:nano"`, options: inMilliseconds, want: noFormat},
	} {
		// Built here, because the kit's own check would report the struct.
		config := reflect.New(reflect.StructOf([]reflect.StructField{
			{Name: "D", Type: reflect.TypeFor[time.Duration](), Tag: reflect.StructTag(test.tag)},
		}))

		if out, err := json.Marshal(config.Interface(), json.JoinOptions(test.options)); err == nil || !strings.Contains(err.Error(), test.want) {
			t.Errorf("Marshal with %#q = %s, %v; want an error with %q", test.tag, out, err, test.want)
		}

		if err := json.Unmarshal([]byte(`{"D":90000}`), config.Interface(), json.JoinOptions(test.options)); err == nil || !strings.Contains(err.Error(), test.want) {
			t.Errorf("Unmarshal with %#q = %v; want an error with %q", test.tag, err, test.want)
		}
	}
}

// TestRecommendedWorks writes and reads back each fix that a report names.
func TestRecommendedWorks(t *testing.T) {
	t.Parallel()

	type named struct {
		Timeout text  `json:"timeout"`
		Grace   *text `json:"grace"`
	}

	type number struct {
		TimeoutMS int64 `json:"timeout_ms"`
	}

	type withOptions struct {
		Timeout time.Duration  `json:"timeout"`
		Grace   *time.Duration `json:"grace"`
	}

	roundTrip(t, named{text(length), new(text(length))}, `{"timeout":"1m30s","grace":"1m30s"}`)
	roundTrip(t, number{length.Milliseconds()}, `{"timeout_ms":90000}`)
	roundTrip(t, withOptions{length, new(length)}, `{"timeout":90000,"grace":90000}`, inMilliseconds)
}

func roundTrip[T any](t *testing.T, value T, want string, options ...json.Options) {
	t.Helper()

	out, err := json.Marshal(value, options...)
	if err != nil || string(out) != want {
		t.Errorf("Marshal(%T) = %s, %v; want %s", value, out, err, want)
	}

	var back T
	if err := json.Unmarshal(out, &back, options...); err != nil || !reflect.DeepEqual(back, value) {
		t.Errorf("Unmarshal(%s) = %+v, %v; want %+v", out, back, err, value)
	}
}
