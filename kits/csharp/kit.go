// Package csharp holds the C#/.NET kit's decisions: pinned .NET 11.0.1 / SDK 11.0.101
// (C# 15) toolchain, every NetAnalyzers (CA*) and Meziantou.Analyzer (MA*) rule decided
// explicitly with a reason, one pick per job with BannedSymbols.txt bans, and the kit's
// 35 first-party Roslyn analyzers (CK0000-CK0034). It renders copyable profiles under
// profiles/{service,library,cli}/ plus LINTERS.md and STACK.md.
package csharp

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

// Profiles lists the rendered profile names in canonical order.
var Profiles = []string{"service", "library", "cli"}

// Generated documentation pages rendered alongside the profiles.
const (
	LintersPage = "LINTERS.md"
	StackPage   = "STACK.md"
)

//go:embed decisions.yaml netanalyzers.yaml meziantou.yaml picks.yaml checks.yaml
var embedded embed.FS

// Decisions pins the .NET toolchain, analyzer packages, and companion CLI releases.
type Decisions struct {
	Dotnet             string `yaml:"dotnet"`
	SDK                string `yaml:"sdk"`
	LTSDotnet          string `yaml:"lts-dotnet"`
	LTSSDK             string `yaml:"lts-sdk"`
	CSharp             string `yaml:"csharp"`
	NetAnalyzers       string `yaml:"netanalyzers"`
	Meziantou          string `yaml:"meziantou"`
	BannedAPIAnalyzers string `yaml:"banned-api-analyzers"`
	Roslyn             string `yaml:"roslyn"`
	CodingKitAnalyzers string `yaml:"coding-kit-analyzers"`
	OsvScanner         string `yaml:"osv-scanner"`
	Betterleaks        string `yaml:"betterleaks"`
	Actionlint         string `yaml:"actionlint"`
	Zizmor             string `yaml:"zizmor"`
}

// AnalyzerRule is the explicit decision on one upstream CA* or MA* rule.
type AnalyzerRule struct {
	ID       string   `yaml:"id"`
	Category string   `yaml:"category"`
	Default  string   `yaml:"default"`
	Severity string   `yaml:"severity"`
	Layers   []string `yaml:"layers,omitempty"`
	Why      string   `yaml:"why"`
}

// BannedSymbol is one DocID forbidden in BannedSymbols.txt (RS0030).
type BannedSymbol struct {
	Symbol string `yaml:"symbol"`
	Reason string `yaml:"reason"`
}

// Pick is one ecosystem choice and any BannedSymbols.txt entries enforcing it.
type Pick struct {
	ID            string         `yaml:"id"`
	Job           string         `yaml:"job"`
	Use           string         `yaml:"use"`
	Why           string         `yaml:"why"`
	BannedSymbols []BannedSymbol `yaml:"banned_symbols,omitempty"`
	Layers        []string       `yaml:"layers,omitempty"`
}

// OwnRule is one first-party Roslyn analyzer rule (CK0000-CK0034).
type OwnRule struct {
	ID        string   `yaml:"id"`
	Name      string   `yaml:"name"`
	Invariant string   `yaml:"invariant"`
	Category  string   `yaml:"category"`
	Severity  string   `yaml:"severity"`
	Level     string   `yaml:"level"`
	Replaces  []string `yaml:"replaces,omitempty"`
	Layers    []string `yaml:"layers,omitempty"`
	Why       string   `yaml:"why"`
}

// Kit holds every validated decision of the C#/.NET kit.
type Kit struct {
	Decisions           Decisions
	NetAnalyzersVersion string
	NetAnalyzers        []AnalyzerRule
	MeziantouVersion    string
	Meziantou           []AnalyzerRule
	Picks               []Pick
	OwnPackage          string
	OwnVersion          string
	Own                 []OwnRule
}

