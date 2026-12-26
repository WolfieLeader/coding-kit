// Package githubactions holds the GitHub Actions kit's decisions: every
// zizmor audit, every actionlint check and every check of
// scripts/check-workflows.ts, each on or off with its reason. The tests run
// the pinned tools and the script over the fixtures the way a project does.
package githubactions

import (
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"

	"go.yaml.in/yaml/v4"
)

//go:embed decisions.yaml
var decisionsFile []byte

// The personas of zizmor, from the most cautious to the least.
var personas = []string{"regular", "pedantic", "auditor"}

// Rule is one decided audit or check.
type Rule struct {
	Name  string `yaml:"name"`
	State string `yaml:"state"`
	// Persona and Online are zizmor's alone.
	Persona string `yaml:"persona"`
	Online  bool   `yaml:"online"`
	// Match is an actionlint check's that is off: every message of it
	// matches, and actionlint.yaml ignores it.
	Match string `yaml:"match"`
	Why   string `yaml:"why"`
}

// On reports whether the rule runs.
func (r Rule) On() bool { return r.State == "on" }

// Kit is decisions.yaml.
type Kit struct {
	Actionlint string `yaml:"actionlint"`
	Zizmor     string `yaml:"zizmor"`
	// ZizmorSettings are the settings of the audits that take some, by audit.
	ZizmorSettings map[string]map[string]any `yaml:"zizmor-settings"`
	Audits         []Rule                    `yaml:"zizmor-audits"`
	Checks         []Rule                    `yaml:"actionlint-checks"`
	Own            []Rule                    `yaml:"kit-checks"`
	Gaps           []Gap                     `yaml:"actionlint-gaps"`
}

// Gap is a finding actionlint reports about GitHub syntax newer than its
// release: the kit drops it.
type Gap struct {
	Check string `yaml:"check"`
	Match string `yaml:"match"`
	Why   string `yaml:"why"`
	match *regexp.Regexp
}

// Load reads the kit's decisions and checks that each is whole.
func Load() (*Kit, error) {
	var k Kit
	if err := decodeOne(decisionsFile, "decisions.yaml", &k); err != nil {
		return nil, err
	}

	return &k, k.validate()
}

// decodeOne decodes one YAML document and refuses fields the type does not have.
func decodeOne(data []byte, name string, into any) error {
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)

	if err := dec.Decode(into); err != nil {
		return fmt.Errorf("parse %s: %w", name, err)
	}

	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%s holds more than one YAML document", name)
	}

	return nil
}

func (k *Kit) validate() error {
	var problems []error

	seen := map[string]bool{}

	for _, group := range []struct {
		what   string
		rules  []Rule
		zizmor bool
	}{{"zizmor audit", k.Audits, true}, {"actionlint check", k.Checks, false}, {"kit check", k.Own, false}} {
		for _, r := range group.rules {
			// One namespace: a fixture names a rule by its name alone.
			if seen[r.Name] {
				problems = append(problems, fmt.Errorf("%s %q is decided twice, or shares its name with another tool's", group.what, r.Name))
			}

			seen[r.Name] = true

			problems = append(problems, r.problems(group.what, group.zizmor)...)

			if _, err := regexp.Compile(r.Match); err != nil || (r.Match != "") != (group.what == "actionlint check" && !r.On()) {
				problems = append(problems, fmt.Errorf("%s %q: an actionlint check that is off, and only it, has a match, a regular expression: %q", group.what, r.Name, r.Match))
			}
		}
	}

	for audit := range k.ZizmorSettings {
		if i := slices.IndexFunc(k.Audits, func(a Rule) bool { return a.Name == audit }); i < 0 || !k.Audits[i].On() {
			problems = append(problems, fmt.Errorf("zizmor-settings: %q is no zizmor audit that is on", audit))
		}
	}

	for i := range k.Gaps {
		g := &k.Gaps[i]

		var err error
		if g.match, err = regexp.Compile("^(?:" + g.Match + ")$"); err != nil {
			problems = append(problems, fmt.Errorf("actionlint gap %d: %w", i+1, err))
		}

		if c := slices.IndexFunc(k.Checks, func(c Rule) bool { return c.Name == g.Check }); c < 0 || !k.Checks[c].On() {
			problems = append(problems, fmt.Errorf("actionlint gap %d: %q is no actionlint check that is on", i+1, g.Check))
		}

		if strings.TrimSpace(g.Why) == "" {
			problems = append(problems, fmt.Errorf("actionlint gap %d has no reason", i+1))
		}
	}

	return errors.Join(problems...)
}

// problems are what is missing or wrong in one decision.
func (r Rule) problems(what string, zizmor bool) []error {
	var problems []error

	if r.State != "on" && r.State != "off" {
		problems = append(problems, fmt.Errorf("%s %q: state is %q, not on or off", what, r.Name, r.State))
	}

	if strings.TrimSpace(r.Why) == "" {
		problems = append(problems, fmt.Errorf("%s %q has no reason", what, r.Name))
	}

	switch {
	case zizmor && r.On() && !slices.Contains(personas, r.Persona):
		problems = append(problems, fmt.Errorf("zizmor audit %q is on and its persona is %q, not one of %s", r.Name, r.Persona, strings.Join(personas, ", ")))
	case (!zizmor || !r.On()) && (r.Persona != "" || r.Online):
		problems = append(problems, fmt.Errorf("%s %q: only a zizmor audit that is on has a persona or runs online", what, r.Name))
	}

	return problems
}
