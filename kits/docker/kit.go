// Package docker holds the Docker kit's decisions: every hadolint rule,
// ShellCheck code and BuildKit check, and every check of
// scripts/check-docker.ts, each on or off with its reason. The tests run the
// pinned tools, BuildKit's checks and the script over the fixtures the way a
// project does.
package docker

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"

	"go.yaml.in/yaml/v4"
)

const (
	stateOn  = "on"
	stateOff = "off"
)

//go:embed buildkit.yaml checks.yaml hadolint.yaml shellcheck.yaml
var embedded embed.FS

// Rule is the kit's ruling on one rule of a tool, or one of its own checks.
type Rule struct {
	Rule  string `yaml:"rule"`
	State string `yaml:"state"`
	Why   string `yaml:"why"`
}

// Group is the kit's ruling on a set of ShellCheck codes.
type Group struct {
	State string `yaml:"state"`
	Why   string `yaml:"why"`
	Codes []int  `yaml:"codes"`
}

// Kit is the Docker kit's decisions.
type Kit struct {
	// Hadolint is the release the rules are decided for, and Rules the
	// decision on each of its DL rules.
	Hadolint string
	Rules    []Rule
	// ShellCheck is the release hadolint is built with, and Groups the
	// decision on each of its codes.
	ShellCheck string
	Groups     []Group
	// BuildKit is the release of github.com/moby/buildkit the checks are
	// decided for, and Checks the decision on each.
	BuildKit string
	Checks   []Rule
	// Own are the checks of scripts/check-docker.ts.
	Own []Rule
}

// Load reads the kit's decisions and fails when one breaks the kit's form:
// a state other than on or off, a reason that is not a sentence, or a rule
// decided twice.
func Load() (*Kit, error) {
	var (
		k        Kit
		hadolint hadolintFile
		shell    shellCheckFile
		buildkit buildKitFile
		own      checksFile
		problems []error
	)

	for name, into := range map[string]any{
		"hadolint.yaml": &hadolint, "shellcheck.yaml": &shell, "buildkit.yaml": &buildkit, "checks.yaml": &own,
	} {
		data, err := embedded.ReadFile(name)
		if err == nil {
			err = decodeOne(data, name, into)
		}

		problems = append(problems, err)
	}

	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k.Hadolint, k.Rules = hadolint.Hadolint, hadolint.Rules
	k.ShellCheck, k.Groups = shell.ShellCheck, shell.Groups
	k.BuildKit, k.Checks = buildkit.BuildKit, buildkit.Rules
	k.Own = own.Rules

	if err := k.check(); err != nil {
		return nil, err
	}

	return &k, nil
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

func (k *Kit) check() error {
	var problems []error

	fail := func(format string, args ...any) { problems = append(problems, fmt.Errorf(format, args...)) }

	for file, version := range map[string]string{"hadolint.yaml": k.Hadolint, "shellcheck.yaml": k.ShellCheck, "buildkit.yaml": k.BuildKit} {
		if !strings.HasPrefix(version, "v") {
			fail("%s: the release is %q, want one such as v1.2.3", file, version)
		}
	}

	seen := map[string]bool{}

	for _, file := range []string{"hadolint.yaml", "buildkit.yaml", "checks.yaml"} {
		for _, r := range map[string][]Rule{"hadolint.yaml": k.Rules, "buildkit.yaml": k.Checks, "checks.yaml": k.Own}[file] {
			if err := checkRule(file, r, seen[r.Rule]); err != nil {
				problems = append(problems, err)
			}

			seen[r.Rule] = true
		}
	}

	codes := map[int]bool{}

	for i, g := range k.Groups {
		if g.State != stateOn && g.State != stateOff {
			fail("shellcheck.yaml: group %d has state %q, want on or off", i+1, g.State)
		}

		if !sentence(g.Why) {
			fail("shellcheck.yaml: the reason of group %d is not a sentence", i+1)
		}

		for _, c := range g.Codes {
			if codes[c] {
				fail("shellcheck.yaml: SC%d is in two groups", c)
			}

			codes[c] = true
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

// Codes returns the ShellCheck codes in the state given, as SC<code>.
func (k *Kit) Codes(state string) []string {
	var codes []string

	for _, g := range k.Groups {
		if g.State == state {
			for _, c := range g.Codes {
				codes = append(codes, "SC"+strconv.Itoa(c))
			}
		}
	}

	slices.Sort(codes)

	return codes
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

// On reports whether a rule of any tool, or a check of the kit's own, is on.
func (k *Kit) On(rule string) bool {
	if slices.Contains(k.Codes(stateOn), rule) {
		return true
	}

	for _, rules := range [][]Rule{k.Rules, k.Checks, k.Own} {
		if slices.ContainsFunc(rules, func(r Rule) bool { return r.Rule == rule && r.State == stateOn }) {
			return true
		}
	}

	return false
}

// The files the decisions are in.
type (
	hadolintFile struct {
		Hadolint string `yaml:"hadolint"`
		Rules    []Rule `yaml:"rules"`
	}
	shellCheckFile struct {
		ShellCheck string  `yaml:"shellcheck"`
		Groups     []Group `yaml:"groups"`
	}
	buildKitFile struct {
		BuildKit string `yaml:"buildkit"`
		Rules    []Rule `yaml:"rules"`
	}
	checksFile struct {
		Rules []Rule `yaml:"rules"`
	}
)

// checkRule checks the form of one decision.
func checkRule(file string, r Rule, seen bool) error {
	switch {
	case seen:
		return fmt.Errorf("%s: %s is decided twice", file, r.Rule)
	case r.State != stateOn && r.State != stateOff:
		return fmt.Errorf("%s: %s has state %q, want on or off", file, r.Rule, r.State)
	case !sentence(r.Why):
		return fmt.Errorf("%s: the reason for %s is not a sentence", file, r.Rule)
	}

	return nil
}
