package validate_test

import (
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// validXML is the valid JSON body as XML.
const validXML = `<?xml version="1.0" encoding="UTF-8"?>
<!-- one order -->
<order source="web" xmlns="urn:example" xmlns:x="urn:x">
  <id>7</id>
  <email>a@example.com</email>
  <active>false</active>
  <tags>x</tags>
  <ship><city>Haifa</city></ship>
  <lines><sku>A1</sku><qty>2</qty></lines>
  <at>2026-12-21T10:00:00Z</at>
</order>
`

// editXML replaces old with new in the valid XML, once.
func editXML(t *testing.T, old, new string) string {
	t.Helper()
	if strings.Count(validXML, old) != 1 {
		t.Fatalf("%q is not in the valid XML exactly once", old)
	}

	return strings.Replace(validXML, old, new, 1)
}

func TestParseXML(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	want, err := validate.Parse[Order](v, []byte(valid))
	if err != nil {
		t.Fatalf("valid JSON: %v", err)
	}
	got, err := validate.ParseXML[Order](v, []byte(validXML))
	if err != nil {
		t.Fatalf("valid XML: %v", err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("valid XML decoded to %+v, want %+v as from JSON", got, want)
	}

	for _, tt := range []struct {
		name string
		body string
		want []validate.Issue
	}{
		{"white space around a number", editXML(t, `<id>7</id>`, `<id> 7 </id>`), nil},
		{"labels as a map", editXML(t, `<tags>`, `<labels><a>1</a><b>2</b></labels><tags>`), nil},
		{"missing bool", editXML(t, `<active>false</active>`, ``), []validate.Issue{{Path: "/active", Code: "required"}}},
		{"missing attribute", editXML(t, ` source="web"`, ``), []validate.Issue{{Path: "/source", Code: "required"}}},
		{"unknown element", editXML(t, `<id>7</id>`, `<id>7</id><admin>true</admin>`), []validate.Issue{{Code: "unknown_key"}}},
		{"unknown attribute", editXML(t, ` source="web"`, ` source="web" admin="true"`), []validate.Issue{{Code: "unknown_key"}}},
		{"unknown nested element", editXML(t, `<city>Haifa</city>`, `<city>Haifa</city><admin/>`), []validate.Issue{{Path: "/ship", Code: "unknown_key"}}},
		{"repeated element", editXML(t, `<id>7</id>`, `<id>7</id><id>8</id>`), []validate.Issue{{Path: "/id", Code: "duplicate_key"}}},
		{"attribute and element", editXML(t, ` source="web"`, ` source="web" id="7"`), []validate.Issue{{Path: "/id", Code: "duplicate_key"}}},
		{"attribute and element of a list", editXML(t, ` source="web"`, ` source="web" tags="y"`), []validate.Issue{{Path: "/tags", Code: "duplicate_key"}}},
		{"text beside children in a list", editXML(t, `<lines><sku>`, `<lines>A1<sku>`), []validate.Issue{{Path: "/lines/0", Code: "invalid_type"}}},
		{"element in a number", editXML(t, `<id>7</id>`, `<id><n>7</n></id>`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"text for int", editXML(t, `<id>7</id>`, `<id>seven</id>`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"fraction for int", editXML(t, `<id>7</id>`, `<id>7.5</id>`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"empty int", editXML(t, `<id>7</id>`, `<id/>`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"yes for bool", editXML(t, `<active>false</active>`, `<active>yes</active>`), []validate.Issue{{Path: "/active", Code: "invalid_type"}}},
		{"attribute on a number", editXML(t, `<id>7</id>`, `<id unit="n">7</id>`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"text for a struct", editXML(t, `<ship><city>Haifa</city></ship>`, `<ship>Haifa</ship>`), []validate.Issue{{Path: "/ship", Code: "invalid_type"}}},
		{"empty list", editXML(t, `<tags>x</tags>`, `<tags/>`), nil},
		{"unknown element with text beside children", editXML(t, `<id>7</id>`, `<id>7</id><secret a="1">t</secret>`), []validate.Issue{{Code: "unknown_key"}}},
		{"text beside children", editXML(t, `<ship><city>`, `<ship>Haifa<city>`), []validate.Issue{{Path: "/ship", Code: "invalid_type"}}},
		{"empty struct", editXML(t, `<ship><city>Haifa</city></ship>`, `<ship/>`), []validate.Issue{{Path: "/ship/city", Code: "required"}}},
		{"wrong type in a map", editXML(t, `<tags>`, `<labels><a>x</a></labels><tags>`), []validate.Issue{{Path: "/labels", Code: "invalid_type"}}},
		{"rule on a second list item", editXML(t, `</lines>`, `</lines><lines><sku>B2</sku><qty>0</qty></lines>`), []validate.Issue{{Path: "/lines/1/qty", Code: "gte", Param: "1"}}},
		{"rule on a dive", editXML(t, `<tags>x</tags>`, `<tags>x</tags><tags></tags>`), []validate.Issue{{Path: "/tags/1", Code: "min", Param: "1"}}},
		{"DOCTYPE", strings.Replace(validXML, "<order", `<!DOCTYPE order [<!ENTITY e "x">]><order`, 1), []validate.Issue{{Code: "malformed"}}},
		{"undefined entity", editXML(t, `a@example.com`, `&e;`), []validate.Issue{{Code: "malformed"}}},
		{"second root", validXML + `<order/>`, []validate.Issue{{Code: "malformed"}}},
		{"text after the root", validXML + `x`, []validate.Issue{{Code: "malformed"}}},
		{"unclosed", strings.TrimSuffix(validXML, "</order>\n"), []validate.Issue{{Code: "malformed"}}},
		{"empty", ``, []validate.Issue{{Code: "malformed"}}},
		{"nested past the limit", strings.Repeat(`<a>`, 20000) + strings.Repeat(`</a>`, 20000), []validate.Issue{{Code: "malformed"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := validate.ParseXML[Order](v, []byte(tt.body))
			if tt.want == nil {
				if err != nil {
					t.Fatalf("got %v, want no error", err)
				}

				return
			}
			verr, ok := errors.AsType[*validate.Error](err)
			if !ok {
				t.Fatalf("got %v, want a *validate.Error", err)
			}
			if !slices.Equal(verr.Issues, tt.want) {
				t.Errorf("issues = %+v, want %+v", verr.Issues, tt.want)
			}
			if got.ID != 0 || got.Source != "" {
				t.Errorf("a failed ParseXML returned %+v, want the zero value", got)
			}
		})
	}
}

func TestParseXMLShapes(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())

	lines, err := validate.ParseXML[[]Line](v, []byte(`<lines><line><sku>A1</sku><qty>1</qty></line><item><sku>B2</sku><qty>0</qty></item></lines>`))
	if verr, ok := errors.AsType[*validate.Error](err); !ok || !slices.Equal(verr.Issues, []validate.Issue{{Path: "/1/qty", Code: "gte", Param: "1"}}) {
		t.Errorf("a list T: got %v, %v; want /1/qty gte", lines, err)
	}

	type Grid struct {
		Rows [][]int `json:"rows"`
	}
	grid, err := validate.ParseXML[Grid](v, []byte(`<grid><rows><c>1</c><c>2</c></rows><rows/></grid>`))
	if err != nil || !reflect.DeepEqual(grid.Rows, [][]int{{1, 2}, {}}) {
		t.Errorf("a list of lists: got %v, %v", grid.Rows, err)
	}

	type Folded struct {
		Tags []string `json:"tags,case:ignore"`
		Size int      `json:"size,case:ignore"`
	}
	folded, err := validate.ParseXML[Folded](v, []byte(`<f><Tags>a</Tags><Tags>b</Tags><SIZE>3</SIZE></f>`))
	if err != nil || !slices.Equal(folded.Tags, []string{"a", "b"}) || folded.Size != 3 {
		t.Errorf("case:ignore members: got %+v, %v", folded, err)
	}

	type Free struct {
		Meta any    `json:"meta"`
		Blob []byte `json:"blob"`
	}
	free, err := validate.ParseXML[Free](v, []byte(`<f><meta k="v"><n>1</n></meta><blob>aGk=</blob></f>`))
	if err != nil || !reflect.DeepEqual(free.Meta, map[string]any{"k": "v", "n": "1"}) || string(free.Blob) != "hi" {
		t.Errorf("an interface and a byte slice: got %+v, %v", free, err)
	}
	_, err = validate.ParseXML[Free](v, []byte(`<f><meta><n a="1">t</n></meta><blob>aGk=</blob></f>`))
	if verr, ok := errors.AsType[*validate.Error](err); !ok || !slices.Equal(verr.Issues, []validate.Issue{{Path: "/meta", Code: "invalid_type"}}) {
		t.Errorf("text beside an attribute inside an interface: got %v, want /meta invalid_type", err)
	}

	type WhitespaceTags struct {
		Tags []string `json:"tags" validate:"dive,min=2"`
	}
	_, err = validate.ParseXML[WhitespaceTags](v, []byte(`<doc><tags> </tags></doc>`))
	if verr, ok := errors.AsType[*validate.Error](err); !ok || !slices.Equal(verr.Issues, []validate.Issue{{Path: "/tags/0", Code: "min", Param: "2"}}) {
		t.Errorf("whitespace-only list item: got %v, want /tags/0 min=2", err)
	}
	gotEmpty, err := validate.ParseXML[WhitespaceTags](v, []byte(`<doc><tags></tags></doc>`))
	if err != nil || len(gotEmpty.Tags) != 0 {
		t.Errorf("truly empty list item: got %+v, %v; want empty slice", gotEmpty, err)
	}

	type PrettyEmpty struct {
		Nums  []int   `json:"i"`
		Lines []Line  `json:"l"`
		Grid  [][]int `json:"r"`
		Notes []int   `json:"c"`
	}
	prettyDoc := "<doc><i>\n  </i><l>\n  </l><r>\n  </r><c> <!-- none --> </c></doc>"
	gotPretty, err := validate.ParseXML[PrettyEmpty](v, []byte(prettyDoc))
	if err != nil || len(gotPretty.Nums) != 0 || len(gotPretty.Lines) != 0 || len(gotPretty.Grid) != 0 || len(gotPretty.Notes) != 0 {
		t.Errorf("pretty-printed empty non-string lists: got %+v, %v; want all empty slices", gotPretty, err)
	}

	type Stringified struct {
		ID    int64   `json:"id,string" validate:"gt=0"`
		Price float64 `json:"price,string"`
		Opt   *int    `json:"opt,string"`
	}
	gotStr, err := validate.ParseXML[Stringified](v, []byte(`<doc id="42"><price>3.5</price><opt> 7 </opt></doc>`))
	if err != nil || gotStr.ID != 42 || gotStr.Price != 3.5 || gotStr.Opt == nil || *gotStr.Opt != 7 {
		t.Errorf("json ,string fields: got %+v, %v; want ID=42 Price=3.5 Opt=7", gotStr, err)
	}
	_, err = validate.ParseXML[Stringified](v, []byte(`<doc><id>seven</id><price>3.5</price></doc>`))
	if verr, ok := errors.AsType[*validate.Error](err); !ok || !slices.Equal(verr.Issues, []validate.Issue{{Path: "/id", Code: "invalid_type"}}) {
		t.Errorf("json ,string bad int: got %v, want /id invalid_type", err)
	}
}
