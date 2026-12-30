// Package kotlin holds the Kotlin kit's decisions: pinned Kotlin 2.5.0, JDK 25,
// Gradle 9.9.4, AGP 9.5.3, detekt 2.0.0-alpha.8, ktlint 2.0.0, and companion CLI
// versions; all 238 detekt rules and Android Lint issues decided with reasons;
// one pick per job; and the kit's 6 Opengrep checks. It renders the copyable
// profile configs under profiles/{service,mobile,native-module,library,cli}/ as
// well as LINTERS.md and STACK.md.
package kotlin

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

// AndroidProfiles lists the profiles that render Android Lint lint.xml.
var AndroidProfiles = []string{"mobile", "native-module"}

// DetektRuleSets lists the 10 built-in rule sets of detekt 2.0.0-alpha.8 in order.
var DetektRuleSets = []string{
	"comments",
	"complexity",
	"coroutines",
	"empty-blocks",
	"exceptions",
	"naming",
	"performance",
	"potential-bugs",
	"standard-library",
	"style",
}

//go:embed decisions.yaml detekt.yaml android-lint.yaml picks.yaml checks.yaml
var embedded embed.FS

// Decisions pins the Kotlin toolchain and companion CLI releases.
type Decisions struct {
	Kotlin               string `yaml:"kotlin"`
	JDK                  string `yaml:"jdk"`
	JDKRelease           string `yaml:"jdk_release"`
	JVMTarget            string `yaml:"jvm_target"`
	Gradle               string `yaml:"gradle"`
	AGP                  string `yaml:"agp"`
	AndroidLint          string `yaml:"android_lint"`
	Detekt               string `yaml:"detekt"`
	DetektUpgradeTrigger string `yaml:"detekt_upgrade_trigger"`
	Ktlint               string `yaml:"ktlint"`
	Opengrep             string `yaml:"opengrep"`
	OsvScanner           string `yaml:"osv-scanner"`
}

// DetektRule is the decision on one built-in detekt 2.0.0-alpha.8 rule.
type DetektRule struct {
	Set     string         `yaml:"set"`
	Name    string         `yaml:"name"`
	Default bool           `yaml:"default"`
	State   string         `yaml:"state"`
	Layers  []string       `yaml:"layers,omitempty"`
	Config  map[string]any `yaml:"config,omitempty"`
	Why     string         `yaml:"why"`
}

// AndroidLintIssue is the decision on one Android Lint (AGP 9.5.3 / lint-checks 32.5.3) issue ID.
type AndroidLintIssue struct {
	ID       string   `yaml:"id"`
	Category string   `yaml:"category"`
	Default  string   `yaml:"default"`
	Severity string   `yaml:"severity"`
	Layers   []string `yaml:"layers,omitempty"`
	Why      string   `yaml:"why"`
}

// ForbiddenItem is one import or method entry rendered into detekt ForbiddenImport/ForbiddenMethodCall.
type ForbiddenItem struct {
	Value  string `yaml:"value"`
	Reason string `yaml:"reason"`
}

// Pick is one ecosystem choice and the detekt bans that hold it.
type Pick struct {
	ID               string          `yaml:"id"`
	Job              string          `yaml:"job"`
	Use              string          `yaml:"use"`
	Why              string          `yaml:"why"`
	ForbiddenImports []ForbiddenItem `yaml:"forbidden_imports,omitempty"`
	ForbiddenMethods []ForbiddenItem `yaml:"forbidden_methods,omitempty"`
	Layers           []string        `yaml:"layers,omitempty"`
}

// Check is one of the kit's own Opengrep checks.
type Check struct {
	Rule     string `yaml:"rule"`
	Severity string `yaml:"severity"`
	State    string `yaml:"state"`
	Why      string `yaml:"why"`
}

// Kit holds every validated decision of the Kotlin kit.
type Kit struct {
	Decisions         Decisions
	DetektVersion     string
	DetektRules       []DetektRule
	AndroidLintAGP    string
	AndroidLintChecks string
	AndroidLintIssues []AndroidLintIssue
	Picks             []Pick
	Own               []Check
}

