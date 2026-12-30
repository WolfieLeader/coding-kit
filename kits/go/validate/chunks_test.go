package validate_test

import (
	"encoding/json/v2"
	"errors"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

type badItems struct {
	Items []int `json:"items" validate:"dive,gt=0"`
}

type countedItems struct {
	Count int   `json:"count"`
	Items []int `json:"items" validate:"counted,dive,gt=0"`
}

type totalItems struct {
	Total int   `json:"total"`
	Items []int `json:"items"`
}

type totalAlias struct {
	Total int   `json:"total"`
	Items []int `json:"items" validate:"any_item"`
}

type indexedNames struct {
	Last  int          `json:"last"`
	Names []int        `json:"names" validate:"dive,gte=0"`
	Rows  []badItems   `json:"rows"  validate:"dive"`
	Deep  [][]badItems `json:"deep"  validate:"dive,dive"`
}

type cappedItems struct {
	Max   int   `json:"max"`
	Items []int `json:"items" validate:"len=130000,dive,ltefield=Max"`
}

type nestedCaps struct {
	Max    int         `json:"max"`
	Parent cappedItems `json:"parent"`
	Top    topItems    `json:"top"`
}

type topItems struct {
	Items []int `json:"items" validate:"len=130000,dive,top_max"`
}

type InnerItems struct {
	Max   int   `json:"max"`
	Items []int `json:"items" validate:"dive,ltefield=Max"`
}

// comparer returns a validator with rules that need more of a document than one piece of it.
func comparer(t *testing.T) *validator.Validate {
	t.Helper()
	v := validator.New(validator.WithRequiredStructEnabled())
	if err := v.RegisterValidation("counted", func(fl validator.FieldLevel) bool {
		return int64(fl.Field().Len()) == fl.Parent().FieldByName("Count").Int()
	}); err != nil {
		t.Fatal(err)
	}
	if err := v.RegisterValidation("top_max", func(fl validator.FieldLevel) bool {
		whole, ok := reflect.TypeAssert[*nestedCaps](fl.Top())

		return !ok || fl.Field().Int() <= int64(whole.Max)
	}); err != nil {
		t.Fatal(err)
	}
	v.RegisterAlias("any_item", "dive,gte=0")
	v.RegisterAlias("bad_item", "dive,gt=0")
	v.RegisterAlias("long_bad", "len=430000,dive,gt=0")
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		switch all := sl.Current().Interface().(type) {
		case totalItems:
			if len(all.Items) != all.Total {
				sl.ReportError(all.Items, "items", "Items", "total", "")
			}
		case totalAlias:
			if len(all.Items) != all.Total {
				sl.ReportError(all.Items, "items", "Items", "total", "")
			}
		case indexedNames:
			if all.Names[all.Last] < 0 || all.Rows[len(all.Names)%2].Items == nil || all.Deep[1][0].Items == nil {
				sl.ReportError(all.Last, "last", "Last", "last", "")
			}
		}
	}, totalItems{}, totalAlias{}, indexedNames{})

	return v
}

// compare holds the memory limit to what validator writes about the whole document. It leaves out a
// band around the limit, since the size of a failure is an estimate.
func compare[T any](v *validator.Validate, doc string) func(t *testing.T) {
	return func(t *testing.T) {
		t.Parallel()
		var whole T
		if err := json.Unmarshal([]byte(doc), &whole); err != nil {
			t.Fatal(err)
		}
		check := func() error { return v.Struct(&whole) }
		if reflect.TypeFor[T]().Kind() != reflect.Struct {
			check = func() error { return v.Var(whole, "dive") }
		}
		size := 0
		if errs, ok := errors.AsType[validator.ValidationErrors](check()); ok {
			for _, one := range errs {
				size += 300 + 2*len(one.StructNamespace())
			}
		}
		_, err := validate.Parse[T](v, []byte(doc))
		refused := err != nil && err.Error() == "validate: (body) malformed"
		const limit = 32 << 20
		if refused && size < limit*3/4 || !refused && size > limit*5/4 {
			t.Errorf("validator writes %d MB, and malformed is %t", size>>20, refused)
		}
		if !refused && (err == nil) != (size == 0) {
			t.Errorf("validator writes %d bytes, and Parse returns %v", size, err)
		}
	}
}

func numberKeys(n int) string {
	var b strings.Builder
	for i := range n {
		b.WriteString(`,"` + strconv.Itoa(i) + `":0`)
	}

	return "{" + b.String()[1:] + "}"
}

