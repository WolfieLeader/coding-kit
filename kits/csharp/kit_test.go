package csharp

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the C# kit: %v", err)
	}

	return k
}

func readFile(t *testing.T, path string) string {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}

	return string(data)
}

func readRuleFile(t *testing.T, name string) map[string][]string {
	t.Helper()

	data := readFile(t, filepath.Join("testdata", "rules", name))
	out := map[string][]string{}

	for line := range strings.Lines(data) {
		fields := strings.Fields(line)
		if len(fields) >= 3 {
			out[fields[0]] = fields[1:]
		}
	}

	return out
}

// TestEveryRuleIsDecided compares netanalyzers.yaml (324 CA rules) and meziantou.yaml
// (245 MA rules) against the recorded rule catalogs in testdata/rules/.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	checkRuleList(t, "netanalyzers.yaml", k.NetAnalyzers, readRuleFile(t, "netanalyzers.txt"))
	checkRuleList(t, "meziantou.yaml", k.Meziantou, readRuleFile(t, "meziantou.txt"))

	if len(k.NetAnalyzers) != 324 {
		t.Errorf("netanalyzers.yaml has %d rules, want 324", len(k.NetAnalyzers))
	}

	if len(k.Meziantou) != 245 {
		t.Errorf("meziantou.yaml has %d rules, want 245", len(k.Meziantou))
	}

	if len(k.Own) != 35 {
		t.Errorf("checks.yaml has %d first-party CK rules, want 35", len(k.Own))
	}
}

func checkRuleList(t *testing.T, file string, rules []AnalyzerRule, catalog map[string][]string) {
	t.Helper()

	decided := make(map[string]AnalyzerRule, len(rules))
	for _, r := range rules {
		decided[r.ID] = r
	}

	for id, meta := range catalog {
		r, ok := decided[id]
		if !ok {
			t.Errorf("%s: rule %q is not decided", file, id)

			continue
		}

		if r.Category != meta[0] || r.Default != meta[1] {
			t.Errorf("%s: %s has (%s, %s), catalog reports (%s, %s)", file, id, r.Category, r.Default, meta[0], meta[1])
		}
	}

	for id := range decided {
		if _, ok := catalog[id]; !ok {
			t.Errorf("%s: rule %q is decided but missing from testdata/rules catalog", file, id)
		}
	}
}

