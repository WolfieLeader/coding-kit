// Package python holds the Python kit: its decision on every rule of Ruff and
// of ty, its picks, its own Opengrep rules, and the renderer of the
// pyproject.toml profiles that carry them.
package python

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"regexp"
	"slices"
	"strings"

	"go.yaml.in/yaml/v4"
)

const (
	stateOn  = "on"
	stateOff = "off"
)

//go:embed decisions.yaml ruff.yaml ty.yaml picks.yaml checks.yaml testdata/rules templates/app/pyproject.toml
var embedded embed.FS

// Roles returns the profiles the kit renders, one pyproject.toml each.
func Roles() []string { return []string{"service", "library", "cli"} }

// Group is one decision, for all the rules that share its reason.
type Group struct {
	State string `yaml:"state"`
	// Layers are the profiles a rule is on in: all of them when it is empty.
	Layers []string `yaml:"layers"`
	// Owner is what reports the same code as a rule that is off: a code of
	// Ruff, or a rule of ty as ty:<name>.
	Owner []string `yaml:"owner"`
	Why   string   `yaml:"why"`
	Rules []string `yaml:"rules"`
}

// on reports whether the group's rules are on in a role.
func (g *Group) on(role string) bool {
	return g.State == stateOn && (len(g.Layers) == 0 || slices.Contains(g.Layers, role))
}

// Pick is one choice of the kit's stack, and the names that it replaces.
type Pick struct {
	ID     string   `yaml:"id"`
	Job    string   `yaml:"job"`
	Use    string   `yaml:"use"`
	Why    string   `yaml:"why"`
	Ban    []string `yaml:"ban"`
	Keep   []string `yaml:"keep"`
	Layers []string `yaml:"layers"`
}

// Message is what Ruff prints beside a banned name.
func (p *Pick) Message() string { return "Use " + p.Use + ". " + p.Why }

// Check is one of the kit's own Opengrep rules.
type Check struct {
	Rule  string `yaml:"rule"`
	State string `yaml:"state"`
	// Beside are the rules of Ruff that own the rest of the same mistake.
	Beside []string `yaml:"beside"`
	Why    string   `yaml:"why"`
}

// Releases are the versions the decisions are made for.
type Releases struct {
	Python string `yaml:"python"`
	UV     string `yaml:"uv"`
	Ruff   string `yaml:"ruff"`
	Ty     string `yaml:"ty"`
}

// Kit is everything the kit decides.
type Kit struct {
	// Ruff holds the decisions on Ruff's rules, by the linter each is from.
	Ruff map[string][]Group
	// ImmutableCalls may stand in a parameter's default.
	ImmutableCalls []string
	Releases       Releases
	Ty             []Group
	Picks          []Pick
	Own            []Check
}

