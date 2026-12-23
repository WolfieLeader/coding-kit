package validate

import (
	"reflect"
	"strconv"
	"strings"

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

// freePath is how much of a path is not counted for the items of a field whose
// tag has no dive: v leaves them alone, so 500,000 numbers under a long name
// cost nothing. What is past it counts, since a rule can also dive through an
// alias or RegisterStructValidationMapRules, which no tag shows.
const freePath = 256

// failures adds up the most that v could write about a value.
type failures struct {
	v     *validator.Validate
	limit int
	size  int
	// refused holds, for each struct type, the fields that v refuses when they are empty. While it is
	// nil, every empty field and every item counts.
	refused map[reflect.Type]map[string]bool
}

// tooMany reports whether v could write more than the limit about value.
func tooMany(v *validator.Validate, value reflect.Value, documentSize int) bool {
	f := failures{v: v, limit: max(maxFailures, failuresRatio*documentSize)}
	f.walk(value, 0, 0)
	if f.size <= f.limit {
		return false
	}
	// Rare: a value this large is walked again, with a look at which rules its fields have.
	f.size, f.refused = 0, map[reflect.Type]map[string]bool{}
	f.walk(value, 0, 0)

	return f.size > f.limit
}

// walk adds what v could write below value, whose own path is length long. It
// follows the Go value and not the JSON, because v does: a type that decodes
// itself can hold fields that have rules. An item's path counts past its first
// free bytes.
func (f *failures) walk(value reflect.Value, length, free int) {
	if f.size > f.limit {
		return
	}
	switch value.Kind() {
	case reflect.Pointer, reflect.Interface:
		if !value.IsNil() {
			f.walk(value.Elem(), length, free)
		}
	case reflect.Struct:
		for i := range value.NumField() {
			f.field(value, i, length)
		}
	case reflect.Slice, reflect.Array:
		if value.Type().Elem().Kind() == reflect.Uint8 {
			return // bytes, and not a list
		}
		for i := range value.Len() {
			f.item(value.Index(i), length+len("[]")+len(strconv.Itoa(i)), free)
		}
	case reflect.Map:
		for item := value.MapRange(); item.Next(); {
			key := 20 // the most digits a number has
			if item.Key().Kind() == reflect.String {
				key = item.Key().Len()
			}
			f.item(item.Value(), length+len("[]")+key, free)
		}
	default:
	}
}

func (f *failures) item(value reflect.Value, length, free int) {
	f.size += max(length-free, 0)
	f.walk(value, length, free)
}

func (f *failures) field(parent reflect.Value, index, length int) {
	field, value := parent.Type().Field(index), parent.Field(index)
	if !field.IsExported() && !field.Anonymous {
		return
	}
	length += 1 + len(field.Name)
	if !value.IsZero() {
		free := 0
		if f.refused != nil && !strings.Contains(string(field.Tag), "dive") {
			free = freePath
		}
		f.size += length
		f.walk(value, length, free)
	} else if f.refused == nil || f.refusesEmpty(parent, field) {
		f.size += failureSize + length
	}
}

// refusesEmpty reports whether v refuses the empty field of parent: such a field
// costs a document nothing to leave out, and each object without it is a failure.
// One look at an empty parent says so for every rule but those that read another
// field: required_if=Kind card.
func (f *failures) refusesEmpty(parent reflect.Value, field reflect.StructField) bool {
	t := parent.Type()
	names, ok := f.refused[t]
	if !ok {
		names = map[string]bool{}
		for _, one := range fieldErrors(f.v.Struct(reflect.New(t).Interface())) {
			names[one.StructField()] = true
		}
		f.refused[t] = names
	}

	if names[field.Name] || !strings.Contains(string(field.Tag), "required_") && !strings.Contains(string(field.Tag), "field=") {
		return names[field.Name]
	}

	return !parent.CanInterface() || f.v.StructPartial(parent.Interface(), field.Name) != nil
}
