package validate_test

import (
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Trio has three rules that an empty object fails.
type Trio struct {
	A *string `json:"a" validate:"required"`
	B *string `json:"b" validate:"required"`
	C *string `json:"c" validate:"required"`
}

// WideRow has five lists that each fit in one piece, and one that doesn't.
type WideRow struct {
	A    []Trio `json:"a"    validate:"dive"`
	B    []Trio `json:"b"    validate:"dive"`
	C    []Trio `json:"c"    validate:"dive"`
	D    []Trio `json:"d"    validate:"dive"`
	E    []Trio `json:"e"    validate:"dive"`
	Good []int  `json:"good"`
}

type PairRow struct {
	Bad  []int `json:"bad"  validate:"dive,gt=0"`
	Good []int `json:"good"`
}

// LastRow is a WideRow with a rule that reads the end of its longest list.
type LastRow WideRow

type LastSheet struct {
	Last int       `json:"last"`
	Rows []WideRow `json:"rows" validate:"dive"`
}

type PairOfLast struct {
	Rows []LastRow `json:"rows" validate:"min=2,dive"`
}

type SummedGroups struct {
	Total  int             `json:"total"`
	Groups []GroupOfSparse `json:"groups" validate:"summed,dive"`
}

type SummedGroupMap struct {
	Total  int                      `json:"total"`
	Groups map[string]GroupOfSparse `json:"groups" validate:"summed,dive"`
}

// SummedInside has the rule on a struct and not on a list.
type SummedInside struct {
	Total int           `json:"total"`
	In    GroupOfSparse `json:"in"    validate:"summed"`
}

type LongMap struct {
	Groups map[string]GroupOfSparse `json:"groups" validate:"min=16000,dive"`
}

type LongList struct {
	Groups []GroupOfSparse `json:"groups" validate:"min=20000,dive"`
}

type LongGrid struct {
	Grid [][]int `json:"grid" validate:"min=20000,dive,dive,gt=0"`
}

type LongishGrid struct {
	Grid [][]int `json:"grid" validate:"min=2000,dive,dive,gt=0"`
}

// Blank has no rules, and could still fail ten of them.
type Blank struct {
	A, B, C, D, E, F, G, H, I, J *string
}

// PairedRow has lists that are as long as one that is too large for a piece.
type PairedRow struct {
	A    []Trio  `json:"a"    validate:"eqfield=Good,dive"`
	B    []Trio  `json:"b"    validate:"eqfield=Good,dive"`
	C    []Trio  `json:"c"    validate:"eqfield=Good,dive"`
	D    []Trio  `json:"d"    validate:"eqfield=Good,dive"`
	E    []Trio  `json:"e"    validate:"eqfield=Good,dive"`
	Good []Blank `json:"good"`
}

type SummedPairedRows struct {
	Rows []PairedRow `json:"rows" validate:"never_short,dive"`
}

// KindSheet has rows whose rule reads the whole document, below a list that no piece satisfies.
type KindSheet struct {
	Kind   string      `json:"kind"`
	Groups []KindGroup `json:"groups" validate:"min=20000,dive"`
}

type KindGroup struct {
	Rows []KindRow `json:"rows" validate:"dive"`
}

type KindRow struct {
	A *string `json:"a,omitzero"`
}

// TopSummed has a rule on each inner list that adds up all of them.
type TopSummed struct {
	Total  int              `json:"total"`
	Groups []TopSummedGroup `json:"groups" validate:"dive"`
}

type TopSummedGroup struct {
	Items []Sparse `json:"items" validate:"top_summed,dive"`
}

type HiddenRules struct {
	Groups []HiddenGroup `json:"groups" validate:"min=20000,dive"`
}

// HiddenGroup gets its rules from RegisterStructValidationMapRules.
type HiddenGroup struct {
	Items []int `json:"items"`
}

// LastAlias has an alias that dives, beside a rule that reads the end of a list.
type LastAlias struct {
	Last  int   `json:"last"`
	Items []int `json:"items" validate:"some_positive"`
}

// HiddenLengths gets rules from RegisterStructValidationMapRules that want one exact length.
type HiddenLengths struct {
	Items []int    `json:"items"`
	Rows  []Sparse `json:"rows"`
	Grid  [][]int  `json:"grid"`
}

type embeddedRow struct {
	PairedRow
	Row WideRow `json:"row"`
}

// EmbeddedRow has all its fields in structs of its own.
type EmbeddedRow struct {
	embeddedRow
}

type EmbeddedRows struct {
	Rows []EmbeddedRow `json:"rows" validate:"never,dive"`
}

// The four Replaced types get min=2,dive from RegisterStructValidationMapRules, so validator never
// reads their tags.
type ReplacedMax struct {
	Groups []GroupOfSparse `json:"groups" validate:"max=1,dive"`
}

type ReplacedMapMax struct {
	Groups map[string]GroupOfSparse `json:"groups" validate:"max=1,dive"`
}

type ReplacedMin struct {
	Groups []GroupOfSparse `json:"groups" validate:"min=30000,dive"`
}

type ReplacedBoth struct {
	Groups []GroupOfSparse `json:"groups" validate:"max=1,min=2,dive"`
}

// TwoTags has rules for another validator, under a tag of its own.
type TwoTags struct {
	Groups []GroupOfSparse `binding:"max=1,dive" json:"groups" validate:"min=2,dive"`
}

// NoisySheet has a rule that writes a failure for each of its marks, in every piece it's shown in.
type NoisySheet struct {
	Marks []int `json:"marks"`
	Rows  []int `json:"rows"  validate:"dive,gte=0"`
}

type Batch struct {
	Total int   `json:"total"`
	Items []int `json:"items"`
}

// pieceRules returns a validator with rules that no piece of a document can satisfy.
func pieceRules(t *testing.T) *validator.Validate {
	t.Helper()
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterStructValidation(func(sl validator.StructLevel) {
		switch all := sl.Current().Interface().(type) {
		case LastRow:
			if all.Good[6_999] < 0 {
				sl.ReportError(all.Good, "good", "Good", "last", "")
			}
		case LastSheet:
			if all.Rows[all.Last].Good == nil {
				sl.ReportError(all.Last, "last", "Last", "last", "")
			}
		case NoisySheet:
			for i := range all.Marks {
				name := "Marks[" + strconv.Itoa(i) + "]"
				sl.ReportError(i, name, name, "mark", "")
			}
		case LastAlias:
			if all.Items[all.Last] < 0 {
				sl.ReportError(all.Last, "last", "Last", "last", "")
			}
		case KindRow:
			if whole, ok := reflect.TypeAssert[*KindSheet](sl.Top()); ok && whole.Kind == "" {
				sl.ReportError(whole.Kind, "kind", "Kind", "required", "")
			}
		case Batch:
			if len(all.Items) != all.Total {
				sl.ReportError(all.Items, "items", "Items", "total", "")
			}
		}
	}, LastRow{}, LastSheet{}, LastAlias{}, NoisySheet{}, KindRow{}, Batch{})
	v.RegisterAlias("some_positive", "min=10,dive,gt=0")
	v.RegisterStructValidationMapRules(map[string]string{"Items": "dive,gt=0"}, HiddenGroup{})
	v.RegisterStructValidationMapRules(map[string]string{
		"Items": "len=0|len=380000,dive,gt=0", "Rows": "len=0|len=340000,dive", "Grid": "len=0|len=200,dive,dive,gt=0",
	}, HiddenLengths{})
	v.RegisterStructValidationMapRules(map[string]string{"Groups": "min=2,dive"}, ReplacedMax{}, ReplacedMapMax{}, ReplacedMin{}, ReplacedBoth{})
	// It passes only what a piece never is.
	if err := v.RegisterValidation("never", func(fl validator.FieldLevel) bool { return fl.Field().Len() == 16 }); err != nil {
		t.Fatal(err)
	}
	if err := v.RegisterValidation("summed", func(fl validator.FieldLevel) bool {
		sum, field := 0, fl.Field()
		switch field.Kind() {
		case reflect.Struct:
			sum = field.FieldByName("Items").Len()
		case reflect.Map:
			for iter := field.MapRange(); iter.Next(); {
				sum += iter.Value().FieldByName("Items").Len()
			}
		default:
			for i := range field.Len() {
				sum += field.Index(i).FieldByName("Items").Len()
			}
		}

		return int64(sum) == fl.Parent().FieldByName("Total").Int()
	}); err != nil {
		t.Fatal(err)
	}
	if err := v.RegisterValidation("never_short", func(fl validator.FieldLevel) bool {
		for i := range fl.Field().Len() {
			if fl.Field().Index(i).FieldByName("Good").Len() < 300 {
				return false
			}
		}

		return fl.Field().Len() > 1
	}); err != nil {
		t.Fatal(err)
	}
	if err := v.RegisterValidation("top_summed", func(fl validator.FieldLevel) bool {
		whole, ok := reflect.TypeAssert[*TopSummed](fl.Top())
		if !ok {
			return false
		}
		sum := 0
		for _, group := range whole.Groups {
			sum += len(group.Items)
		}

		return sum == whole.Total
	}); err != nil {
		t.Fatal(err)
	}

	return v
}

func listOf(item string, n int) string {
	return "[" + strings.TrimSuffix(strings.Repeat(item+",", n), ",") + "]"
}

// mapOf has the items under the keys 0, 1, 2 and so on.
func mapOf(items ...string) string {
	var b strings.Builder
	for i, item := range items {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(`"` + strconv.Itoa(i) + `":` + item)
	}

	return "{" + b.String() + "}"
}

func parses[T any](v *validator.Validate) func(string) error {
	return func(doc string) error {
		_, err := validate.Parse[T](v, []byte(doc))

		return err
	}
}

// TestMemoryInPieces holds bodies to their memory where the failures only add up over fields that
// each fit in a piece, or below a rule that no piece satisfies. It runs alone, as TestMemory does.
func TestMemoryInPieces(t *testing.T) {
	v := pieceRules(t)
	bad := listOf("{}", 1_500)
	wide := `{"a":` + bad + `,"b":` + bad + `,"c":` + bad + `,"d":` + bad + `,"e":` + bad + `,"good":` + listOf("1", 7_000) + `}`
	pair := `{"bad":` + listOf("0", 6_200) + `,"good":` + listOf("1", 3_200) + `}`
	paired := `{"a":` + bad + `,"b":` + bad + `,"c":` + bad + `,"d":` + bad + `,"e":` + bad + `,"good":` + bad + `}`
	group, empty := `{"items":`+listOf("{}", 170_000)+`}`, `{"items":[]}`
	zeros := listOf("0", 440_000)
	long := make([]string, 16_000)
	for i := range long {
		long[i] = empty
	}
	long[7] = `{"items":` + listOf("{}", 220_000) + `}`

	inside := strings.TrimSuffix(paired, "}") + `,"row":` + wide + `}`
	for _, tt := range []struct {
		name  string
		parse func(string) error
		doc   string
	}{
		{"wide rows of a list", parses[[]WideRow](v), listOf(wide, 28)},
		{"wide rows of a map", parses[map[string]WideRow](v), mapOf(strings.Split(strings.Repeat(wide+"\n", 27)+wide, "\n")...)},
		{"rows with a bad and a good list", parses[[]PairRow](v), listOf(pair, 55)},
		{"wide rows below a rule that reads the last one", parses[LastSheet](v), `{"last":27,"rows":` + listOf(wide, 28) + `}`},
		{"min=2 of rows whose rule reads their last item", parses[PairOfLast](v), `{"rows":` + listOf(wide, 28) + `}`},
		{"an array of rows whose rule reads their last item", parses[[28]LastRow](v), listOf(wide, 28)},
		{"a list whose rule adds up its groups", parses[SummedGroups](v), `{"total":340000,"groups":` + listOf(group, 2) + `}`},
		{"a map whose rule adds up its groups", parses[SummedGroupMap](v), `{"total":340000,"groups":` + mapOf(group, group) + `}`},
		{"a struct whose rule counts its items", parses[SummedInside](v), `{"total":340000,"in":{"items":` + listOf("{}", 340_000) + `}}`},
		{"min=16000 on a map", parses[LongMap](v), `{"groups":` + mapOf(long...) + `}`},
		{"min=20000 on a list", parses[LongList](v), `{"groups":[` + group + "," + strings.TrimPrefix(listOf(empty, 20_000), "[") + `}`},
		{"min=20000 on a list of bad lists", parses[LongGrid](v), `{"grid":[` + zeros + "," + strings.TrimPrefix(listOf("[0]", 20_000), "[") + `}`},
		{"min=20000 on a list with many bad lists", parses[LongGrid](v), `{"grid":[` + strings.Repeat(listOf("0", 8_000)+",", 50) + strings.TrimPrefix(listOf("[]", 20_000), "[") + `}`},
		{"min=2000 on a list with many bad lists", parses[LongishGrid](v), `{"grid":[` + strings.Repeat(listOf("0", 8_000)+",", 50) + strings.TrimPrefix(listOf("[]", 2_000), "[") + `}`},
		{"lists of a list of one length", parses[[]PairedRow](v), listOf(paired, 36)},
		{"lists of an array of one length", parses[[36]PairedRow](v), listOf(paired, 36)},
		{"lists of one length, below a rule that reads it", parses[SummedPairedRows](v), `{"rows":` + listOf(paired, 36) + `}`},
		{"one list of one length", parses[[]PairedRow](v), `[{"a":` + listOf("{}", 170_000) + `,"b":[],"c":[],"d":[],"e":[],"good":` + listOf("{}", 170_000) + `}]`},
		{"rows whose rule reads the document, below min=20000", parses[KindSheet](v), `{"kind":"","groups":[{"rows":` + listOf("{}", 230_000) + "}," + strings.TrimPrefix(listOf(`{"rows":[]}`, 20_000), "[") + `}`},
		{"lists whose rule adds up all of them", parses[TopSummed](v), `{"total":340000,"groups":` + listOf(group, 2) + `}`},
		{"an alias beside a rule that reads the last item", parses[LastAlias](v), `{"last":379999,"items":` + listOf("0", 380_000) + `}`},
		{"rules that no tag has, below min=20000", parses[HiddenRules](v), `{"groups":[{"items":` + listOf("0", 380_000) + "}," + strings.TrimPrefix(listOf(empty, 20_000), "[") + `}`},
		{"numbers of one length that no tag has", parses[HiddenLengths](v), `{"items":` + listOf("0", 380_000) + `,"rows":[],"grid":[]}`},
		{"rows of one length that no tag has", parses[HiddenLengths](v), `{"items":[],"rows":` + listOf("{}", 340_000) + `,"grid":[]}`},
		{"lists of one length that no tag has", parses[HiddenLengths](v), `{"items":[],"rows":[],"grid":` + listOf(listOf("0", 2_400), 200) + `}`},
		{"rows with embedded structs, below a rule that no piece satisfies", parses[EmbeddedRows](v), `{"rows":` + listOf(inside, 16) + `}`},
		{"max=1 replaced by a map rule", parses[ReplacedMax](v), `{"groups":` + listOf(group, 2) + `}`},
		{"max=1 on a map replaced by a map rule", parses[ReplacedMapMax](v), `{"groups":` + mapOf(group, group) + `}`},
		{"min=30000 replaced by a map rule", parses[ReplacedMin](v), `{"groups":` + listOf(group, 2) + `}`},
		{"max=1 for another validator", parses[TwoTags](v), `{"groups":` + listOf(group, 2) + `}`},
		{"max=1 and min=2 replaced by a map rule", parses[ReplacedBoth](v), `{"groups":` + listOf(group, 2) + `}`},
		{"min=2000 on a list of bad lists", parses[LongishGrid](v), `{"grid":[` + zeros + "," + strings.TrimPrefix(listOf("[0,0,0,0,0,0,0,0,0,0]", 2_000), "[") + `}`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			used, err := allocated(tt.parse, tt.doc)
			t.Logf("%d KB in, %d MB allocated: %.80v", len(tt.doc)>>10, used, err)
			if err == nil || err.Error() != "validate: (body) malformed" || used > 200 {
				t.Errorf("%d KB of input allocated %d MB, and Parse returned %.80v, want malformed", len(tt.doc)>>10, used, err)
			}
		})
	}

	// validator writes at most 9 MB about each of these, so the list of issues comes back.
	ones := listOf("1", 400_000)
	for _, tt := range []struct {
		name  string
		parse func(string) error
		doc   string
	}{
		{"a rule that writes 30,000 failures", parses[NoisySheet](v), `{"marks":` + listOf("1", 30_000) + `,"rows":` + ones + `}`},
		{"small bad lists beside a long one, under min=20000", parses[LongGrid](v), `{"grid":[` + ones + "," + strings.Repeat("[0],", 10_000) + strings.TrimPrefix(listOf("[]", 10_000), "[") + `}`},
		{"small bad lists beside a long one, under min=2000", parses[LongishGrid](v), `{"grid":[` + ones + "," + strings.TrimPrefix(listOf("[0,0,0,0,0,0,0,0]", 2_000), "[") + `}`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			used, err := allocated(tt.parse, tt.doc)
			t.Logf("%d KB in, %d MB allocated: %.80v", len(tt.doc)>>10, used, err)
			if err == nil || err.Error() == "validate: (body) malformed" || used > 200 {
				t.Errorf("%d KB of input allocated %d MB, and Parse returned %.80v, want issues", len(tt.doc)>>10, used, err)
			}
		})
	}
}

