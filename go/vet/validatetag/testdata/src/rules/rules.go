package rules // want package:`customRules\(uuids\)`

import "github.com/go-playground/validator/v10"

// Register registers the application's own validator rules.
func Register(v *validator.Validate) {
	_ = v.RegisterValidation("uuids", nil)
}
