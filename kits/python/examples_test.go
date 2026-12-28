package python

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// block is an example in the documentation of a rule.
var block = regexp.MustCompile("(?m)^```(?:python|py|pyi).*\n((?:.*\n)*?)```")

// documented asks a tool for the examples in its rules' own documentation.
func documented(t *testing.T, tool string, args ...string) map[string][]string {
	t.Helper()

	examples := map[string][]string{}

	for rule, text := range toolRules(t, tool, args...) {
		for _, m := range block.FindAllStringSubmatch(text, -1) {
			examples[rule] = append(examples[rule], m[1])
		}
	}

	return examples
}

// TestRulesThatAreOnReport: the profile reports each rule that is on in the
// example of the rule's own documentation, or in a flagged fixture. So a rule
// that a setting turns off, or that can't fire at the kit's Python release,
// is not one that the kit counts on.
func TestRulesThatAreOnReport(t *testing.T) {
	t.Parallel()

	k := load(t)
	files := map[string]string{}

	for tool, examples := range map[string]map[string][]string{
		"ruff": documented(t, "ruff", "rule", "--all"),
		"ty":   documented(t, "ty", "explain", "rule"),
	} {
		on := k.RuffOn("service")
		if tool == "ty" {
			on = k.TyOn()
		}

		for _, rule := range on {
			for i, code := range examples[rule] {
				files[fmt.Sprintf("%s/%s/example_%d.py", tool, strings.ReplaceAll(rule, "-", "_"), i)] = code
			}
		}
	}

	dir := project(t, "service", files)
	reported := map[string]bool{}

	for _, f := range slices.Concat(ruff(t, dir), ty(t, dir)) {
		if folder := strings.Split(f.file, "/"); len(folder) > 1 && folder[1] == strings.ReplaceAll(f.rule, "-", "_") {
			reported[f.rule] = true
		}
	}

	var wanted []finding
	for _, f := range fixtures(t, "flagged") {
		wanted = append(wanted, f.want...)
	}

	for _, p := range projects {
		wanted = append(wanted, p.want...)
	}

	for _, u := range unread {
		wanted = append(wanted, u.want)
	}

	for _, f := range wanted {
		reported[f.rule] = true
	}

	for _, rule := range slices.Concat(k.RuffOn("service"), k.TyOn(), k.OwnOn()) {
		if !reported[rule] {
			t.Errorf("%s is on, and neither its documented example nor a flagged fixture is reported", rule)
		}
	}
}
