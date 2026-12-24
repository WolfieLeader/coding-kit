// Package invisiblechar reports characters that render as nothing in Go source:
// zero-width spaces, fillers, invisible operators, tag characters and stacked
// variation selectors. In a string the program sees a byte a reviewer does not
// ("admin\u200b" is not "admin"); in a comment they can hide text.
//
// Other checks hold the rest: bidichk the bidirectional controls (U+202A-202E,
// U+2066-2069), asciicheck non-ASCII identifiers, and the Go scanner a byte
// order mark after the first byte. A zero-width joiner (emoji) and non-joiner
// (Persian, Hindi) are text, unless four stand in a row or one stands between
// two English letters, where it joins nothing. One variation selector after a
// character (an emoji's colour form) is text too. Write a needed invisible
// character as an escape such as \u200b.
package invisiblechar

import (
	"fmt"
	"go/ast"
	"regexp"
	"unicode"
	"unicode/utf8"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports invisible characters in Go source.
var Analyzer = &analysis.Analyzer{
	Name: "invisiblechar",
	Doc:  "report invisible characters in Go source (zero-width, fillers, tag characters, stacked variation selectors); write a needed one as an escape",
	Run:  run,
}

// names holds each single invisible character the analyzer reports.
var names = map[rune]string{
	0x00AD: "SOFT HYPHEN",
	0x034F: "COMBINING GRAPHEME JOINER",
	0x061C: "ARABIC LETTER MARK",
	0x115F: "HANGUL CHOSEONG FILLER",
	0x1160: "HANGUL JUNGSEONG FILLER",
	0x180E: "MONGOLIAN VOWEL SEPARATOR",
	0x200B: "ZERO WIDTH SPACE",
	0x200E: "LEFT-TO-RIGHT MARK",
	0x200F: "RIGHT-TO-LEFT MARK",
	0x2060: "WORD JOINER",
	0x2061: "FUNCTION APPLICATION",
	0x2062: "INVISIBLE TIMES",
	0x2063: "INVISIBLE SEPARATOR",
	0x2064: "INVISIBLE PLUS",
	0x3164: "HANGUL FILLER",
	0xFFA0: "HALFWIDTH HANGUL FILLER",
	0xFFF9: "INTERLINEAR ANNOTATION ANCHOR",
	0xFFFA: "INTERLINEAR ANNOTATION SEPARATOR",
	0xFFFB: "INTERLINEAR ANNOTATION TERMINATOR",
}

// ranges holds the ones that stand in a row. With names, the joiners and the
// variation selectors, they are Unicode's Default_Ignorable_Code_Point: what a
// program shows as nothing. Only the Mongolian variation selectors are left out,
// which Mongolian text needs.
var ranges = []struct {
	first, last rune
	name        string
}{
	{0x17B4, 0x17B5, "KHMER INHERENT VOWEL"},
	{0x2065, 0x2065, "UNASSIGNED"},
	{0x206A, 0x206F, "DEPRECATED FORMAT CHARACTER"},
	{0xFFF0, 0xFFF8, "UNASSIGNED"},
	{0x1BCA0, 0x1BCA3, "SHORTHAND FORMAT CHARACTER"},
	{0x1D173, 0x1D17A, "MUSICAL SYMBOL FORMAT CHARACTER"},
	{0xE0000, 0xE007F, "TAG CHARACTER"},
	{0xE0080, 0xE00FF, "UNASSIGNED"},
	{0xE01F0, 0xE0FFF, "UNASSIGNED"},
}

// regionFlag is the flag of England, Scotland or Wales: a black flag, gbeng,
// gbsct or gbwls in tag letters, and the tag that ends them.
var regionFlag = regexp.MustCompile(`^\x{1F3F4}\x{E0067}\x{E0062}` +
	`(?:\x{E0065}\x{E006E}\x{E0067}|\x{E0073}\x{E0063}\x{E0074}|\x{E0077}\x{E006C}\x{E0073})\x{E007F}`)

var joiners = regexp.MustCompile(`^[\x{200C}\x{200D}]+`)

// isWord says whether src holds an English letter, a digit or _ at offset.
func isWord(src []byte, offset int) bool {
	if offset < 0 || offset >= len(src) {
		return false
	}
	c := rune(src[offset])

	return c < utf8.RuneSelf && (c == '_' || unicode.IsLetter(c) || unicode.IsDigit(c))
}

// lineBreak says whether the zero-width space at src[offset:] stands between
// two letters of a script where it says where a line may break. Chinese and
// Japanese break between any two letters without it.
func lineBreak(src []byte, offset, size int) bool {
	before, _ := utf8.DecodeLastRune(src[:offset])
	after, _ := utf8.DecodeRune(src[offset+size:])
	scripts := []*unicode.RangeTable{unicode.Thai, unicode.Lao, unicode.Khmer, unicode.Myanmar}

	return unicode.In(before, scripts...) && unicode.In(after, scripts...)
}

func name(r rune) (string, bool) {
	for _, row := range ranges {
		if r >= row.first && r <= row.last {
			return row.name, true
		}
	}
	n, ok := names[r]

	return n, ok
}

func escape(r rune) string {
	if r > 0xFFFF {
		return fmt.Sprintf(`\U%08x`, r)
	}

	return fmt.Sprintf(`\u%04x`, r)
}

func isVariationSelector(r rune) bool {
	return (r >= 0xFE00 && r <= 0xFE0F) || (r >= 0xE0100 && r <= 0xE01EF)
}

func run(pass *analysis.Pass) (any, error) {
	for _, file := range pass.Files {
		if typeutil.IsGenerated(file) {
			continue
		}
		if err := check(pass, file); err != nil {
			return nil, err
		}
	}

	return nil, nil
}

func check(pass *analysis.Pass, file *ast.File) error {
	tf := pass.Fset.File(file.Pos())
	if tf == nil {
		return nil
	}
	src, err := pass.ReadFile(tf.Name())
	if err != nil {
		return fmt.Errorf("invisiblechar: %w", err)
	}

	stacked := 0
	for offset := 0; offset < len(src); {
		if src[offset] < utf8.RuneSelf {
			stacked = 0
			offset++

			continue
		}
		r, size := utf8.DecodeRune(src[offset:])
		switch {
		case r == 0x1F3F4 && regionFlag.Match(src[offset:]):
			stacked = 0
			size = len(regionFlag.Find(src[offset:]))
		case r == 0x200B && lineBreak(src, offset, size):
			stacked = 0
		case r == 0x200C || r == 0x200D:
			// Selectors with only joiners between them are stacked too.
			row := len(joiners.Find(src[offset:]))
			if row >= 4*size || (isWord(src, offset-1) && isWord(src, offset+row)) {
				pass.Reportf(tf.Pos(offset), "zero-width joiners that join nothing can hide data; delete them or write them as escapes")
			}
			size = row
		case isVariationSelector(r):
			stacked++
			if stacked == 2 {
				pass.Reportf(tf.Pos(offset), "stacked variation selectors hide data in text that looks like one character; delete them or write them as escapes")
			}
		default:
			stacked = 0
			if n, ok := name(r); ok {
				pass.Reportf(tf.Pos(offset), "invisible character U+%04X %s: delete it, or write it as the escape %s if it is meant", r, n, escape(r))
			}
		}
		offset += size
	}

	return nil
}
