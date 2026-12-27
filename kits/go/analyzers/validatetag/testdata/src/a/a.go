package a // want package:`customRules\(emails, urls\)`

import (
	"time"

	"github.com/go-playground/validator/v10"
)

func setup(v *validator.Validate) {
	_ = v.RegisterValidation("urls", nil)
	v.RegisterAlias("emails", "email")
}

type Money struct{ Cents int64 }

type Inner struct{ Code string }

type Item struct{ SKU string }

type Base struct{ Name string }

type Stringer interface{ String() string }

type Empty interface{}

type Tagged struct{ Tags []string }

type Good struct {
	Base
	Name     string            `json:"name" validate:"required,min=1,max=100"`
	Email    string            `validate:"omitempty,email"`
	Age      uint8             `validate:"gte=0,lte=0x82"`
	Price    float32           `validate:"gt=0.5"`
	Active   bool              `validate:"eq=true"`
	Timeout  time.Duration     `validate:"min=1s,max=600000000000"`
	At       time.Time         `validate:"gt"`
	Tags     []string          `validate:"max=3,dive,min=1"`
	Labels   map[string]string `validate:"dive,keys,min=1,endkeys,required"`
	Kind     string            `validate:"oneof=card 'bank transfer'"`
	Level    int               `validate:"oneof=1 2 -3"`
	Password string            `validate:"required"`
	Confirm  string            `validate:"eqfield=Password"`
	Card     string            `validate:"required_if=Kind card"`
	Count    int               `validate:"required_unless=Level 1"`
	Phone    *string           `validate:"omitnil,required"`
	Inner    Inner
	Code     string   `validate:"required_with=Inner.Code Base.Name Name"`
	Items    []Item   `validate:"unique=SKU"`
	Refs     []*Item  `validate:"unique=SKU,dive"`
	Seen     []string `validate:"unique"`
	Nums     []int    `validate:"required_if=Refs nil"`
	Custom   string   `validate:"urls,emails"`
	Mine     string   `validate:"slug"`
	Next     string   `validate:"uuid8"`
	Amount   Money    `validate:"min=1,datetime"`
	Any      any      `json:"-" validate:"min=1,dive"`
	Anything any      `json:"anything" validate:"required,eqfield=Name"`
	Named    Stringer `json:"named" validate:"min=1"`
	Promoted string   `validate:"eqfield=Name,nefield=Base.Name"`
	Indexed  string   `validate:"eqfield=Tags[0]"`
	Ended    []string `validate:"dive,min=1,endkeys"`
	Skip     string   `validate:"-"`
	Or       string   `validate:"email|url"`
	Escaped  string   `validate:"oneof=a0x2Cb c"`
	Cross    string   `validate:"eqcsfield=Anything.Else"`
	Flag     bool     `validate:"required_if=Active true"`
	NoPhone  string   `validate:"required_if=Phone nil"`
	NotKey   string   `validation:"required"`
	Spice    string   `validate:"spicedb=permission,spicedb"`
	Currency uint16   `validate:"iso4217_numeric"`
	Country  string   `validate:"iso3166_1_alpha_numeric"`
	Lang     string   `validate:"bcp47_language_tag"`
	Max      uint64   `validate:"oneof=18446744073709551615 0"`
	Other    string   `validate:"unique=Name"`
	PtrItems []*Item  `validate:"unique"`
	lower    string   `validate:"requried,min=1.5"`
}

