package validate_test

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toon"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/yaml"
)

// Tree nests as deep as the client likes, under names of its own (Kids) and the client's (Named).
type Tree struct {
	Kids  []Tree          `json:"kids,omitzero"`
	Named map[string]Tree `json:"named,omitzero" validate:"dive"`
	Tags  []string        `json:"tags,omitzero"  validate:"dive,min=1"`
}

// Sparse has rules that an empty object fails without a word in the document.
type Sparse struct {
	A *string `json:"a" validate:"required"`
	B *string `json:"b" validate:"required"`
	C *string `json:"c" validate:"required"`
	D *string `json:"d" validate:"required"`
	E *string `json:"e" validate:"required"`
}

// Paid has rules that an object fails only for what another of its members says.
type Paid struct {
	Kind    string  `json:"k,omitzero"`
	Number  *string `json:"number"     validate:"required_if=Kind c"`
	Holder  *string `json:"holder"     validate:"required_if=Kind c"`
	Expiry  *string `json:"expiry"     validate:"required_if=Kind c"`
	Street  *string `json:"street"     validate:"required_with=Kind"`
	City    *string `json:"city"       validate:"required_with=Kind"`
	Region  *string `json:"region"     validate:"required_with=Kind"`
	Postal  *string `json:"postal"     validate:"required_with=Kind"`
	Country *string `json:"country"    validate:"required_with=Kind"`
	Again   string  `json:"b,omitzero" validate:"eqfield=Kind"`
	Limit   int     `json:"l,omitzero" validate:"required_with=Kind"`
}

// Hidden has rules that its tags don't show: an alias, one that reads another field, and those of a
// struct inside that no document has to name.
type Hidden struct {
	Kind  string `json:"k,omitzero"`
	Part1 string `json:"p1,omitzero" validate:"fieldcontains=Kind"`
	Part2 string `json:"p2,omitzero" validate:"fieldcontains=Kind"`
	Card1 string `json:"c1,omitzero" validate:"card"`
	Card2 string `json:"c2,omitzero" validate:"card"`
	In    Sparse `json:"in,omitzero"`
}

// Sheet has rows whose rule reads the whole document, so no row can be looked at alone.
type Sheet struct {
	Kind  string  `json:"kind"`
	Rows  []Row   `json:"rows,omitzero"  validate:"dive"`
	Lines []Entry `json:"lines,omitzero" validate:"dive"`
	Boxes []Boxes `json:"boxes,omitzero" validate:"dive"`
}

// Row has a struct rule that reads the Sheet.
type Row Sparse

// Entry has a field rule that reads the Sheet.
type Entry struct {
	Kind string `json:"k,omitzero" validate:"known"`
	Sparse
}

// Boxes holds an array, which is full of empty objects before a document names one.
type Boxes struct {
	All [6]Sparse `json:"all,omitzero" validate:"dive"`
}

// UntaggedRow has no validate tags on its fields, only a struct-level rule
// that reads the enclosing sheet via sl.Top().
type UntaggedRow struct {
	A *string `json:"a,omitzero"`
}

type UntaggedSheet struct {
	Kind string        `json:"kind"`
	Rows []UntaggedRow `json:"rows" validate:"dive"`
}

// DiveNumbers dives into scalar elements directly via validate tag or alias.
type DiveNumbers struct {
	N []int `json:"n" validate:"dive,gt=0"`
}

type AliasDiveNumbers struct {
	N []int `json:"n" validate:"positives"`
}

type BindingDiveNumbers struct {
	N []int `json:"n" binding:"dive,gt=0"`
}

type MapRuleDiveNumbers struct {
	N []int `json:"n"`
}

type RequiredDiveSheet struct {
	Rows []UntaggedRow `json:"rows" validate:"dive,required"`
}

type CommaOKRow struct {
	A *string `json:"a,omitzero"`
}

type CommaOKEntry struct {
	A string `json:"a,omitzero" validate:"known_ok"`
}

type CommaOKSheet struct {
	Kind  string         `json:"kind"`
	Rows  []CommaOKRow   `json:"rows,omitzero"  validate:"dive"`
	Lines []CommaOKEntry `json:"lines,omitzero" validate:"dive"`
}

type GroupOfSparse struct {
	Items []Sparse `json:"items" validate:"dive"`
}

type MinParentSliceGroup struct {
	Groups []GroupOfSparse `json:"groups" validate:"min=2,dive"`
}

type MinParentNestedSparse struct {
	Grid [][]Sparse `json:"grid" validate:"min=2,dive,dive"`
}

type MinParentMapGroup struct {
	Groups map[string]GroupOfSparse `json:"groups" validate:"min=2,dive"`
}

type MinParentNestedInts struct {
	Grid [][]int `json:"grid" validate:"min=2,dive,dive,gt=0"`
}

type MinCommaOKSheet struct {
	Kind string       `json:"kind"`
	Rows []CommaOKRow `json:"rows" validate:"min=2000,dive"`
}

// CrowdedSheet has rows whose rule fails only beside many others, which no piece of the list shows.
type CrowdedSheet struct {
	Rows []CrowdedRow `json:"rows" validate:"dive"`
}

type CrowdedRow struct {
	A *string `json:"a,omitzero"`
}

// EqualDive wants a length that no piece of its list has, so its items are checked by themselves.
type EqualDive struct {
	N []int `json:"n" validate:"eq=520000,dive,gt=0"`
}

