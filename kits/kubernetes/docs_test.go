package kubernetes

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs: the template reports each bad example of RULES.md, by its own
// check alone, and no good one. One project holds them all, in a folder each.
func TestDocs(t *testing.T) {
	t.Parallel()

	var checks []string
	for _, d := range load(t).Own {
		if d.State == stateOn {
			checks = append(checks, d.Name)
		}
	}

	examples := ruledocs.Read(t, checks, map[string]string{"yaml": "app.yaml"})
	deploy := filepath.Join(project(t, "clean"), "deploy")

	var charts, manifests []string

	for _, e := range examples {
		if _, isChart := e.Files["Chart.yaml"]; isChart {
			charts = append(charts, e.Name)
			completeChart(e)
		} else if _, isInside := e.Files["shop/Chart.yaml"]; isInside {
			charts = append(charts, e.Name+"/shop")
		} else {
			manifests = append(manifests, e.Name)
		}

		e.Write(t, filepath.Join(deploy, e.Name))
	}

	setDirs(t, filepath.Join(deploy, "kubernetes_test.go"), charts, manifests)

	reports := map[string][]string{}

	for _, line := range goTest(t, filepath.Dir(deploy)) {
		for _, check := range checks {
			if strings.Contains(line, ": "+check+": ") {
				name, _, _ := strings.Cut(strings.TrimPrefix(strings.TrimPrefix(line, "go test "), "TestKubernetes: "), ":")
				name, _, _ = strings.Cut(name, "/")
				reports[name] = append(reports[name], check)
			}
		}
	}

	for _, e := range examples {
		if !slices.Equal(reports[e.Name], e.Want) {
			t.Errorf("%s: got %v, want %v", e.Name, reports[e.Name], e.Want)
		}
	}
}

func TestRuleSeverity(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("RULES.md")
	if err != nil {
		t.Fatal(err)
	}

	for _, d := range load(t).Own {
		if d.State != stateOn {
			continue
		}

		section := regexp.MustCompile(`(?m)^## ` + regexp.QuoteMeta(d.Name) + `

\*\*Severity:\*\* (🔴 Critical|🟠 High|🟡 Medium|⚪ Low)$`)
		if !section.Match(data) {
			t.Errorf("%s: missing severity", d.Name)
		}
	}
}

// completeChart adds what the example leaves out: the schema, unless the
// example is about it, and the vendored dependency.
func completeChart(e ruledocs.Example) {
	if e.Rule == "values-schema" {
		return
	}

	e.Files["values.schema.json"] = `{"additionalProperties": false, "properties": {"global": {}, "redis": {}}}`
	e.Files["charts/redis/Chart.yaml"] = "apiVersion: v2\nname: redis\nversion: 21.2.6\ntype: library\n"
}

// setDirs writes the folders to check into the copied template, as a project
// does.
func setDirs(t *testing.T, file string, charts, manifests []string) {
	t.Helper()

	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}

	for name, dirs := range map[string][]string{"chartDirs": charts, "manifestDirs": manifests} {
		list := regexp.MustCompile(`(?m)^\t` + name + ` = .*$`)
		data = list.ReplaceAll(data, fmt.Appendf(nil, "\t%s = %#v", name, dirs))
	}

	if err = os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
}
