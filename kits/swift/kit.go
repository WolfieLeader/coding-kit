// Package swift holds the Swift kit's decisions: pinned Swift 6.4.4,
// swift-syntax 604.0.0, swift-format 604.0.0, SwiftLint 0.65.1, Opengrep 2.2.0,
// and OSV-Scanner 2.8.1 releases; every SwiftLint built-in rule decided with a
// reason; one pick per job; and the kit's Opengrep checks. It renders the five
// profile configs under profiles/{service,mobile,native-module,library,cli}/
// plus LINTERS.md and STACK.md.
package swift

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

// Profiles lists the rendered profile names in canonical order.
var Profiles = []string{"service", "mobile", "native-module", "library", "cli"}

//go:embed decisions.yaml swiftlint.yaml picks.yaml checks.yaml
var embedded embed.FS

// Decisions pins the Swift toolchain and companion CLI releases.
type Decisions struct {
	Swift             string `yaml:"swift"`
	SwiftTag          string `yaml:"swift-tag"`
	SwiftToolsVersion string `yaml:"swift-tools-version"`
	SwiftSyntax       string `yaml:"swift-syntax"`
	SwiftFormat       string `yaml:"swift-format"`
	SwiftLint         string `yaml:"swiftlint"`
	Opengrep          string `yaml:"opengrep"`
	OsvScanner        string `yaml:"osv-scanner"`
}

// SwiftLintRule is the decision on one individual SwiftLint built-in rule.
type SwiftLintRule struct {
	Name           string   `yaml:"name"`
	Kind           string   `yaml:"kind"`
	OptIn          bool     `yaml:"opt_in"`
	Correctable    bool     `yaml:"correctable"`
	DefaultEnabled bool     `yaml:"default_enabled"`
	Analyzer       bool     `yaml:"analyzer,omitempty"`
	UsesSourceKit  bool     `yaml:"uses_sourcekit,omitempty"`
	State          string   `yaml:"state"`
	Severity       string   `yaml:"severity,omitempty"`
	Layers         []string `yaml:"layers,omitempty"`
	Why            string   `yaml:"why"`
}

// CustomRule is a SwiftLint regex custom rule rendered from picks.yaml.
type CustomRule struct {
	ID         string   `yaml:"id"`
	Name       string   `yaml:"name"`
	Regex      string   `yaml:"regex"`
	MatchKinds []string `yaml:"match_kinds,omitempty"`
	Message    string   `yaml:"message"`
	Severity   string   `yaml:"severity"`
}

// Pick is one ecosystem choice and the bans that hold it.
type Pick struct {
	ID          string       `yaml:"id"`
	Job         string       `yaml:"job"`
	Use         string       `yaml:"use"`
	Why         string       `yaml:"why"`
	Avoid       []string     `yaml:"avoid,omitempty"`
	CustomRules []CustomRule `yaml:"custom_rules,omitempty"`
	Layers      []string     `yaml:"layers,omitempty"`
}

// Check is one of the kit's own Opengrep checks.
type Check struct {
	Rule     string `yaml:"rule"`
	Severity string `yaml:"severity"`
	State    string `yaml:"state"`
	Why      string `yaml:"why"`
}

// Kit holds every validated decision of the Swift kit.
type Kit struct {
	Decisions        Decisions
	SwiftLintVersion string
	SwiftLintRules   []SwiftLintRule
	Picks            []Pick
	Own              []Check
}

type (
	swiftlintFile struct {
		SwiftLint string          `yaml:"swiftlint"`
		Rules     []SwiftLintRule `yaml:"rules"`
	}
	picksFile struct {
		Picks []Pick `yaml:"picks"`
	}
	checksFile struct {
		Rules []Check `yaml:"rules"`
	}
)

// Load reads every YAML decision file and validates its form and invariants.
func Load() (*Kit, error) {
	var (
		dec    Decisions
		lint   swiftlintFile
		picks  picksFile
		checks checksFile
	)

	problems := []error{
		decodeEmbedded("decisions.yaml", &dec),
		decodeEmbedded("swiftlint.yaml", &lint),
		decodeEmbedded("picks.yaml", &picks),
		decodeEmbedded("checks.yaml", &checks),
	}
	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k := &Kit{
		Decisions:        dec,
		SwiftLintVersion: lint.SwiftLint,
		SwiftLintRules:   lint.Rules,
		Picks:            picks.Picks,
		Own:              checks.Rules,
	}
	if err := k.check(); err != nil {
		return nil, err
	}

	return k, nil
}

func decodeEmbedded(name string, into any) error {
	data, err := embedded.ReadFile(name)
	if err != nil {
		return fmt.Errorf("read %s: %w", name, err)
	}

	return decodeOne(data, name, into)
}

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

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf(format, args...))
	}

	for name, version := range map[string]string{
		"swift":               k.Decisions.Swift,
		"swift-tag":           k.Decisions.SwiftTag,
		"swift-tools-version": k.Decisions.SwiftToolsVersion,
		"swift-syntax":        k.Decisions.SwiftSyntax,
		"swift-format":        k.Decisions.SwiftFormat,
		"swiftlint":           k.Decisions.SwiftLint,
		"opengrep":            k.Decisions.Opengrep,
		"osv-scanner":         k.Decisions.OsvScanner,
	} {
		if version == "" {
			fail("decisions.yaml: %s version is empty", name)
		}
	}

	if k.SwiftLintVersion != k.Decisions.SwiftLint {
		fail("swiftlint.yaml targets %q, want decisions.yaml swiftlint %q", k.SwiftLintVersion, k.Decisions.SwiftLint)
	}

	problems = append(problems, checkSwiftLintRules(k.SwiftLintRules)...)
	problems = append(problems, checkPicks(k.Picks)...)
	problems = append(problems, checkOwn(k.Own)...)

	return errors.Join(problems...)
}

