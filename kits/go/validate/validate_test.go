package validate_test

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/iotest"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

type Meta struct {
	Source string `json:"source"`
}

type Address struct {
	City string `json:"city" validate:"min=1"`
	Zip  string `json:"zip,omitzero"`
}

type Line struct {
	SKU string `json:"sku" validate:"min=1"`
	Qty int    `json:"qty" validate:"gte=1"`
}

type Order struct {
	Meta

	ID     int64          `json:"id"     validate:"gt=0"`
	Email  string         `json:"email"  validate:"email"`
	Active bool           `json:"active"`
	Note   *string        `json:"note"`
	Tags   []string       `json:"tags"   validate:"max=3,dive,min=1"`
	Ship   Address        `json:"ship"`
	Lines  []Line         `json:"lines"  validate:"min=1,dive"`
	Labels map[string]int `json:"labels,omitzero"`
	At     time.Time      `json:"at"`
}

const valid = `{"source":"web","id":7,"email":"a@example.com","active":false,"note":null,` +
	`"tags":["x"],"ship":{"city":"Haifa"},"lines":[{"sku":"A1","qty":2}],"at":"2026-12-21T10:00:00Z"}`

// edit replaces old with new in the valid body, once.
func edit(t *testing.T, old, new string) string {
	t.Helper()
	if strings.Count(valid, old) != 1 {
		t.Fatalf("%q is not in the valid body exactly once", old)
	}

	return strings.Replace(valid, old, new, 1)
}

