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
	// ask makes v say which empty fields it refuses. Without it, every empty field and every item counts.
	ask bool
}

// tooMany reports whether v could write more than the limit about value.
func tooMany(v *validator.Validate, value reflect.Value, documentSize int) bool {
	f := failures{v: v, limit: max(maxFailures, failuresRatio*documentSize)}
	f.walk(value, 0, 0)
	if f.size <= f.limit {
		return false
	}
	// Rare: a value this large is walked again, and v looks at each of its objects.
	f.size, f.ask = 0, true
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
		f.object(value, length)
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

// object adds what v could write about the fields of one object. An empty one costs a document
// nothing to leave out, and each object without it can be a failure.
func (f *failures) object(object reflect.Value, length int) {
	empty := f.fields(object, "", length, nil)
	if !f.ask {
		for _, name := range empty {
			f.size += failureSize + length + 1 + len(name)
		}

		return
	}
	if object.CanAddr() {
		object = object.Addr() // no copy
	}
	for _, one := range f.refused(object.Interface(), empty) {
		f.size += failureSize + length + len(one.StructNamespace())
	}
}

// refused returns what v writes about the empty fields of one object. A rule of the application that
// reads the whole document can panic on a part of it, and says nothing here.
func (f *failures) refused(object any, empty []string) (found validator.ValidationErrors) {
	defer func() { _ = recover() }()

	return fieldErrors(f.v.StructPartial(object, empty...))
}

// fields walks the fields of an object and returns empty with the names of those that hold nothing.
// The fields of a struct inside it belong to the object, as Ship.Street or, when it is embedded,
// base.Number: v knows them by these names, and the tag of the struct says whether v looks at them.
func (f *failures) fields(object reflect.Value, prefix string, length int, empty []string) []string {
	for i := range object.NumField() {
		field, value := object.Type().Field(i), object.Field(i)
		if field.Anonymous && reflect.Indirect(value).Kind() == reflect.Struct {
			value = reflect.Indirect(value)
		} else if !field.IsExported() {
			continue
		}
		name := prefix + field.Name
		if value.IsZero() {
			empty = append(empty, name)
		} else {
			f.size += length + 1 + len(name)
		}
		switch {
		case value.Kind() == reflect.Struct:
			empty = f.fields(value, name+".", length, empty)
		case !value.IsZero():
			free := 0
			if f.ask && !strings.Contains(string(field.Tag), "dive") {
				free = freePath
			}
			f.walk(value, length+1+len(name), free)
		}
	}

	return empty
}
