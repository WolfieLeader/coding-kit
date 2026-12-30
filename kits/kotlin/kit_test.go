package kotlin

import (
	"bytes"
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
		t.Fatalf("load the Kotlin kit: %v", err)
	}

	return k
}

// TestEveryDetektRuleIsDecided verifies detekt.yaml decides all 238 rules of
// detekt 2.0.0-alpha.8 recorded in testdata/rules/detekt.txt with matching defaults.
func TestEveryDetektRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)
	has := readRuleFile(t, "detekt.txt")

	decided := make(map[string]DetektRule, len(k.DetektRules))
	for _, r := range k.DetektRules {
		decided[r.Set+"/"+r.Name] = r
	}

	for key, meta := range has {
		r, ok := decided[key]
		if !ok {
			t.Errorf("detekt rule %q is not decided in detekt.yaml", key)
			continue
		}

		wantDefault := meta[0] == "true"
		if r.Default != wantDefault {
			t.Errorf("detekt rule %q: default is %t, detekt %s reports %t", key, r.Default, k.DetektVersion, wantDefault)
		}
	}

	for key := range decided {
		if _, ok := has[key]; !ok {
			t.Errorf("detekt rule %q is decided in detekt.yaml but missing from detekt %s", key, k.DetektVersion)
		}
	}
}

// TestEveryAndroidLintIssueIsDecided verifies android-lint.yaml matches
// testdata/rules/android-lint.txt (verified against AGP 9.5.3 / lint-checks 32.5.3).
func TestEveryAndroidLintIssueIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)
	has := readRuleFile(t, "android-lint.txt")

	decided := make(map[string]AndroidLintIssue, len(k.AndroidLintIssues))
	for _, issue := range k.AndroidLintIssues {
		decided[issue.ID] = issue
	}

	for id, meta := range has {
		issue, ok := decided[id]
		if !ok {
			t.Errorf("Android Lint issue %q is not decided in android-lint.yaml", id)
			continue
		}

		if len(meta) >= 2 && (issue.Category != meta[0] || issue.Default != meta[1]) {
			t.Errorf("Android Lint issue %q: yaml has (%s, %s), testdata has (%s, %s)",
				id, issue.Category, issue.Default, meta[0], meta[1])
		}
	}

	for id := range decided {
		if _, ok := has[id]; !ok {
			t.Errorf("Android Lint issue %q is decided in android-lint.yaml but missing from testdata/rules/android-lint.txt", id)
		}
	}
}

// TestRenderedFilesMatchYAML verifies all 5 profiles, LINTERS.md, and STACK.md
// match k.Render() byte-for-byte with zero drift or stray files.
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
			t.Errorf("missing generated file %s (run `go run ./kits/kotlin/cmd/render`): %v", rel, err)
			continue
		}

		if !bytes.Equal(got, expected) {
			t.Errorf("%s drifted from YAML sources; run `go run ./kits/kotlin/cmd/render`", rel)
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

// TestAntiSlopInvariants enforces the locked ownership and Do-NOT-Build guarantees
// across all 5 rendered profiles.
func TestAntiSlopInvariants(t *testing.T) {
	t.Parallel()

	noisyDisabled := []string{
		"IgnoredReturnValue",
		"MagicNumber",
		"MaxLineLength",
		"ReturnCount",
		"WildcardImport",
		"TooManyFunctions",
		"ComplexCondition",
		"ForbiddenComment",
	}

	for _, profile := range Profiles {
		detektPath := filepath.Join("profiles", profile, "detekt.yml")
		data, err := os.ReadFile(detektPath)
		if err != nil {
			t.Fatal(err)
		}

		text := string(data)
		if strings.Contains(text, "ktlint-wrapper") && !strings.Contains(text, "do not enable detekt-rules-ktlint-wrapper") {
			t.Errorf("%s must not enable detekt-rules-ktlint-wrapper", detektPath)
		}

		for _, rule := range noisyDisabled {
			wantBlock := "  " + rule + ":\n    active: false\n"
			if !strings.Contains(text, wantBlock) {
				t.Errorf("%s must disable %s (%q not found)", detektPath, rule, wantBlock)
			}
		}

		wantExitOutsideMain := profile != "cli"
		exitBlock := "  ExitOutsideMain:\n    active: " + boolStr(wantExitOutsideMain) + "\n"
		if !strings.Contains(text, exitBlock) {
			t.Errorf("%s: expected ExitOutsideMain active=%t", detektPath, wantExitOutsideMain)
		}

		hasPrintlnBan := strings.Contains(text, `"kotlin.io.println"`)
		if profile == "cli" && hasPrintlnBan {
			t.Errorf("%s: cli profile must allow kotlin.io.println", detektPath)
		}

		if profile != "cli" && !hasPrintlnBan {
			t.Errorf("%s: profile %q must ban kotlin.io.println", detektPath, profile)
		}

		compilerPath := filepath.Join("profiles", profile, "compiler.gradle.kts")
		compBytes, err := os.ReadFile(compilerPath)
		if err != nil {
			t.Fatal(err)
		}

		compText := string(compBytes)
		for _, flag := range []string{"getAllWarningsAsErrors", "-Xreturn-value-checker=full", "-Xconsistent-data-class-copy-visibility", "-Xjsr305=strict"} {
			if !strings.Contains(compText, flag) {
				t.Errorf("%s missing required compiler option %q", compilerPath, flag)
			}
		}

		hasExplicitAPI := strings.Contains(compText, `"explicitApi"`)
		if (profile == "library") != hasExplicitAPI {
			t.Errorf("%s: explicitApi presence=%t, want %t", compilerPath, hasExplicitAPI, profile == "library")
		}

		lintPath := filepath.Join("profiles", profile, "lint.xml")
		_, lintErr := os.Stat(lintPath)
		wantLint := slices.Contains(AndroidProfiles, profile)
		if wantLint && lintErr != nil {
			t.Errorf("Android profile %q missing %s", profile, lintPath)
		}

		if !wantLint && lintErr == nil {
			t.Errorf("non-Android profile %q must not have %s", profile, lintPath)
		}
	}
}

// TestToolsTSVParity holds decisions.yaml to the exact shared CLI releases
// pinned in kits/repo/tools/tools.tsv.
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

// TestOpengrepFixturesPass runs live `opengrep test` against opengrep/request-input.kt.
func TestOpengrepFixturesPass(t *testing.T) {
	t.Parallel()

	if _, err := exec.LookPath("opengrep"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("opengrep is required in CI")
		}

		t.Skip("opengrep not installed")
	}

	cmd := exec.CommandContext(t.Context(), "opengrep", "test", "--timeout=30", "opengrep")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("opengrep test failed: %v\n%s", err, string(out))
	}
}

