package swift

import (
	"bytes"
	"encoding/json/v2"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the Swift kit: %v", err)
	}

	return k
}

// TestEverySwiftLintRuleIsDecided compares swiftlint.yaml against the recorded
// SwiftLint 0.65.1 rule list in testdata/rules/swiftlint.txt (and live swiftlint when installed).
func TestEverySwiftLintRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)
	recorded := readSwiftLintRuleFile(t, filepath.Join("testdata", "rules", "swiftlint.txt"))
	checkSwiftLintMetadata(t, k, recorded)

	if bin, err := exec.LookPath("swiftlint"); err == nil {
		verOut, err := exec.CommandContext(t.Context(), bin, "version").Output()
		if err != nil {
			t.Fatalf("swiftlint version: %v", err)
		}

		if got := strings.TrimSpace(string(verOut)); got != k.SwiftLintVersion {
			t.Fatalf("installed swiftlint %q does not match pinned %s", got, k.SwiftLintVersion)
		}

		rulesOut, err := exec.CommandContext(t.Context(), bin, "rules").Output()
		if err != nil {
			t.Fatalf("swiftlint rules: %v", err)
		}

		checkSwiftLintMetadata(t, k, parseSwiftLintRulesTable(string(rulesOut)))
	}
}

type swiftLintMeta struct {
	optIn          bool
	correctable    bool
	defaultEnabled bool
	kind           string
	analyzer       bool
	usesSourceKit  bool
}

func readSwiftLintRuleFile(t *testing.T, path string) map[string]swiftLintMeta {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}

	out := map[string]swiftLintMeta{}

	for line := range strings.Lines(string(data)) {
		fields := strings.Fields(line)
		if len(fields) != 7 {
			continue
		}

		out[fields[0]] = swiftLintMeta{
			optIn:          fields[1] == "yes",
			correctable:    fields[2] == "yes",
			defaultEnabled: fields[3] == "yes",
			kind:           fields[4],
			analyzer:       fields[5] == "yes",
			usesSourceKit:  fields[6] == "yes",
		}
	}

	if len(out) == 0 {
		t.Fatalf("%s holds no rules", path)
	}

	return out
}

func parseSwiftLintRulesTable(table string) map[string]swiftLintMeta {
	out := map[string]swiftLintMeta{}

	for line := range strings.Lines(table) {
		if !strings.HasPrefix(line, "|") {
			continue
		}

		parts := strings.Split(line, "|")
		if len(parts) < 8 {
			continue
		}

		id := strings.TrimSpace(parts[1])
		if id == "" || id == "identifier" {
			continue
		}

		out[id] = swiftLintMeta{
			optIn:          strings.TrimSpace(parts[2]) == "yes",
			correctable:    strings.TrimSpace(parts[3]) == "yes",
			defaultEnabled: strings.TrimSpace(parts[4]) == "yes",
			kind:           strings.TrimSpace(parts[5]),
			analyzer:       strings.TrimSpace(parts[6]) == "yes",
			usesSourceKit:  strings.TrimSpace(parts[7]) == "yes",
		}
	}

	return out
}

func checkSwiftLintMetadata(t *testing.T, k *Kit, actual map[string]swiftLintMeta) {
	t.Helper()

	decided := make(map[string]SwiftLintRule, len(k.SwiftLintRules))
	for _, r := range k.SwiftLintRules {
		decided[r.Name] = r
	}

	for name, meta := range actual {
		r, ok := decided[name]
		if !ok {
			t.Errorf("SwiftLint rule %q is not decided in swiftlint.yaml", name)

			continue
		}

		if r.OptIn != meta.optIn || r.Correctable != meta.correctable ||
			r.DefaultEnabled != meta.defaultEnabled || r.Kind != meta.kind ||
			r.Analyzer != meta.analyzer || r.UsesSourceKit != meta.usesSourceKit {
			t.Errorf("SwiftLint rule %q metadata mismatch: yaml=(optIn=%v,corr=%v,def=%v,kind=%s,ana=%v,sk=%v) tool=(%v,%v,%v,%s,%v,%v)",
				name, r.OptIn, r.Correctable, r.DefaultEnabled, r.Kind, r.Analyzer, r.UsesSourceKit,
				meta.optIn, meta.correctable, meta.defaultEnabled, meta.kind, meta.analyzer, meta.usesSourceKit)
		}
	}

	for name := range decided {
		if _, ok := actual[name]; !ok {
			t.Errorf("SwiftLint rule %q is in swiftlint.yaml but missing from SwiftLint %s", name, k.SwiftLintVersion)
		}
	}
}

