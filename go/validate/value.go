package validate

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"math"
	"reflect"
	"strconv"

	"github.com/go-playground/validator/v10"
)

// ParseValue is Parse for a value another decoder made, such as a YAML or
// TOML document decoded into an any: its maps, lists, strings, numbers, bools
// and nils get the checks the same JSON would. A float64 or float32 is a
// float, as 8080.0 is in JSON: it fills a float field and fails an integer one
// with invalid_type, so a decoder hands integers over as int64, as YAML and
// TOML decoders do.
func ParseValue[T any](v *validator.Validate, doc any) (T, error) {
	data, err := json.Marshal(doc, json.Deterministic(true), floats)
	if err != nil {
		var zero T

		return zero, decodeError(reflect.TypeFor[T](), err)
	}

	return Parse[T](v, data)
}

// floats writes a finite float with an exponent, which encoding/json/v2
// decodes into a float but never into an integer (jsonwire.ParseUint takes
// digits only), and leaves NaN and the infinities for it to refuse.
var floats = json.WithMarshalers(json.JoinMarshalers(
	json.MarshalToFunc(func(enc *jsontext.Encoder, f float64) error { return writeFloat(enc, f, 64) }),
	json.MarshalToFunc(func(enc *jsontext.Encoder, f float32) error { return writeFloat(enc, float64(f), 32) }),
))

func writeFloat(enc *jsontext.Encoder, f float64, bits int) error {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return errors.ErrUnsupported
	}

	return enc.WriteValue(jsontext.Value(strconv.FormatFloat(f, 'e', -1, bits)))
}
