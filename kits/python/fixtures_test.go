package python

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// fixture is a file of testdata/fixtures: <role>_<topic>.py. In a flagged one
// a line ends in `# want RULE ...`, with every rule that reports it.
type fixture struct {
	name, role, text string
	want             []finding
}

var wants = regexp.MustCompile(`# want ([\w -]+)$`)

func fixtures(t *testing.T, kind string) []fixture {
	t.Helper()

	dir := filepath.Join("testdata", "fixtures", kind)

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}

	all := make([]fixture, 0, len(entries))

	for _, e := range entries {
		role, _, _ := strings.Cut(e.Name(), "_")
		if !slices.Contains(Roles(), role) {
			t.Fatalf("%s/%s: start the name with the profile it is checked with: %v", kind, e.Name(), Roles())
		}

		f := fixture{name: e.Name(), role: role, text: read(t, filepath.Join(dir, e.Name()))}
		f.want = wanted(f.name, f.text)

		if (len(f.want) > 0) != (kind == "flagged") {
			t.Fatalf("%s/%s has %d lines with `# want`", kind, e.Name(), len(f.want))
		}

		all = append(all, f)
	}

	return all
}

// wanted reads what the `# want` comments of a file ask for.
func wanted(file, text string) []finding {
	var all []finding

	for i, line := range strings.Split(text, "\n") {
		if m := wants.FindStringSubmatch(line); m != nil {
			rules := strings.Fields(m[1])
			slices.Sort(rules)

			for _, rule := range rules {
				all = append(all, finding{file, rule, i + 1})
			}
		}
	}

	return all
}

// compare fails the test for each finding that is missing or not wanted.
func compare(t *testing.T, got, want []finding) {
	t.Helper()

	for _, f := range want {
		if !slices.Contains(got, f) {
			t.Errorf("not reported: %v", f)
		}
	}

	for _, f := range got {
		if !slices.Contains(want, f) {
			t.Errorf("reported and not wanted: %v", f)
		}
	}
}

// TestFixtures runs Ruff, ty and Opengrep as a project of the role runs them:
// they report each line of a flagged fixture as its comment says, and nothing
// in a clean one.
func TestFixtures(t *testing.T) {
	t.Parallel()

	for _, kind := range []string{"flagged", "clean"} {
		for _, f := range fixtures(t, kind) {
			t.Run(kind+"/"+f.name, func(t *testing.T) {
				t.Parallel()

				compare(t, findings(t, project(t, f.role, map[string]string{f.name: f.text})), f.want)
			})
		}
	}
}

// TestOpengrepCases runs the cases beside the rules, as `opengrep test` does.
func TestOpengrepCases(t *testing.T) {
	t.Parallel()

	out := run(t, "opengrep", "opengrep", "test", "--timeout=30", "--config", "request-input.yaml", "request-input.py")
	if !strings.Contains(string(out), "All tests passed") {
		t.Errorf("opengrep test:\n%s", out)
	}
}

// TestEveryBanIsReported imports each name that a pick bans and each that it
// keeps. TID251 reports the first, in both ways to write an import, and never
// the second.
func TestEveryBanIsReported(t *testing.T) {
	t.Parallel()

	k := load(t)

	for _, role := range Roles() {
		var (
			lines []string
			want  []finding
		)

		add := func(line string, banned bool) {
			lines = append(lines, line)
			if banned {
				want = append(want, finding{"imports.py", "TID251", len(lines)})
			}
		}

		for _, p := range k.PicksFor(role) {
			for _, name := range p.Ban {
				if parent, last, ok := strings.CutLast(name, "."); ok {
					add("from "+parent+" import "+last, true)
				} else {
					add("import "+name, true)
					add("from "+name+" import thing", true)
				}
			}

			for _, name := range p.Keep {
				if parent, last, ok := strings.CutLast(name, "."); ok {
					add("from "+parent+" import "+last, false)
				} else {
					add("import "+name, false)
				}
			}
		}

		dir := project(t, role, map[string]string{"imports.py": strings.Join(lines, "\n") + "\n"})

		var got []finding

		for _, f := range ruff(t, dir) {
			if f.rule == "TID251" {
				got = append(got, f)
			}
		}

		compare(t, got, want)
	}
}

// TestOpengrepGaps holds the README's limit: Opengrep 2.2.0 doesn't read a
// t-string, and reads the rest of the file and what a lazy import names. When
// text.py:3 is reported, an upgrade reads t-strings: drop the limit.
func TestOpengrepGaps(t *testing.T) {
	t.Parallel()

	const (
		query = "db.execute(f\"DELETE FROM users WHERE name = '{name}'\")\n"
		run   = "sp.run([\"sh\", \"-c\", \"ls \" + name], check=True)\n"
	)

	dir := project(t, "service", map[string]string{
		"lazy.py":    "lazy import subprocess as sp\n\n\ndef show(name: str) -> None:\n    " + run,
		"generic.py": "type Name = str\n\n\nclass Users[T]:\n    def remove(self, db: object, name: str) -> None:\n        " + query,
		"text.py": "def remove(db: object, name: str) -> None:\n    " + query +
			"    db.execute(t\"DELETE FROM users WHERE name = '{name}'\")\n    " + query,
	})

	compare(t, opengrep(t, dir), []finding{
		{"lazy.py", "python-command-injection", 5},
		{"generic.py", "python-sql-injection", 6},
		{"text.py", "python-sql-injection", 2},
		{"text.py", "python-sql-injection", 4},
	})
}

// TestKnownLimits holds the limits of RULES.md. When a line without a `# want`
// is reported, an upgrade sees it: drop the limit.
func TestKnownLimits(t *testing.T) {
	t.Parallel()

	files := map[string]string{
		"shell.py": `import subprocess


def show(name: str) -> None:
    command = ["sh", "-c"]
    command.append(f"ls {name}")
    subprocess.run(command, check=True)
    subprocess.run(["sh", "-c"] + [f"ls {name}"], check=True)
    subprocess.run(["sh", "-e", "-c", f"ls {name}"], check=True)
    subprocess.run(["sh", "-ec", f"ls {name}"], check=True)  # want python-command-injection
`,
		"switches.py": "VERIFY = False\n",
		"tls.py": `import os

import httpx

from switches import VERIFY

LOCAL = False
TWICE = False
if os.environ.get("CI"):
    TWICE = True


class Orders:
    verify = False

    def read(self, url: str) -> None:
        httpx.get(url, verify=self.verify)
        httpx.get(url, verify=VERIFY)
        httpx.get(url, verify=TWICE)
        httpx.get(url, verify=LOCAL)  # want python-tls-verify-off
`,
	}

	var want []finding
	for name, text := range files {
		want = append(want, wanted(name, text)...)
	}

	compare(t, opengrep(t, project(t, "service", files)), want)
}
