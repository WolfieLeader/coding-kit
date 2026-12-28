package kubernetes

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json/v2"
	"errors"
	"io"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"

	"k8s.io/pod-security-admission/api"
	"k8s.io/pod-security-admission/policy"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatal(err)
	}

	return k
}

func names(list []Decision) []string {
	out := make([]string, 0, len(list))
	for _, d := range list {
		out = append(out, d.Name)
	}

	slices.Sort(out)

	return out
}

// TestEveryLinterCheckDecided compares the decisions with kube-linter's own
// list at the pinned release: a check it adds or drops fails here.
func TestEveryLinterCheckDecided(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile(LinterChecksFile)
	if err != nil {
		t.Fatal(err)
	}

	var listed []struct {
		Name string `json:"name"`
	}

	if err = json.Unmarshal(data, &listed); err != nil {
		t.Fatal(err)
	}

	var builtIn []string
	for _, c := range listed {
		builtIn = append(builtIn, c.Name)
	}

	slices.Sort(builtIn)

	if decided := names(load(t).Linter); !slices.Equal(decided, builtIn) {
		t.Errorf("decisions.yaml kube-linter-checks:\n%v\nkube-linter's checks:\n%v", decided, builtIn)
	}
}

// TestEveryPodSecurityCheckDecided compares the decisions with the checks of
// the Pod Security admission at the version go.mod pins, and the checks that
// are on with those the restricted level runs.
func TestEveryPodSecurityCheckDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	var all []string
	for _, c := range policy.DefaultChecks() {
		all = append(all, string(c.ID))
	}

	slices.Sort(all)

	if decided := names(k.PodSecurity); !slices.Equal(decided, all) {
		t.Errorf("decisions.yaml pod-security:\n%v\nthe admission's checks:\n%v", decided, all)
	}

	restricted := restrictedChecks(t, k.Kubernetes)

	if on := On(k.PodSecurity); !slices.Equal(on, restricted) {
		t.Errorf("pod-security checks on:\n%v\nthe restricted level at %s runs:\n%v", on, k.Kubernetes, restricted)
	}
}

// TestKubeLinterConfig holds the copyable kube-linter.yaml to the decisions:
// it adds no default check, includes exactly the built-in checks that are on,
// and defines the kit's custom checks.
func TestKubeLinterConfig(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("kube-linter.yaml")
	if err != nil {
		t.Fatal(err)
	}

	var got struct {
		Checks struct {
			DoNotAutoAddDefaults bool     `yaml:"doNotAutoAddDefaults"`
			Include              []string `yaml:"include"`
		} `yaml:"checks"`
		CustomChecks []struct {
			Name        string `yaml:"name"`
			Description string `yaml:"description"`
			Remediation string `yaml:"remediation"`
			Scope       struct {
				ObjectKinds []string `yaml:"objectKinds"`
			} `yaml:"scope"`
			Template string `yaml:"template"`
			Params   struct {
				Resources []string `yaml:"resources"`
				Verbs     []string `yaml:"verbs"`
			} `yaml:"params"`
		} `yaml:"customChecks"`
	}

	if err = decodeOne(data, "kube-linter.yaml", &got); err != nil {
		t.Fatal(err)
	}

	if !got.Checks.DoNotAutoAddDefaults {
		t.Error("kube-linter.yaml: doNotAutoAddDefaults is not true, so kube-linter adds its default checks")
	}

	if want := On(load(t).Linter); !slices.Equal(got.Checks.Include, want) {
		t.Errorf("kube-linter.yaml includes\n%v\nand the checks that are on in decisions.yaml are\n%v", got.Checks.Include, want)
	}

	var customNames []string
	for _, c := range got.CustomChecks {
		customNames = append(customNames, c.Name)
		if c.Template != "access-to-resources" {
			t.Errorf("kube-linter.yaml customCheck %s uses template %q, want access-to-resources", c.Name, c.Template)
		}
		if !slices.Equal(c.Scope.ObjectKinds, []string{"ClusterRoleBinding", "RoleBinding"}) {
			t.Errorf("kube-linter.yaml customCheck %s scopes %v, want [ClusterRoleBinding RoleBinding]", c.Name, c.Scope.ObjectKinds)
		}
	}

	if want := []string{"rbac-escalation", "nodes-proxy"}; !slices.Equal(customNames, want) {
		t.Errorf("kube-linter.yaml customChecks = %v, want %v", customNames, want)
	}
}

func TestKitCheckCount(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	want := strconv.Itoa(len(load(t).Own)) + " kit checks"
	if !strings.Contains(string(data), want) {
		t.Errorf("README.md should list %s", want)
	}
}

func TestVendoredSchema(t *testing.T) {
	t.Parallel()

	for name, want := range map[string]bool{
		"deployment-apps-v1.json":     true,
		"pod-v1.json":                 true,
		"deploymentlist-apps-v1.json": false,
		"objectmeta-meta-v1.json":     false,
		"_definitions.json":           false,
		"all.json":                    false,
		"pod-v1.yaml":                 false,
	} {
		if got := VendoredSchema(name); got != want {
			t.Errorf("VendoredSchema(%q) = %v, want %v", name, got, want)
		}
	}
}

// TestVendoredArchive reads the schema archive the quick start extracts:
// each entry is a regular file named as the schema of a kind, and nothing
// that would land outside the folder it is extracted to.
func TestVendoredArchive(t *testing.T) {
	t.Parallel()

	f, err := os.Open(load(t).Schemas.Archive)
	if err != nil {
		t.Fatal(err)
	}

	defer func() { _ = f.Close() }()

	zr, err := gzip.NewReader(f)
	if err != nil {
		t.Fatal(err)
	}

	kinds := 0

	for tr := tar.NewReader(zr); ; kinds++ {
		header, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}

		if err != nil {
			t.Fatal(err)
		}

		if header.Typeflag != tar.TypeReg || strings.Contains(header.Name, "/") || !VendoredSchema(header.Name) {
			t.Errorf("the archive holds %q, which is no schema of a kind", header.Name)
		}
	}

	if kinds == 0 {
		t.Error("the archive holds no schema")
	}
}

// restrictedChecks are the checks the Pod Security admission runs at the
// restricted level of a Kubernetes release: each check's newest revision for
// the release's minor, less the baseline checks a restricted one overrides
// (k8s.io/pod-security-admission/policy/registry.go).
func restrictedChecks(t *testing.T, release string) []string {
	t.Helper()

	version, err := api.ParseVersion(release[:strings.LastIndex(release, ".")])
	if err != nil {
		t.Fatal(err)
	}

	var ids, overridden []string

	for _, check := range policy.DefaultChecks() {
		var newest *policy.VersionedCheck

		for i := range check.Versions {
			if !version.Older(check.Versions[i].MinimumVersion) {
				newest = &check.Versions[i]
			}
		}

		if newest != nil {
			ids = append(ids, string(check.ID))

			for _, id := range newest.OverrideCheckIDs {
				overridden = append(overridden, string(id))
			}
		}
	}

	ids = slices.DeleteFunc(ids, func(id string) bool { return slices.Contains(overridden, id) })
	slices.Sort(ids)

	return ids
}
