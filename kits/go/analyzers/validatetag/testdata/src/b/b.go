package b // want package:`customRules\(uuids\)`

import "rules"

var _ = rules.Register

type Good struct {
	Registered string `validate:"uuids"`
	Short      string `validate:"zip"`
	Other      string `validate:"urn"`
}

type Bad struct {
	A string `validate:"uuidz"`    // want `unknown rule "uuidz", did you mean "uuid" or`
	B string `validate:"lne=1"`    // want `unknown rule "lne", did you mean "len"\?`
	C string `validate:"IP"`       // want `unknown rule "IP", did you mean "ip"\?`
	D string `validate:"REQUIRED"` // want `unknown rule "REQUIRED", did you mean "required"\?`
}
