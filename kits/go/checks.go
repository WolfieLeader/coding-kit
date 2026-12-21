package kit

import (
	"errors"
	"fmt"
	"maps"
	"slices"
)

// Group is a set of checks inside one linter that share a state and a reason.
type Group struct {
	State  string   `yaml:"state"`
	Why    string   `yaml:"why"`
	Checks []string `yaml:"checks"`
}

// checkLists says how each linter that has checks of its own is told which
// of them run: the settings rendered from its groups. A linter takes a list
// of the checks that run, except modernize, which only takes the ones that
// do not. revive's rules carry arguments and stay in settings.yaml; the
// loader checks that they are the rules its groups turn on.
func checkLists() map[string]func(on, off []string) map[string]any {
	return map[string]func(on, off []string) map[string]any{
		"gocritic":    func(on, _ []string) map[string]any { return map[string]any{"disable-all": true, "enabled-checks": on} },
		"godoclint":   func(on, _ []string) map[string]any { return map[string]any{"default": "none", "enable": on} },
		"gosec":       func(on, _ []string) map[string]any { return map[string]any{"includes": on} },
		"govet":       func(on, _ []string) map[string]any { return map[string]any{"disable-all": true, "enable": on} },
		"modernize":   func(_, off []string) map[string]any { return map[string]any{"disable": off} },
		"revive":      func(_, _ []string) map[string]any { return nil },
		"staticcheck": func(on, _ []string) map[string]any { return map[string]any{"checks": on} },
		"testifylint": func(on, _ []string) map[string]any { return map[string]any{"disable-all": true, "enable": on} },
	}
}

// otherLists are the settings that would add checks to a linter, take some
// away or drop their findings behind the groups: settings.yaml may not hold
// them.
func otherLists() []string {
	return []string{
		"checks", "confidence", "default", "disable", "disable-all", "disabled-checks", "disabled-tags", "enable", "enable-all",
		"enable-all-rules", "enable-default-rules", "enabled-checks", "enabled-tags", "excludes", "includes", "severity",
	}
}

// Checked returns the checks of a linter that are on or off, sorted.
func (k *Kit) Checked(linter, state string) []string {
	var checks []string

	for _, group := range k.Checks[linter] {
		if group.State == state {
			checks = append(checks, group.Checks...)
		}
	}

	slices.Sort(checks)

	return checks
}

// settingsOf returns the settings of every linter: the ones of settings.yaml,
// and for a linter with checks of its own the list of the ones that run.
func (k *Kit) settingsOf() map[string]any {
	settings := map[string]any{}
	maps.Copy(settings, k.Settings)

	for linter, list := range checkLists() {
		merged := map[string]any{}

		if own, isMap := k.Settings[linter].(map[string]any); isMap {
			maps.Copy(merged, own)
		}

		maps.Copy(merged, list(k.Checked(linter, stateOn), k.Checked(linter, stateOff)))

		if len(merged) > 0 {
			settings[linter] = merged
		}
	}

	return settings
}

// checkChecks checks that checks.yaml decides the checks of the linters that
// have their own, each check once, that each of those linters is on, and that
// settings.yaml does not decide any check behind it.
func (k *Kit) checkChecks() error {
	var problems []error

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf("checks.yaml: "+format, args...))
	}

	for _, linter := range slices.Sorted(maps.Keys(checkLists())) {
		if len(k.Checks[linter]) == 0 {
			fail("%s has checks of its own, and none is decided", linter)
		}
	}

	for _, linter := range slices.Sorted(maps.Keys(k.Checks)) {
		if _, known := checkLists()[linter]; !known {
			fail("%s: the kit does not know how to tell this linter which checks run", linter)

			continue
		}

		// A linter that is off runs none of its checks, whatever its groups say.
		if !slices.ContainsFunc(k.Decisions, func(d Decision) bool { return d.Name == linter && d.State == stateOn }) {
			fail("%s has checks decided and is not on", linter)
		}

		problems = append(problems, checkGroups(linter, k.Checks[linter]))
		problems = append(problems, k.checkOtherLists(linter))
	}

	return errors.Join(problems...)
}

// checkGroups checks the groups of one linter: a state, a reason and at
// least one check each, and no check in two groups.
func checkGroups(linter string, groups []Group) error {
	var problems []error

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf("checks.yaml: "+linter+": "+format, args...))
	}

	seen := map[string]bool{}

	for i, group := range groups {
		if group.State != stateOn && group.State != stateOff {
			fail("group %d: state is %q, want on or off", i+1, group.State)
		}

		if !sentence(group.Why) {
			fail("group %d: why must be a sentence that ends with a period", i+1)
		}

		if len(group.Checks) == 0 {
			fail("group %d names no checks", i+1)
		}

		for _, check := range group.Checks {
			if seen[check] {
				fail("%s is decided twice", check)
			}

			seen[check] = true
		}
	}

	return errors.Join(problems...)
}

// checkOtherLists checks that settings.yaml leaves the choice of a linter's
// checks to checks.yaml, and that revive's rules are the ones turned on.
func (k *Kit) checkOtherLists(linter string) error {
	own, _ := k.Settings[linter].(map[string]any)

	var problems []error

	for _, key := range otherLists() {
		if _, set := own[key]; set {
			problems = append(problems, fmt.Errorf("settings.yaml: %s: %s decides which checks report, which checks.yaml does", linter, key))
		}
	}

	if linter != "revive" {
		return errors.Join(problems...)
	}

	var rules []string

	list, _ := own["rules"].([]any)
	for _, rule := range list {
		fields, _ := rule.(map[string]any)
		name, _ := fields["name"].(string)
		rules = append(rules, name)

		if _, set := fields["disabled"]; set {
			problems = append(problems, fmt.Errorf("settings.yaml: revive: the rule %s is disabled: turn it off in checks.yaml", name))
		}
	}

	slices.Sort(rules)

	if on := k.Checked(linter, stateOn); !slices.Equal(rules, on) {
		problems = append(problems, fmt.Errorf("settings.yaml: revive runs the rules %v, and checks.yaml turns on %v", rules, on))
	}

	return errors.Join(problems...)
}