func TestParse(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	order, err := validate.Parse[Order](v, []byte(valid))
	if err != nil {
		t.Fatalf("valid body: %v", err)
	}
	if order.Source != "web" || order.ID != 7 || order.Lines[0].Qty != 2 || order.Note != nil {
		t.Fatalf("valid body decoded to %+v", order)
	}

	for _, tt := range []struct {
		name string
		body string
		want []validate.Issue
	}{
		{"missing bool", edit(t, `"active":false,`, ``), []validate.Issue{{Path: "/active", Code: "required"}}},
		{"null bool", edit(t, `"active":false`, `"active":null`), []validate.Issue{{Path: "/active", Code: "null"}}},
		{"missing pointer", edit(t, `"note":null,`, ``), nil},
		{"missing omitzero", edit(t, `"ship":{"city":"Haifa"}`, `"ship":{"city":"Haifa","zip":"1"}`), nil},
		{"missing embedded member", edit(t, `"source":"web",`, ``), []validate.Issue{{Path: "/source", Code: "required"}}},
		{"missing time", edit(t, `,"at":"2026-12-21T10:00:00Z"`, ``), []validate.Issue{{Path: "/at", Code: "required"}}},
		{"missing nested member hides its rule", edit(t, `{"city":"Haifa"}`, `{}`), []validate.Issue{{Path: "/ship/city", Code: "required"}}},
		{"null list item", edit(t, `[{"sku":"A1","qty":2}]`, `[null]`), []validate.Issue{{Path: "/lines/0", Code: "null"}}},
		{"null map value", edit(t, `"tags"`, `"labels":{"a":null,"b":null},"tags"`), []validate.Issue{{Path: "/labels", Code: "null"}}},
		{"wrong type in a map", edit(t, `"tags"`, `"labels":{"a":"x"},"tags"`), []validate.Issue{{Path: "/labels", Code: "invalid_type"}}},
		{"unknown key", edit(t, `"id":7`, `"id":7,"admin":true`), []validate.Issue{{Code: "unknown_key"}}},
		{"unknown nested key", edit(t, `"city":"Haifa"`, `"city":"Haifa","admin":true`), []validate.Issue{{Path: "/ship", Code: "unknown_key"}}},
		{"duplicate key", edit(t, `"id":7`, `"id":7,"id":8`), []validate.Issue{{Path: "/id", Code: "duplicate_key"}}},
		{"string for int", edit(t, `"id":7`, `"id":"7"`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"fraction for int", edit(t, `"id":7`, `"id":7.5`), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"trailing data", valid + `{}`, []validate.Issue{{Code: "malformed"}}},
		{"rule on a list item", edit(t, `"qty":2`, `"qty":0`), []validate.Issue{{Path: "/lines/0/qty", Code: "gte", Param: "1"}}},
		{"rule on a dive", edit(t, `["x"]`, `["x",""]`), []validate.Issue{{Path: "/tags/1", Code: "min", Param: "1"}}},
		{"two rules", edit(t, `"id":7,"email":"a@example.com"`, `"id":0,"email":"a"`), []validate.Issue{
			{Path: "/id", Code: "gt", Param: "0"}, {Path: "/email", Code: "email"},
		}},
		{"empty list", edit(t, `[{"sku":"A1","qty":2}]`, `[]`), []validate.Issue{{Path: "/lines", Code: "min", Param: "1"}}},
		{"null body", `null`, []validate.Issue{{Code: "null"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := validate.Parse[Order](v, []byte(tt.body))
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
				t.Errorf("a failed Parse returned %+v, want the zero value", got)
			}
		})
	}
}

// TestErrorsHoldNoInput plants a marker in every kind of bad input and checks
// that neither an Error nor its issues repeat it.
func TestErrorsHoldNoInput(t *testing.T) {
	t.Parallel()

	const marker = "S3CRET-7F2"
	v := validator.New(validator.WithRequiredStructEnabled())
	for _, body := range []string{
		edit(t, `"a@example.com"`, `"`+marker+`"`),
		edit(t, `"id":7`, `"id":"`+marker+`"`),
		edit(t, `"id":7`, `"id":7,"`+marker+`":1`),
		edit(t, `"id":7`, `"id":7,"x":"`+marker+`"`),
		edit(t, `"sku":"A1"`, `"sku":["`+marker+`"]`),
		edit(t, `"tags"`, `"labels":{"`+marker+`":null},"tags"`),
		edit(t, `"tags"`, `"labels":{"`+marker+`":"x"},"tags"`),
		`{"source":"` + marker,
		valid + `"` + marker + `"`,
	} {
		_, err := validate.Parse[Order](v, []byte(body))
		if err == nil {
			t.Fatalf("%s: no error", body)
		}
		out, _ := json.Marshal(err)
		if strings.Contains(err.Error(), marker) || strings.Contains(string(out), marker) {
			t.Errorf("%s: the error repeats the input: %v", body, err)
		}
	}
}

func TestDecode(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	for _, tt := range []struct {
		name        string
		contentType string
		body        string
		status      int
		code        string
	}{
		{"valid", "application/json; charset=utf-8", valid, http.StatusOK, ""},
		{"form post", "text/plain", valid, http.StatusUnsupportedMediaType, "unsupported_media_type"},
		{"no content type", "", valid, http.StatusUnsupportedMediaType, "unsupported_media_type"},
		{"too large", "application/json", `{"note":"` + strings.Repeat("x", validate.MaxBody) + `"}`, http.StatusRequestEntityTooLarge, "too_large"},
		{"bad body", "application/json", `{`, http.StatusBadRequest, "malformed"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			r := httptest.NewRequest(http.MethodPost, "/orders", strings.NewReader(tt.body))
			if tt.contentType != "" {
				r.Header.Set("Content-Type", tt.contentType)
			}
			w := httptest.NewRecorder()
			_, err := validate.Decode[Order](v, w, r)
			if tt.status == http.StatusOK {
				if err != nil {
					t.Fatalf("got %v, want no error", err)
				}

				return
			}
			validate.WriteError(w, err)
			if w.Code != tt.status || w.Header().Get("Content-Type") != "application/problem+json" {
				t.Fatalf("status %d %q, want %d application/problem+json", w.Code, w.Header().Get("Content-Type"), tt.status)
			}
			var problem struct {
				Status int              `json:"status"`
				Issues []validate.Issue `json:"issues"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &problem); err != nil {
				t.Fatal(err)
			}
			if problem.Status != tt.status || len(problem.Issues) != 1 || problem.Issues[0].Code != tt.code {
				t.Errorf("problem = %+v, want status %d code %s", problem, tt.status, tt.code)
			}
		})
	}
}

func TestDecodeUnreadable(t *testing.T) {
	t.Parallel()

	r := httptest.NewRequest(http.MethodPost, "/orders", iotest.ErrReader(errors.New("the client hung up")))
	r.Header.Set("Content-Type", "application/json")
	_, err := validate.Decode[Order](validator.New(validator.WithRequiredStructEnabled()), httptest.NewRecorder(), r)
	if err == nil || err.Error() != "validate: (body) unreadable" {
		t.Errorf("got %v, want (body) unreadable", err)
	}
}

// TestWriteErrorHidesOthers checks that an error from elsewhere, or one that JSON
// can't hold, answers with a bare 500.
func TestWriteErrorHidesOthers(t *testing.T) {
	t.Parallel()

	for _, err := range []error{
		errors.New("pq: password authentication failed"),
		&validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Path: "\xff", Code: "null"}}},
	} {
		w := httptest.NewRecorder()
		validate.WriteError(w, err)
		if w.Code != http.StatusInternalServerError || w.Body.String() != "Internal Server Error\n" {
			t.Errorf("%v: got %d %q, want a bare 500", err, w.Code, w.Body)
		}
	}
}

// TestIssuesAreCapped sends thousands of bad elements: the answer stops at
// MaxIssues, so the work stays linear in the body.
func TestIssuesAreCapped(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	for _, item := range []string{`{}`, `{"sku":"","qty":0}`} {
		body := edit(t, `[{"sku":"A1","qty":2}]`, "["+strings.Repeat(item+",", 5000)+item+"]")
		_, err := validate.Parse[Order](v, []byte(body))
		e, ok := errors.AsType[*validate.Error](err)
		if !ok {
			t.Fatalf("%s: got %v, want an *Error", item, err)
		}
		if len(e.Issues) != validate.MaxIssues {
			t.Errorf("%s: got %d issues, want %d", item, len(e.Issues), validate.MaxIssues)
		}
	}
}

// TestMapIssuesInOneOrder parses one body with two bad map entries many
// times: validator walks a map in random order, and the answer must not.
func TestMapIssuesInOneOrder(t *testing.T) {
	t.Parallel()

	type Doc struct {
		ByKey map[string]Line `json:"by_key" validate:"dive"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	want := []validate.Issue{{Path: "/by_key", Code: "min", Param: "1"}, {Path: "/by_key", Code: "gte", Param: "1"}}
	for _, body := range []string{
		`{"by_key":{"a":{"sku":"","qty":1},"b":{"sku":"x","qty":0}}}`,
		`{"by_key":{"":{"sku":"","qty":8},"7":{"sku":"","qty":0}}}`, // the empty key is a key too
	} {
		for range 100 {
			_, err := validate.Parse[Doc](v, []byte(body))
			if e, ok := errors.AsType[*validate.Error](err); !ok || !slices.Equal(e.Issues, want) {
				t.Fatalf("%s: got %v, want %v", body, err, want)
			}
		}
	}
}

type WithExtra struct {
	Name  string         `json:"name"`
	Extra map[string]any `json:",embed"`
}

type WithRaw struct {
	Name string         `json:"name"`
	Rest jsontext.Value `json:",embed"`
}

type Outer struct {
	ID int `json:"id"`
	WithExtra
}

type FoldExtra struct {
	Admin bool           `json:"admin,case:ignore"`
	Extra map[string]any `json:",embed"`
}

// Twins and Shadow hold a field encoding/json/v2 drops: two of one name at
// one depth, or a deeper one a shallower field hides. Their members go to
// the fallback. go vet reports twins only when both tags name them.
type Twins struct {
	Name string `json:"name"`
	RoleA
	RoleB
	Extra map[string]any `json:",embed"`
}

type RoleA struct {
	Role string `json:",omitzero"`
}

type RoleB struct {
	Role string `json:",omitzero"`
}

type Shadow struct {
	Role string `json:"role,omitzero"`
	Deep
	Rest jsontext.Value `json:",embed"`
}

type Deep struct {
	Role string `json:"role,case:ignore,omitzero"`
}

// TwinsRequired, ShadowOptional and TaggedWins hold required fields
// encoding/json/v2 never fills: same-depth twins it drops, a deeper field a
// shallower one hides, and an untagged field a tagged one of the same name
// and depth hides. They must not be required.
type TwinsRequired struct {
	Name string `json:"name"`
	ReqA
	ReqB
}

type ReqA struct {
	Role string
}

type ReqB struct {
	Role string
}

type ShadowOptional struct {
	Role string `json:"Role,omitzero"`
	ReqA
}

type TaggedWins struct {
	OptTagged
	ReqA
}

type OptTagged struct {
	Role string `json:"Role,omitzero"`
}

// FoldShadow's userName folds like user_name, but encoding/json/v2 gives a
// key to the field it names exactly before it folds.
type FoldShadow struct {
	A string `json:"userName,case:ignore"`
	B string `json:"user_name"`
}

// HiddenBase embeds a pointer to an unexported struct: encoding/json/v2
// cannot allocate it, so its fields can never be set.
type HiddenBase struct {
	*base
	Name string `json:"name"`
}

type base struct {
	ID string
}

// NamedHidden names an unexported embedded struct, which makes it a member.
type NamedHidden struct {
	meta `json:"meta"`
	Name string `json:"name"`
}

type meta struct {
	Source string `json:"source"`
}

type PointerExtra struct {
	Name  string          `json:"name"`
	Extra *map[string]any `json:",embed"`
}

type Wrap struct {
	In WithExtra `json:"in"`
}

// Loop and Back embed each other through pointers. encoding/json/v2 walks
// into each struct once.
type Loop struct {
	*Back
	Name string `json:"name"`
}

type Back struct {
	*Loop
	Note string `json:"note,omitzero"`
}

type Flags struct {
	Admin bool `json:"admin,case:ignore"`
}

type Big struct {
	N jsontext.Value `json:"n"`
}

// Hides has fields that are no members: one that its tag leaves out, and an unexported one.
type Hides struct {
	Name   string `json:"name"`
	Secret string `json:"-"`
	seen   bool   //nolint:unused // encoding/json/v2 must not see it.
}

// Itself decodes itself, so what is inside it is not for a path to name.
type Itself struct {
	N int `json:"n"`
}

func (i *Itself) UnmarshalJSONFrom(dec *jsontext.Decoder) error {
	type plain Itself

	return json.UnmarshalDecode(dec, (*plain)(i))
}

type HoldsItself struct {
	Own Itself `json:"own"`
}

type Rated struct {
	Stars int `json:"stars" validate:"lte=5"`
}

type Pointers struct {
	Rated
	Ship  *Rated   `json:"ship"`
	Items []*Rated `json:"items" validate:"dive"`
	More  *[]Rated `json:"more" validate:"omitnil,dive"`
}

// Grid is a list of lists under a name of its own.
type Grid [][]Line

// Nest, NestMap and NestPointer hold only themselves, so no rule waits at their end.
type Nest []Nest

type NestMap map[string]NestMap

type NestPointer []*NestPointer

// TestShapes covers targets beyond a plain struct: embedded fallbacks,
// lists and maps of structs, case-insensitive names and numbers too large
// for a float64.
func TestShapes(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	for _, tt := range []struct {
		name  string
		parse func([]byte) error
		body  string
		want  string
	}{
		{"map fallback", parse[WithExtra](v), `{"name":"a"}`, ""},
		{"map fallback missing", parse[WithExtra](v), `{}`, "/name required"},
		{"raw fallback", parse[WithRaw](v), `{"name":"a"}`, ""},
		{"map fallback unknown", parse[WithExtra](v), `{"name":"a","role":"root"}`, "(body) unknown_key"},
		{"raw fallback unknown", parse[WithRaw](v), `{"name":"a","role":"root"}`, "(body) unknown_key"},
		{"listed fallback unknown", parse[[]WithExtra](v), `[{"name":"a","role":"root"}]`, "/0 unknown_key"},
		{"embedded fallback", parse[Outer](v), `{"id":1,"name":"a"}`, ""},
		{"embedded fallback unknown", parse[Outer](v), `{"id":1,"name":"a","role":"root"}`, "(body) unknown_key"},
		{"folded fallback", parse[FoldExtra](v), `{"ADMIN":true}`, ""},
		{"twin fallback unknown", parse[Twins](v), `{"name":"a","Role":"root"}`, "(body) unknown_key"},
		{"shadow fallback unknown", parse[Shadow](v), `{"ROLE":"root"}`, "(body) unknown_key"},
		{"shadow fallback", parse[Shadow](v), `{"role":"a"}`, ""},
		{"twins dropped", parse[TwinsRequired](v), `{"name":"a"}`, ""},
		{"twins unknown", parse[TwinsRequired](v), `{"name":"a","Role":"x"}`, "(body) unknown_key"},
		{"shadowed not required", parse[ShadowOptional](v), `{}`, ""},
		{"shadow decoded", parse[ShadowOptional](v), `{"Role":"x"}`, ""},
		{"tagged wins", parse[TaggedWins](v), `{}`, ""},
		{"fold yields to exact", parse[FoldShadow](v), `{"user_name":"x"}`, "/userName required"},
		{"fold beside exact", parse[FoldShadow](v), `{"USERNAME":"x","user_name":"y"}`, ""},
		{"unexported pointer embed", parse[HiddenBase](v), `{"name":"a"}`, ""},
		{"unexported pointer embed set", parse[HiddenBase](v), `{"name":"a","ID":"x"}`, "/ID invalid_type"},
		{"named unexported embed", parse[NamedHidden](v), `{"name":"a","meta":{"source":"web"}}`, ""},
		{"named unexported embed missing", parse[NamedHidden](v), `{"name":"a"}`, "/meta required"},
		{"pointer fallback", parse[PointerExtra](v), `{"name":"a"}`, ""},
		{"pointer fallback unknown", parse[PointerExtra](v), `{"name":"a","role":"root"}`, "(body) unknown_key"},
		{"nested fallback unknown", parse[Wrap](v), `{"in":{"name":"a","role":"root"}}`, "/in unknown_key"},
		{"mapped fallback unknown", parse[map[string]WithExtra](v), `{"k":{"name":"a","role":"root"}}`, "(body) unknown_key"},
		{"embed loop", parse[Loop](v), `{"name":"a","note":"b"}`, ""},
		{"embed loop missing", parse[Loop](v), `{}`, "/name required"},
		{"embed loop unknown", parse[Loop](v), `{"name":"a","x":1}`, "(body) unknown_key"},
		{"null body pointer", parse[*Line](v), `null`, "(body) null"},
		{"null body interface", parse[any](v), `null`, "(body) null"},
		{"list", parse[[]Line](v), `[{"sku":"A","qty":1}]`, ""},
		{"list rules", parse[[]Line](v), `[{"sku":"","qty":0}]`, "/0/sku min=1; /0/qty gte=1"},
		{"list pointer", parse[*[]Line](v), `[{"sku":"A","qty":0}]`, "/0/qty gte=1"},
		{"array rules", parse[[1]Line](v), `[{"sku":"","qty":1}]`, "/0/sku min=1"},
		{"nested list rules", parse[[][]Line](v), `[[{"sku":"A","qty":1}],[{"sku":"A","qty":0}]]`, "/1/0/qty gte=1"},
		{"nested array rules", parse[[][2]Line](v), `[[{"sku":"","qty":0},{"sku":"A","qty":1}]]`, "/0/0/sku min=1; /0/0/qty gte=1"},
		{"nested map rules", parse[map[string][]Line](v), `{"k":[{"sku":"","qty":1}]}`, "(body) min=1"},
		{"map in a map rules", parse[map[string]map[string]Line](v), `{"k":{"j":{"sku":"","qty":1}}}`, "(body) min=1"},
		{"list of maps rules", parse[[]map[string]Line](v), `[{"k":{"sku":"","qty":1}}]`, "/0 min=1"},
		{"list of list pointers rules", parse[[]*[]Line](v), `[null,[{"sku":"A","qty":0}]]`, "/1/0/qty gte=1"},
		{"list of lists of pointers rules", parse[[][]*Line](v), `[[null,{"sku":"A","qty":0}]]`, "/0/1/qty gte=1"},
		{"three levels rules", parse[[][][]Line](v), `[[],[[],[{"sku":"A","qty":0}]]]`, "/1/1/0/qty gte=1"},
		{"named nested list rules", parse[Grid](v), `[[{"sku":"A","qty":0}]]`, "/0/0/qty gte=1"},
		{"list of any", parse[[]any](v), `[null,1,[2],{"a":[3]}]`, ""},
		{"lists of any", parse[[][]any](v), `[[null,1],[]]`, ""},
		{"list of bytes", parse[[][]byte](v), `["YQ=="]`, ""},
		{"list of raw values", parse[[]jsontext.Value](v), `[1,{"a":2}]`, ""},
		{"lists of numbers", parse[[][]int](v), `[[1],[]]`, ""},
		{"lists of times", parse[[][]time.Time](v), `[["2026-12-21T10:00:00Z"]]`, ""},
		{"list of itself", parse[Nest](v), `[[],[[]]]`, ""},
		{"map of itself", parse[NestMap](v), `{"a":{"b":{}}}`, ""},
		{"pointer list of itself", parse[NestPointer](v), `[null,[null]]`, ""},
		{"map rules", parse[map[string]Line](v), `{"k":{"sku":"","qty":1}}`, "(body) min=1"},
		{"case ignore missing", parse[Flags](v), `{}`, "/admin required"},
		{"case ignore other case", parse[Flags](v), `{"ADMIN":true}`, ""},
		{"case ignore folded", parse[Flags](v), `{"ad_min":true}`, ""},
		{"case ignore wrong type", parse[Flags](v), `{"ADMIN":"yes"}`, "/admin invalid_type"},
		{"left out", parse[Hides](v), `{"name":"a"}`, ""},
		{"left out set", parse[Hides](v), `{"name":"a","Secret":"x"}`, "(body) unknown_key"},
		{"unexported set", parse[Hides](v), `{"name":"a","seen":true}`, "(body) unknown_key"},
		{"decodes itself", parse[HoldsItself](v), `{"own":{"n":"x"}}`, "/own invalid_type"},
		{"keys for a list", parse[Order](v), `{"tags":{"S3CRET":1,"S3CRET":2}}`, "/tags invalid_type"},
		{
			"rules behind embeds and pointers", parse[Pointers](v), `{"stars":6,"ship":{"stars":7},"items":[{"stars":8}],"more":[{"stars":9}]}`,
			"/stars lte=5; /ship/stars lte=5; /items/0/stars lte=5; /more/0/stars lte=5",
		},
		{"big number", parse[Big](v), `{"n":1e400}`, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got := ""
			if err := tt.parse([]byte(tt.body)); err != nil {
				got = strings.TrimPrefix(err.Error(), "validate: ")
			}
			if got != tt.want {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
}

func parse[T any](v *validator.Validate) func([]byte) error {
	return func(data []byte) error {
		_, err := validate.Parse[T](v, data)

		return err
	}
}

func TestDecodeNilBody(t *testing.T) {
	t.Parallel()

	r, err := http.NewRequest(http.MethodPost, "/orders", nil)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Content-Type", "application/json")
	_, err = validate.Decode[Order](validator.New(validator.WithRequiredStructEnabled()), httptest.NewRecorder(), r)
	verr, ok := errors.AsType[*validate.Error](err)
	if !ok || verr.Status != http.StatusBadRequest || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
		t.Errorf("got %v, want 400 (body) malformed", err)
	}
}

func TestAnonymousStructAndDottedMapKeys(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())

	t.Run("anonymous top-level struct paths and dedup", func(t *testing.T) {
		t.Parallel()

		type anon = struct {
			ID   int    `json:"id"   validate:"gt=0"`
			Name string `json:"name" validate:"min=1"`
		}
		_, err := validate.Parse[anon](v, []byte(`{"id":0}`))
		verr, ok := errors.AsType[*validate.Error](err)
		want := []validate.Issue{
			{Path: "/name", Code: "required"},
			{Path: "/id", Code: "gt", Param: "0"},
		}
		if !ok || !slices.Equal(verr.Issues, want) {
			t.Errorf("got %v, want %+v", err, want)
		}
	})

	t.Run("dotted map key covered dedup", func(t *testing.T) {
		t.Parallel()

		type doc struct {
			ByKey map[string]Line `json:"by_key" validate:"dive"`
		}
		for _, body := range []string{
			`{"by_key":{"a.b":{"qty":1}}}`,
			`{"by_key":{"a[0]":{"qty":1}}}`,
			`{"by_key":{"a]b":{"qty":1}}}`,
		} {
			_, err := validate.Parse[doc](v, []byte(body))
			verr, ok := errors.AsType[*validate.Error](err)
			want := []validate.Issue{{Path: "/by_key", Code: "required"}}
			if !ok || !slices.Equal(verr.Issues, want) {
				t.Errorf("%s: got %v, want %+v", body, err, want)
			}
		}
	})
}

func TestIssueParamSafety(t *testing.T) {
	t.Parallel()

	type nested struct {
		MaxAllowed int    `json:"max_allowed"`
		Secret     string `json:"-"`
	}
	type row struct {
		Max int `json:"max"`
	}
	type doc struct {
		Meta

		Secret       string `json:"secret"        validate:"eq=super-secret-token"`
		Role         string `json:"role"          validate:"oneof=admin internal_ops"`
		Disallowed   string `json:"disallowed"    validate:"ne=root_bypass"`
		OrSecret     string `json:"or_secret"     validate:"eq=or-secret-a|eq=or-secret-b"`
		OrPipeSecret string `json:"or_pipe"       validate:"eq=aa0x7Cs3cret|eq=bb"`
		OrCommaPipe  string `json:"or_comma_pipe" validate:"required,eq=a0x2Cs3cret|eq=b0x7Cs3cret"`
		OrHidden     string `json:"or_hidden"`
		OrField      string `json:"or_field"      validate:"eqfield=PasswordHash|eq=override-secret"`
		AliasSecret  string `json:"alias_secret"  validate:"secret_token"`
		PasswordHash string `json:"password"`
		Confirm      string `json:"confirm"       validate:"eqfield=PasswordHash"`
		AliasConfirm string `json:"alias_confirm" validate:"pw_match"`
		Nested       nested `json:"nested"`
		Rows         []row  `json:"rows"`
		Count        int    `json:"count"         validate:"ltecsfield=Nested.MaxAllowed"`
		FieldNested  int    `json:"field_nested"  validate:"ltefield=Nested.MaxAllowed"`
		RowBound     int    `json:"row_bound"     validate:"ltecsfield=Rows[0].Max"`
		MatchEmbed   string `json:"match_embed"   validate:"eqcsfield=Meta.Source"`
		MatchNested  string `json:"match_nested"  validate:"eqcsfield=Nested.Secret"`
		Hidden       string `json:"-"`
		MatchHidden  string `json:"match_hidden"  validate:"eqfield=Hidden"`
		Name         string `json:"name"          validate:"min=3"`
	}
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterAlias("secret_token", "eq=aliased-secret")
	v.RegisterAlias("pw_match", "eqfield=PasswordHash")
	v.RegisterStructValidationMapRules(map[string]string{"OrHidden": "hexcolor|eq=c0x7Cs3cret|eq=bb"}, doc{})
	body := `{"source":"web","secret":"x","role":"guest","disallowed":"root_bypass",` +
		`"or_secret":"nope","or_pipe":"nope","or_comma_pipe":"nope","or_hidden":"nope","or_field":"nope","alias_secret":"y",` +
		`"password":"pw","confirm":"wrong","alias_confirm":"wrong","nested":{"max_allowed":5},` +
		`"rows":[{"max":4}],"count":9,"field_nested":9,"row_bound":9,"match_embed":"app",` +
		`"match_nested":"x","match_hidden":"x","name":"a"}`
	_, err := validate.Parse[doc](v, []byte(body))
	verr, ok := errors.AsType[*validate.Error](err)
	if !ok {
		t.Fatalf("got %v, want *validate.Error", err)
	}
	want := []validate.Issue{
		{Path: "/secret", Code: "eq"},
		{Path: "/role", Code: "oneof"},
		{Path: "/disallowed", Code: "ne"},
		{Path: "/or_secret", Code: "eq|eq"},
		{Path: "/or_pipe", Code: "eq|eq"},
		{Path: "/or_comma_pipe", Code: "eq|eq"},
		{Path: "/or_hidden", Code: "hexcolor|eq"}, // the rest of a rule that no tag shows can be its param
		{Path: "/or_field", Code: "eqfield|eq"},
		{Path: "/alias_secret", Code: "secret_token"},
		{Path: "/confirm", Code: "eqfield", Param: "password"},
		{Path: "/alias_confirm", Code: "pw_match", Param: "password"},
		{Path: "/count", Code: "ltecsfield", Param: "/nested/max_allowed"},
		{Path: "/field_nested", Code: "ltefield", Param: "/nested/max_allowed"},
		{Path: "/row_bound", Code: "ltecsfield", Param: "/rows/0/max"},
		{Path: "/match_embed", Code: "eqcsfield", Param: "/source"},
		{Path: "/match_nested", Code: "eqcsfield"},
		{Path: "/match_hidden", Code: "eqfield"},
		{Path: "/name", Code: "min", Param: "3"},
	}
	if !slices.Equal(verr.Issues, want) {
		t.Errorf("issues =\n  %+v\nwant:\n  %+v", verr.Issues, want)
	}
	for _, leak := range []string{
		"super-secret-token", "or-secret-a", "or-secret-b", "s3cret", "override-secret",
		"aliased-secret", "internal_ops", "root_bypass", "PasswordHash", "MaxAllowed", "Hidden", "Secret",
	} {
		if strings.Contains(verr.Error(), leak) {
			t.Errorf("error leaked %q: %v", leak, verr)
		}
	}
}