func allocated(parse func(string) error, doc string) (megabytes uint64, err error) {
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	err = parse(doc)
	runtime.ReadMemStats(&after)

	return (after.TotalAlloc - before.TotalAlloc) >> 20, err
}

// TestValidInPieces accepts valid documents under the rules that TestMemoryInPieces has.
func TestValidInPieces(t *testing.T) {
	t.Parallel()
	v := pieceRules(t)
	full, trio := `{"a":"","b":"","c":"","d":"","e":""}`, `{"a":"","b":"","c":""}`
	good := listOf(trio, 350)
	wide := `{"a":` + good + `,"b":` + good + `,"c":` + good + `,"d":` + good + `,"e":` + good + `,"good":` + listOf("1", 7_000) + `}`
	good = listOf(trio, 700)
	paired := `{"a":` + good + `,"b":` + good + `,"c":` + good + `,"d":` + good + `,"e":` + good + `,"good":` + listOf("{}", 700) + `}`
	group, empty := `{"items":`+listOf(full, 12_000)+`}`, `{"items":[]}`
	long := make([]string, 16_000)
	for i := range long {
		long[i] = empty
	}
	long[7] = `{"items":` + listOf(full, 24_000) + `}`
	ones := listOf("1", 400_000)
	batch := func(n int) string { return `{"total":` + strconv.Itoa(n) + `,"items":` + listOf("1", n) + `}` }

	for name, tt := range map[string]struct {
		parse func(string) error
		doc   string
	}{
		"wide rows of a list":                                 {parses[[]WideRow](v), listOf(wide, 20)},
		"lists of a list of one length":                       {parses[[]PairedRow](v), listOf(paired, 10)},
		"lists of one length, below a rule that reads it":     {parses[SummedPairedRows](v), `{"rows":` + listOf(paired, 10) + `}`},
		"rows whose rule reads the document, below min=20000": {parses[KindSheet](v), `{"kind":"a","groups":[{"rows":` + listOf("{}", 230_000) + "}," + strings.TrimPrefix(listOf(`{"rows":[]}`, 20_000), "[") + `}`},
		"lists whose rule adds up all of them":                {parses[TopSummed](v), `{"total":24000,"groups":` + listOf(group, 2) + `}`},
		"an alias beside a rule that reads the last item":     {parses[LastAlias](v), `{"last":379999,"items":` + listOf("1", 380_000) + `}`},
		"rules that no tag has, below min=20000":              {parses[HiddenRules](v), `{"groups":[{"items":` + listOf("1", 380_000) + "}," + strings.TrimPrefix(listOf(empty, 20_000), "[") + `}`},
		"wide rows below a rule that reads the last one":      {parses[LastSheet](v), `{"last":19,"rows":` + listOf(wide, 20) + `}`},
		"min=2 of rows whose rule reads their last item":      {parses[PairOfLast](v), `{"rows":` + listOf(wide, 20) + `}`},
		"a list whose rule adds up its groups":                {parses[SummedGroups](v), `{"total":24000,"groups":` + listOf(group, 2) + `}`},
		"a map whose rule adds up its groups":                 {parses[SummedGroupMap](v), `{"total":24000,"groups":` + mapOf(group, group) + `}`},
		"a struct whose rule counts its items":                {parses[SummedInside](v), `{"total":24000,"in":{"items":` + listOf(full, 24_000) + `}}`},
		"min=16000 on a map":                                  {parses[LongMap](v), `{"groups":` + mapOf(long...) + `}`},
		"min=20000 on a list":                                 {parses[LongList](v), `{"groups":[` + group + "," + strings.TrimPrefix(listOf(empty, 20_000), "[") + `}`},
		"min=20000 on a list of lists":                        {parses[LongGrid](v), `{"grid":[` + ones + "," + strings.TrimPrefix(listOf("[1]", 20_000), "[") + `}`},
		"a list of batches whose rule counts 510,000 items":   {parses[[]Batch](v), "[" + batch(510_000) + "]"},
		"a map of batches whose rule counts 510,000 items":    {parses[map[string]Batch](v), mapOf(batch(510_000))},
		"a list of lists of batches":                          {parses[[][]Batch](v), "[[" + batch(1) + "],[" + batch(1) + "," + batch(500_000) + "]]"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			if err := tt.parse(tt.doc); err != nil {
				t.Errorf("%d KB: %.120v, want no error", len(tt.doc)>>10, err)
			}
		})
	}
}
