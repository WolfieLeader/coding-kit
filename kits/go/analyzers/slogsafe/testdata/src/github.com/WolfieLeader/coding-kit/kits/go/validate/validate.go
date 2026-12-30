// Package validate is a stub of the kit's validate module.
package validate

import "net/http"

type Validate struct{}

func Decode[T any](v *Validate, w http.ResponseWriter, r *http.Request) (T, error) {
	var out T

	return out, nil
}

func Parse[T any](v *Validate, data []byte) (T, error) {
	var out T

	return out, nil
}

func ParseXML[T any](v *Validate, data []byte) (T, error) {
	var out T

	return out, nil
}
