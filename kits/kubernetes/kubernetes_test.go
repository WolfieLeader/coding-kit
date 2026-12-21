package kubernetes

import (
	"encoding/json/v2"
	"flag"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"k8s.io/pod-security-admission/policy"
)

var update = flag.Bool("update", false, "rewrite testdata/fixtures/flagged/want.txt")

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

	version, err := podSecurityVersion(k.Kubernetes)
	if err != nil {
		t.Fatal(err)
	}

	var restricted []string
	for id := range podSecurityChecks(version) {
		restricted = append(restricted, id)
	}

	slices.Sort(restricted)

	if on := On(k.PodSecurity); !slices.Equal(on, restricted) {
		t.Errorf("pod-security checks on:\n%v\nthe restricted level at %s runs:\n%v", on, k.Kubernetes, restricted)
	}
}

func TestConfig(t *testing.T) {
	t.Parallel()

	k := load(t)
	config := string(k.Config())

	if !strings.HasPrefix(config, ConfigMarker) || !strings.Contains(config, "doNotAutoAddDefaults: true") {
		t.Errorf("config does not start with the marker or adds kube-linter's defaults:\n%s", config)
	}

	for _, d := range k.Linter {
		if listed := strings.Contains(config, "    - "+d.Name+"\n"); listed != (d.State == stateOn) {
			t.Errorf("%s is %s, and listed in the config: %v", d.Name, d.State, listed)
		}
	}
}

// TestKubeLinterConfig holds the copyable kube-linter.yaml to the decisions:
// it adds no default check and includes exactly the checks that are on.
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

func TestProjectValidate(t *testing.T) {
	t.Parallel()

	k := load(t)

	for _, tc := range []struct {
		yaml, want string
	}{
		{"go:\n  role: service\n", ""},
		{"kubernetes:\n  exceptions:\n    - check: latest-tag\n      object: Deployment/web\n      why: pinned at deploy time\n", ""},
		{"kubernetes:\n  exceptions:\n    - check: latest-tag\n      object: Deployment/web\n", "why is required"},
		{"kubernetes:\n  exceptions:\n    - check: latest-tag\n      why: x\n", "name an object, a path or both"},
		{"kubernetes:\n  exceptions:\n    - check: no-liveness-probe\n      path: a\n      why: x\n", `check "no-liveness-probe" is not on`},
		{"kubernetes:\n  exceptions:\n    - check: suppression\n      path: a\n      why: x\n", "suppression cannot be excepted"},
		{"kubernetes:\n  exceptions:\n    - check: latest-tag\n      path: .*\n      why: x\n", "matches every path"},
		{"kubernetes:\n  exceptions:\n    - check: latest-tag\n      object: web\n      why: x\n", "is not Kind/name"},
		{"kubernetes:\n  skip:\n    - path: kind/\n", "skip 1: why is required"},
		{"kubernetes:\n  charts:\n    - path: c\n    - path: c\n", "listed in charts 1 already"},
		{"kubernetes:\n  unknown: 1\n", "field unknown not found"},
	} {
		p, err := ParseProject([]byte(tc.yaml))
		if err == nil {
			err = p.Validate(k)
		}

		switch {
		case tc.want == "" && err != nil:
			t.Errorf("%q: %v", tc.yaml, err)
		case tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)):
			t.Errorf("%q: got %v, want %q", tc.yaml, err, tc.want)
		}
	}
}

// TestExceptions checks that an exception lifts the findings it names and no
// other, and that one that lifts nothing fails the run.
func TestExceptions(t *testing.T) {
	t.Parallel()

	r := &run{
		project: &Project{Exceptions: []Exception{
			{Check: "latest-tag", Object: "Deployment/web", Why: "x"},
			{Check: "latest-tag", Path: "^old/", Why: "x"},
		}},
		found: []Finding{
			{Path: "a.yaml", Check: "latest-tag", Object: "Deployment/web"},
			{Path: "a.yaml", Check: "latest-tag", Object: "Deployment/api"},
			{Path: "a.yaml", Check: "unset-cpu-requirements", Object: "Deployment/web"},
		},
	}

	kept, err := r.except()
	if len(kept) != 2 || kept[0].Object != "Deployment/api" || kept[1].Check != "unset-cpu-requirements" {
		t.Errorf("kept %v", kept)
	}

	if err == nil || !strings.Contains(err.Error(), "exception 2 (latest-tag ^old/) lifts no finding") {
		t.Errorf("err = %v, want exception 2 to lift nothing", err)
	}
}

