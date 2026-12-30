package redacted

import (
	"bytes"
	"crypto/ed25519"
	"encoding"
	jsonv1 "encoding/json" //nolint:depguard // Other people's code still marshals with the first version, and must not leak either.
	"encoding/json/v2"
	"encoding/xml"
	"errors"
	"fmt"
	"log/slog"
	"reflect"
	"strings"
	"testing"
)

const hidden = "hunter2"

var (
	_ fmt.Stringer           = Secret[string]{}
	_ fmt.GoStringer         = Secret[string]{}
	_ slog.LogValuer         = Secret[string]{}
	_ encoding.TextMarshaler = Secret[string]{}
	_ jsonv1.Marshaler       = Secret[string]{}
)

type config struct {
	Exported Secret[string]
	Pointer  *Secret[string]
	Bytes    Secret[[]byte]
	List     []Secret[string]
	ByName   map[string]Secret[string]
	inside   Secret[string]
}

type page struct {
	XMLName xml.Name       `xml:"page"`
	Key     Secret[string] `xml:"key"`
}

func full() config {
	secret := New(hidden)

	return config{secret, &secret, New([]byte(hidden)), []Secret[string]{secret}, map[string]Secret[string]{"key": secret}, secret}
}

func TestExpose(t *testing.T) {
	t.Parallel()

	if got := New(hidden).Expose(); got != hidden {
		t.Errorf("got %q, want %q", got, hidden)
	}
	if got := (Secret[string]{}).Expose(); got != "" {
		t.Errorf("the zero secret holds %q", got)
	}
	if got := full().inside.Expose(); got != hidden {
		t.Errorf("a field holds %q", got)
	}
}

// Whoever wipes or changes the bytes that they hold doesn't touch the secret.
func TestBytesAreItsOwn(t *testing.T) {
	t.Parallel()

	given := []byte(hidden)
	secret := New(given)
	clear(given)
	if got := secret.Expose(); string(got) != hidden {
		t.Errorf("clearing what New got leaves %q", got)
	}
	clear(secret.Expose())
	if got := secret.Expose(); string(got) != hidden {
		t.Errorf("clearing what Expose returned leaves %q", got)
	}

	key := ed25519.PrivateKey(hidden)
	private := New(key)
	clear(key)
	clear(private.Expose())
	if got := private.Expose(); string(got) != hidden {
		t.Errorf("a type of its own leaves %q", got)
	}
	if got := New([]byte(nil)).Expose(); got != nil {
		t.Errorf("no bytes became %v", got)
	}
}

// TestNothingShowsIt writes a secret in every way there is, by itself and inside a struct.
func TestNothingShowsIt(t *testing.T) {
	t.Parallel()

	for _, verb := range []string{"%v", "%+v", "%#v", "%s", "%q", "%x", "%X", "%d", "%t", "%c", "%p"} {
		check(t, verb, fmt.Sprintf(verb, New(hidden)))
		check(t, verb+" in a struct", fmt.Sprintf(verb, full()))
		check(t, verb+" of bytes", fmt.Sprintf(verb, New([]byte(hidden))))
	}

	check(t, "an error", fmt.Errorf("sign in with %v: %w", New(hidden), errors.ErrUnsupported).Error())

	var logs bytes.Buffer
	for _, handler := range []slog.Handler{slog.NewTextHandler(&logs, nil), slog.NewJSONHandler(&logs, nil)} {
		slog.New(handler).Info("starting", "config", full(), "secret", New(hidden), "pointer", new(New(hidden)))
	}
	check(t, "slog", logs.String())

	for name, marshal := range map[string]func(any) ([]byte, error){
		"encoding/json":    jsonv1.Marshal,
		"encoding/json/v2": func(v any) ([]byte, error) { return json.Marshal(v) },
		"encoding/xml":     func(any) ([]byte, error) { return xml.Marshal(page{Key: New(hidden)}) },
	} {
		text, err := marshal(full())
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !strings.Contains(string(text), mark) {
			t.Errorf("%s: %s doesn't say %s", name, text, mark)
		}
		check(t, name, string(text))
	}
}

func check(t *testing.T, how, text string) {
	t.Helper()

	// Also as hexadecimal, and as a list of its bytes.
	for _, leak := range []string{hidden, fmt.Sprintf("%x", hidden), fmt.Sprintf("%X", hidden), "104 117 110", "0x68, 0x75"} {
		if strings.Contains(text, leak) {
			t.Errorf("%s shows the secret: %s", how, text)
		}
	}
}

func TestSaysRedacted(t *testing.T) {
	t.Parallel()

	for _, verb := range []string{"%v", "%s", "%#v"} {
		if got := fmt.Sprintf(verb, New(42)); got != mark {
			t.Errorf("%s prints %s", verb, got)
		}
	}
}

// == would tell by its time how much of a guess was right.
func TestCompilerRefusesToCompare(t *testing.T) {
	t.Parallel()

	if reflect.TypeFor[Secret[string]]().Comparable() {
		t.Error("two secrets can be compared with ==")
	}
}