// TestRenderedProfilesMatchYAML verifies that profiles/{service,library,cli}/,
// LINTERS.md, and STACK.md match k.Render() byte-for-byte with zero drift.
func TestRenderedProfilesMatchYAML(t *testing.T) {
	t.Parallel()

	k := load(t)
	want := k.Render()

	for rel, expected := range want {
		got, err := os.ReadFile(rel)
		if err != nil {
			t.Errorf("missing generated file %s (run `go run ./kits/csharp/cmd/render`): %v", rel, err)

			continue
		}

		if !bytes.Equal(got, expected) {
			t.Errorf("%s drifted from YAML sources; run `go run ./kits/csharp/cmd/render`", rel)
		}
	}

	err := filepath.WalkDir("profiles", func(path string, d os.DirEntry, walkErr error) error {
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

// TestAntiSlopInvariants locks the blueprint constraints across all 3 profiles.
func TestAntiSlopInvariants(t *testing.T) {
	t.Parallel()

	k := load(t)

	// No Opengrep, Roslynator, or VSTHRD anywhere in profiles or templates.
	for _, path := range []string{
		"templates/Directory.Build.props",
		"templates/Directory.Packages.props",
		"templates/Makefile",
		"profiles/service/.editorconfig",
		"profiles/library/.editorconfig",
		"profiles/cli/.editorconfig",
	} {
		text := readFile(t, path)
		for _, forbidden := range []string{"Roslynator", "VSTHRD", "VisualStudio.Threading", "opengrep"} {
			if strings.Contains(strings.ToLower(text), strings.ToLower(forbidden)) {
				t.Errorf("%s must not reference %q", path, forbidden)
			}
		}
	}

	// Verify per-profile .editorconfig rules.
	mustBeOffEverywhere := []string{
		"CA2007", "CA5394", "MA0243", "CA5382", "CA5383", "CA5396",
		"CA3001", "CA3002", "CA3003", "CA3004", "CA3005", "CA3006",
		"CA3007", "CA3008", "CA3009", "CA3010", "CA3011", "CA3012",
	}

	for _, profile := range Profiles {
		ec := readFile(t, filepath.Join("profiles", profile, ".editorconfig"))
		props := readFile(t, filepath.Join("profiles", profile, "Directory.Build.props"))
		banned := readFile(t, filepath.Join("profiles", profile, "BannedSymbols.txt"))

		for _, id := range mustBeOffEverywhere {
			wantLine := fmt.Sprintf("dotnet_diagnostic.%s.severity = none", id)
			if !strings.Contains(ec, wantLine) {
				t.Errorf("profiles/%s/.editorconfig missing %q", profile, wantLine)
			}
		}

		for _, reqProp := range []string{
			"<Nullable>enable</Nullable>",
			"<TreatWarningsAsErrors>true</TreatWarningsAsErrors>",
			"<AnalysisMode>All</AnalysisMode>",
		} {
			if !strings.Contains(props, reqProp) {
				t.Errorf("profiles/%s/Directory.Build.props missing %q", profile, reqProp)
			}
		}

		for _, coreBan := range []string{
			"BinaryFormatter", "WebClient", "HttpWebRequest", "Thread.Abort",
		} {
			if !strings.Contains(banned, coreBan) {
				t.Errorf("profiles/%s/BannedSymbols.txt missing shared core ban %q", profile, coreBan)
			}
		}

		// CA5350 and CA5351 own weak algorithms, so a ban would report the same call twice.
		if strings.Contains(banned, "System.Security.Cryptography") {
			t.Errorf("profiles/%s/BannedSymbols.txt must leave weak crypto to CA5350 and CA5351", profile)
		}

		for _, id := range []string{"CA5350", "CA5351"} {
			if !strings.Contains(ec, fmt.Sprintf("dotnet_diagnostic.%s.severity = error", id)) {
				t.Errorf("profiles/%s/.editorconfig must report %s as an error", profile, id)
			}
		}
	}

	// Service-specific checks.
	svcEC := readFile(t, filepath.Join("profiles", "service", ".editorconfig"))
	for _, want := range []string{
		"dotnet_diagnostic.MA0004.severity = none",
		"dotnet_diagnostic.ASP0019.severity = warning",
		"dotnet_diagnostic.ASP0026.severity = error",
		"dotnet_diagnostic.ASP0028.severity = warning",
		"dotnet_diagnostic.EF1002.severity = error",
		"dotnet_diagnostic.EF1003.severity = error",
		"dotnet_diagnostic.MA0166.severity = warning",
		"dotnet_diagnostic.MA0167.severity = warning",
	} {
		if !strings.Contains(svcEC, want) {
			t.Errorf("profiles/service/.editorconfig missing %q", want)
		}
	}

	svcBanned := readFile(t, filepath.Join("profiles", "service", "BannedSymbols.txt"))
	for _, want := range []string{"Console.WriteLine", "Environment.Exit", "DateTime.Now", "DateTimeOffset.Now"} {
		if !strings.Contains(svcBanned, want) {
			t.Errorf("profiles/service/BannedSymbols.txt missing %q", want)
		}
	}

	// Library-specific checks.
	libEC := readFile(t, filepath.Join("profiles", "library", ".editorconfig"))
	for _, want := range []string{
		"dotnet_diagnostic.MA0004.severity = error",
		"dotnet_diagnostic.MA0056.severity = warning",
		"dotnet_diagnostic.CS1591.severity = warning",
		"dotnet_diagnostic.CA1000.severity = warning",
	} {
		if !strings.Contains(libEC, want) {
			t.Errorf("profiles/library/.editorconfig missing %q", want)
		}
	}

	if !strings.Contains(readFile(t, filepath.Join("profiles", "library", "Directory.Build.props")), "<GenerateDocumentationFile>true</GenerateDocumentationFile>") {
		t.Error("profiles/library/Directory.Build.props must enable GenerateDocumentationFile for CS1591")
	}

	// CLI-specific checks.
	cliEC := readFile(t, filepath.Join("profiles", "cli", ".editorconfig"))
	if !strings.Contains(cliEC, "dotnet_diagnostic.MA0004.severity = none") {
		t.Error("profiles/cli/.editorconfig must disable MA0004")
	}

	cliBanned := readFile(t, filepath.Join("profiles", "cli", "BannedSymbols.txt"))
	for _, allowed := range []string{"Console.Write", "Environment.Exit", "DateTime.Now"} {
		if strings.Contains(cliBanned, allowed) {
			t.Errorf("profiles/cli/BannedSymbols.txt must allow %q", allowed)
		}
	}

	// No CK* rule duplicates upstream-only tls-verify or weak-crypto.
	for _, r := range k.Own {
		if r.Invariant == "tls-verify" || r.Invariant == "weak-crypto" {
			t.Errorf("checks.yaml: %s must not duplicate upstream-only invariant %q", r.ID, r.Invariant)
		}
	}
}

// TestToolsTSVParity holds shared companion CLIs in decisions.yaml to exact parity
// with kits/repo/tools/tools.tsv.
func TestToolsTSVParity(t *testing.T) {
	t.Parallel()

	k := load(t)
	data := readFile(t, filepath.Join("..", "repo", "tools", "tools.tsv"))
	pinned := map[string]string{}

	for line := range strings.Lines(data) {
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
		"osv-scanner": k.Decisions.OsvScanner,
		"betterleaks": k.Decisions.Betterleaks,
		"actionlint":  k.Decisions.Actionlint,
		"zizmor":      k.Decisions.Zizmor,
	} {
		if got := pinned[tool]; got != want {
			t.Errorf("tools.tsv pins %s=%q, want decisions.yaml %q", tool, got, want)
		}
	}
}

// TestAnalyzersDocsAndTestsComplete ensures every CK0000-CK0034 rule in checks.yaml
// has a Roslyn DiagnosticAnalyzer source file, DiagnosticDescriptor, release entry,
// RULES.md section (with bad and good examples), analyzers/CHANGELOG.md entry, and unit test.
func TestAnalyzersDocsAndTestsComplete(t *testing.T) {
	t.Parallel()

	k := load(t)
	rulesDoc := readFile(t, "RULES.md")
	changelog := readFile(t, filepath.Join("analyzers", "CHANGELOG.md"))
	descriptors := readFile(t, filepath.Join("analyzers", "src", "CodingKit.Analyzers", "Diagnostics", "DiagnosticDescriptors.cs"))
	releases := readFile(t, filepath.Join("analyzers", "src", "CodingKit.Analyzers", "AnalyzerReleases.Shipped.md")) +
		readFile(t, filepath.Join("analyzers", "src", "CodingKit.Analyzers", "AnalyzerReleases.Unshipped.md"))

	if !strings.Contains(changelog, "## "+k.Decisions.CodingKitAnalyzers) {
		t.Errorf("analyzers/CHANGELOG.md missing section ## %s", k.Decisions.CodingKitAnalyzers)
	}

	testDir := filepath.Join("analyzers", "tests", "CodingKit.Analyzers.Tests")
	entries, err := os.ReadDir(testDir)
	if err != nil {
		t.Fatal(err)
	}

	var allTests strings.Builder
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), "Tests.cs") {
			allTests.WriteString(readFile(t, filepath.Join(testDir, e.Name())))
		}
	}

	testsText := allTests.String()

	ruleFiles, err := os.ReadDir(filepath.Join("analyzers", "src", "CodingKit.Analyzers", "Rules"))
	if err != nil {
		t.Fatal(err)
	}

	ruleFileNames := make([]string, 0, len(ruleFiles))
	for _, e := range ruleFiles {
		ruleFileNames = append(ruleFileNames, e.Name())
	}

	sections := strings.Split(rulesDoc, "\n## ")
	sectionByHeading := map[string]string{}

	for _, sec := range sections[1:] {
		heading, body, _ := strings.Cut(sec, "\n")
		sectionByHeading[strings.TrimSpace(heading)] = body
	}

	for _, r := range k.Own {
		if !strings.Contains(descriptors, `"`+r.ID+`"`) {
			t.Errorf("DiagnosticDescriptors.cs missing %s", r.ID)
		}

		if !strings.Contains(releases, r.ID+" |") {
			t.Errorf("AnalyzerReleases.Shipped.md and AnalyzerReleases.Unshipped.md miss %s", r.ID)
		}

		if !strings.Contains(changelog, r.ID) {
			t.Errorf("analyzers/CHANGELOG.md missing %s", r.ID)
		}

		if !strings.Contains(testsText, `"`+r.ID+`"`) {
			t.Errorf("CodingKit.Analyzers.Tests missing test asserting %s", r.ID)
		}

		hasSource := false
		for _, fn := range ruleFileNames {
			if strings.HasPrefix(fn, r.ID) && strings.HasSuffix(fn, "Analyzer.cs") {
				hasSource = true

				break
			}
		}

		if !hasSource {
			t.Errorf("Rules/ missing analyzer file starting with %s", r.ID)
		}

		body, ok := sectionByHeading[r.Name]
		if !ok {
			t.Errorf("RULES.md missing section ## %s", r.Name)

			continue
		}

		if !strings.Contains(body, "`"+r.ID+"`") {
			t.Errorf("RULES.md section %s missing ID %s", r.Name, r.ID)
		}

		if !strings.Contains(body, "❌") || !strings.Contains(body, "✅") {
			t.Errorf("RULES.md section %s must include both ❌ bad and ✅ good examples", r.Name)
		}
	}
}