type (
	netAnalyzersFile struct {
		NetAnalyzers string         `yaml:"netanalyzers"`
		Rules        []AnalyzerRule `yaml:"rules"`
	}
	meziantouFile struct {
		Meziantou string         `yaml:"meziantou"`
		Rules     []AnalyzerRule `yaml:"rules"`
	}
	picksFile struct {
		Picks []Pick `yaml:"picks"`
	}
	checksFile struct {
		Package string    `yaml:"package"`
		Version string    `yaml:"version"`
		Rules   []OwnRule `yaml:"rules"`
	}
)

// Load reads every YAML decision file and validates its schema and invariants.
func Load() (*Kit, error) {
	var (
		dec    Decisions
		net    netAnalyzersFile
		mez    meziantouFile
		picks  picksFile
		checks checksFile
	)

	problems := []error{
		decodeEmbedded("decisions.yaml", &dec),
		decodeEmbedded("netanalyzers.yaml", &net),
		decodeEmbedded("meziantou.yaml", &mez),
		decodeEmbedded("picks.yaml", &picks),
		decodeEmbedded("checks.yaml", &checks),
	}
	if err := errors.Join(problems...); err != nil {
		return nil, err
	}

	k := &Kit{
		Decisions:           dec,
		NetAnalyzersVersion: net.NetAnalyzers,
		NetAnalyzers:        net.Rules,
		MeziantouVersion:    mez.Meziantou,
		Meziantou:           mez.Rules,
		Picks:               picks.Picks,
		OwnPackage:          checks.Package,
		OwnVersion:          checks.Version,
		Own:                 checks.Rules,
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
		"dotnet":               k.Decisions.Dotnet,
		"sdk":                  k.Decisions.SDK,
		"lts-dotnet":           k.Decisions.LTSDotnet,
		"lts-sdk":              k.Decisions.LTSSDK,
		"csharp":               k.Decisions.CSharp,
		"netanalyzers":         k.Decisions.NetAnalyzers,
		"meziantou":            k.Decisions.Meziantou,
		"banned-api-analyzers": k.Decisions.BannedAPIAnalyzers,
		"roslyn":               k.Decisions.Roslyn,
		"coding-kit-analyzers": k.Decisions.CodingKitAnalyzers,
		"osv-scanner":          k.Decisions.OsvScanner,
		"betterleaks":          k.Decisions.Betterleaks,
		"actionlint":           k.Decisions.Actionlint,
		"zizmor":               k.Decisions.Zizmor,
	} {
		if version == "" {
			fail("decisions.yaml: %s version is empty", name)
		}
	}

	if k.NetAnalyzersVersion != k.Decisions.NetAnalyzers {
		fail("netanalyzers.yaml targets %q, want decisions.yaml netanalyzers %q", k.NetAnalyzersVersion, k.Decisions.NetAnalyzers)
	}

	if k.MeziantouVersion != k.Decisions.Meziantou {
		fail("meziantou.yaml targets %q, want decisions.yaml meziantou %q", k.MeziantouVersion, k.Decisions.Meziantou)
	}

	if k.OwnVersion != k.Decisions.CodingKitAnalyzers {
		fail("checks.yaml targets %q, want decisions.yaml coding-kit-analyzers %q", k.OwnVersion, k.Decisions.CodingKitAnalyzers)
	}

	problems = append(problems, checkAnalyzerRules("netanalyzers.yaml", "CA", k.NetAnalyzers)...)
	problems = append(problems, checkAnalyzerRules("meziantou.yaml", "MA", k.Meziantou)...)
	problems = append(problems, checkPicks(k.Picks)...)
	problems = append(problems, checkOwn(k.Own)...)

	return errors.Join(problems...)
}

