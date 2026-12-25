package secretanswer_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/secretanswer"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), secretanswer.Analyzer, "a", "v1", "plain")
}

// Each variable holds the one before it twice, so a walk that follows every way
// takes 2^200 steps, and one that finds nothing can't stop early. Only the walk is
// timed: loading net/http takes longer than it on a busy machine.
func TestLongChain(t *testing.T) {
	t.Parallel()

	const (
		links = 200
		// limit is far more than the walk needs, and no limit is enough for every way.
		limit = 10 * time.Second
	)

	code := `package chain

import (
	"encoding/json/v2"
	"net/http"
)

type two struct{ A, B any }

type user struct{ Password string }
`

	for _, test := range []struct{ name, link, start, want string }{
		{"list", "[]any{v%[2]d, v%[2]d}", "user", " // want `sends the field Password`"},
		{"fields", "two{v%[2]d, v%[2]d}", "user", " // want `sends the field Password`"},
		{"cleanList", "[]any{v%[2]d, v%[2]d}", "string", ""},
		{"cleanFields", "two{v%[2]d, v%[2]d}", "string", ""},
	} {
		var body strings.Builder
		for i := range links {
			fmt.Fprintf(&body, "\tv%[1]d := "+test.link+"\n", i+1, i)
		}

		code += fmt.Sprintf("\nfunc %s(w http.ResponseWriter, v0 %s) {\n%s\tjson.MarshalWrite(w, v%d)%s\n}\n",
			test.name, test.start, body.String(), links, test.want)
	}

	dir, clean, err := analysistest.WriteFiles(map[string]string{"chain/chain.go": code})
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(clean)

	timed := *secretanswer.Analyzer
	timed.Run = func(pass *analysis.Pass) (any, error) {
		done := make(chan error, 1)

		go func() {
			_, err := secretanswer.Analyzer.Run(pass)
			done <- err
		}()

		select {
		case err := <-done:
			return nil, err
		case <-time.After(limit):
			return nil, errors.New("the walk follows every way through the variables")
		}
	}

	analysistest.Run(t, dir, &timed, "chain")
}