// Load reads the kit's decisions and fails when one breaks the kit's form.
func Load() (*Kit, error) {
	k := &Kit{}

	ruff := struct {
		Rules          map[string][]Group `yaml:"rules"`
		ImmutableCalls []string           `yaml:"immutable-calls"`
	}{}
	ty := struct {
		Rules []Group `yaml:"rules"`
	}{}
	picks := struct {
		Picks []Pick `yaml:"picks"`
	}{}
	own := struct {
		Rules []Check `yaml:"rules"`
	}{}

	for name, into := range map[string]any{
		"decisions.yaml": &k.Releases,
		"ruff.yaml":      &ruff,
		"ty.yaml":        &ty,
		"picks.yaml":     &picks,
		"checks.yaml":    &own,
	} {
		data, err := fs.ReadFile(embedded, name)
		if err != nil {
			return nil, err
		}

		if err := decodeOne(data, name, into); err != nil {
			return nil, err
		}
	}

	k.Ruff, k.ImmutableCalls, k.Ty, k.Picks, k.Own = ruff.Rules, ruff.ImmutableCalls, ty.Rules, picks.Picks, own.Rules

	if err := k.check(); err != nil {
		return nil, err
	}

	return k, nil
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

var (
	pythonLine = regexp.MustCompile(`^3\.\d+$`)
	release    = regexp.MustCompile(`^\d+\.\d+\.\d+$`)
)

func (k *Kit) check() error {
	var problems []error

	fail := func(format string, args ...any) { problems = append(problems, fmt.Errorf(format, args...)) }

	if !pythonLine.MatchString(k.Releases.Python) {
		fail("decisions.yaml: python is %q, want a release line such as 3.15", k.Releases.Python)
	}

	for tool, version := range map[string]string{"uv": k.Releases.UV, "ruff": k.Releases.Ruff, "ty": k.Releases.Ty} {
		if !release.MatchString(version) {
			fail("decisions.yaml: %s is %q, want a release such as 1.2.3", tool, version)
		}
	}

	problems = append(problems, checkGroups("ruff.yaml", k.ruffGroups())...)
	problems = append(problems, checkGroups("ty.yaml", k.Ty)...)
	problems = append(problems, k.checkOwners()...)
	problems = append(problems, k.checkPicks()...)

	seen := map[string]bool{}

	for _, c := range k.Own {
		switch {
		case seen[c.Rule]:
			fail("checks.yaml: %s is decided twice", c.Rule)
		case c.State != stateOn && c.State != stateOff:
			fail("checks.yaml: %s has state %q, want on or off", c.Rule, c.State)
		case !sentence(c.Why):
			fail("checks.yaml: the reason for %s is not a sentence", c.Rule)
		}

		seen[c.Rule] = true
	}

	return errors.Join(problems...)
}

// checkGroups checks the form of the decisions on one tool's rules.
func checkGroups(file string, groups []Group) []error {
	var problems []error

	seen := map[string]bool{}

	for _, g := range groups {
		name := strings.Join(g.Rules, " ")

		switch {
		case len(g.Rules) == 0:
			problems = append(problems, fmt.Errorf("%s: a group has no rules: %s", file, g.Why))
		case g.State != stateOn && g.State != stateOff:
			problems = append(problems, fmt.Errorf("%s: %s has state %q, want on or off", file, name, g.State))
		case !sentence(g.Why):
			problems = append(problems, fmt.Errorf("%s: the reason for %s is not a sentence", file, name))
		case g.State == stateOff && len(g.Layers) > 0:
			problems = append(problems, fmt.Errorf("%s: %s is off, so it has no layers", file, name))
		case g.State == stateOn && len(g.Owner) > 0:
			problems = append(problems, fmt.Errorf("%s: %s is on, so nothing else owns it", file, name))
		}

		problems = append(problems, checkLayers(file, name, g.Layers)...)

		for _, rule := range g.Rules {
			if seen[rule] {
				problems = append(problems, fmt.Errorf("%s: %s is decided twice", file, rule))
			}

			seen[rule] = true
		}
	}

	return problems
}

func checkLayers(file, name string, layers []string) []error {
	var problems []error

	for _, layer := range layers {
		if !slices.Contains(Roles(), layer) {
			problems = append(problems, fmt.Errorf("%s: %s names the layer %q, want one of %v", file, name, layer, Roles()))
		}
	}

	return problems
}

// checkOwners checks that whatever owns the finding of a rule that is off is
// on in every profile.
func (k *Kit) checkOwners() []error {
	var problems []error

	for _, g := range k.ruffGroups() {
		for _, owner := range g.Owner {
			for _, role := range Roles() {
				on := k.RuffOn(role)

				rule, isTy := strings.CutPrefix(owner, "ty:")
				if isTy {
					on = append(k.TyOn(), "invalid-syntax") // ty's own, which can't be turned off
				}

				if !slices.Contains(on, rule) {
					problems = append(problems, fmt.Errorf("ruff.yaml: %v is left to %s, which is off in the %s profile", g.Rules, owner, role))
				}
			}
		}
	}

	return problems
}

func (k *Kit) checkPicks() []error {
	var problems []error

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf("picks.yaml: "+format, args...))
	}
	ids, banned := map[string]bool{}, map[string]string{}

	for i := range k.Picks {
		p := &k.Picks[i]

		switch {
		case p.ID == "" || p.Job == "" || p.Use == "":
			fail("a pick has no id, job or use: %+v", *p)
		case ids[p.ID]:
			fail("the id %s is used twice", p.ID)
		case !sentence(p.Why):
			fail("the reason for %s is not a sentence", p.ID)
		case len(p.Ban) == 0 || len(p.Keep) == 0:
			fail("%s needs a name it bans and one it keeps", p.ID)
		case !slices.IsSorted(p.Ban):
			fail("the names that %s bans are not in alphabetical order", p.ID)
		}

		ids[p.ID] = true

		problems = append(problems, checkLayers("picks.yaml", p.ID, p.Layers)...)

		for _, name := range p.Ban {
			if other, twice := banned[name]; twice {
				fail("%s is banned by %s and by %s", name, other, p.ID)
			}

			banned[name] = p.ID
		}
	}

	return problems
}

// sentence reports whether s reads as one written sentence: more than a
// word, ending in a full stop.
func sentence(s string) bool {
	return strings.Contains(strings.TrimSpace(s), " ") && strings.HasSuffix(s, ".")
}

// ruffGroups returns the decisions on Ruff's rules, in the order of the linters' names.
func (k *Kit) ruffGroups() []Group {
	var groups []Group
	for _, linter := range slices.Sorted(maps.Keys(k.Ruff)) {
		groups = append(groups, k.Ruff[linter]...)
	}

	return groups
}

// RuffOn returns the rules of Ruff that are on in a role, sorted.
func (k *Kit) RuffOn(role string) []string { return named(k.ruffGroups(), role) }

// TyOn returns the rules of ty that are on, sorted. They are the same in every role.
func (k *Kit) TyOn() []string { return named(k.Ty, "") }

func named(groups []Group, role string) []string {
	var rules []string

	for _, g := range groups {
		if g.on(role) {
			rules = append(rules, g.Rules...)
		}
	}

	slices.Sort(rules)

	return rules
}

// PicksFor returns the picks in force in a role.
func (k *Kit) PicksFor(role string) []Pick {
	return slices.DeleteFunc(slices.Clone(k.Picks), func(p Pick) bool {
		return len(p.Layers) > 0 && !slices.Contains(p.Layers, role)
	})
}

// OwnOn returns the names of the kit's own checks that are on.
func (k *Kit) OwnOn() []string {
	var rules []string

	for _, c := range k.Own {
		if c.State == stateOn {
			rules = append(rules, c.Rule)
		}
	}

	return rules
}
