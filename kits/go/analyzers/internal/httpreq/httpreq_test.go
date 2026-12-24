package httpreq

import (
	"go/types"
	"regexp"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"
)

func TestNames(t *testing.T) {
	t.Parallel()

	for name, tt := range map[string]struct {
		pattern *regexp.Regexp
		yes, no string
	}{
		"stored":    {stored, "Get GetString MustGet Value Locals", "GetQuery Query FormValue"},
		"reads":     {reads, "Decoder BodyReader Scanner", "ReaderOptions User"},
		"fills":     {fills, "Bind Decode ParseForm ReadFull Scan ShouldBindJSON UnmarshalRead", "Encode Marshal"},
		"checks":    {checks, "CheckName ensureHost validate Verify", "Parse Open"},
		"noSuch":    {noSuch, "ErrNoRows ErrNotExist ErrNoCookie ErrNotFound", "ErrClosed EOF"},
		"ofGo":      {ofGo, "strings net/url encoding/json", "stringsx github.com/a/net"},
		"ownDomain": {ownDomain, ".example.com .Example.co.uk", ".com example.com .so"},
		"ownSite":   {ownSite, "https://example.com/ https://example.com:", "https:// https://example.com"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			for word := range strings.FieldsSeq(tt.yes) {
				if !tt.pattern.MatchString(word) {
					t.Errorf("%s doesn't match %q", tt.pattern, word)
				}
			}

			for word := range strings.FieldsSeq(tt.no) {
				if tt.pattern.MatchString(word) {
					t.Errorf("%s matches %q", tt.pattern, word)
				}
			}
		})
	}
}

// TestNoType asks about what has no type, such as the _ of _ = r.
func TestNoType(t *testing.T) {
	t.Parallel()

	if IsText(nil) || IsReader(nil) || IsRequest(nil) {
		t.Error("nothing is a text, a reader or a request")
	}
}

// TestScope reports, for each sink(value) of the test data, where the value reads the request.
func TestScope(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), &analysis.Analyzer{
		Name: "scope",
		Doc:  "says what each sink gets",
		Run: func(pass *analysis.Pass) (any, error) {
			Decls(pass, func(s *Scope) {
				for call, fn := range s.Calls {
					if fn.Name() != "sink" {
						continue
					}

					if s.IsChecked(call.Args[0]) {
						pass.Reportf(call.Pos(), "checked")
					} else if from := s.Read(call.Args[0]); from != nil {
						pass.Reportf(call.Pos(), "reads %s", types.ExprString(from))
					}
				}
			})

			return nil, nil
		},
	}, "a")
}
