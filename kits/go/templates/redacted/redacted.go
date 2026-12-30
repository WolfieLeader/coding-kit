// Package redacted is the kit's template for a password, a key or a token that a log can't show.
// Copy both files into your project as they are.
//
// A Secret prints, logs and marshals as [redacted], also inside another struct. Expose is the one
// way to the value, so a search for .Expose() finds every place that a secret leaves by:
//
//	type config struct{ APIKey redacted.Secret[string] }
//
//	cfg := config{APIKey: redacted.New(os.Getenv("API_KEY"))}
//	slog.Info("starting", "config", cfg) // {APIKey:[redacted]}
//	req.Header.Set("Authorization", "Bearer "+cfg.APIKey.Expose())
//
// Compare what Expose returns with subtle.ConstantTimeCompare or hmac.Equal. The compiler refuses
// a == b on two secrets, and `coding-kit -secretequal` reports it on what they expose. In a test,
// compare what they expose too: reflect.DeepEqual never finds two functions equal.
//
// Hold a Secret and never a *Secret: a nil pointer has no LogValue to call, so log/slog writes a panic and its
// stack in the line. A secret that isn't set is the zero one, Secret[string]{}.
package redacted

import (
	"bytes"
	"log/slog"
	"reflect"
)

const mark = "[redacted]"

// Secret holds a value that only Expose returns. The zero one holds the zero value.
type Secret[T any] struct {
	// fmt prints an unexported field without its methods, and follows a pointer. Of a function it
	// shows the address alone. A field like this one also takes == from the type.
	value func() T
}

// New returns a secret that holds value. Of bytes it holds a copy, so clear(value) wipes yours alone.
func New[T any](value T) Secret[T] {
	own := clone(value)

	return Secret[T]{func() T { return clone(own) }}
}

// clone copies bytes, also those of a type such as ed25519.PrivateKey, and returns anything else as it is.
func clone[T any](value T) T {
	v := reflect.ValueOf(value)
	if v.Kind() != reflect.Slice || v.Type().Elem().Kind() != reflect.Uint8 {
		return value
	}

	copied, _ := reflect.TypeAssert[T](reflect.ValueOf(bytes.Clone(v.Bytes())).Convert(v.Type()))

	return copied
}

// Expose returns the value, and of bytes a copy of its own.
func (s Secret[T]) Expose() T {
	if s.value == nil {
		var zero T

		return zero
	}

	return s.value()
}

// String is for fmt, and for a text that is put together with one.
func (Secret[T]) String() string { return mark }

// GoString is for %#v.
func (Secret[T]) GoString() string { return mark }

// LogValue is for log/slog.
func (Secret[T]) LogValue() slog.Value { return slog.StringValue(mark) }

// MarshalText is for YAML, XML, and the key of a map in JSON.
func (Secret[T]) MarshalText() ([]byte, error) { return []byte(mark), nil }

// MarshalJSON is for JSON.
func (Secret[T]) MarshalJSON() ([]byte, error) { return []byte(`"` + mark + `"`), nil }
