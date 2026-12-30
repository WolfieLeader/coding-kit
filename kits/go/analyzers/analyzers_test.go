package analyzers_test

import (
	"os"
	"regexp"
	"slices"
	"testing"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

func TestAllAnalyzersValid(t *testing.T) {
	t.Parallel()

	all := analyzers.All()
	if err := analysis.Validate(all); err != nil {
		t.Fatalf("analysis.Validate(All()): %v", err)
	}

	var names []string
	for _, a := range all {
		if slices.Contains(names, a.Name) {
			t.Errorf("duplicate analyzer name %q", a.Name)
		}

		names = append(names, a.Name)
	}

	for _, want := range []string{"scannererr", "timeequal", "txscope"} {
		if !slices.Contains(names, want) {
			t.Errorf("All() is missing %q (got %v)", want, names)
		}
	}
}

// TestFactsNeedNoOtherPass keeps memory down. An analyzer with facts runs on every dependency too, and so does
// each pass that it requires. The driver keeps those results to the end: the syntax index of `inspect` alone
// took 2 GB on a large repository.
func TestFactsNeedNoOtherPass(t *testing.T) {
	t.Parallel()

	for _, a := range analyzers.All() {
		if len(a.FactTypes) > 0 && len(a.Requires) > 0 {
			t.Errorf("%s has facts and requires %v: walk pass.Files instead", a.Name, a.Requires)
		}
	}
}

// TestREADMEListsEveryAnalyzer keeps the README table in step with All(): one row per pass, marked
// custom for Custom() and `golang.org/x/tools` for the upstream passes. The repository docs count these rows.
func TestREADMEListsEveryAnalyzer(t *testing.T) {
	t.Parallel()

	readme, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	var got []string
	for _, m := range regexp.MustCompile("(?m)^\\| \\[`([a-z0-9]+)`\\]\\(docs/[a-z0-9]+\\.md\\) \\| \\S+ \\w+ \\| (custom|`golang\\.org/x/tools`) \\|").FindAllStringSubmatch(string(readme), -1) {
		got = append(got, m[1]+" "+m[2])
	}

	custom := analyzers.Custom()
	want := make([]string, 0, len(analyzers.All()))
	for _, a := range analyzers.All() {
		kind := "`golang.org/x/tools`"
		if slices.Contains(custom, a) {
			kind = "custom"
		}

		want = append(want, a.Name+" "+kind)
	}

	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("README.md analyzer rows:\n got %v\nwant %v", got, want)
	}
}

// TestScannerErrSkipsTests checks that a scan is held to its Err outside test files only.
func TestScannerErrSkipsTests(t *testing.T) {
	t.Parallel()

	for _, a := range analyzers.All() {
		if a.Name == "scannererr" {
			analysistest.Run(t, analysistest.TestData(), a, "scan")
		}
	}
}