// TestPieces has each document checked in pieces, where a rule on a parent, a sibling or the whole
// document could fail, pass or panic only because it sees a piece.
func TestPieces(t *testing.T) {
	t.Parallel()
	v := comparer(t)
	list := func(item string, n int) string {
		return "[" + strings.TrimSuffix(strings.Repeat(item+",", n), ",") + "]"
	}
	bad, good, few := list("0", 120_000), list("1", 120_000), list("0", 3)
	in := func(key, value string) string { return `{"` + key + `":` + value + `}` }
	badRow, goodRow := in("items", bad), in("items", good)

	type minGrid struct {
		G [][]int `json:"g" validate:"min=3,dive,dive,gt=0"`
	}
	type lenGrid struct {
		G [][][]int `json:"g" validate:"len=2,dive,len=2,dive,min=2000,dive,gt=0"`
	}
	type named struct {
		ID    int   `json:"id"`
		Items []int `json:"items" validate:"dive,gt=0"`
	}
	type pointers struct {
		G []*named `json:"g" validate:"min=2,unique=ID,dive,required"`
	}
	type arrays struct {
		G [2][]int    `json:"g" validate:"dive,dive,gt=0"`
		R [3]badItems `json:"r" validate:"dive"`
	}
	type maps struct {
		M map[string]map[string][]int `json:"m" validate:"min=2,dive,min=2,dive,dive,gt=0"`
	}
	type keys struct {
		M map[string][]int `json:"m" validate:"dive,keys,max=3,endkeys,min=2000,dive,gt=0"`
	}
	type counts struct {
		R []countedItems `json:"r" validate:"min=2,dive"`
	}
	type maxFirst struct {
		N []int `json:"n" validate:"max=1000,dive,gt=0"`
	}
	type noTag struct {
		G [][]int `json:"g"`
	}
	type aliases struct {
		G []int   `json:"g" validate:"long_bad"`
		H [][]int `json:"h" validate:"bad_item_rows"`
	}
	v.RegisterAlias("bad_item_rows", "min=2,dive,dive,gte=0")
	type deep struct {
		In struct {
			InnerItems
			More map[string]InnerItems `json:"more" validate:"dive"`
		} `json:"in"`
	}
	type anything struct {
		A any `json:"a" validate:"required"`
	}
	type bigArray struct {
		N [120_000]int `json:"n"`
	}
	type numbered struct {
		M map[int]int              `json:"m" validate:"dive,gt=0"`
		R map[string]*indexedNames `json:"r" validate:"dive"`
	}
	type optional struct {
		G *[]*[]int `json:"g" validate:"omitnil,min=2,dive,omitnil,dive,gt=0"`
	}

	indexed := func(row string) string {
		return `{"last":119999,"names":` + good + `,"rows":[` + goodRow + `,` + row + `],"deep":[[],[` + row + `]]}`
	}
	caps := func(top, parent string) string {
		return `{"max":` + top + `,"parent":{"max":` + parent + `,"items":` + list("1", 130_000) + `},"top":{"items":` + list("1", 130_000) + `}}`
	}
	inner := func(maximum string) string { return `{"max":` + maximum + `,"items":` + good + `}` }
	deepDoc := func(maximum string) string {
		return `{"in":` + strings.TrimSuffix(inner(maximum), "}") + `,"more":{"a":` + inner(maximum) + `}}}`
	}
	for name, check := range map[string]func(*testing.T){
		"bad under min":            compare[minGrid](v, in("g", "["+few+","+bad+","+few+"]")),
		"good under min":           compare[minGrid](v, in("g", "["+few+","+good+","+good+"]")),
		"too few for min":          compare[minGrid](v, in("g", "["+bad+","+bad+"]")),
		"bad three levels down":    compare[lenGrid](v, in("g", "[["+bad+","+good+"],["+good+",[]]]")),
		"good three levels down":   compare[lenGrid](v, in("g", "[["+good+","+good+"],["+good+","+good+"]]")),
		"bad behind pointers":      compare[pointers](v, in("g", `[{"id":1,"items":`+good+`},{"id":2,"items":`+bad+`}]`)),
		"good behind pointers":     compare[pointers](v, in("g", `[{"id":1,"items":`+good+`},{"id":2,"items":`+good+`}]`)),
		"bad in arrays":            compare[arrays](v, `{"g":[[],`+bad+`],"r":[`+goodRow+`,`+goodRow+`,`+goodRow+`]}`),
		"bad rows in an array":     compare[arrays](v, `{"g":[[],[]],"r":[`+goodRow+`,`+goodRow+`,`+badRow+`]}`),
		"good in arrays":           compare[arrays](v, `{"g":[[],`+good+`],"r":[`+goodRow+`,`+goodRow+`,`+goodRow+`]}`),
		"bad in maps of maps":      compare[maps](v, `{"m":{"a":{"x":`+bad+`,"y":[]},"b":{"x":[],"y":[]}}}`),
		"good in maps of maps":     compare[maps](v, `{"m":{"a":{"x":`+good+`,"y":`+few+`},"b":{"x":[],"y":[]}}}`),
		"bad under keys":           compare[keys](v, `{"m":{"a":`+bad+`}}`),
		"bad under a bad key":      compare[keys](v, `{"m":{"long":`+bad+`}}`),
		"good under keys":          compare[keys](v, `{"m":{"a":`+good+`,"b":`+good+`}}`),
		"bad under a sibling rule": compare[counts](v, `{"r":[{"count":120000,"items":`+bad+`},{"count":1,"items":[1]}]}`),
		"good under a sibling rule": compare[counts](v,
			`{"r":[{"count":120000,"items":`+good+`},{"count":120000,"items":`+good+`}]}`),
		"bad but too many":                             compare[maxFirst](v, in("n", bad)),
		"numbers with no rule":                         compare[noTag](v, in("g", "["+bad+","+bad+"]")),
		"array with no rule":                           compare[bigArray](v, in("n", bad)),
		"bad under a long alias":                       compare[aliases](v, `{"g":`+list("0", 430_000)+`,"h":[[],[]]}`),
		"good under an alias":                          compare[aliases](v, `{"g":[],"h":[`+good+`,`+good+`]}`),
		"good with a total":                            compare[totalItems](v, `{"total":120000,"items":`+good+`}`),
		"good with an alias's total":                   compare[totalAlias](v, `{"total":120000,"items":`+good+`}`),
		"good with an indexed rule":                    compare[indexedNames](v, indexed(goodRow)),
		"bad with an indexed rule":                     compare[indexedNames](v, indexed(badRow)),
		"good under a sibling's max":                   compare[cappedItems](v, `{"max":1,"items":`+list("1", 130_000)+`}`),
		"bad under a sibling's max":                    compare[cappedItems](v, `{"max":0,"items":`+list("1", 130_000)+`}`),
		"good under both maxes":                        compare[nestedCaps](v, caps("1", "1")),
		"bad under the parent's max":                   compare[nestedCaps](v, caps("1", "0")),
		"bad under the top's max":                      compare[nestedCaps](v, caps("0", "1")),
		"good in embedded structs":                     compare[deep](v, deepDoc("1")),
		"bad in embedded structs":                      compare[deep](v, deepDoc("0")),
		"numbers in an interface":                      compare[anything](v, in("a", "["+bad+"]")),
		"bad under number keys":                        compare[numbered](v, `{"m":`+numberKeys(120_000)+`,"r":{}}`),
		"good with an indexed rule in a map":           compare[numbered](v, `{"m":{},"r":{"a":`+indexed(goodRow)+`}}`),
		"good with an indexed rule in a list":          compare[[]indexedNames](v, "["+indexed(goodRow)+"]"),
		"bad with an indexed rule in a map of structs": compare[map[string]indexedNames](v, `{"a":`+indexed(badRow)+`}`),
		"bad behind list pointers":                     compare[optional](v, in("g", "[null,"+bad+"]")),
		"good behind list pointers":                    compare[optional](v, in("g", "[null,"+good+"]")),
	} {
		t.Run(name, check)
	}
}

// TestPiecesLeaveInput keeps the values that a rule sees apart from the pieces they are shown in.
func TestPiecesLeaveInput(t *testing.T) {
	t.Parallel()
	type group struct {
		Name  string `json:"name"`
		Items []int  `json:"items" validate:"dive,gte=0"`
	}
	type sheet struct {
		Groups []group `json:"groups" validate:"min=2,dive"`
	}
	items := "[" + strings.TrimSuffix(strings.Repeat("7,", 120_000), ",") + "]"
	doc := `{"groups":[{"name":"a","items":` + items + `},{"name":"b","items":` + items + `}]}`
	var want sheet
	if err := json.Unmarshal([]byte(doc), &want); err != nil {
		t.Fatal(err)
	}
	got, err := validate.Parse[sheet](validator.New(validator.WithRequiredStructEnabled()), []byte(doc))
	if err != nil || !slices.EqualFunc(got.Groups, want.Groups, func(a, b group) bool { return reflect.DeepEqual(a, b) }) {
		t.Errorf("Parse changed the document or refused it: %v", err)
	}
}