// TestInstallScriptAndQuickStart verifies scripts/install-dotnet.sh matches decisions.yaml
// with 4 SHA-512 checksums and README.md copies every config file the Makefile expects.
func TestInstallScriptAndQuickStart(t *testing.T) {
	t.Parallel()

	k := load(t)
	script := readFile(t, filepath.Join("scripts", "install-dotnet.sh"))

	if !strings.Contains(script, "version="+k.Decisions.SDK) {
		t.Errorf("scripts/install-dotnet.sh does not pin version=%s", k.Decisions.SDK)
	}

	sums := regexp.MustCompile(`(?m)^\s*sum=([0-9a-f]{128})$`).FindAllStringSubmatch(script, -1)
	if len(sums) != 4 {
		t.Errorf("scripts/install-dotnet.sh has %d SHA-512 checksums, want 4 (linux/darwin x64/arm64)", len(sums))
	}

	// The archive's files belong to uid 2001, and tar keeps that owner when root unpacks it.
	if !strings.Contains(script, "tar --no-same-owner ") {
		t.Error("scripts/install-dotnet.sh must unpack with --no-same-owner")
	}

	readme := readFile(t, "README.md")
	for _, file := range []string{".editorconfig", "BannedSymbols.txt", "global.json", "Directory.Build.props", "Directory.Packages.props", ".betterleaks.toml"} {
		if !regexp.MustCompile(`(?m)^\s*cp \S+ ` + regexp.QuoteMeta(file) + `$`).MatchString(readme) {
			t.Errorf("README.md Quick start missing `cp ... %s`", file)
		}
	}
}
