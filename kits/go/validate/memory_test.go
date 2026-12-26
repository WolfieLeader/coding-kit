package validate_test

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"reflect"
	"runtime"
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

// sheets returns a validator with the rules that read the Sheet.
func sheets() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		if whole, _ := reflect.TypeAssert[*Sheet](sl.Top()); whole.Kind == "" {
			sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
		}
	}, Row{})
	err := v.RegisterValidation("known", func(fl validator.FieldLevel) bool {
		whole, _ := reflect.TypeAssert[*Sheet](fl.Top())

		return whole.Kind != ""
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
	own := func(doc string) error { _, err := validate.Parse[Own](v, []byte(doc)); return err }
	inTOON := func(doc string) error {
		_, err := toon.Parse[map[string][]map[string]string](v, []byte(doc))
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
		{"JSON of objects whose field rule reads the whole document", sheet, `{"kind":"a","lines":` + list("{}", 200_000) + "}"},
		{"JSON of objects that hold an array", sheet, `{"kind":"a","boxes":` + list("{}", 80_000) + "}"},
		{"YAML aliases of one long string", inYAML, "a: &a " + strings.Repeat("A", 500_000) + "\nb: [" + strings.Repeat("*a,", 2_000) + "]\n"},
		{"YAML aliases and rule failures", inYAML, "named:\n  ? &a " + strings.Repeat("A", 800_000) + "\n  : tags: [" +
			strings.Repeat("*a, ", 8) + strings.Repeat(`"",`, 460) + "]\n"},
		{"TOON rows under one long key", inTOON, "rows[1000]{" + strings.Repeat("k", 200_000) + "}:" + strings.Repeat("\n  x", 1_000)},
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