// TestRenderedFilesMatchYAML verifies that profiles/, LINTERS.md, and STACK.md
// match k.Render() byte-for-byte with no drift or stale files.
func TestRenderedFilesMatchYAML(t *testing.T) {
	t.Parallel()

	k := load(t)
	want, err := k.Render()
	if err != nil {
		t.Fatalf("render kit: %v", err)
	}

	for rel, expected := range want {
		got, err := os.ReadFile(rel)
		if err != nil {
			t.Errorf("missing generated file %s (run `go run ./kits/swift/cmd/render`): %v", rel, err)

			continue
		}

		if !bytes.Equal(got, expected) {
			t.Errorf("%s drifted from YAML sources; run `go run ./kits/swift/cmd/render`", rel)
		}
	}

	err = filepath.WalkDir("profiles", func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil || d.IsDir() {
			return walkErr
		}

		if _, ok := want[path]; !ok {
			t.Errorf("unexpected file %s under profiles/", path)
		}

		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// TestSwiftFormatRulesAllDisabled guarantees swift format runs formatting-only
// with all 43 lint rules explicitly set to false across every profile and template.
func TestSwiftFormatRulesAllDisabled(t *testing.T) {
	t.Parallel()

	paths := []string{filepath.Join("templates", "swift-format.json")}
	for _, p := range Profiles {
		paths = append(paths, filepath.Join("profiles", p, "swift-format.json"))
	}

	for _, path := range paths {
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}

		var parsed struct {
			Rules map[string]bool `json:"rules"`
		}
		if err := json.Unmarshal(data, &parsed); err != nil {
			t.Fatalf("parse %s: %v", path, err)
		}

		if len(parsed.Rules) != len(swiftFormatRules) {
			t.Errorf("%s has %d rules, want %d", path, len(parsed.Rules), len(swiftFormatRules))
		}

		for name, enabled := range parsed.Rules {
			if enabled {
				t.Errorf("%s enables swift-format lint rule %q; swift format must remain formatting-only", path, name)
			}
		}
	}
}

// TestNoForbiddenOrSourceKitSwiftLintRules verifies noisy taste rules, rules
// owned by coding-kit-swift, and SourceKit rules are never enabled.
func TestNoForbiddenOrSourceKitSwiftLintRules(t *testing.T) {
	t.Parallel()

	k := load(t)
	mustBeOff := []string{
		"invisible_character",
		"empty_xctest_method",
		"explicit_type_interface",
		"explicit_acl",
		"no_magic_numbers",
		"sorted_imports",
		"type_body_length",
		"file_length",
		"statement_position",
	}

	for _, r := range k.SwiftLintRules {
		if r.State == stateOn && slices.Contains(mustBeOff, r.Name) {
			t.Errorf("SwiftLint rule %q must stay off", r.Name)
		}

		if r.State == stateOn && (r.UsesSourceKit || r.Analyzer) {
			t.Errorf("SourceKit/analyzer rule %q must stay off in default profiles", r.Name)
		}
	}
}

// TestToolsTSVParity checks shared tool versions against kits/repo/tools/tools.tsv.
func TestToolsTSVParity(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("..", "repo", "tools", "tools.tsv"))
	if err != nil {
		t.Fatalf("read tools.tsv: %v", err)
	}

	pinned := map[string]string{}

	for line := range strings.Lines(string(data)) {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		fields := strings.Split(line, "\t")
		if len(fields) >= 2 {
			pinned[fields[0]] = fields[1]
		}
	}

	for tool, want := range map[string]string{
		"opengrep":    k.Decisions.Opengrep,
		"osv-scanner": k.Decisions.OsvScanner,
	} {
		if got := pinned[tool]; got != want {
			t.Errorf("tools.tsv pins %s=%q, want decisions.yaml %q", tool, got, want)
		}
	}
}

