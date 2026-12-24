package analyzers_test

import (
	"fmt"
	"go/format"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

var (
	goBlock    = regexp.MustCompile("(?s)```go\n(.*?)```")
	fileMarker = regexp.MustCompile(`^// (\S+\.go)\n`)
	hiddenChar = regexp.MustCompile(`<U\+([0-9A-F]{4,5})>`)
	linkTarget = regexp.MustCompile(`\]\(([^)]*)\)`)
)

// loadErrors keeps what analysistest says, apart from the reports: the examples carry no want comments.
type loadErrors struct{ all []string }

func (e *loadErrors) Errorf(format string, args ...any) {
	if message := fmt.Sprintf(format, args...); !strings.Contains(message, ": unexpected ") {
		e.all = append(e.all, message)
	}
}

// TestDocs holds each analyzer to its page in docs: every bad example gets one report, and every good one none.
func TestDocs(t *testing.T) {
	t.Parallel()

	pages, err := filepath.Glob("docs/*.md")
	if err != nil {
		t.Fatal(err)
	}
	if all := analyzers.All(); len(pages) != len(all) {
		t.Errorf("docs has %d pages for %d analyzers", len(pages), len(all))
	}

	readme := readText(t, "README.md")
	gopath := t.TempDir()
	copyStubs(t, gopath)

	for _, a := range analyzers.All() {
		t.Run(a.Name, func(t *testing.T) {
			t.Parallel()

			page := readText(t, filepath.Join("docs", a.Name+".md"))
			summary, _, _ := strings.Cut(strings.TrimPrefix(page, "# "+a.Name+"\n\n"), "\n")
			if row := fmt.Sprintf("| [%#q](docs/%[1]s.md) |", a.Name); !strings.Contains(readme, row) || !strings.Contains(readme, "| "+summary+" |") {
				t.Errorf("README.md needs a row that starts with %s and ends with the page's first line: %s", row, summary)
			}

			_, examples, _ := strings.Cut(page, "\n## ❌ Bad\n")
			bad, good, _ := strings.Cut(examples, "\n## ✅ Good\n")
			want := map[string]int{} // example → reports
			writeExamples(t, gopath, a.Name+"/bad", bad, 1, want)
			writeExamples(t, gopath, a.Name+"/good", good, 0, want)
			checkExamples(t, gopath, a, want)
		})
	}
}

// TestChangelogLinks holds each link to a whole address: a section becomes the text of a GitHub release, where docs/ leads nowhere.
func TestChangelogLinks(t *testing.T) {
	t.Parallel()

	for _, link := range linkTarget.FindAllStringSubmatch(readText(t, "CHANGELOG.md"), -1) {
		if !strings.HasPrefix(link[1], "https://") {
			t.Errorf("CHANGELOG.md: %s is a relative link", link[1])
		}
	}
}

func writeExamples(t *testing.T, gopath, prefix, text string, reports int, want map[string]int) {
	t.Helper()

	blocks := goBlock.FindAllStringSubmatch(text, -1)
	if len(blocks) == 0 {
		t.Fatalf("no %s example", prefix)
	}

	for i, block := range blocks {
		pkg := fmt.Sprintf("%s%d", prefix, i+1)
		want[pkg] = reports
		writeExample(t, filepath.Join(gopath, "src", pkg), block[1])
	}
}

func checkExamples(t *testing.T, gopath string, a *analysis.Analyzer, want map[string]int) {
	t.Helper()

	var failed loadErrors
	reports := map[string]map[string]bool{} // a test file is in two packages, so its report comes twice
	for _, result := range analysistest.Run(&failed, gopath, a, slices.Sorted(maps.Keys(want))...) {
		pkg := result.Action.Package
		if reports[pkg.PkgPath] == nil {
			reports[pkg.PkgPath] = map[string]bool{}
		}
		for _, d := range result.Action.Diagnostics {
			reports[pkg.PkgPath][pkg.Fset.Position(d.Pos).String()+": "+d.Message] = true
		}
	}

	for _, message := range failed.all {
		t.Error(message)
	}
	for pkg, count := range want {
		if len(reports[pkg]) != count {
			t.Errorf("%s: %d reports, want %d: %v", pkg, len(reports[pkg]), count, reports[pkg])
		}
	}
}

// writeExample writes a page's block as a package. A block leaves out its package clause, unless it is main's.
func writeExample(t *testing.T, dir, code string) {
	t.Helper()

	name := "example.go"
	if marker := fileMarker.FindStringSubmatch(code); marker != nil {
		name, code = marker[1], code[len(marker[0]):]
	}
	if strings.HasPrefix(code, "package main\n") {
		name = "main.go"
	} else {
		code = "package example\n\n" + code
	}

	// A page writes a character that nobody can see as <U+200B>.
	code = hiddenChar.ReplaceAllStringFunc(code, func(mark string) string {
		char, err := strconv.ParseInt(mark[len("<U+"):len(mark)-1], 16, 32)
		if err != nil {
			t.Fatal(err)
		}

		return string(rune(char))
	})

	if formatted, err := format.Source([]byte(code)); err != nil || string(formatted) != code {
		t.Errorf("%s: not in gofmt's form (%v)", dir, err)
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte(code), 0o600); err != nil {
		t.Fatal(err)
	}
}

// copyStubs brings every analyzer's stubs of other modules into one GOPATH. Their folder names have a dot.
func copyStubs(t *testing.T, gopath string) {
	t.Helper()

	stubs, err := filepath.Glob("*/testdata/src/*.*")
	if err != nil {
		t.Fatal(err)
	}
	own, err := filepath.Glob("testdata/docs/src/*.*")
	if err != nil {
		t.Fatal(err)
	}

	for _, dir := range append(stubs, own...) {
		if info, err := os.Lstat(dir); err != nil || info.Mode()&os.ModeSymlink != 0 {
			continue // a link to another analyzer's
		}
		if err := os.CopyFS(filepath.Join(gopath, "src", filepath.Base(dir)), os.DirFS(dir)); err != nil {
			t.Fatal(err)
		}
	}
}

func readText(t *testing.T, path string) string {
	t.Helper()

	text, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	return string(text)
}
