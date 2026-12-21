// Package terraform holds the Terraform and OpenTofu kit's decisions: the
// engines it pins, every TFLint rule decided, and the checks of
// scripts/check-terraform.ts. The tests hold the shipped tflint/*.hcl to the
// decisions, and run TFLint and the script over the fixtures the way a
// project does.
package terraform

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strings"

	"go.yaml.in/yaml/v4"
)

//go:embed decisions.yaml rules/*.yaml
var embedded embed.FS

// bundled is the ruleset built into TFLint.
const bundled = "terraform"

// Kit is the kit's decisions.
type Kit struct {
	Engines   map[string]Engine `yaml:"engines"`
	TFLint    string            `yaml:"tflint"`
	Platforms []string          `yaml:"platforms"`
	Checks    []Check           `yaml:"checks"`
	// Validate is why the quick start runs the engine's validate.
	Validate string `yaml:"validate"`
	// Rulesets are the TFLint rulesets by name, from rules/<name>.yaml.
	Rulesets map[string]*Ruleset `yaml:"-"`
}

// Engine is one release of Terraform or OpenTofu.
type Engine struct {
	Version  string `yaml:"version"`
	Binary   string `yaml:"binary"`
	Registry string `yaml:"registry"`
	Why      string `yaml:"why"`
}

// Check is one of the checks of scripts/check-terraform.ts.
type Check struct {
	ID  string `yaml:"id"`
	Why string `yaml:"why"`
}

// Ruleset is every rule of one TFLint ruleset, decided.
type Ruleset struct {
	Name     string                    `yaml:"ruleset"`
	Version  string                    `yaml:"version"`
	Bundled  bool                      `yaml:"bundled"`
	Source   string                    `yaml:"source"`
	Docs     string                    `yaml:"docs"`
	Settings map[string]map[string]any `yaml:"settings"`
	Groups   []Group                   `yaml:"groups"`
}

// Group is rules decided together, for one reason.
type Group struct {
	State string   `yaml:"state"`
	Why   string   `yaml:"why"`
	Rules []string `yaml:"rules"`
}

// Built returns the kit compiled into the binary.
func Built() (*Kit, error) {
	data, err := embedded.ReadFile("decisions.yaml")
	if err != nil {
		return nil, fmt.Errorf("read decisions.yaml: %w", err)
	}

	k := &Kit{Rulesets: map[string]*Ruleset{}}
	if err = decodeOne(data, "decisions.yaml", k); err != nil {
		return nil, err
	}

	files, err := fs.Glob(embedded, "rules/*.yaml")
	if err != nil {
		return nil, fmt.Errorf("list the rules: %w", err)
	}

	for _, file := range files {
		if data, err = embedded.ReadFile(file); err != nil {
			return nil, fmt.Errorf("read %s: %w", file, err)
		}

		r := &Ruleset{}
		if err = decodeOne(data, file, r); err != nil {
			return nil, err
		}

		if want := strings.TrimSuffix(path.Base(file), ".yaml"); r.Name != want {
			return nil, fmt.Errorf("%s: ruleset is %q, want %q", file, r.Name, want)
		}

		k.Rulesets[r.Name] = r
	}

	if err = k.check(); err != nil {
		return nil, err
	}

	return k, nil
}

// decodeOne decodes the one YAML document of data, refusing unknown keys.
func decodeOne(data []byte, name string, into any) error {
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)

	// An empty file is an empty document.
	if err := dec.Decode(into); errors.Is(err, io.EOF) {
		return nil
	} else if err != nil {
		return fmt.Errorf("parse %s: %w", name, err)
	}

	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%s holds more than one YAML document", name)
	}

	return nil
}

func (k *Kit) check() error {
	var problems []error

	if got := slices.Sorted(maps.Keys(k.Engines)); !slices.Equal(got, Engines()) {
		problems = append(problems, fmt.Errorf("decisions.yaml: engines are %v, want %v", got, Engines()))
	}

	for name, e := range k.Engines {
		if e.Version == "" || e.Binary == "" || e.Registry == "" || e.Why == "" {
			problems = append(problems, fmt.Errorf("decisions.yaml: engine %s needs a version, binary, registry and why", name))
		}
	}

	if k.TFLint == "" || len(k.Platforms) == 0 || k.Validate == "" {
		problems = append(problems, errors.New("decisions.yaml: tflint, platforms and validate are required"))
	}

	seen := map[string]bool{}
	for _, c := range k.Checks {
		if c.ID == "" || c.Why == "" || seen[c.ID] {
			problems = append(problems, fmt.Errorf("decisions.yaml: check %q needs a unique id and a why", c.ID))
		}

		seen[c.ID] = true
	}

	if r := k.Rulesets[bundled]; r == nil || !r.Bundled {
		problems = append(problems, errors.New("rules/terraform.yaml: the bundled ruleset is missing"))
	}

	for _, name := range slices.Sorted(maps.Keys(k.Rulesets)) {
		problems = append(problems, k.Rulesets[name].check()...)
	}

	return errors.Join(problems...)
}

func (r *Ruleset) check() []error {
	var problems []error

	file := "rules/" + r.Name + ".yaml"
	if r.Version == "" || r.Docs == "" || (r.Source == "") != r.Bundled {
		problems = append(problems, fmt.Errorf("%s: needs a version, docs, and a source unless bundled", file))
	}

	seen := map[string]bool{}

	for _, g := range r.Groups {
		if g.State != "on" && g.State != "off" || g.Why == "" || len(g.Rules) == 0 {
			problems = append(problems, fmt.Errorf("%s: group %v needs state on or off, a why and rules", file, g.Rules))
		}

		for _, rule := range g.Rules {
			if seen[rule] {
				problems = append(problems, fmt.Errorf("%s: %s is decided twice", file, rule))
			}

			seen[rule] = true
		}
	}

	for rule := range r.Settings {
		if !slices.Contains(r.On(), rule) {
			problems = append(problems, fmt.Errorf("%s: settings for %s, which is not on", file, rule))
		}
	}

	return problems
}

// Engines returns the engines a project can name.
func Engines() []string { return []string{"opentofu", "terraform"} }

// Rules returns every rule the ruleset decides.
func (r *Ruleset) Rules() []string {
	var rules []string
	for _, g := range r.Groups {
		rules = append(rules, g.Rules...)
	}

	slices.Sort(rules)

	return rules
}

// On returns the rules the ruleset turns on.
func (r *Ruleset) On() []string {
	var rules []string

	for _, g := range r.Groups {
		if g.State == "on" {
			rules = append(rules, g.Rules...)
		}
	}

	slices.Sort(rules)

	return rules
}
