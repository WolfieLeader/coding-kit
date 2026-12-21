// Package kubernetes holds the Kubernetes kit's decisions: every check of
// kube-linter, of the Pod Security Standards and of
// templates/kubernetes_test.go.tmpl, each on or off with its reason. The tests
// run the pinned tools and the template over the fixtures the way a project
// does.
package kubernetes

import (
	"bytes"
	_ "embed"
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

//go:embed decisions.yaml
var decisionsYAML []byte

// Decision is the kit's ruling on one check.
type Decision struct {
	Name  string `yaml:"name"`
	State string `yaml:"state"`
	Why   string `yaml:"why"`
}

// Schemas says where the vendored kubeconform schemas come from.
type Schemas struct {
	Repository string `yaml:"repository"`
	Commit     string `yaml:"commit"`
	Folder     string `yaml:"folder"`
	Archive    string `yaml:"archive"`
}

// Kit is the decisions file: the pinned releases and every check, on or off.
type Kit struct {
	Kubernetes  string     `yaml:"kubernetes"`
	Helm        string     `yaml:"helm"`
	Kubeconform string     `yaml:"kubeconform"`
	KubeLinter  string     `yaml:"kube-linter"`
	Schemas     Schemas    `yaml:"schemas"`
	Linter      []Decision `yaml:"kube-linter-checks"`
	PodSecurity []Decision `yaml:"pod-security"`
	Own         []Decision `yaml:"kit"`
}

// Load reads the decisions the package was built with and refuses them when
// a decision is incomplete.
func Load() (*Kit, error) {
	var k Kit

	if err := decodeOne(decisionsYAML, "decisions.yaml", &k); err != nil {
		return nil, err
	}

	if err := k.check(); err != nil {
		return nil, err
	}

	return &k, nil
}

func (k *Kit) check() error {
	var problems []error

	for name, value := range map[string]string{"kubernetes": k.Kubernetes, "helm": k.Helm, "kubeconform": k.Kubeconform, "kube-linter": k.KubeLinter} {
		if !strings.HasPrefix(value, "v") || strings.Count(value, ".") != 2 {
			problems = append(problems, fmt.Errorf("decisions.yaml: %s is %q, want a release such as v1.2.3", name, value))
		}
	}

	for group, list := range map[string][]Decision{"kube-linter-checks": k.Linter, "pod-security": k.PodSecurity, "kit": k.Own} {
		seen := map[string]bool{}

		for _, d := range list {
			switch {
			case d.Name == "":
				problems = append(problems, fmt.Errorf("decisions.yaml: %s: a decision has no name", group))
			case seen[d.Name]:
				problems = append(problems, fmt.Errorf("decisions.yaml: %s: %s is decided twice", group, d.Name))
			case d.State != stateOn && d.State != stateOff:
				problems = append(problems, fmt.Errorf("decisions.yaml: %s: %s has state %q, want on or off", group, d.Name, d.State))
			case strings.TrimSpace(d.Why) == "":
				problems = append(problems, fmt.Errorf("decisions.yaml: %s: %s has no reason", group, d.Name))
			}

			seen[d.Name] = true
		}
	}

	return errors.Join(problems...)
}

// On returns the names of the checks of one list that are on, sorted.
func On(list []Decision) []string {
	var names []string

	for _, d := range list {
		if d.State == stateOn {
			names = append(names, d.Name)
		}
	}

	slices.Sort(names)

	return names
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

// LinterChecksFile is kube-linter's list of built-in checks at the pinned
// release, as `kube-linter checks list --format json` prints it.
const LinterChecksFile = "testdata/kube-linter-checks.json"

// VendoredSchema reports whether a file of the schema folder is the schema of
// a kind the archive keeps: kind-group-version.json or kind-version.json, not
// a list, and not one of the meta types every group shares.
func VendoredSchema(name string) bool {
	kind, _, versioned := strings.Cut(strings.TrimSuffix(name, ".json"), "-")

	return versioned && strings.HasSuffix(name, ".json") && !strings.HasSuffix(kind, "list") && !strings.HasSuffix(name, "-meta-v1.json")
}