type FilledBadRow struct {
	A int `json:"a" validate:"gt=0"`
	B int `json:"b" validate:"gt=0"`
	C int `json:"c" validate:"gt=0"`
	D int `json:"d" validate:"gt=0"`
	E int `json:"e" validate:"gt=0"`
	F int `json:"f" validate:"gt=0"`
	G int `json:"g" validate:"gt=0"`
	H int `json:"h" validate:"gt=0"`
	I int `json:"i" validate:"gt=0"`
	J int `json:"j" validate:"gt=0"`
}

// sheets returns a validator with the rules that read the Sheet.
func sheets() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, _ := reflect.TypeAssert[*Sheet](sl.Top()); whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
	}, Row{})
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, _ := reflect.TypeAssert[*UntaggedSheet](sl.Top()); whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
	}, UntaggedRow{})
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, ok := reflect.TypeAssert[*CommaOKSheet](sl.Top()); ok && whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
		if whole, ok := reflect.TypeAssert[*MinCommaOKSheet](sl.Top()); ok && whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
	}, CommaOKRow{})
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, ok := reflect.TypeAssert[*CrowdedSheet](sl.Top()); ok && len(whole.Rows) > 50_000 {
			sl.ReportError(whole.Rows, "rows", "Rows", "max", "")
		}
	}, CrowdedRow{})
	err := v.RegisterValidation("known", func(fl validator.FieldLevel) bool {
		whole, _ := reflect.TypeAssert[*Sheet](fl.Top())

		return whole.Kind != ""
	}, true)
	if err != nil {
		panic(err)
	}
	err = v.RegisterValidation("known_ok", func(fl validator.FieldLevel) bool {
		if whole, ok := reflect.TypeAssert[*CommaOKSheet](fl.Top()); ok {
			return whole.Kind != ""
		}

		return true
	}, true)
	if err != nil {
		panic(err)
	}

	return v
}

// Own decodes itself, and holds fields that have rules.
type Own struct {
	Named map[string]Tree `validate:"dive"`
}

func (o *Own) UnmarshalJSONFrom(dec *jsontext.Decoder) error {
	return json.UnmarshalDecode(dec, &o.Named)
}