// TestEveryAnalyzerRuleHasDocsAndNoCheckAnswer verifies all 34 custom Kotlin PSI
// rules have matching documentation pages and that check-answer is never duplicated.
func TestEveryAnalyzerRuleHasDocsAndNoCheckAnswer(t *testing.T) {
	t.Parallel()

	srcDir := filepath.Join("analyzers", "src", "main", "kotlin", "dev", "codingkit", "kotlin")
	ruleFiles := []string{"CoreRules.kt", "ServerSqlRules.kt", "ServerWebRules.kt", "MobileNativeRules.kt"}
	nameRe := regexp.MustCompile(`name\s*=\s*"([a-z0-9-]+)"`)

	var rules []string
	for _, f := range ruleFiles {
		data, err := os.ReadFile(filepath.Join(srcDir, f))
		if err != nil {
			t.Fatalf("read %s: %v", f, err)
		}

		for _, m := range nameRe.FindAllStringSubmatch(string(data), -1) {
			rules = append(rules, m[1])
		}
	}

	if len(rules) != 34 {
		t.Errorf("found %d custom analyzer rules, want 34: %v", len(rules), rules)
	}

	if slices.Contains(rules, "check-answer") {
		t.Errorf("custom analyzer must not duplicate check-answer (owned by kotlinc 2.5 -Xreturn-value-checker=full)")
	}

	readmeBytes, err := os.ReadFile(filepath.Join("analyzers", "docs", "README.md"))
	if err != nil {
		t.Fatal(err)
	}

	readme := string(readmeBytes)

	for _, rule := range rules {
		docPath := filepath.Join("analyzers", "docs", rule+".md")
		if _, err := os.Stat(docPath); err != nil {
			t.Errorf("missing analyzer doc %s", docPath)
		}

		if !strings.Contains(readme, "("+rule+".md)") {
			t.Errorf("analyzers/docs/README.md missing link to %s.md", rule)
		}
	}
}

