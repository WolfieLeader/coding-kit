// Package validator stubs the parts of go-playground/validator the analyzer reads.
package validator

type Validate struct{}

type Func func(any) bool

func (v *Validate) RegisterValidation(tag string, fn Func, callValidationEvenIfNull ...bool) error {
	return nil
}

func (v *Validate) RegisterAlias(alias, tags string) {}
