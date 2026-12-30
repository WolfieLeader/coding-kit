package validate

import (
	"reflect"
	"time"

	"github.com/go-playground/validator/v10"
)

// validator collects every failure before it returns one, and writes each
// one's path twice. So a small body can ask for gigabytes: 5,000 bad items
// under one key of 500 KB, or 300,000 empty objects of a type with ten required
// pointers. What a document could make it write is limited to maxFailures
// bytes, or to failuresRatio times the document's size when that is more.
const (
	maxFailures   = 32 * MaxBody
	failuresRatio = 8
)

// failureSize is about what validator keeps for one failure beside its path.
const failureSize = 300

// freePath is how much of a path is not charged on deep nesting before
// quadratic path growth counts against the failure budget.
const freePath = 256

// maxDigits is the most digits a number has as a map key.
const maxDigits = 20

var timeType = reflect.TypeFor[time.Time]()

// tooMany reports whether v could write more than the limit about value.
// Pass 1 adds up an upper bound without calling v. Only a large document gets
// past it, and pass 2 has v itself check that one piece by piece (chunks.go).
func tooMany(v *validator.Validate, value reflect.Value, documentSize int) bool {
	for value.Kind() == reflect.Pointer {
		if value.IsNil() {
			return false
		}
		value = value.Elem()
	}
	limit := max(maxFailures, failuresRatio*documentSize)
	if quickCost(value, 0, limit) <= limit {
		return false
	}

	return measure(v, value, limit) > limit
}

// estimator computes a fast upper bound on the bytes validator could write for
// a value, stopping as soon as limit is exceeded.
type estimator struct {
	limit int
	size  int
}

func quickCost(value reflect.Value, length, limit int) int {
	e := estimator{limit: limit}
	e.walk(value, length)

	return e.size
}

func (e *estimator) walk(value reflect.Value, length int) {
	if e.size > e.limit {
		return
	}
	switch value.Kind() {
	case reflect.Pointer, reflect.Interface:
		if !value.IsNil() {
			e.walk(value.Elem(), length)
		}
	case reflect.Struct:
		e.object(value, length)
	case reflect.Slice, reflect.Array:
		if value.Type().Elem().Kind() == reflect.Uint8 {
			return
		}
		for i := range value.Len() {
			if e.size > e.limit {
				return
			}
			e.item(value.Index(i), length+len("[]")+digitLen(i))
		}
	case reflect.Map:
		for iter := value.MapRange(); iter.Next(); {
			if e.size > e.limit {
				return
			}
			key := maxDigits
			if iter.Key().Kind() == reflect.String {
				key = iter.Key().Len()
			}
			e.size += failureSize + length + key // what a rule between keys and endkeys refuses
			e.item(iter.Value(), length+len("[]")+key)
		}
	default:
	}
}

func (e *estimator) item(value reflect.Value, length int) {
	if !isValidatedStruct(value) {
		e.size += failureSize
	}
	e.size += length
	e.walk(value, length)
}

// object counts a failure for each field, since a filled one can fail its rule too, and one for a
// rule of the struct itself.
func (e *estimator) object(object reflect.Value, length int) {
	if object.Type().ConvertibleTo(timeType) {
		return
	}
	e.size += failureSize + length
	for i := range object.NumField() {
		if e.size > e.limit {
			return
		}
		field, value := object.Type().Field(i), object.Field(i)
		if field.Anonymous && reflect.Indirect(value).Kind() == reflect.Struct {
			value = reflect.Indirect(value)
		} else if !field.IsExported() {
			continue
		}
		fieldLen := length + 1 + len(field.Name)
		e.size += failureSize + fieldLen
		if value.Kind() == reflect.Struct || !value.IsZero() || value.Kind() == reflect.Array {
			e.walk(value, fieldLen)
		}
	}
}

func isValidatedStruct(value reflect.Value) bool {
	for value.Kind() == reflect.Pointer || value.Kind() == reflect.Interface {
		if value.IsNil() {
			return false
		}
		value = value.Elem()
	}

	return value.Kind() == reflect.Struct && !value.Type().ConvertibleTo(timeType)
}

// hasValidatedStruct reports whether a top-level collection reaches a struct
// element through diveTag.
func hasValidatedStruct(t reflect.Type, seen map[reflect.Type]bool) bool {
	for t = t.Elem(); !seen[t]; t = t.Elem() {
		seen[t] = true
		switch t.Kind() {
		case reflect.Pointer:
		case reflect.Slice, reflect.Array, reflect.Map:
		case reflect.Struct:
			return !t.ConvertibleTo(timeType)
		default:
			return false
		}
	}

	return false
}

func digitLen(n int) int {
	d := 1
	for n >= 10 {
		n /= 10
		d++
	}

	return d
}