// TestTemplatesScriptsAndDocsHardening locks in fixes for detekt CLI/Gradle
// invocation, starter build compilation, codegen checks, case-insensitive
// PROFILE handling, tar ownership hygiene, and honest release/boundary docs.
func TestTemplatesScriptsAndDocsHardening(t *testing.T) {
	t.Parallel()

	makefileBytes, err := os.ReadFile(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	makefile := string(makefileBytes)
	if strings.Contains(makefile, "--build-upon-default-config=false") {
		t.Error("templates/Makefile must not pass a value to boolean flag --build-upon-default-config")
	}

	for _, want := range []string{
		"PROFILE_LC",
		"DETEKT_TASK",
		"detektMain",
		"--analysis-mode=full",
		"CODEGEN_CMD",
		"CODEGEN_DIR",
		"git status --porcelain",
		"required in CI",
	} {
		if !strings.Contains(makefile, want) {
			t.Errorf("templates/Makefile missing %q", want)
		}
	}

	gradleBytes, err := os.ReadFile(filepath.Join("templates", "gradle", "build.gradle.kts"))
	if err != nil {
		t.Fatal(err)
	}

	gradleText := string(gradleBytes)
	if !strings.Contains(gradleText, "repositories {") || !strings.Contains(gradleText, "mavenCentral()") {
		t.Error("templates/gradle/build.gradle.kts must declare repositories { mavenCentral() }")
	}

	scriptBytes, err := os.ReadFile(filepath.Join("scripts", "install-jdk-kotlin.sh"))
	if err != nil {
		t.Fatal(err)
	}

	if !strings.Contains(string(scriptBytes), "tar --no-same-owner -xzf") {
		t.Error("scripts/install-jdk-kotlin.sh must pass --no-same-owner to tar")
	}

	analyzerReadmeBytes, err := os.ReadFile(filepath.Join("analyzers", "README.md"))
	if err != nil {
		t.Fatal(err)
	}

	if strings.Contains(strings.ToLower(string(analyzerReadmeBytes)), "signed github release") {
		t.Error("analyzers/README.md must not claim an unshipped signed GitHub Release")
	}

	kitReadmeBytes, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	if strings.Contains(strings.ToLower(string(kitReadmeBytes)), "non-overlapping") {
		t.Error("README.md must document Android Lint overlaps honestly instead of claiming non-overlapping layers")
	}

	for _, profile := range Profiles {
		detektBytes, err := os.ReadFile(filepath.Join("profiles", profile, "detekt.yml"))
		if err != nil {
			t.Fatal(err)
		}

		detektText := string(detektBytes)
		for _, want := range []string{
			`"all"`, `"detekt:all"`, `"potential-bugs"`, `"ForbiddenSuppress"`, `"detekt:UnsafeCallOnNullableType"`,
			`"standard-library"`, `"potential-bugs:UnsafeCallOnNullableType"`, `"detekt.potential-bugs:UnsafeCallOnNullableType"`,
			`"detekt:potential-bugs.UnsafeCallOnNullableType"`, `"detekt:coroutines"`,
			`"CAST_NEVER_SUCCEEDS"`, `"cast_never_succeeds"`, `"warnings"`, "  UnsafeCast:\n    active: true\n    aliases: []\n",
		} {
			if !strings.Contains(detektText, want) {
				t.Errorf("profiles/%s/detekt.yml ForbiddenSuppress missing %s", profile, want)
			}
		}

		compBytes, err := os.ReadFile(filepath.Join("profiles", profile, "compiler.gradle.kts"))
		if err != nil {
			t.Fatal(err)
		}

		compText := string(compBytes)
		for _, want := range []string{"JavaPluginExtension", "getCompilerOptions", "getJvmTarget", "findByName(\"android\")", "getCompileOptions", "setSourceCompatibility", "setTargetCompatibility"} {
			if !strings.Contains(compText, want) {
				t.Errorf("profiles/%s/compiler.gradle.kts missing %q", profile, want)
			}
		}

		if strings.Contains(compText, "@Suppress") {
			t.Errorf("profiles/%s/compiler.gradle.kts must not use @Suppress", profile)
		}

		if profile == "native-module" && !strings.Contains(compText, `"--porcelain"`) {
			t.Error("profiles/native-module/compiler.gradle.kts must check git status --porcelain")
		}
	}
}

// TestQuickStartCopies runs the README's copy commands in an empty repository,
// where neither config/detekt nor gradle exists yet.
func TestQuickStartCopies(t *testing.T) {
	t.Parallel()

	readme, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	_, after, _ := strings.Cut(string(readme), "2. **Copy a profile**")
	_, after, _ = strings.Cut(after, "```sh\n")

	script, _, found := strings.Cut(after, "```")
	if !found {
		t.Fatal("README.md has no copy commands under step 2")
	}

	kits, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	if err := os.Symlink(kits, filepath.Join(dir, "kits")); err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), "sh", "-eu", "-c", script)
	cmd.Dir = dir

	if out, err := cmd.CombinedOutput(); err != nil {
		t.Errorf("the README's copy commands fail in an empty repository: %v\n%s", err, out)
	}
}

func readRuleFile(t *testing.T, name string) map[string][]string {
	t.Helper()

	data, err := os.ReadFile(filepath.Join("testdata", "rules", name))
	if err != nil {
		t.Fatalf("read testdata/rules/%s: %v", name, err)
	}

	out := map[string][]string{}

	for line := range strings.Lines(string(data)) {
		fields := strings.Fields(line)
		if len(fields) >= 2 {
			out[fields[0]] = fields[1:]
		}
	}

	return out
}

func boolStr(v bool) string {
	if v {
		return "true"
	}

	return "false"
}
