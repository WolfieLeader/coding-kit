package python

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs: the kit's rules report each bad example of RULES.md, by its own
// rule alone, and Ruff and ty report none. Nothing reports a good one.
func TestDocs(t *testing.T) {
	t.Parallel()

	for _, e := range ruledocs.Read(t, load(t).OwnOn(), map[string]string{"python": "main.py"}) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			dir := project(t, "service", nil)
			e.Write(t, dir)

			var got []string
			for _, f := range findings(t, dir) {
				got = append(got, f.rule)
			}

			slices.Sort(got)

			if got = slices.Compact(got); !slices.Equal(got, e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}

// TestReadme: the README names every pick, and the counts of the decisions.
func TestReadme(t *testing.T) {
	t.Parallel()

	readme := read(t, "README.md")
	k := load(t)
	service := k.RuffOn("service")

	for _, want := range []string{
		fmt.Sprintf("%d of its %d rules are on", len(service), len(list(t, "ruff.txt"))),
		fmt.Sprintf("%d of its %d rules are errors", len(k.TyOn()), len(list(t, "ty.txt"))),
		fmt.Sprintf("| Rules of Ruff that are on | %d | %d | %d |", len(service), len(k.RuffOn("library")), len(k.RuffOn("cli"))),
	} {
		if !strings.Contains(readme, want) {
			t.Errorf("README.md doesn't say %q", want)
		}
	}

	// `make verify` stops at a settings file that nobody was told to copy.
	settings := regexp.MustCompile(`--config (\.\S+)`).FindAllStringSubmatch(read(t, "templates/Makefile"), -1)
	if len(settings) == 0 {
		t.Error("templates/Makefile names no settings file")
	}

	for _, m := range settings {
		if !strings.Contains(readme, m[1]) {
			t.Errorf("README.md doesn't say to copy %s, which templates/Makefile reads", m[1])
		}
	}

	for _, p := range k.Picks {
		if !strings.Contains(readme, "| "+p.Job+" | "+p.Use+" | "+p.Why+" |") {
			t.Errorf("README.md has no row for the pick %s: | %s | %s | %s |", p.ID, p.Job, p.Use, p.Why)
		}
	}
}