type (
	detektFile struct {
		Detekt string       `yaml:"detekt"`
		Rules  []DetektRule `yaml:"rules"`
	}
	androidLintFile struct {
		AGP        string             `yaml:"agp"`
		LintChecks string             `yaml:"lint_checks"`
		Issues     []AndroidLintIssue `yaml:"issues"`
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
		dec         Decisions
		detekt      detektFile
		androidLint androidLintFile
		picks       picksFile
		checks      checksFile
	)

	problems := []error{
		decodeEmbedded("decisions.yaml", &dec),
		decodeEmbedded("detekt.yaml", &detekt),
		decodeEmbedded("android-lint.yaml", &androidLint),
		decodeEmbedded("picks.yaml", &picks),
		decodeEmbedded("checks.yaml", &checks),
	}
	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k := &Kit{
		Decisions:         dec,
		DetektVersion:     detekt.Detekt,
		DetektRules:       detekt.Rules,
		AndroidLintAGP:    androidLint.AGP,
		AndroidLintChecks: androidLint.LintChecks,
		AndroidLintIssues: androidLint.Issues,
		Picks:             picks.Picks,
		Own:               checks.Rules,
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

	for name, val := range map[string]string{
		"kotlin":                 k.Decisions.Kotlin,
		"jdk":                    k.Decisions.JDK,
		"jdk_release":            k.Decisions.JDKRelease,
		"jvm_target":             k.Decisions.JVMTarget,
		"gradle":                 k.Decisions.Gradle,
		"agp":                    k.Decisions.AGP,
		"android_lint":           k.Decisions.AndroidLint,
		"detekt":                 k.Decisions.Detekt,
		"detekt_upgrade_trigger": k.Decisions.DetektUpgradeTrigger,
		"ktlint":                 k.Decisions.Ktlint,
		"opengrep":               k.Decisions.Opengrep,
		"osv-scanner":            k.Decisions.OsvScanner,
	} {
		if strings.TrimSpace(val) == "" {
			fail("decisions.yaml: %s must be set", name)
		}
	}

	if !sentence(k.Decisions.DetektUpgradeTrigger) {
		fail("decisions.yaml: detekt_upgrade_trigger must be a sentence")
	}

	if k.DetektVersion != k.Decisions.Detekt {
		fail("detekt.yaml targets %q, want decisions.yaml detekt %q", k.DetektVersion, k.Decisions.Detekt)
	}

	if k.AndroidLintAGP != k.Decisions.AGP {
		fail("android-lint.yaml targets AGP %q, want decisions.yaml agp %q", k.AndroidLintAGP, k.Decisions.AGP)
	}

	if k.AndroidLintChecks != k.Decisions.AndroidLint {
		fail("android-lint.yaml targets lint-checks %q, want decisions.yaml android_lint %q", k.AndroidLintChecks, k.Decisions.AndroidLint)
	}

	problems = append(problems, checkDetektRules(k.DetektRules)...)
	problems = append(problems, checkAndroidLintIssues(k.AndroidLintIssues)...)
	problems = append(problems, checkPicks(k.Picks)...)
	problems = append(problems, checkOwn(k.Own)...)

	return errors.Join(problems...)
}

func checkDetektRules(rules []DetektRule) []error {
	var problems []error

	seen := map[string]bool{}

	for _, r := range rules {
		key := r.Set + "/" + r.Name
		if seen[key] {
			problems = append(problems, fmt.Errorf("detekt.yaml: %s is decided twice", key))
		}

		seen[key] = true

		if !slices.Contains(DetektRuleSets, r.Set) {
			problems = append(problems, fmt.Errorf("detekt.yaml: %s has unknown rule set %q", key, r.Set))
		}

		if r.Name == "" {
			problems = append(problems, fmt.Errorf("detekt.yaml: rule in set %q has empty name", r.Set))
		}

		if r.State != stateOn && r.State != stateOff {
			problems = append(problems, fmt.Errorf("detekt.yaml: %s has state %q, want on or off", key, r.State))
		}

		if err := checkLayers("detekt.yaml", key, r.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(r.Why) {
			problems = append(problems, fmt.Errorf("detekt.yaml: reason for %s is not a sentence", key))
		}
	}

	return problems
}

func checkAndroidLintIssues(issues []AndroidLintIssue) []error {
	var problems []error

	validSeverities := []string{"fatal", "error", "warning", "informational", "ignore"}
	validCats := []string{"security", "correctness", "performance", "usability", "accessibility", "compliance", "interoperability"}
	seen := map[string]bool{}

	for _, issue := range issues {
		if seen[issue.ID] {
			problems = append(problems, fmt.Errorf("android-lint.yaml: %s is decided twice", issue.ID))
		}

		seen[issue.ID] = true

		if !slices.Contains(validCats, issue.Category) {
			problems = append(problems, fmt.Errorf("android-lint.yaml: %s has invalid category %q", issue.ID, issue.Category))
		}

		if !slices.Contains(validSeverities, issue.Default) {
			problems = append(problems, fmt.Errorf("android-lint.yaml: %s has invalid default %q", issue.ID, issue.Default))
		}

		if !slices.Contains(validSeverities, issue.Severity) {
			problems = append(problems, fmt.Errorf("android-lint.yaml: %s has invalid severity %q", issue.ID, issue.Severity))
		}

		if len(issue.Layers) == 0 {
			problems = append(problems, fmt.Errorf("android-lint.yaml: %s must restrict layers to Android profiles", issue.ID))
		}

		for _, layer := range issue.Layers {
			if !slices.Contains(AndroidProfiles, layer) {
				problems = append(problems, fmt.Errorf("android-lint.yaml: %s has non-Android layer %q", issue.ID, layer))
			}
		}

		if !sentence(issue.Why) {
			problems = append(problems, fmt.Errorf("android-lint.yaml: reason for %s is not a sentence", issue.ID))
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

		for _, items := range [][]ForbiddenItem{p.ForbiddenImports, p.ForbiddenMethods} {
			for _, item := range items {
				if item.Value == "" || !sentence(item.Reason) {
					problems = append(problems, fmt.Errorf("picks.yaml: %s ban %q needs value and sentence reason", p.ID, item.Value))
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

// NamedChecks returns the sorted rule IDs of own Opengrep checks in the requested state.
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