func checkSwiftLintRules(rules []SwiftLintRule) []error {
	var problems []error

	validKinds := []string{"idiomatic", "style", "lint", "performance", "metrics"}
	validSeverities := []string{"warning", "error"}
	seen := map[string]bool{}

	for _, r := range rules {
		if seen[r.Name] {
			problems = append(problems, fmt.Errorf("swiftlint.yaml: %s is decided twice", r.Name))
		}

		seen[r.Name] = true

		if !slices.Contains(validKinds, r.Kind) {
			problems = append(problems, fmt.Errorf("swiftlint.yaml: %s has invalid kind %q", r.Name, r.Kind))
		}

		if r.State != stateOn && r.State != stateOff {
			problems = append(problems, fmt.Errorf("swiftlint.yaml: %s has invalid state %q", r.Name, r.State))
		}

		if r.State == stateOn {
			if r.UsesSourceKit || r.Analyzer {
				problems = append(problems, fmt.Errorf("swiftlint.yaml: %s uses SourceKit/analyzer and cannot be enabled in default profiles", r.Name))
			}

			if !slices.Contains(validSeverities, r.Severity) {
				problems = append(problems, fmt.Errorf("swiftlint.yaml: enabled rule %s has invalid severity %q", r.Name, r.Severity))
			}
		}

		if err := checkLayers("swiftlint.yaml", r.Name, r.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(r.Why) {
			problems = append(problems, fmt.Errorf("swiftlint.yaml: reason for %s is not a sentence", r.Name))
		}
	}

	return problems
}

func checkPicks(picks []Pick) []error {
	var problems []error

	seen := map[string]bool{}
	seenCustom := map[string]bool{}

	for _, p := range picks {
		if seen[p.ID] {
			problems = append(problems, fmt.Errorf("picks.yaml: %s is declared twice", p.ID))
		}

		seen[p.ID] = true

		if p.Job == "" || p.Use == "" || !sentence(p.Why) {
			problems = append(problems, fmt.Errorf("picks.yaml: %s must have job, use, and a sentence why", p.ID))
		}

		if err := checkLayers("picks.yaml", p.ID, p.Layers); err != nil {
			problems = append(problems, err)
		}

		for _, cr := range p.CustomRules {
			if seenCustom[cr.ID] {
				problems = append(problems, fmt.Errorf("picks.yaml: custom rule %q is declared twice", cr.ID))
			}

			seenCustom[cr.ID] = true

			if cr.ID == "" || cr.Name == "" || cr.Regex == "" || !sentence(cr.Message) {
				problems = append(problems, fmt.Errorf("picks.yaml: custom rule %q needs id, name, regex, and sentence message", cr.ID))
			}

			if cr.Severity != "warning" && cr.Severity != "error" {
				problems = append(problems, fmt.Errorf("picks.yaml: custom rule %q has invalid severity %q", cr.ID, cr.Severity))
			}
		}
	}

	return problems
}

func checkOwn(checks []Check) []error {
	var problems []error

	seen := map[string]bool{}
	validSeverities := []string{"🔴 Critical", "🟠 High", "🟡 Medium", "⚪ Low"}

	for _, c := range checks {
		if seen[c.Rule] {
			problems = append(problems, fmt.Errorf("checks.yaml: %s is decided twice", c.Rule))
		}

		seen[c.Rule] = true

		if c.State != stateOn && c.State != stateOff {
			problems = append(problems, fmt.Errorf("checks.yaml: %s has state %q, want on or off", c.Rule, c.State))
		}

		if !slices.Contains(validSeverities, c.Severity) {
			problems = append(problems, fmt.Errorf("checks.yaml: %s has invalid severity %q", c.Rule, c.Severity))
		}

		if !sentence(c.Why) {
			problems = append(problems, fmt.Errorf("checks.yaml: reason for %s is not a sentence", c.Rule))
		}
	}

	return problems
}

func checkLayers(file, name string, layers []string) error {
	for _, layer := range layers {
		if !slices.Contains(Profiles, layer) {
			return fmt.Errorf("%s: %s has unknown layer %q", file, name, layer)
		}
	}

	return nil
}

// NamedChecks returns the sorted rule IDs of own checks in the requested state.
func NamedChecks(checks []Check, state string) []string {
	var names []string

	for _, c := range checks {
		if c.State == state {
			names = append(names, c.Rule)
		}
	}

	slices.Sort(names)

	return names
}

func appliesTo(layers []string, profile string) bool {
	return len(layers) == 0 || slices.Contains(layers, profile)
}

func sentence(s string) bool {
	s = strings.TrimSpace(s)

	return strings.Contains(s, " ") && strings.HasSuffix(s, ".")
}
