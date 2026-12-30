// Package rust holds the Rust kit's decisions: pinned Rust 1.101.0 and Cargo
// companion tool versions, every rustc and Clippy lint decided with a reason,
// one pick per job, and the kit's own Opengrep checks. It renders the copyable
// profile configs under profiles/{service,library,cli,desktop}/.
package rust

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
var Profiles = []string{"service", "library", "cli", "desktop"}

//go:embed decisions.yaml rustc-lints.yaml clippy.yaml picks.yaml checks.yaml
var embedded embed.FS

// Decisions pins the Rust toolchain and companion CLI releases.
type Decisions struct {
	Rust         string `yaml:"rust"`
	Edition      string `yaml:"edition"`
	CargoDeny    string `yaml:"cargo-deny"`
	CargoNextest string `yaml:"cargo-nextest"`
	CargoLlvmCov string `yaml:"cargo-llvm-cov"`
	CargoMachete string `yaml:"cargo-machete"`
	Opengrep     string `yaml:"opengrep"`
	OsvScanner   string `yaml:"osv-scanner"`
}

// RustcLint is the decision on one individual rustc lint.
type RustcLint struct {
	Name     string   `yaml:"name"`
	Default  string   `yaml:"default"`
	Level    string   `yaml:"level"`
	Layers   []string `yaml:"layers,omitempty"`
	Unstable bool     `yaml:"unstable,omitempty"`
	Why      string   `yaml:"why"`
}

// ClippyLint is the decision on one individual Clippy lint.
type ClippyLint struct {
	Name     string   `yaml:"name"`
	Category string   `yaml:"category"`
	Default  string   `yaml:"default"`
	Level    string   `yaml:"level"`
	Layers   []string `yaml:"layers,omitempty"`
	Why      string   `yaml:"why"`
}

// CrateBan is one crate forbidden by cargo-deny, except as a dependency of its wrappers.
type CrateBan struct {
	Name     string   `yaml:"name"`
	Wrappers []string `yaml:"wrappers,omitempty"`
	Reason   string   `yaml:"reason"`
}

// DisallowedItem is one method or type banned in clippy.toml.
type DisallowedItem struct {
	Path   string `yaml:"path"`
	Reason string `yaml:"reason"`
}

// Pick is one ecosystem choice and the bans that hold it.
type Pick struct {
	ID                string           `yaml:"id"`
	Job               string           `yaml:"job"`
	Use               string           `yaml:"use"`
	Why               string           `yaml:"why"`
	Crates            []CrateBan       `yaml:"crates,omitempty"`
	DisallowedMethods []DisallowedItem `yaml:"disallowed_methods,omitempty"`
	DisallowedTypes   []DisallowedItem `yaml:"disallowed_types,omitempty"`
	Layers            []string         `yaml:"layers,omitempty"`
}

// Check is one of the kit's own Opengrep checks.
type Check struct {
	Rule     string `yaml:"rule"`
	Severity string `yaml:"severity"`
	State    string `yaml:"state"`
	Why      string `yaml:"why"`
}

// Kit holds every validated decision of the Rust kit.
type Kit struct {
	Decisions    Decisions
	RustcVersion string
	RustcLints   []RustcLint
	ClippyVer    string
	ClippyLints  []ClippyLint
	Picks        []Pick
	Own          []Check
}