func checkAnalyzerRules(file, prefix string, rules []AnalyzerRule) []error {
	var problems []error

	validSeverities := []string{"none", "silent", "suggestion", "warning", "error"}
	seen := map[string]bool{}

	for _, r := range rules {
		if !strings.HasPrefix(r.ID, prefix) {
			problems = append(problems, fmt.Errorf("%s: rule %q does not start with %s", file, r.ID, prefix))
		}

		if seen[r.ID] {
			problems = append(problems, fmt.Errorf("%s: %s is decided twice", file, r.ID))
		}

		seen[r.ID] = true

		if r.Category == "" {
			problems = append(problems, fmt.Errorf("%s: %s has empty category", file, r.ID))
		}

		if !slices.Contains(validSeverities, r.Default) {
			problems = append(problems, fmt.Errorf("%s: %s has invalid default %q", file, r.ID, r.Default))
		}

		if !slices.Contains(validSeverities, r.Severity) {
			problems = append(problems, fmt.Errorf("%s: %s has invalid severity %q", file, r.ID, r.Severity))
		}

		if err := checkLayers(file, r.ID, r.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(r.Why) {
			problems = append(problems, fmt.Errorf("%s: reason for %s is not a sentence", file, r.ID))
		}
	}

	return problems
}

func checkPicks(picks []Pick) []error {
	var problems []error

	seen := map[string]bool{}
	seenSymbols := map[string]bool{}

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

		for _, s := range p.BannedSymbols {
			if s.Symbol == "" || !sentence(s.Reason) {
				problems = append(problems, fmt.Errorf("picks.yaml: %s banned symbol %q needs symbol and sentence reason", p.ID, s.Symbol))
			}

			if seenSymbols[s.Symbol] {
				problems = append(problems, fmt.Errorf("picks.yaml: banned symbol %q is listed twice", s.Symbol))
			}

			seenSymbols[s.Symbol] = true
		}
	}

	return problems
}

func checkOwn(rules []OwnRule) []error {
	var problems []error

	validSeverities := []string{"warning", "error"}
	validLevels := []string{"🔴 Critical", "🟠 High", "🟡 Medium", "⚪ Low"}
	seenID := map[string]bool{}
	seenName := map[string]bool{}

	for i, r := range rules {
		wantID := fmt.Sprintf("CK%04d", i)
		if r.ID != wantID {
			problems = append(problems, fmt.Errorf("checks.yaml: rule at index %d has id %q, want %q", i, r.ID, wantID))
		}

		if seenID[r.ID] {
			problems = append(problems, fmt.Errorf("checks.yaml: %s is declared twice", r.ID))
		}

		seenID[r.ID] = true

		if r.Name == "" || seenName[r.Name] {
			problems = append(problems, fmt.Errorf("checks.yaml: %s has empty or duplicate name %q", r.ID, r.Name))
		}

		seenName[r.Name] = true

		if r.Invariant == "" || r.Category == "" {
			problems = append(problems, fmt.Errorf("checks.yaml: %s must declare invariant and category", r.ID))
		}

		if !slices.Contains(validSeverities, r.Severity) {
			problems = append(problems, fmt.Errorf("checks.yaml: %s has invalid severity %q", r.ID, r.Severity))
		}

		if !slices.Contains(validLevels, r.Level) {
			problems = append(problems, fmt.Errorf("checks.yaml: %s has invalid level %q", r.ID, r.Level))
		}

		if err := checkLayers("checks.yaml", r.ID, r.Layers); err != nil {
			problems = append(problems, err)
		}

		if !sentence(r.Why) {
			problems = append(problems, fmt.Errorf("checks.yaml: reason for %s is not a sentence", r.ID))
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

func appliesTo(layers []string, profile string) bool {
	return len(layers) == 0 || slices.Contains(layers, profile)
}

func effectiveSeverity(r AnalyzerRule, profile string) string {
	if !appliesTo(r.Layers, profile) {
		return "none"
	}

	return r.Severity
}

func sentence(s string) bool {
	s = strings.TrimSpace(s)

	return strings.Contains(s, " ") && strings.HasSuffix(s, ".")
}