type Bad struct {
	A     string         `validate:"requried"`            // want `unknown rule "requried", did you mean "required"\?`
	B     string         `validate:"Required"`            // want `unknown rule "Required", did you mean "required"\?`
	C     string         `validate:"required,,min=1"`     // want `empty rule in "required,,min=1": validator panics`
	D     map[string]int `validate:"keys,min=1"`          // want `"keys" must come right after "dive"`
	E     []string       `validate:"dive,endkeys,min=1"`  // want `"endkeys" with no "keys" before it`
	F     string         `validate:"dive,required"`       // want `"dive" on a field of type string: validator panics`
	G     bool           `validate:"min=1"`               // want `"min" on a field of type bool: validator panics`
	H     time.Time      `validate:"datetime=2006-01-02"` // want `"datetime" on a field of type time.Time: validator panics`
	I     int            `validate:"max=1.5"`             // want `max=1.5 on a field of type int: validator panics, it cannot read "1.5" as an integer`
	J     uint           `validate:"gte=-1"`              // want `gte=-1 on a field of type uint: validator panics, it cannot read "-1" as a non-negative integer`
	K     string         `validate:"len=ten"`             // want `len=ten on a field of type string: validator panics, it cannot read "ten" as a length`
	L     time.Duration  `validate:"min=soon"`            // want `min=soon on a field of type time.Duration: validator panics`
	M     int            `validate:"oneof=a 02"`          // want `oneof value "a" never equals an integer field` `oneof value "02" never equals an integer field`
	N     string         `json:"password"`
	O     string         `validate:"eqfield=password"`         // want `eqfield names "password", which is not a field of this struct, so the rule never checks what it says: validator finds fields by their Go names, so write "N"`
	P     string         `validate:"required_if=Mode"`         // want `required_if needs field value pairs, got 1 words: validator panics`
	Q     string         `validate:"omitempty,required"`       // want `"required" after "omitempty" never fails`
	R     string         `validate:"omitzero,required_with=Q"` // want `"required_with" after "omitzero" never fails`
	S     string         `valdate:"required"`                  // want `struct tag key "valdate" is not "validate": validator never reads these rules`
	T     []Item         `validate:"unique=Sku"`               // want `unique=Sku: the list's elements have no field Sku: validator panics`
	U     []string       `validate:"unique=Name"`              // want `unique=Name on a list of string: validator panics`
	V     string         `validate:"unique"`                   // want `"unique" on a field of type string: validator panics`
	W     int            `validate:"required_with=Missing G"`  // want `required_with names "Missing", which is not a field of this struct`
	X     int            `validate:"required_if=I x"`          // want `required_if I x: validator panics, it cannot read "x" as I's kind`
	Y     string         `validate:"required_if=G yes"`        // want `required_if G yes: G is a bool, so only "true" matches; write true or false`
	Z     string         `validate:"eqfield=Inner.Nope"`       // want `eqfield names "Inner.Nope", which is not a field of this struct`
	Inner Inner
	AA    map[int]string `validate:"dive,keys,url,endkeys,required"` // want `"url" on a field of type int: validator panics`
	AF    string         `validate:"omitempty,required_if=A x"`      // want `"required_if" after "omitempty" never fails`
	AG    string         `validate:"required, email"`                // want `rule " email" holds a space, which validator keeps, so it panics: write "email"`
	AH    string         `validate:"required, "`                     // want `empty rule in "required, ": validator panics`
	AB    string         `validate:"oneof"`                          // want `oneof with no values rejects every value`
	AC    *bool          `validate:"len=1"`                          // want `"len" on a field of type \*bool: validator panics`
	AD    string         `validate:"eqfield="`                       // want `eqfield needs a field name`
	AE    string         `validate:"required|emial"`                 // want `unknown rule "emial", did you mean "email"\?`
	AI    *int
	AJ    string `validate:"required_if=AI nil"` // want `required_if AI nil: validator panics, it cannot read "nil" as AI's kind`
	AK    [2]int
	AL    string           `validate:"required_if=AK nil"`      // want `required_if AK nil: validator panics, it cannot read "nil" as AK's kind`
	AM    int              `validate:"bcp47_language_tag"`      // want `"bcp47_language_tag" on a field of type int: validator panics`
	AN    string           `validate:"iso4217_numeric"`         // want `"iso4217_numeric" on a field of type string: validator panics`
	AO    []byte           `validate:"image"`                   // want `"image" on a field of type \[\]byte: validator panics`
	AP    int              `validate:"urn_rfc2141"`             // want `"urn_rfc2141" on a field of type int: validator panics`
	AQ    float64          `validate:"iso3166_1_alpha_numeric"` // want `"iso3166_1_alpha_numeric" on a field of type float64: validator panics`
	AR    string           `validate:"spicedb=perm"`            // want `spicedb=perm: validator panics; write spicedb=permission, spicedb=type or spicedb=id`
	AS    [][]string       `validate:"unique"`                  // want `"unique" on a list of \[\]string: validator panics, it cannot hash them`
	AT    string           `validate:"unique=Nope"`             // want `unique=Nope: this struct has no field Nope: validator panics`
	AU    string           `validate:"unique=AI"`               // want `unique=AI on a field of type string: AI is a \*int, and validator panics on a different kind`
	AV    map[string][]int `validate:"unique"`                  // want `"unique" on a list of \[\]int: validator panics, it cannot hash them`
	AW    []Tagged         `validate:"unique=Tags"`             // want `unique=Tags on a list of a.Tagged: Tags is a \[\]string, and validator panics, it cannot hash it`
	AX    uint             `validate:"oneof=1 -1"`              // want `oneof value "-1" never equals an integer field`
}

// JSON fills an any with whatever kind the caller sent.
type Sent struct {
	Meta  any            `json:"meta" validate:"min=1"`                          // want `"min" on a field of type any: validator panics when the document sends another kind, such as true: give the field a type`
	Bare  any            `validate:"datetime=2006-01-02"`                        // want `"datetime" on a field of type any`
	Ptr   *interface{}   `validate:"omitempty,len=3"`                            // want `"len" on a field of type \*interface\{\}`
	Items []any          `json:"items" validate:"dive,gt=0"`                     // want `"gt" on a field of type any`
	Keyed map[string]any `json:"keyed" validate:"dive,keys,min=1,endkeys,max=5"` // want `"max" on a field of type any`
	Dived any            `json:"dived" validate:"dive"`
	Named Empty          `json:"named" validate:"min=1"`
}

type Forms[T any] struct {
	Lat      float64        `validate:"min=-90.5,max=90"`
	Mode     string         `validate:"eq=a|ne=b"`
	Keys     map[string]int `validate:"dive,keys,min=1"`
	Port     uint16
	Rate     float32
	At, Then time.Time
	Holder   any
	Value    T
	ByPort   string    `validate:"required_if=Port 0x50 Rate 0.5 Lat 1.5 Then x Holder y"`
	Badly    string    `validate:"required_if=Port -1 Rate x"` // want `required_if Port -1: validator panics, it cannot read "-1"` `required_if Rate x: validator panics, it cannot read "x"`
	Missing  string    `validate:"required_if=Nope x"`         // want `required_if names "Nope", which is not a field`
	Unlike   time.Time `validate:"unique=At"`
	Differs  time.Time `validate:"unique=Port"` // want `unique=Port on a field of type time.Time: Port is a uint16, and validator panics on a different kind`
	Generic  []T       `validate:"unique"`
	Deep     string    `validate:"eqfield=Then.Year,nefield=Port.Low"`
}
