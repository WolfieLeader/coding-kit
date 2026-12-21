package kit

import (
	"os"
	"path/filepath"
	"regexp"
	"regexp/syntax"
	"slices"
	"strings"
	"testing"
)

const patternsPage = "atlases/go-lint/lint-patterns.md"

var codeSpan = regexp.MustCompile("`([^`]+)`")

// TestSeenIsInTheAtlas checks every project a pick cites. The atlas page of
// lint patterns must record that the project bans what the pick bans: for an
// import, in the project's depguard rules; for a call, in a pattern or rule
// of the project anywhere else on the page.
func TestSeenIsInTheAtlas(t *testing.T) {
	t.Parallel()

	k := load(t)

	page, err := os.ReadFile(filepath.Join(repoRoot, patternsPage))
	if err != nil {
		t.Fatalf("read the atlas: %v", err)
	}

	before, depguard, found := strings.Cut(string(page), "\n## depguard\n")
	if !found {
		t.Fatalf("%s has no depguard section", patternsPage)
	}

	depguard, after, _ := strings.Cut(depguard, "\n## ")
	imports, calls := strings.Split(depguard, "\n"), strings.Split(before+after, "\n")

	for i := range k.Picks {
		p := &k.Picks[i]

		same, lines := p.sameImport, imports
		if p.Call != "" {
			same, lines = sameCall(names(t, p.Call)), calls
		}

		for _, project := range p.Seen {
			cited := func(line string) bool {
				return mentions(line, project) && slices.ContainsFunc(codeSpan.FindAllStringSubmatch(line, -1), func(span []string) bool { return same(span[1]) })
			}

			if !slices.ContainsFunc(lines, cited) {
				t.Errorf("pick %s cites %s, and %s does not show it banning the same thing", p.ID, project, patternsPage)
			}
		}
	}
}

// mentions reports whether a line of the page is about the project. The page
// writes a project as **owner/name**, (owner/name), or first on the line.
func mentions(line, project string) bool {
	return strings.Contains(line, "**"+project+"**") || strings.Contains(line, "("+project+")") || strings.HasPrefix(line, "- "+project+" ")
}

// sameImport reports whether a path that a project denies is one the pick
// bans, or a parent of one.
func (p *Pick) sameImport(denied string) bool {
	denied = strings.TrimRight(denied, "$/")

	return p.bans(denied) || slices.ContainsFunc(p.Imports, func(banned string) bool { return strings.HasPrefix(banned, denied+"/") })
}

// sameCall returns a function that reports whether a project's pattern
// matches one of the names a pick bans. The page escapes | for its tables.
func sameCall(banned []string) func(string) bool {
	return func(pattern string) bool {
		re, err := regexp.Compile(strings.ReplaceAll(pattern, `\|`, "|"))

		return err == nil && slices.ContainsFunc(banned, re.MatchString)
	}
}

// names lists every name a pick's call pattern matches. A pick names a few
// functions, so its pattern is literals, alternatives and optional parts.
func names(t *testing.T, pattern string) []string {
	t.Helper()

	re, err := syntax.Parse(pattern, syntax.Perl)
	if err != nil {
		t.Fatalf("parse %s: %v", pattern, err)
	}

	return expand(t, re)
}

// expand is a chain of ifs: a switch over syntax.Op would have to name every
// operator of the package.
func expand(t *testing.T, re *syntax.Regexp) []string {
	t.Helper()

	if re.Op == syntax.OpEmptyMatch || re.Op == syntax.OpBeginText || re.Op == syntax.OpEndText {
		return []string{""}
	}

	if re.Op == syntax.OpLiteral {
		return []string{string(re.Rune)}
	}

	if re.Op == syntax.OpCapture {
		return expand(t, re.Sub[0])
	}

	if re.Op == syntax.OpQuest {
		return append([]string{""}, expand(t, re.Sub[0])...)
	}

	var out []string

	// The parser turns alternatives of one letter, such as (f|l), into a class of ranges.
	if re.Op == syntax.OpCharClass {
		for i := 0; i < len(re.Rune); i += 2 {
			for r := re.Rune[i]; r <= re.Rune[i+1]; r++ {
				out = append(out, string(r))
			}
		}

		return out
	}

	if re.Op == syntax.OpAlternate {
		for _, sub := range re.Sub {
			out = append(out, expand(t, sub)...)
		}

		return out
	}

	if re.Op != syntax.OpConcat {
		t.Fatalf("cannot list the names that %s matches", re)
	}

	out = []string{""}
	for _, sub := range re.Sub {
		out = product(out, expand(t, sub))
	}

	return out
}

// product joins every head with every tail.
func product(heads, tails []string) []string {
	out := make([]string, 0, len(heads)*len(tails))

	for _, head := range heads {
		for _, tail := range tails {
			out = append(out, head+tail)
		}
	}

	return out
}
