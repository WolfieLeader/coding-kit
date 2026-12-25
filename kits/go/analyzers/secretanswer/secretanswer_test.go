package secretanswer_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/secretanswer"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), secretanswer.Analyzer, "a", "v1", "plain")
}

// Each variable holds the one before it twice, so a walk that follows every way
// takes 2^200 steps. A walk that finds nothing can't stop early.
func TestLongChain(t *testing.T) {
	t.Parallel()

	for _, test := range []struct{ name, link, start, want string }{
		{"list", "[]any{%s, %s}", "user", " // want `sends the field Password`"},
		{"struct", "two{%s, %s}", "user", " // want `sends the field Password`"},
		{"clean list", "[]any{%s, %s}", "string", ""},
		{"clean struct", "two{%s, %s}", "string", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			var body strings.Builder
			for i := range 200 {
				fmt.Fprintf(&body, "\tv%d := %s\n", i+1, fmt.Sprintf(test.link, fmt.Sprintf("v%d", i), fmt.Sprintf("v%d", i)))
			}

			code := `package chain

import (
	"encoding/json/v2"
	"net/http"
)

type two struct{ A, B any }

type user struct{ Password string }

func answer(w http.ResponseWriter, v0 ` + test.start + `) {
` + body.String() + "\tjson.MarshalWrite(w, v200)" + test.want + "\n}\n"

			dir := filepath.Join(t.TempDir(), "src", "chain")
			if err := os.MkdirAll(dir, 0o750); err != nil {
				t.Fatal(err)
			}

			if err := os.WriteFile(filepath.Join(dir, "chain.go"), []byte(code), 0o600); err != nil {
				t.Fatal(err)
			}

			done := make(chan struct{})

			go func() {
				defer close(done)

				analysistest.Run(t, filepath.Dir(filepath.Dir(dir)), secretanswer.Analyzer, "chain")
			}()

			select {
			case <-done:
			case <-time.After(20 * time.Second):
				t.Fatal("the walk follows every way through the variables")
			}
		})
	}
}