// TestMemory holds a document's cost to its size: a body under MaxBody that nests deep, or repeats
// one long value through aliases, must not fill the server's memory. It runs alone, because it
// counts what the whole process allocates.
func TestMemory(t *testing.T) {
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterAlias("card", "required_if=Kind c")
	v.RegisterAlias("positives", "dive,gt=0")
	nest := func(open, end string, size int) string {
		n := size / len(open+end)

		return strings.Repeat(open, n) + strings.Repeat(end, n)
	}
	long := strings.Repeat("a", 45)
	xml := func(doc string) error { _, err := validate.ParseXML[Tree](v, []byte(doc)); return err }
	json := func(doc string) error { _, err := validate.Parse[Tree](v, []byte(doc)); return err }
	inYAML := func(doc string) error { _, err := yaml.Parse[Tree](v, []byte(doc)); return err }
	lines := func(doc string) error { _, err := validate.Parse[[]Sparse](v, []byte(doc)); return err }
	grid := func(doc string) error { _, err := validate.Parse[[][]Sparse](v, []byte(doc)); return err }
	need := func(doc string) error { _, err := validate.Parse[map[string][]Sparse](v, []byte(doc)); return err }
	paid := func(doc string) error { _, err := validate.Parse[[]Paid](v, []byte(doc)); return err }
	hidden := func(doc string) error { _, err := validate.Parse[[]Hidden](v, []byte(doc)); return err }
	readsAll := sheets()
	sheet := func(doc string) error { _, err := validate.Parse[Sheet](readsAll, []byte(doc)); return err }
	untaggedSheet := func(doc string) error { _, err := validate.Parse[UntaggedSheet](readsAll, []byte(doc)); return err }
	commaOKSheet := func(doc string) error { _, err := validate.Parse[CommaOKSheet](readsAll, []byte(doc)); return err }
	minCommaOKSheet := func(doc string) error { _, err := validate.Parse[MinCommaOKSheet](readsAll, []byte(doc)); return err }
	crowdedSheet := func(doc string) error { _, err := validate.Parse[CrowdedSheet](readsAll, []byte(doc)); return err }
	minParentSliceGroup := func(doc string) error { _, err := validate.Parse[MinParentSliceGroup](v, []byte(doc)); return err }
	minParentNestedSparse := func(doc string) error { _, err := validate.Parse[MinParentNestedSparse](v, []byte(doc)); return err }
	minParentMapGroup := func(doc string) error { _, err := validate.Parse[MinParentMapGroup](v, []byte(doc)); return err }
	minParentNestedInts := func(doc string) error { _, err := validate.Parse[MinParentNestedInts](v, []byte(doc)); return err }
	requiredDive := func(doc string) error { _, err := validate.Parse[RequiredDiveSheet](v, []byte(doc)); return err }
	diveNumbers := func(doc string) error { _, err := validate.Parse[DiveNumbers](v, []byte(doc)); return err }
	equalDive := func(doc string) error { _, err := validate.Parse[EqualDive](v, []byte(doc)); return err }
	aliasDiveNumbers := func(doc string) error { _, err := validate.Parse[AliasDiveNumbers](v, []byte(doc)); return err }
	vBinding := validator.New(validator.WithRequiredStructEnabled())
	vBinding.SetTagName("binding")
	bindingDiveNumbers := func(doc string) error {
		_, err := validate.Parse[map[string]BindingDiveNumbers](vBinding, []byte(doc))
		return err
	}
	vMapRule := validator.New(validator.WithRequiredStructEnabled())
	vMapRule.RegisterStructValidationMapRules(map[string]string{"N": "dive,gt=0"}, MapRuleDiveNumbers{})
	mapRuleDiveNumbers := func(doc string) error {
		_, err := validate.Parse[MapRuleDiveNumbers](vMapRule, []byte(doc))
		return err
	}
	own := func(doc string) error { _, err := validate.Parse[Own](v, []byte(doc)); return err }
	inTOON := func(doc string) error {
		_, err := toon.Parse[map[string][]map[string]string](v, []byte(doc))
		return err
	}
	inTOONAny := func(doc string) error {
		_, err := toon.Parse[map[string]any](v, []byte(doc))
		return err
	}
	list := func(item string, n int) string {
		return "[" + strings.TrimSuffix(strings.Repeat(item+",", n), ",") + "]"
	}

	for _, tt := range []struct {
		name  string
		parse func(string) error
		doc   string
	}{
		{"XML of unknown names", xml, "<r>" + nest("<"+long+">", "</"+long+">", 900_000) + "</r>"},
		{"XML of map keys", xml, "<r>" + nest("<named><"+long+">", "</"+long+"></named>", 600_000) + "</r>"},
		{"JSON of map keys", json, strings.Repeat(`{"named":{"`+long+`":`, 4_900) + "{}" + strings.Repeat("}}", 4_900)},
		{"JSON of lists", json, strings.Repeat(`{"kids":[`, 4_900) + "{}" + strings.Repeat("]}", 4_900)},
		{"JSON of rule failures under one long key", json, `{"named":{"` + strings.Repeat("k", 500_000) + `":{"tags":` + list(`""`, 5_000) + `}}}`},
		{"JSON of rule failures in a type that decodes itself", own, `{"` + strings.Repeat("k", 500_000) + `":{"tags":` + list(`""`, 1_200) + `}}`},
		{"JSON of missing members under one long key", need, `{"` + strings.Repeat("/", 1_000_000) + `":` + list("null", 100) + `}`},
		{"JSON of empty objects", lines, list("{}", 340_000)},
		{"JSON of empty objects in lists of lists", grid, "[" + list("{}", 340_000) + "]"},
		{"JSON of objects that owe what one member asks for", paid, list(`{"k":"c"}`, 100_000)},
		{"JSON of objects whose rules no tag shows", hidden, list(`{"k":"c"}`, 100_000)},
		{"JSON of objects whose struct rule reads the whole document", sheet, `{"kind":"a","rows":` + list("{}", 200_000) + "}"},
		{"JSON of untagged objects whose struct rule reads the whole document", untaggedSheet, `{"kind":"","rows":` + list("{}", 340_000) + "}"},
		{"JSON of dive required empty objects", requiredDive, `{"rows":` + list("{}", 340_000) + "}"},
		{"JSON of objects whose comma-ok struct rule reads the whole document", commaOKSheet, `{"kind":"","rows":` + list("{}", 340_000) + "}"},
		{"JSON of objects whose comma-ok field rule reads the whole document", commaOKSheet, `{"kind":"","lines":` + list("{}", 340_000) + "}"},
		{"JSON of min=2000 dive comma-ok struct rule", minCommaOKSheet, `{"kind":"","rows":` + list("{}", 340_000) + "}"},
		{"JSON of objects whose rule counts them all", crowdedSheet, `{"rows":` + list("{}", 340_000) + "}"},
		{"JSON of min=2 parent slice of groups", minParentSliceGroup, `{"groups":[{"items":` + list("{}", 170_000) + `},{"items":` + list("{}", 170_000) + `}]}`},
		{"JSON of min=2 parent nested slices of empty objects", minParentNestedSparse, `{"grid":[` + list("{}", 170_000) + `,` + list("{}", 170_000) + `]}`},
		{"JSON of min=2 parent map of groups", minParentMapGroup, `{"groups":{"a":{"items":` + list("{}", 170_000) + `},"b":{"items":` + list("{}", 170_000) + `}}}`},
		{"JSON of min=2 parent nested slices of bad ints", minParentNestedInts, `{"grid":[` + list("0", 260_000) + `,` + list("0", 260_000) + `]}`},
		{"JSON of many bad numbers in a diving field", diveNumbers, `{"n":` + list("0", 520_000) + "}"},
		{"JSON of many bad numbers in a field of one length", equalDive, `{"n":` + list("0", 520_000) + "}"},
		{"JSON of many bad numbers in an alias diving field", aliasDiveNumbers, `{"n":` + list("0", 520_000) + "}"},
		{"JSON of many bad numbers with SetTagName", bindingDiveNumbers, `{"k":{"n":` + list("0", 520_000) + "}}"},
		{"JSON of many bad numbers with RegisterStructValidationMapRules", mapRuleDiveNumbers, `{"n":` + list("0", 520_000) + "}"},
		{"JSON of objects whose field rule reads the whole document", sheet, `{"kind":"a","lines":` + list("{}", 200_000) + "}"},
		{"JSON of objects that hold an array", sheet, `{"kind":"a","boxes":` + list("{}", 80_000) + "}"},
		{"YAML aliases of one long string", inYAML, "a: &a " + strings.Repeat("A", 500_000) + "\nb: [" + strings.Repeat("*a,", 2_000) + "]\n"},
		{"YAML aliases and rule failures", inYAML, "named:\n  ? &a " + strings.Repeat("A", 800_000) + "\n  : tags: [" +
			strings.Repeat("*a, ", 8) + strings.Repeat(`"",`, 460) + "]\n"},
		{"TOON rows under one long key", inTOON, "rows[1000]{" + strings.Repeat("k", 200_000) + "}:" + strings.Repeat("\n  x", 1_000)},
		{"TOON nested header bomb", inTOONAny, "r[10000]{" + strings.Repeat("a{", 500) + "x" + strings.Repeat("}", 500) + "}:" + strings.Repeat("\n  x", 10_000)},
		{"TOON dash-prefixed top-level nesting bomb", inTOONAny, "- a[1]{" + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n  x", 100_000)},
		{"TOON dash-prefixed nested nesting bomb", inTOONAny, "obj:\n  - a[1]{" + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n    x", 20_000)},
		{"TOON sibling header after zero-row list item", inTOONAny, "r[1]:\n  - a[0]{x}:\n    b[100000]{y," + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n      1,x", 100_000)},
		{"TOON sibling header after zero-row keyed list item", inTOONAny, "r[1]:\n  - a[0:]{x}:\n    b[100000]{y," + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n      1,x", 15_000)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var before, after runtime.MemStats
			runtime.ReadMemStats(&before)
			err := tt.parse(tt.doc)
			runtime.ReadMemStats(&after)
			used := after.TotalAlloc - before.TotalAlloc
			t.Logf("%d KB in, %d MB allocated: %.80v", len(tt.doc)>>10, used>>20, err)
			if used > 200<<20 {
				t.Errorf("%d KB of input allocated %d MB", len(tt.doc)>>10, used>>20)
			}
		})
	}
}

// TestTOONMemory puts a table that would take 2 GB in each place where one can stand, below lines
// that a scan could take for the header of the rows.
func TestTOONMemory(t *testing.T) {
	v := validator.New(validator.WithRequiredStructEnabled())
	table := func(key, indent string) string {
		return key + "[100000]{y," + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n"+indent+"1,x", 100_000)
	}
	for name, doc := range map[string]string{
		"the document":              table("", "  "),
		"an item's first key":       "r[1]:\n  - " + table("k", "      "),
		"a key after a table":       "r[1]:\n  - a[1]{x}:\n      1\n    " + table("k", "      "),
		"a key after a value":       "r[1]:\n  - a: 1\n    " + table("k", "      "),
		"a key after an object":     "r[1]:\n  - a:\n      b: 1\n    " + table("k", "      "),
		"an item of an item":        "r[1]:\n  - [1]:\n    - " + table("k", "        "),
		"a key in a list in a key":  "r[1]:\n  - t[1]:\n      - a[0]{x}:\n        " + table("k", "          "),
		"a key that has a dash":     "- a[0]{x}:\n" + table("- k", "  "),
		"a key below another table": "r:\n  - a[0]{x}:\n  " + table("- k", "    "),
	} {
		t.Run(name, func(t *testing.T) {
			var before, after runtime.MemStats
			runtime.ReadMemStats(&before)
			_, err := toon.Parse[map[string]any](v, []byte(doc))
			runtime.ReadMemStats(&after)
			used := (after.TotalAlloc - before.TotalAlloc) >> 20
			t.Logf("%d KB in, %d MB allocated: %v", len(doc)>>10, used, err)
			if err == nil || used > 10 {
				t.Errorf("%d KB of input allocated %d MB: %v", len(doc)>>10, used, err)
			}
		})
	}
}

// TestLargeDocuments holds the memory limit to documents that nobody sends to do harm.
func TestLargeDocuments(t *testing.T) {
	t.Parallel()
	type contact struct {
		ID                     int    `json:"id"`
		Name                   string `json:"name,omitzero"  validate:"max=64"`
		Email                  string `json:"email,omitzero" validate:"omitempty,email"`
		Phone                  string `json:"phone,omitzero" validate:"max=20"`
		ShippingAddressLine1   string `json:"shipping_address_line_1,omitzero" validate:"max=64"`
		ShippingAddressLine2   string `json:"shipping_address_line_2,omitzero" validate:"max=64"`
		ShippingAddressCity    string `json:"shipping_address_city,omitzero" validate:"max=64"`
		ShippingAddressRegion  string `json:"shipping_address_region,omitzero" validate:"max=64"`
		ShippingAddressPostal  string `json:"shipping_address_postal,omitzero" validate:"max=64"`
		BillingAddressLine1    string `json:"billing_address_line_1,omitzero" validate:"max=64"`
		BillingAddressLine2    string `json:"billing_address_line_2,omitzero" validate:"max=64"`
		BillingAddressCity     string `json:"billing_address_city,omitzero" validate:"max=64"`
		BillingAddressRegion   string `json:"billing_address_region,omitzero" validate:"max=64"`
		BillingAddressPostal   string `json:"billing_address_postal,omitzero" validate:"max=64"`
		PreferredContactName   string `json:"preferred_contact_name,omitzero" validate:"max=64"`
		PreferredContactPhone  string `json:"preferred_contact_phone,omitzero" validate:"max=64"`
		PreferredContactEmail  string `json:"preferred_contact_email,omitzero" validate:"max=64"`
		LastSeenCampaignCode   string `json:"last_seen_campaign_code,omitzero" validate:"max=64"`
		FirstSeenCampaignCode  string `json:"first_seen_campaign_code,omitzero" validate:"max=64"`
		MarketingConsentText   string `json:"marketing_consent_text,omitzero" validate:"max=64"`
		MarketingConsentSource string `json:"marketing_consent_source,omitzero" validate:"max=64"`
		InternalAccountOwner   string `json:"internal_account_owner,omitzero" validate:"max=64"`
		InternalAccountRegion  string `json:"internal_account_region,omitzero" validate:"max=64"`
		InternalAccountNote    string `json:"internal_account_note,omitzero" validate:"max=64"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	rows := "[" + strings.TrimSuffix(strings.Repeat(`{"id":1},`, 60_000), ",") + "]"
	if got, err := validate.Parse[[]contact](v, []byte(rows)); err != nil || len(got) != 60_000 {
		t.Errorf("60,000 rows with most fields left out: %d rows, %v", len(got), err)
	}
	type order struct {
		Kind   string  `json:"kind"`
		Number *string `json:"number" validate:"required_if=Kind card"`
		Holder *string `json:"holder" validate:"required_if=Kind card"`
		Expiry *string `json:"expiry" validate:"required_if=Kind card"`
	}
	orders := "[" + strings.TrimSuffix(strings.Repeat(`{"kind":"cash"},`, 60_000), ",") + "]"
	if got, err := validate.Parse[[]order](v, []byte(orders)); err != nil || len(got) != 60_000 {
		t.Errorf("60,000 orders that owe no card: %d orders, %v", len(got), err)
	}
	type embeds struct{ order }
	if got, err := validate.Parse[[]embeds](v, []byte(orders)); err != nil || len(got) != 60_000 {
		t.Errorf("60,000 orders in an embedded struct: %d orders, %v", len(got), err)
	}
	// v leaves each of the three structs alone while it is empty.
	type shipment struct {
		ID     int    `json:"id"`
		Ship   Sparse `json:"ship,omitzero"   validate:"omitempty"`
		Bill   Sparse `json:"bill,omitzero"   validate:"-"`
		Pickup Sparse `json:"pickup,omitzero" validate:"structonly"`
	}
	ids := "[" + strings.TrimSuffix(strings.Repeat(`{"id":1},`, 60_000), ",") + "]"
	if got, err := validate.Parse[[]shipment](v, []byte(ids)); err != nil || len(got) != 60_000 {
		t.Errorf("60,000 shipments with no address: %d shipments, %v", len(got), err)
	}
	numbers := "[" + strings.TrimSuffix(strings.Repeat("7,", 500_000), ",") + "]"
	if got, err := validate.Parse[[]int](v, []byte(numbers)); err != nil || len(got) != 500_000 {
		t.Errorf("500,000 numbers: %d numbers, %v", len(got), err)
	}
	type weather struct {
		DailyWeatherSummary struct {
			TemperatureReadings struct {
				DegreesCelsiusPerMinute []int `json:"celsius" validate:"max=600000"`
			} `json:"temperature"`
		} `json:"daily"`
	}
	got, err := validate.Parse[weather](v, []byte(`{"daily":{"temperature":{"celsius":`+numbers+`}}}`))
	if err != nil || len(got.DailyWeatherSummary.TemperatureReadings.DegreesCelsiusPerMinute) != 500_000 {
		t.Errorf("500,000 numbers with a long name and no rule of their own: %v", err)
	}
	type jsonTagHasDive struct {
		DiveCount []int `json:"dive_count"`
	}
	gotDive, err := validate.Parse[jsonTagHasDive](v, []byte(`{"dive_count":`+numbers+`}`))
	if err != nil || len(gotDive.DiveCount) != 500_000 {
		t.Errorf("500,000 numbers whose json tag contains dive: %v", err)
	}
	vAlias := validator.New(validator.WithRequiredStructEnabled())
	vAlias.RegisterAlias("small_list", "min=1,max=600000")
	vAlias.RegisterAlias("big_list", "min=5,max=600000")
	vAlias.RegisterAlias("gt_five_dive", "gt=5,dive,gt=0")
	type nonDivingAliases struct {
		A []int `json:"a" validate:"small_list"`
		B []int `json:"b" validate:"big_list"`
	}
	gotAlias, err := validate.Parse[nonDivingAliases](vAlias, []byte(`{"a":`+numbers+`,"b":[1,2,3,4,5]}`))
	if err != nil || len(gotAlias.A) != 500_000 {
		t.Errorf("500,000 numbers with non-diving aliases: %v", err)
	}
	type divingAliasWithBound struct {
		N []int `json:"n" validate:"gt_five_dive"`
	}
	_, err = validate.Parse[divingAliasWithBound](vAlias, []byte(`{"n":[`+strings.TrimSuffix(strings.Repeat("0,", 520_000), ",")+`]}`))
	if err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 bad numbers with bounded diving alias: %v, want malformed", err)
	}

	// Valid large lists under dive must not be rejected as malformed.
	type validDiveInts struct {
		N []int `json:"n" validate:"dive,gte=0"`
	}
	ones := "[" + strings.TrimSuffix(strings.Repeat("1,", 115_000), ",") + "]"
	if gotInts, err := validate.Parse[validDiveInts](v, []byte(`{"n":`+ones+`}`)); err != nil || len(gotInts.N) != 115_000 {
		t.Errorf("115,000 valid diving ints: %d, %v", len(gotInts.N), err)
	}
	if gotYAML, err := yaml.Parse[validDiveInts](v, []byte("n: "+ones+"\n")); err != nil || len(gotYAML.N) != 115_000 {
		t.Errorf("115,000 valid YAML diving ints: %d, %v", len(gotYAML.N), err)
	}
	type validDiveStrings struct {
		S []string `json:"s" validate:"dive,min=1"`
	}
	strs := "[" + strings.TrimSuffix(strings.Repeat(`"a",`, 115_000), ",") + "]"
	if gotStrs, err := validate.Parse[validDiveStrings](v, []byte(`{"s":`+strs+`}`)); err != nil || len(gotStrs.S) != 115_000 {
		t.Errorf("115,000 valid diving strings: %d, %v", len(gotStrs.S), err)
	}
	type validOuterDive struct {
		G [][]float64 `json:"g" validate:"dive,min=1"`
	}
	row1000 := "[" + strings.TrimSuffix(strings.Repeat("1.5,", 1_000), ",") + "]"
	gridJSON := `{"g":[` + strings.TrimSuffix(strings.Repeat(row1000+",", 115), ",") + `]}`
	if gotGrid, err := validate.Parse[validOuterDive](v, []byte(gridJSON)); err != nil || len(gotGrid.G) != 115 {
		t.Errorf("115x1000 valid [][]float64 with single dive: %d, %v", len(gotGrid.G), err)
	}
	type validMapStrings struct {
		M map[string][]string `json:"m" validate:"dive,dive,min=1"`
	}
	if gotMap, err := validate.Parse[validMapStrings](v, []byte(`{"m":{"a":`+strs+`}}`)); err != nil || len(gotMap.M["a"]) != 115_000 {
		t.Errorf("115,000 valid map[string][]string: %d, %v", len(gotMap.M["a"]), err)
	}

	// Custom slice rules and unique aliases must not be mistaken for dive.
	vCustom := validator.New(validator.WithRequiredStructEnabled())
	if err := vCustom.RegisterValidation("sorted", func(fl validator.FieldLevel) bool {
		f := fl.Field()
		for i := 1; i < f.Len(); i++ {
			if f.Index(i).Int() < f.Index(i-1).Int() {
				return false
			}
		}

		return true
	}); err != nil {
		t.Fatal(err)
	}
	vCustom.RegisterAlias("uniq", "unique")
	type customSorted struct {
		N []int `json:"n" validate:"sorted"`
	}
	type aliasUnique struct {
		N []int `json:"n" validate:"uniq"`
	}
	var seq strings.Builder
	seq.WriteByte('[')
	for i := range 200_000 {
		if i > 0 {
			seq.WriteByte(',')
		}
		seq.WriteString(strconv.Itoa(i))
	}
	seq.WriteByte(']')
	if gotSorted, err := validate.Parse[customSorted](vCustom, []byte(`{"n":`+seq.String()+`}`)); err != nil || len(gotSorted.N) != 200_000 {
		t.Errorf("200,000 sorted ints: %d, %v", len(gotSorted.N), err)
	}
	var uniqSeq strings.Builder
	uniqSeq.WriteByte('[')
	for i := range 130_000 {
		if i > 0 {
			uniqSeq.WriteByte(',')
		}
		uniqSeq.WriteString(strconv.Itoa(i))
	}
	uniqSeq.WriteByte(']')
	if gotUniq, err := validate.Parse[aliasUnique](vCustom, []byte(`{"n":`+uniqSeq.String()+`}`)); err != nil || len(gotUniq.N) != 130_000 {
		t.Errorf("130,000 unique ints under alias: %d, %v", len(gotUniq.N), err)
	}
	vCustom.RegisterAlias("big_sorted", "min=2000,sorted")
	vCustom.RegisterAlias("big_pos", "min=2000,dive,gt=0")
	type bigSorted struct {
		N []int `json:"n" validate:"big_sorted"`
	}
	if gotBigSorted, err := validate.Parse[bigSorted](vCustom, []byte(`{"n":`+seq.String()+`}`)); err != nil || len(gotBigSorted.N) != 200_000 {
		t.Errorf("200,000 sorted ints under min=2000 alias: %d, %v", len(gotBigSorted.N), err)
	}
	type minNoDive struct {
		N []int `json:"n" validate:"min=2000"`
	}
	if gotMin, err := validate.Parse[minNoDive](v, []byte(`{"n":`+ones+`}`)); err != nil || len(gotMin.N) != 115_000 {
		t.Errorf("115,000 ints under min=2000 without dive: %d, %v", len(gotMin.N), err)
	}
	type minDiveValid struct {
		N []int `json:"n" validate:"min=2000,dive,gte=0"`
	}
	if gotMinDive, err := validate.Parse[minDiveValid](v, []byte(`{"n":`+ones+`}`)); err != nil || len(gotMinDive.N) != 115_000 {
		t.Errorf("115,000 valid ints under min=2000,dive,gte=0: %d, %v", len(gotMinDive.N), err)
	}
	type minDiveInvalid struct {
		N []int `json:"n" validate:"min=2000,dive,gt=0"`
	}
	zeros520k := `{"n":[` + strings.TrimSuffix(strings.Repeat("0,", 520_000), ",") + `]}`
	if _, err := validate.Parse[minDiveInvalid](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros under min=2000,dive,gt=0: %v, want malformed", err)
	}
	type minAliasDiveInvalid struct {
		N []int `json:"n" validate:"big_pos"`
	}
	if _, err := validate.Parse[minAliasDiveInvalid](vCustom, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros under min=2000,dive,gt=0 alias: %v, want malformed", err)
	}
	type lenDiveValid struct {
		N []int `json:"n" validate:"len=115000,dive,gte=0"`
	}
	if gotLen, err := validate.Parse[lenDiveValid](v, []byte(`{"n":`+ones+`}`)); err != nil || len(gotLen.N) != 115_000 {
		t.Errorf("115,000 valid ints under len=115000,dive,gte=0: %d, %v", len(gotLen.N), err)
	}
	type gtDiveInvalid struct {
		N []int `json:"n" validate:"gt=2000,dive,gt=0"`
	}
	if _, err := validate.Parse[gtDiveInvalid](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros under gt=2000,dive,gt=0: %v, want malformed", err)
	}
	vMapMin := validator.New(validator.WithRequiredStructEnabled())
	vMapMin.RegisterStructValidationMapRules(map[string]string{"N": "min=2000,dive,gt=0"}, MapRuleDiveNumbers{})
	if _, err := validate.Parse[MapRuleDiveNumbers](vMapMin, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros under map-rule min=2000,dive,gt=0: %v, want malformed", err)
	}

	// Pointer slice, large map, embedded unexported struct, large array, and panicking chunk rule.
	type ptrSlice struct {
		N *[]int `json:"n" validate:"omitnil,dive,gt=0"`
	}
	if _, err := validate.Parse[ptrSlice](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros in pointer slice: %v, want malformed", err)
	}
	type hiddenEmbed struct {
		N []int `json:"n" validate:"dive,gt=0"`
	}
	type wrapsEmbed struct {
		hiddenEmbed
	}
	if _, err := validate.Parse[wrapsEmbed](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520,000 zeros in unexported embedded struct: %v, want malformed", err)
	}
	type bigArray struct {
		N [120_000]int `json:"n" validate:"dive,gt=0"`
	}
	zeros120k := `{"n":[` + strings.TrimSuffix(strings.Repeat("0,", 120_000), ",") + `]}`
	if _, err := validate.Parse[bigArray](v, []byte(zeros120k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("120,000 zeros in array: %v, want malformed", err)
	}
	var mapBad, mapGood strings.Builder
	mapBad.WriteString(`{"m":{`)
	mapGood.WriteString(`{"m":{`)
	for i := range 120_000 {
		if i > 0 {
			mapBad.WriteByte(',')
			mapGood.WriteByte(',')
		}
		k := strconv.Itoa(i)
		mapBad.WriteString(`"` + k + `":0`)
		mapGood.WriteString(`"` + k + `":1`)
	}
	mapBad.WriteString(`}}`)
	mapGood.WriteString(`}}`)
	type largeMap struct {
		M map[string]int `json:"m" validate:"dive,gt=0"`
	}
	if gotGood, err := validate.Parse[largeMap](v, []byte(mapGood.String())); err != nil || len(gotGood.M) != 120_000 {
		t.Errorf("120,000 valid map entries: %d, %v", len(gotGood.M), err)
	}
	if _, err := validate.Parse[largeMap](v, []byte(mapBad.String())); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("120,000 invalid map entries: %v, want malformed", err)
	}
	type twoLarge struct {
		N []int          `json:"n" validate:"dive,gt=0"`
		M map[string]int `json:"m" validate:"dive,gt=0"`
	}
	if _, err := validate.Parse[map[string]twoLarge](v, []byte(`{"k":{"n":[`+strings.TrimSuffix(strings.Repeat("1,", 5_000), ",")+`],"m":`+strings.TrimPrefix(strings.TrimSuffix(mapBad.String(), `}`), `{"m":`)+`}}`)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("nested struct with two large fields: %v, want malformed", err)
	}
	vBoom := validator.New(validator.WithRequiredStructEnabled())
	if err := vBoom.RegisterValidation("boom", func(validator.FieldLevel) bool { panic("boom") }); err != nil {
		t.Fatal(err)
	}
	type boomSlice struct {
		N []int `json:"n" validate:"dive,boom"`
	}
	if _, err := validate.Parse[boomSlice](vBoom, []byte(zeros120k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("panicking rule on large slice: %v, want malformed", err)
	}

	// Round 3 Blocking 2: valid large documents must not be rejected as malformed.
	ones130k := "[" + strings.TrimSuffix(strings.Repeat("1,", 130_000), ",") + "]"
	type nestedMinNoInnerDive struct {
		G [][]int `json:"g" validate:"dive,min=2000"`
	}
	if gotG, err := validate.Parse[nestedMinNoInnerDive](v, []byte(`{"g":[`+ones130k+`,`+ones130k+`]}`)); err != nil || len(gotG.G) != 2 {
		t.Errorf("2x130k [][]int under dive,min=2000: %v", err)
	}
	type mapNestedMinDive struct {
		M map[string][]int `json:"m" validate:"dive,min=2000,dive,gte=0"`
	}
	if gotM, err := validate.Parse[mapNestedMinDive](v, []byte(`{"m":{"a":`+ones130k+`}}`)); err != nil || len(gotM.M["a"]) != 130_000 {
		t.Errorf("130k map[string][]int under dive,min=2000,dive,gte=0: %v", err)
	}
	type minDiveCrossField struct {
		Max int   `json:"max"`
		N   []int `json:"n" validate:"min=2000,dive,ltefield=Max"`
	}
	if gotCF, err := validate.Parse[minDiveCrossField](v, []byte(`{"max":10,"n":`+ones130k+`}`)); err != nil || len(gotCF.N) != 130_000 {
		t.Errorf("130k valid ints under min=2000,dive,ltefield=Max: %v", err)
	}
	type indexedRow struct {
		ID int `json:"id"`
	}
	type indexedSheet struct {
		Last int          `json:"last"`
		Rows []indexedRow `json:"rows" validate:"dive"`
	}
	vIndexed := validator.New(validator.WithRequiredStructEnabled())
	vIndexed.RegisterStructValidation(func(sl validator.StructLevel) {
		s, ok := reflect.TypeAssert[indexedSheet](sl.Current())
		if ok && s.Rows[s.Last].ID < 0 {
			sl.ReportError(s.Last, "last", "Last", "gte", "0")
		}
	}, indexedSheet{})
	rows120k := `{"last":119999,"rows":[` + strings.TrimSuffix(strings.Repeat(`{"id":1},`, 120_000), ",") + `]}`
	if gotIdx, err := validate.Parse[indexedSheet](vIndexed, []byte(rows120k)); err != nil || len(gotIdx.Rows) != 120_000 {
		t.Errorf("120k valid rows with root rule indexing Rows[last]: %v", err)
	}

	// Round 3 Item 4 edge cases: OR-branch length, eq length, multi-level unexported embed, unique+dive alias.
	type orLenDive struct {
		N []int `json:"n" validate:"len=0|min=2000,dive,gt=0"`
	}
	if _, err := validate.Parse[orLenDive](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520k zeros under len=0|min=2000,dive,gt=0: %v, want malformed", err)
	}
	if _, err := validate.Parse[EqualDive](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520k zeros under eq=520000,dive,gt=0: %v, want malformed", err)
	}
	type deepInner struct {
		N []int `json:"n" validate:"dive,gt=0"`
	}
	type deepMid struct {
		deepInner
	}
	type deepOuter struct {
		deepMid
	}
	if _, err := validate.Parse[deepOuter](v, []byte(zeros520k)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("520k zeros in 2-level unexported embed: %v, want malformed", err)
	}
	vCustom.RegisterAlias("min_uniq_pos", "min=2000,unique,dive,gt=0")
	type minUniqPos struct {
		N []int `json:"n" validate:"min_uniq_pos"`
	}
	var negSeq strings.Builder
	negSeq.WriteByte('[')
	for i := 1; i <= 120_000; i++ {
		if i > 1 {
			negSeq.WriteByte(',')
		}
		negSeq.WriteString(strconv.Itoa(-i))
	}
	negSeq.WriteByte(']')
	if _, err := validate.Parse[minUniqPos](vCustom, []byte(`{"n":`+negSeq.String()+`}`)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("120k distinct negative ints under min=2000,unique,dive,gt=0 alias: %v, want malformed", err)
	}

	// Round 3 Nit 2: 1,500 bad items beside a valid 200k list in a nested struct should return issues, not malformed.
	type mixedNested struct {
		Bad  []int `json:"bad"  validate:"dive,gt=0"`
		Good []int `json:"good" validate:"dive,gte=0"`
	}
	ones200k := "[" + strings.TrimSuffix(strings.Repeat("1,", 200_000), ",") + "]"
	zeros1500 := "[" + strings.TrimSuffix(strings.Repeat("0,", 1_500), ",") + "]"
	_, err = validate.Parse[map[string]mixedNested](v, []byte(`{"k":{"bad":`+zeros1500+`,"good":`+ones200k+`}}`))
	if err == nil || err.Error() == "validate: (body) malformed" {
		t.Errorf("1,500 bad items beside 200k valid items: got %v, want gt=0 issue (not malformed)", err)
	}

	// Round 3 Nit 3: many filled failing fields in structs are caught by Pass 1 -> Pass 2.
	filledBad := `{"a":-1,"b":-1,"c":-1,"d":-1,"e":-1,"f":-1,"g":-1,"h":-1,"i":-1,"j":-1}`
	filledBody := "[" + strings.TrimSuffix(strings.Repeat(filledBad+",", 14_000), ",") + "]"
	if _, err := validate.Parse[[]FilledBadRow](v, []byte(filledBody)); err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("14,000 rows x 10 failing filled fields: got %v, want malformed", err)
	}
}

// TestLooksOnce holds the memory limit to one look at each object, beside v's own: a look for each
// empty field made a type with 100 of them take 14 seconds for 1 MB.
func TestLooksOnce(t *testing.T) {
	t.Parallel()
	looks := 0
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterStructValidation(func(validator.StructLevel) { looks++ }, Paid{})
	rows := "[" + strings.TrimSuffix(strings.Repeat("{},", 20_000), ",") + "]"
	if got, err := validate.Parse[[]Paid](v, []byte(rows)); err != nil || len(got) != 20_000 {
		t.Errorf("20,000 empty objects: %d objects, %v", len(got), err)
	}
	if looks > 2*20_000 {
		t.Errorf("20,000 objects were looked at %d times", looks)
	}
}

// TestRuleOfTheWholeDocument lets a rule read the document from inside one row of it, which the look
// at a single row can't give it.
func TestRuleOfTheWholeDocument(t *testing.T) {
	t.Parallel()
	type row struct {
		A *string `json:"a,omitzero"`
		B *string `json:"b,omitzero"`
		C *string `json:"c,omitzero"`
	}
	type sheet struct {
		Kind string `json:"kind"`
		Rows []row  `json:"rows" validate:"dive"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, _ := reflect.TypeAssert[*sheet](sl.Top()); whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
	}, row{})
	rows := `{"kind":"a","rows":[` + strings.TrimSuffix(strings.Repeat("{},", 100_000), ",") + "]}"
	if got, err := validate.Parse[sheet](v, []byte(rows)); err != nil || len(got.Rows) != 100_000 {
		t.Errorf("100,000 rows: %d rows, %v", len(got.Rows), err)
	}
}

// TestManyBadItems refuses a list whose every item would fail a rule under a long name.
func TestManyBadItems(t *testing.T) {
	t.Parallel()
	type post struct {
		ModerationQueueEntryForReviewersOfTheCommunityTeamInEveryRegionAndLanguage struct {
			TagsThatTheAuthorOfThePostChose []string `json:"tags" validate:"dive,min=1"`
		} `json:"entry"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	_, err := validate.Parse[post](v, []byte(`{"entry":{"tags":[`+strings.TrimSuffix(strings.Repeat(`"",`, 340_000), ",")+`]}}`))
	if err == nil || err.Error() != "validate: (body) malformed" {
		t.Errorf("340,000 bad items: %v, want malformed", err)
	}
}
