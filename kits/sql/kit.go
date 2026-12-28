// Package sql holds the SQL kit: its decision on every squawk rule, and the
// checks of goose and Drizzle migrations that scripts/check-migrations.sh runs.
// PostgreSQL only.
package sql

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"

	"go.yaml.in/yaml/v4"
)

const (
	stateOn  = "on"
	stateOff = "off"
)

//go:embed squawk.yaml checks.yaml
var embedded embed.FS

// Rule is the kit's ruling on one squawk rule, or one of its own checks.
type Rule struct {
	Rule string `yaml:"rule"`
	// Default is squawk's own: on unless the rule is opt-in. The kit's own
	// checks have none.
	Default string `yaml:"default"`
	State   string `yaml:"state"`
	Why     string `yaml:"why"`
	Message string `yaml:"message"`
}

// Kit is the SQL kit's decisions.
type Kit struct {
	// Squawk is the release the rules are decided for, Postgres the newest
	// PostgreSQL major its rules know, and Rules the decision on each rule.
	Squawk   string
	Postgres int
	Rules    []Rule
	// Own are the kit's own checks.
	Own []Rule
}

type (
	squawkFile struct {
		Squawk   string `yaml:"squawk"`
		Postgres int    `yaml:"postgres"`
		Rules    []Rule `yaml:"rules"`
	}
	checksFile struct {
		Rules []Rule `yaml:"rules"`
	}
)

// Load reads the kit's decisions and fails when one breaks the kit's form: a
// state other than on or off, a reason that is not a sentence, or a rule
// decided twice.
func Load() (*Kit, error) {
	var (
		squawk squawkFile
		own    checksFile
	)

	problems := []error{decodeEmbedded("squawk.yaml", &squawk), decodeEmbedded("checks.yaml", &own)}
	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k := &Kit{Squawk: squawk.Squawk, Postgres: squawk.Postgres, Rules: squawk.Rules, Own: own.Rules}
	if err := k.check(); err != nil {
		return nil, err
	}

	return k, nil
}

func decodeEmbedded(name string, into any) error {
	data, err := embedded.ReadFile(name)
	if err != nil {
		return err
	}

	return decodeOne(data, name, into)
}

// decodeOne decodes one YAML document and refuses fields the type does not have.
func decodeOne(data []byte, name string, into any) error {
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)

	if err := dec.Decode(into); err != nil && !errors.Is(err, io.EOF) {
		return fmt.Errorf("parse %s: %w", name, err)
	}

	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%s holds more than one YAML document", name)
	}

	return nil
}

func (k *Kit) check() error {
	var problems []error

	fail := func(format string, args ...any) { problems = append(problems, fmt.Errorf(format, args...)) }

	if !strings.HasPrefix(k.Squawk, "v") {
		fail("squawk.yaml: the release is %q, want one such as v1.2.3", k.Squawk)
	}

	if k.Postgres < 18 {
		fail("squawk.yaml: postgres is %d, and the kit targets PostgreSQL 18 and newer", k.Postgres)
	}

	seen := map[string]bool{}

	for _, file := range []string{"squawk.yaml", "checks.yaml"} {
		rules := map[string][]Rule{"squawk.yaml": k.Rules, "checks.yaml": k.Own}[file]
		for _, r := range rules {
			switch {
			case seen[r.Rule]:
				fail("%s: %s is decided twice", file, r.Rule)
			case r.State != stateOn && r.State != stateOff:
				fail("%s: %s has state %q, want on or off", file, r.Rule, r.State)
			case !sentence(r.Why):
				fail("%s: the reason for %s is not a sentence", file, r.Rule)
			case file == "squawk.yaml" && r.Default != stateOn && r.Default != stateOff:
				fail("%s: %s has default %q, want squawk's own, on or off", file, r.Rule, r.Default)
			case file == "squawk.yaml" && r.Message != "":
				fail("%s: %s has a message: squawk writes its own", file, r.Rule)
			case file == "checks.yaml" && (r.Message == "" || r.Default != ""):
				fail("%s: %s needs a message and no default", file, r.Rule)
			}

			seen[r.Rule] = true
		}
	}

	return errors.Join(problems...)
}

// sentence reports whether s reads as one written sentence: more than a
// word, ending in a full stop.
func sentence(s string) bool {
	s = strings.TrimSpace(s)

	return strings.Contains(s, " ") && strings.HasSuffix(s, ".")
}

// Named returns the names of the rules in the state given.
func Named(rules []Rule, state string) []string {
	var names []string

	for _, r := range rules {
		if r.State == state {
			names = append(names, r.Rule)
		}
	}

	slices.Sort(names)

	return names
}

// On reports whether a squawk rule, or a check of the kit's own, is on.
func (k *Kit) On(rule string) bool {
	return slices.ContainsFunc(slices.Concat(k.Rules, k.Own), func(r Rule) bool { return r.Rule == rule && r.State == stateOn })
}

// SquawkArgs are the arguments that give squawk the kit's decisions: the
// opt-in rules that are on, the default rules that are off, and the
// project's oldest PostgreSQL major to lint for. squawk reads no settings
// file with them: --config names an empty one.
func (k *Kit) SquawkArgs(postgres int) []string {
	var include, exclude []string

	for _, r := range k.Rules {
		switch {
		case r.State == stateOn && r.Default == stateOff:
			include = append(include, r.Rule)
		case r.State == stateOff && r.Default == stateOn:
			exclude = append(exclude, r.Rule)
		}
	}

	slices.Sort(include)
	slices.Sort(exclude)

	return []string{
		"--include", strings.Join(include, ","), "--exclude", strings.Join(exclude, ","),
		"--pg-version", fmt.Sprintf("%d.0", postgres),
	}
}
