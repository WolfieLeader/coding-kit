// Package ruledocs reads a kit's RULES.md, which shows for each check what it
// reports and what it accepts. The kit's tests run every example, so the
// file cannot be wrong.
package ruledocs

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// Example is one code block of RULES.md: the files of a small project.
type Example struct {
	// Rule is the check whose section the example is in, and Name is that and
	// a number, such as final-user-bad1.
	Rule, Name string
	// Files are the project's files, by path.
	Files map[string]string
	// Want are the checks that report the example: its own for a bad one, and
	// none for a good one.
	Want []string
}

const (
	bad  = "❌"
	good = "✅"
)

var (
	// part is a line that says what the blocks after it are, or a block.
	part = regexp.MustCompile("(?ms)^(?:(" + bad + "|" + good + ")|```([a-z]+)\n(.*?\n)```$)")
	// marker is a comment that names the file of the lines after it.
	marker = regexp.MustCompile(`(?m)^(?:#|--|//) ([\w.-]+/)*([\w-]*\.[\w.]+|Dockerfile)\n`)
)

// Read reads the examples in RULES.md, beside the test that calls it. A block
// whose first line is no marker is the file that names has for its language.
// The test fails unless RULES.md has one section for each rule, with a bad
// and a good example, and README.md links to each.
func Read(t *testing.T, rules []string, names map[string]string) []Example {
	t.Helper()

	readme := read(t, "README.md")
	sections := strings.Split(read(t, "RULES.md"), "\n## ")[1:]

	var (
		all  []Example
		have []string
	)

	for _, section := range sections {
		rule, text, _ := strings.Cut(section, "\n")
		if !slices.Contains(rules, rule) {
			continue // a section about something else, such as other tools
		}

		have = append(have, rule)

		if !strings.Contains(readme, "(RULES.md#"+rule+")") {
			t.Errorf("README.md has no link to RULES.md#%s", rule)
		}

		all = append(all, examples(t, rule, text, names)...)
	}

	slices.Sort(have)

	if want := slices.Sorted(slices.Values(rules)); !slices.Equal(have, want) {
		t.Errorf("RULES.md has sections for %v, want %v", have, want)
	}

	return all
}

func examples(t *testing.T, rule, text string, names map[string]string) []Example {
	t.Helper()

	var (
		all   []Example
		mark  string
		count = map[string]int{}
	)

	for _, m := range part.FindAllStringSubmatch(text, -1) {
		if m[1] != "" {
			mark = m[1]

			continue
		}

		count[mark]++

		e := Example{Rule: rule, Files: files(t, rule, m[3], names[m[2]])}

		switch mark {
		case bad:
			e.Name, e.Want = fmt.Sprintf("%s-bad%d", rule, count[mark]), []string{rule}
		case good:
			e.Name = fmt.Sprintf("%s-good%d", rule, count[mark])
		default:
			t.Fatalf("%s: a block comes before the first %s", rule, bad)
		}

		all = append(all, e)
	}

	if count[bad] == 0 || count[good] == 0 {
		t.Errorf("%s has %d bad and %d good examples, want one of each at least", rule, count[bad], count[good])
	}

	return all
}

// files splits a block at its markers.
func files(t *testing.T, rule, block, name string) map[string]string {
	t.Helper()

	marks := marker.FindAllStringIndex(block, -1)
	if len(marks) == 0 || marks[0][0] > 0 {
		if name == "" {
			t.Fatalf("%s: a block starts with no file name, and its language has none:\n%s", rule, block)
		}

		return map[string]string{name: block}
	}

	all := map[string]string{}

	for i, at := range marks {
		end := len(block)
		if i+1 < len(marks) {
			end = marks[i+1][0]
		}

		_, file, _ := strings.Cut(strings.TrimSpace(block[at[0]:at[1]]), " ")
		all[file] = block[at[1]:end]
	}

	return all
}

// Write writes the example's files into dir.
func (e Example) Write(t *testing.T, dir string) {
	t.Helper()

	for name, content := range e.Files {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func read(t *testing.T, name string) string {
	t.Helper()

	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}

	return string(data)
}