// TestEveryOwnCheckInOpengrep ensures checks.yaml and opengrep/request-input.yaml
// declare the exact same 6 rule IDs.
func TestEveryOwnCheckInOpengrep(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	re := regexp.MustCompile(`(?m)^\s*-\s+id:\s+([a-z0-9-]+)\s*$`)

	var inOpengrep []string
	for _, m := range re.FindAllStringSubmatch(string(data), -1) {
		inOpengrep = append(inOpengrep, m[1])
	}

	slices.Sort(inOpengrep)

	want := NamedChecks(k.Own, stateOn)
	if !slices.Equal(inOpengrep, want) {
		t.Errorf("opengrep/request-input.yaml defines %v, want checks.yaml %v", inOpengrep, want)
	}
}

// TestAnalyzerDocsAndManifestParity ensures all 35 coding-kit-swift rules have
// docs pages, docs/README.md links, and Package.swift pins swift-syntax to decisions.yaml.
func TestAnalyzerDocsAndManifestParity(t *testing.T) {
	t.Parallel()

	k := load(t)

	allRulesMap := map[string]bool{}
	for _, p := range Profiles {
		for _, r := range AnalyzerRulesFor(p) {
			allRulesMap[r] = true
		}
	}

	if len(allRulesMap) != 35 {
		t.Fatalf("expected 35 unique analyzer rules across profiles, got %d", len(allRulesMap))
	}

	docsIndex, err := os.ReadFile(filepath.Join("analyzers", "docs", "README.md"))
	if err != nil {
		t.Fatalf("read analyzers/docs/README.md: %v", err)
	}

	for rule := range allRulesMap {
		docPath := filepath.Join("analyzers", "docs", rule+".md")
		if _, err := os.Stat(docPath); err != nil {
			t.Errorf("missing analyzer doc page %s", docPath)
		}

		if !strings.Contains(string(docsIndex), "("+rule+".md)") {
			t.Errorf("analyzers/docs/README.md does not link to %s.md", rule)
		}
	}

	pkgSwift, err := os.ReadFile(filepath.Join("analyzers", "Package.swift"))
	if err != nil {
		t.Fatalf("read analyzers/Package.swift: %v", err)
	}

	wantPin := `exact: "` + k.Decisions.SwiftSyntax + `"`
	if !strings.Contains(string(pkgSwift), wantPin) {
		t.Errorf("analyzers/Package.swift does not pin swift-syntax with %s", wantPin)
	}
}

// TestInstallScriptPinsSwiftVersionAndChecksums verifies scripts/install-swift.sh
// matches decisions.yaml and contains 64-character SHA-256 digests.
func TestInstallScriptPinsSwiftVersionAndChecksums(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("scripts", "install-swift.sh"))
	if err != nil {
		t.Fatalf("read scripts/install-swift.sh: %v", err)
	}

	text := string(data)
	if !strings.Contains(text, "version="+k.Decisions.Swift) {
		t.Errorf("scripts/install-swift.sh does not pin version=%s", k.Decisions.Swift)
	}

	sumRe := regexp.MustCompile(`(?m)^\s*sum=([0-9a-f]{64})\s*$`)
	matches := sumRe.FindAllStringSubmatch(text, -1)
	if len(matches) < 7 {
		t.Errorf("scripts/install-swift.sh has %d verified SHA-256 sums, want at least 7", len(matches))
	}
}