type (
	rustcFile struct {
		Rustc string      `yaml:"rustc"`
		Lints []RustcLint `yaml:"lints"`
	}
	clippyFile struct {
		Clippy string       `yaml:"clippy"`
		Lints  []ClippyLint `yaml:"lints"`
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
		rustc  rustcFile
		clippy clippyFile
		picks  picksFile
		checks checksFile
	)

	problems := []error{
		decodeEmbedded("decisions.yaml", &dec),
		decodeEmbedded("rustc-lints.yaml", &rustc),
		decodeEmbedded("clippy.yaml", &clippy),
		decodeEmbedded("picks.yaml", &picks),
		decodeEmbedded("checks.yaml", &checks),
	}
	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k := &Kit{
		Decisions:    dec,
		RustcVersion: rustc.Rustc,
		RustcLints:   rustc.Lints,
		ClippyVer:    clippy.Clippy,
		ClippyLints:  clippy.Lints,
		Picks:        picks.Picks,
		Own:          checks.Rules,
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

	if k.Decisions.Rust == "" || k.Decisions.Edition == "" {
		fail("decisions.yaml: rust and edition must be set")
	}

	if k.RustcVersion != k.Decisions.Rust {
		fail("rustc-lints.yaml targets %q, want decisions.yaml rust %q", k.RustcVersion, k.Decisions.Rust)
	}

	for name, version := range map[string]string{
		"cargo-deny":     k.Decisions.CargoDeny,
		"cargo-nextest":  k.Decisions.CargoNextest,
		"cargo-llvm-cov": k.Decisions.CargoLlvmCov,
		"cargo-machete":  k.Decisions.CargoMachete,
	} {
		if version == "" {
			fail("decisions.yaml: %s version is empty", name)
		}
	}

	problems = append(problems, checkRustcLints(k.RustcLints)...)
	problems = append(problems, checkClippyLints(k.ClippyLints)...)
	problems = append(problems, checkPicks(k.Picks)...)
	problems = append(problems, checkOwn(k.Own)...)

	return errors.Join(problems...)
}

func checkRustcLints(lints []RustcLint) []error {
	var problems []error

	validLevels := []string{"allow", "warn", "deny", "forbid"}
	seen := map[string]bool{}

	for _, l := range lints {
		if seen[l.Name] {
			problems = append(problems, fmt.Errorf("rustc-lints.yaml: %s is decided twice", l.Name))
		}

		seen[l.Name] = true

		if !slices.Contains(validLevels, l.Default) {
			problems = append(problems, fmt.Errorf("rustc-lints.yaml: %s has invalid default %q", l.Name, l.Default))
		}

		if !slices.Contains(validLevels, l.Level) {
			problems = append(problems, fmt.Errorf("rustc-lints.yaml: %s has invalid level %q", l.Name, l.Level))
		}

		if err := checkLayers("rustc-lints.yaml", l.Name, l.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(l.Why) {
			problems = append(problems, fmt.Errorf("rustc-lints.yaml: reason for %s is not a sentence", l.Name))
		}
	}

	return problems
}

func checkClippyLints(lints []ClippyLint) []error {
	var problems []error

	validLevels := []string{"allow", "warn", "deny", "forbid"}
	validCats := []string{"correctness", "suspicious", "complexity", "perf", "style", "pedantic", "restriction", "nursery", "cargo"}
	seen := map[string]bool{}

	for _, l := range lints {
		if seen[l.Name] {
			problems = append(problems, fmt.Errorf("clippy.yaml: %s is decided twice", l.Name))
		}

		seen[l.Name] = true

		if !slices.Contains(validCats, l.Category) {
			problems = append(problems, fmt.Errorf("clippy.yaml: %s has invalid category %q", l.Name, l.Category))
		}

		if !slices.Contains(validLevels, l.Default) {
			problems = append(problems, fmt.Errorf("clippy.yaml: %s has invalid default %q", l.Name, l.Default))
		}

		if !slices.Contains(validLevels, l.Level) {
			problems = append(problems, fmt.Errorf("clippy.yaml: %s has invalid level %q", l.Name, l.Level))
		}

		if err := checkLayers("clippy.yaml", l.Name, l.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(l.Why) {
			problems = append(problems, fmt.Errorf("clippy.yaml: reason for %s is not a sentence", l.Name))
		}
	}

	return problems
}

func checkPicks(picks []Pick) []error {
	var problems []error

	seen := map[string]bool{}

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

		for _, c := range p.Crates {
			if c.Name == "" || !sentence(c.Reason) {
				problems = append(problems, fmt.Errorf("picks.yaml: %s crate ban %q needs name and sentence reason", p.ID, c.Name))
			}
		}

		for _, items := range [][]DisallowedItem{p.DisallowedMethods, p.DisallowedTypes} {
			for _, item := range items {
				if item.Path == "" || !sentence(item.Reason) {
					problems = append(problems, fmt.Errorf("picks.yaml: %s disallowed %q needs path and sentence reason", p.ID, item.Path))
				}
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