func TestCRDSchema(t *testing.T) {
	t.Parallel()

	got := crdSchema(map[string]any{
		"type": "object",
		"properties": map[string]any{
			"spec": map[string]any{"type": "object", "properties": map[string]any{
				"size":  map[string]any{"x-kubernetes-int-or-string": true},
				"free":  map[string]any{"type": "object", "x-kubernetes-preserve-unknown-fields": true, "properties": map[string]any{}},
				"note":  map[string]any{"type": "string", "nullable": true},
				"items": map[string]any{"type": "array", "items": map[string]any{"type": "object", "properties": map[string]any{}}},
				"properties": map[string]any{"type": "object", "default": map[string]any{
					"properties": map[string]any{},
				}},
			}},
		},
	})

	data, err := json.Marshal(got, json.Deterministic(true))
	if err != nil {
		t.Fatal(err)
	}

	want := `{"additionalProperties":false,"properties":{"apiVersion":{"type":"string"},"kind":{"type":"string"},"metadata":{"type":"object"},` +
		`"spec":{"additionalProperties":false,"properties":{"free":{"properties":{},"type":"object","x-kubernetes-preserve-unknown-fields":true},` +
		`"items":{"items":{"additionalProperties":false,"properties":{},"type":"object"},"type":"array"},` +
		`"note":{"nullable":true,"type":["string","null"]},` +
		`"properties":{"default":{"properties":{}},"type":"object"},` +
		`"size":{"oneOf":[{"type":"string"},{"type":"integer"}],"x-kubernetes-int-or-string":true}},"type":"object"}},"type":"object"}`
	if string(data) != want {
		t.Errorf("crdSchema =\n%s\nwant\n%s", data, want)
	}
}

func TestParseObjects(t *testing.T) {
	t.Parallel()

	objects, err := parseObjects("a.yaml", []byte("# head\n---\napiVersion: v1\nkind: List\nitems:\n"+
		"  - apiVersion: v1\n    kind: ConfigMap\n    metadata:\n      name: one\n      namespace: ns\n"+
		"---\nnot: an object\n---\napiVersion: v1\nkind: Secret\nmetadata:\n  generateName: two-\n"))
	if err != nil {
		t.Fatal(err)
	}

	var got []string
	for _, o := range objects {
		got = append(got, o.id()+"@"+strings.Repeat("|", o.line))
	}

	if want := []string{"ConfigMap/ns/one@" + strings.Repeat("|", 6), "Secret/two-@" + strings.Repeat("|", 14)}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// fixture runs the kit over a folder of testdata/fixtures as a repository.
func fixture(t *testing.T, name string) []string {
	t.Helper()

	dir, err := filepath.Abs(filepath.Join("testdata", "fixtures", name))
	if err != nil {
		t.Fatal(err)
	}

	var files []string

	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}

		rel, err := filepath.Rel(dir, path)
		files = append(files, filepath.ToSlash(rel))

		return err
	})
	if err != nil {
		t.Fatal(err)
	}

	project := &Project{}

	if data, readErr := os.ReadFile(filepath.Join(dir, "agentic-kit.yaml")); readErr == nil {
		if project, err = ParseProject(data); err != nil {
			t.Fatal(err)
		}
	}

	found, err := Run(t.Context(), dir, files, project)
	if err != nil {
		t.Fatal(err)
	}

	lines := make([]string, 0, len(found))
	for _, f := range found {
		lines = append(lines, f.String())
	}

	return lines
}

// TestFlagged runs the pinned tools over manifests and a chart that break
// every check that is on, and compares the findings with want.txt; every
// check must report at least once.
func TestFlagged(t *testing.T) {
	t.Parallel()

	lines := fixture(t, "flagged")
	got := strings.Join(lines, "\n") + "\n"
	want := filepath.Join("testdata", "fixtures", "want-flagged.txt")

	if *update {
		if err := os.WriteFile(want, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	data, err := os.ReadFile(want)
	if err != nil {
		t.Fatal(err)
	}

	if string(data) != got {
		t.Errorf("findings differ from %s (go test -run TestFlagged -update rewrites it):\n%s", want, got)
	}

	for _, check := range load(t).Checks() {
		if !slices.ContainsFunc(lines, func(line string) bool { return strings.Contains(line, ": "+check+": ") }) {
			t.Errorf("no flagged fixture reports %s", check)
		}
	}
}

// TestClean runs the pinned tools over manifests, a CRD with a custom
// resource, and a chart rendered twice, that pass every check.
func TestClean(t *testing.T) {
	t.Parallel()

	if lines := fixture(t, "clean"); len(lines) > 0 {
		t.Errorf("the clean fixture has findings:\n%s", strings.Join(lines, "\n"))
	}
}

// TestTemporaryFolderWithHash runs the clean fixture with a temporary folder
// whose path holds a #, as the folder of a subtest named name#01 does:
// kubeconform reads a schema path as a URL, where # starts the fragment.
func TestTemporaryFolderWithHash(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "run#01")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TMPDIR", dir)

	if lines := fixture(t, "clean"); len(lines) > 0 {
		t.Errorf("the clean fixture has findings:\n%s", strings.Join(lines, "\n"))
	}
}
