package kubernetes

import (
	"bufio"
	"bytes"
	"encoding/json/v2"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

var update = flag.Bool("update", false, "rewrite testdata/fixtures/want-flagged.txt")

// project makes a repository that has adopted the kit as the README quick
// start says: kube-linter.yaml and the schema archive at the top, the
// template as deploy/kubernetes_test.go in a Go module, and the fixture's
// chart and manifests beside it in deploy/.
func project(t *testing.T, fixture string) string {
	t.Helper()

	dir := t.TempDir()

	put := func(from, to string) {
		data, err := os.ReadFile(from)
		if err != nil {
			t.Fatal(err)
		}

		if err = os.MkdirAll(filepath.Join(dir, filepath.Dir(to)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err = os.WriteFile(filepath.Join(dir, to), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	from := filepath.Join("testdata", "fixtures", fixture)

	err := filepath.WalkDir(from, func(file string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}

		rel, err := filepath.Rel(from, file)
		put(file, filepath.Join("deploy", rel))

		return err
	})
	if err != nil {
		t.Fatal(err)
	}

	put("kube-linter.yaml", "kube-linter.yaml")
	put(load(t).Schemas.Archive, filepath.Base(load(t).Schemas.Archive))
	put(filepath.Join("templates", "kubernetes_test.go.tmpl"), filepath.Join("deploy", "kubernetes_test.go"))
	module(t, dir)

	return dir
}

// module makes dir a Go module with the repository's own requirements, which
// hold those of the templates.
func module(t *testing.T, dir string) {
	t.Helper()

	for _, name := range []string{"go.mod", "go.sum"} {
		data, err := os.ReadFile(filepath.Join("..", "..", name))
		if err != nil {
			t.Fatal(err)
		}

		data = regexp.MustCompile(`(?m)^module .*$`).ReplaceAll(data, []byte("module example.com/project"))
		if err = os.WriteFile(filepath.Join(dir, name), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// run runs a tool in dir with stdin and returns what it printed, failing the
// test when it cannot start or exits with a code it does not use for
// findings.
func run(t *testing.T, dir, stdin string, findings int, name string, args ...string) string {
	t.Helper()

	var out, errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir = dir
	cmd.Stdin = strings.NewReader(stdin)
	cmd.Stdout, cmd.Stderr = &out, &errOut

	var exit *exec.ExitError
	if err := cmd.Run(); err != nil && (!errors.As(err, &exit) || exit.ExitCode() != findings) {
		t.Fatalf("%s %s: %v\n%s%s", name, strings.Join(args, " "), err, out.String(), errOut.String())
	}

	return out.String()
}

// quickStart runs over a fixture what the README quick start runs, and
// returns each finding as `tool input: finding`.
func quickStart(t *testing.T, fixture string) []string {
	t.Helper()

	k := load(t)
	dir := project(t, fixture)
	if err := os.Mkdir(filepath.Join(dir, ".schemas"), 0o750); err != nil {
		t.Fatal(err)
	}

	run(t, dir, "", 0, "tar", "-xzf", filepath.Base(k.Schemas.Archive), "-C", ".schemas")

	overlays, err := filepath.Glob(filepath.Join(dir, "deploy", "chart", "values-*.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	var found []string

	for _, overlay := range append([]string{""}, overlays...) {
		input, values := "chart", []string{}
		if overlay != "" {
			input, values = "chart -f "+filepath.Base(overlay), []string{"-f", filepath.Join("deploy", "chart", filepath.Base(overlay))}
		}

		lint := run(t, dir, "", 1, "helm", append([]string{"lint", "--strict", "--kube-version", k.Kubernetes, "deploy/chart"}, values...)...)
		for line := range strings.Lines(lint) {
			if strings.HasPrefix(line, "[ERROR]") || strings.HasPrefix(line, "[WARNING]") {
				found = append(found, "helm lint "+input+": "+strings.TrimSpace(line))
			}
		}

		rendered := run(t, dir, "", 0, "helm", append([]string{"template", "shop", "deploy/chart", "--kube-version", k.Kubernetes}, values...)...)
		found = append(found, kubeconform(t, dir, input, rendered)...)
		found = append(found, kubeLinter(t, dir, input, rendered)...)
	}

	found = append(found, kubeconform(t, dir, "manifests", "", "deploy/manifests")...)
	found = append(found, kubeLinter(t, dir, "manifests", "", "deploy/manifests")...)
	found = append(found, goTest(t, dir)...)
	slices.Sort(found)

	return found
}

// kubeconform runs kubeconform as the quick start does, in JSON, over the
// files given or else stdin.
func kubeconform(t *testing.T, dir, input, stdin string, files ...string) []string {
	t.Helper()

	args := []string{"-strict", "-skip", "CustomResourceDefinition", "-schema-location", ".schemas/{{ .ResourceKind }}{{ .KindSuffix }}.json", "-output", "json"}
	args = append(args, files...)

	var out struct {
		Resources []struct {
			Filename         string `json:"filename"`
			Kind             string `json:"kind"`
			Name             string `json:"name"`
			Msg              string `json:"msg"`
			ValidationErrors []struct {
				Path string `json:"path"`
				Msg  string `json:"msg"`
			} `json:"validationErrors"`
		} `json:"resources"`
	}

	if err := json.Unmarshal([]byte(run(t, dir, stdin, 1, "kubeconform", args...)), &out); err != nil {
		t.Fatalf("read kubeconform's findings: %v", err)
	}

	var found []string

	for _, r := range out.Resources {
		message := r.Msg
		if len(r.ValidationErrors) > 0 {
			var parts []string
			for _, v := range r.ValidationErrors {
				parts = append(parts, v.Path+": "+v.Msg)
			}

			message = strings.Join(parts, "; ")
		}

		found = append(found, "kubeconform "+input+": "+strings.TrimPrefix(r.Filename, "deploy/")+": "+r.Kind+"/"+r.Name+": "+message)
	}

	return found
}

// kubeLinter runs kube-linter with kube-linter.yaml as the quick start does,
// in JSON, over the files given or else stdin.
func kubeLinter(t *testing.T, dir, input, stdin string, files ...string) []string {
	t.Helper()

	if len(files) == 0 {
		files = []string{"-"}
	}

	var out struct {
		Reports []struct {
			Check       string `json:"Check"`
			Remediation string `json:"Remediation"`
			Diagnostic  struct {
				Message string `json:"Message"`
			} `json:"Diagnostic"`
			Object struct {
				Metadata struct {
					FilePath string `json:"FilePath"`
				} `json:"Metadata"`
				K8sObject struct {
					Name             string `json:"Name"`
					GroupVersionKind struct {
						Kind string `json:"Kind"`
					} `json:"GroupVersionKind"`
				} `json:"K8sObject"`
			} `json:"Object"`
		} `json:"Reports"`
	}

	stdout := run(t, dir, stdin, 1, "kube-linter", append([]string{"lint", "--config", "kube-linter.yaml", "--format", "json"}, files...)...)
	if err := json.Unmarshal([]byte(stdout), &out); err != nil {
		t.Fatalf("read kube-linter's findings: %v", err)
	}

	found := make([]string, 0, len(out.Reports))

	for _, r := range out.Reports {
		o := r.Object
		// kube-linter prints a file by its absolute path.
		found = append(found, "kube-linter "+input+": "+strings.TrimPrefix(o.Metadata.FilePath, filepath.Join(dir, "deploy")+"/")+": "+
			o.K8sObject.GroupVersionKind.Kind+"/"+o.K8sObject.Name+": "+r.Check+": "+r.Diagnostic.Message+": "+r.Remediation)
	}

	return found
}

// templateLine is a finding the template reports with t.Errorf.
var templateLine = regexp.MustCompile(`^ +kubernetes_test\.go:[0-9]+: (.+)\n$`)

// goTest runs the copied template as the quick start does, and returns its
// findings. It fails the test when the template does not run, or its exit
// status disagrees with its findings.
func goTest(t *testing.T, dir string) []string {
	t.Helper()

	stdout := run(t, dir, "", 1, "go", "test", "-count=1", "-json", "./deploy/")

	var (
		found       []string
		ran, failed bool
	)

	for scanner := bufio.NewScanner(strings.NewReader(stdout)); scanner.Scan(); {
		var event struct {
			Action string `json:"Action"`
			Test   string `json:"Test"`
			Output string `json:"Output"`
		}

		if err := json.Unmarshal(scanner.Bytes(), &event); err != nil {
			t.Fatalf("read go test's events: %v: %s", err, scanner.Text())
		}

		if event.Test == "TestKubernetes" && (event.Action == "pass" || event.Action == "fail") {
			ran, failed = true, event.Action == "fail"
		}

		if m := templateLine.FindStringSubmatch(event.Output); m != nil {
			// encoding/json/v2 picks "cannot" or "unable to" at random once per
			// process, on purpose (errors.go, errorModalVerb).
			finding := strings.Replace(m[1], "json: unable to ", "json: cannot ", 1)
			found = append(found, "go test "+strings.TrimPrefix(event.Test, "TestKubernetes/")+": "+finding)
		}
	}

	if !ran || failed != (len(found) > 0) {
		t.Fatalf("go test ran TestKubernetes: %t, failed: %t, with findings %v:\n%s", ran, failed, found, stdout)
	}

	return found
}

// TestFlagged runs the quick start over manifests and a chart that break
// every check that is on, and compares the findings with want-flagged.txt;
// every check that is on must report, and none that is off.
func TestFlagged(t *testing.T) {
	t.Parallel()

	k := load(t)
	pinned(t, k)

	found := quickStart(t, "flagged")
	got := strings.Join(found, "\n") + "\n"
	want := filepath.Join("testdata", "fixtures", "want-flagged.txt")

	if *update {
		if err := os.WriteFile(want, []byte(got), 0o600); err != nil {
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

	for _, check := range []string{"rbac-escalation", "nodes-proxy"} {
		if !strings.Contains(got, ": "+check+": ") || !slices.ContainsFunc(found, func(line string) bool {
			return strings.HasPrefix(line, "kube-linter ") && strings.Contains(line, ": "+check+": ")
		}) {
			t.Errorf("no kube-linter report for %s", check)
		}
	}

	for _, group := range []struct {
		prefix, tool string
		list         []Decision
	}{{"", "kube-linter", k.Linter}, {"pod-security/", "go test", k.PodSecurity}, {"", "go test", k.Own}} {
		for _, d := range group.list {
			reports := slices.ContainsFunc(found, func(line string) bool {
				return strings.HasPrefix(line, group.tool+" ") && strings.Contains(line, ": "+group.prefix+d.Name+": ")
			})
			if reports != (d.State == stateOn) {
				t.Errorf("%s%s is %s, and the flagged fixture reports it: %t", group.prefix, d.Name, d.State, reports)
			}
		}
	}
}

// TestClean runs the quick start over manifests and a chart, rendered with
// each of its values files, that pass every check.
func TestClean(t *testing.T) {
	t.Parallel()

	pinned(t, load(t))

	if found := quickStart(t, "clean"); len(found) > 0 {
		t.Errorf("the clean fixture has findings:\n%s", strings.Join(found, "\n"))
	}
}

// pinned fails the test when an installed tool is not the release the kit
// decided: another release has other checks.
func pinned(t *testing.T, k *Kit) {
	t.Helper()

	for _, tool := range []struct {
		name, want string
		args       []string
	}{
		{"helm", k.Helm, []string{"version", "--short"}},
		{"kubeconform", k.Kubeconform, []string{"-v"}},
		{"kube-linter", strings.TrimPrefix(k.KubeLinter, "v"), []string{"version"}},
	} {
		got, _, _ := strings.Cut(strings.TrimSpace(run(t, ".", "", 0, tool.name, tool.args...)), "+")
		if got != tool.want {
			t.Fatalf("%s is %s, and the Kubernetes kit pins %s: kits/repo/tools/README.md says how to install it", tool.name, got, tool.want)
		}
	}
}

// TestTemplateVersion holds the template's Kubernetes release to the one
// decisions.yaml pins, which its Pod Security checks are decided for.
func TestTemplateVersion(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile(filepath.Join("templates", "kubernetes_test.go.tmpl"))
	if err != nil {
		t.Fatal(err)
	}

	if want := "const kubernetesVersion = \"" + load(t).Kubernetes + "\"\n"; !strings.Contains(string(data), want) {
		t.Errorf("templates/kubernetes_test.go.tmpl does not hold %q", want)
	}
}

// TestValuesFiles holds that a values file outside its chart is rendered once the project lists it, and
// that a file with keys of its own belongs to another chart.
func TestValuesFiles(t *testing.T) {
	t.Parallel()

	unlisted := func(file string) []string {
		return []string{"go test TestKubernetes: " + file + ": outside-values: it holds values of chart, and no render uses it: " +
			"name it values-<environment>.yaml beside values.yaml, or list it in valuesFiles"}
	}

	for _, tt := range []struct {
		name, file, content, list string
		want                      []string
	}{
		{"not listed", "envs/prod.yaml", "image: registry.example.com/shop:1.0.2\n", "", unlisted("envs/prod.yaml")},
		{"in the manifests' folder", "manifests/overlay/prod.yaml", "image: registry.example.com/shop:1.0.2\n", "", unlisted("manifests/overlay/prod.yaml")},
		{"listed", "envs/prod.yaml", "image: registry.example.com/shop:1.0.2\n", `"chart": {"envs/prod.yaml"}`, nil},
		{"of another chart", "envs/valkey.yaml", "image: registry.example.com/valkey:9.0.0\narchitecture: standalone\n", "", nil},
		{"empty", "envs/none.yaml", "# nothing yet\n", "", nil},
		{"listed by another way to write the chart", "envs/prod.yaml", "image: registry.example.com/shop:1.0.2\n", `"./chart/": {"./envs/prod.yaml"}`, nil},
		{"with a key that is misspelt", "envs/prod.yaml", "image: registry.example.com/shop:1.0.2\nreplicaCount: 0\n", "", unlisted("envs/prod.yaml")},
		{"with what goes to all the charts", "envs/prod.yaml", "global:\n  region: eu\n", "", unlisted("envs/prod.yaml")},
		{"a setting that has one name with the chart", "config/image.yaml", "image: registry.example.com/shop:1.0.2\n", "", nil},
		{"of the settings of Envoy", "envoy/image.yaml", "image: registry.example.com/envoy:1.38.0\n", "", nil},
		{"with an environment's folder in one word", "environment/shop.yaml", "image: registry.example.com/shop:1.0.2\n", "", unlisted("environment/shop.yaml")},
		{"with a suppression", "envs/prod.yaml", "# checkov:skip=CKV_K8S_1\nimage: registry.example.com/shop:1.0.2\n", `"chart": {"envs/prod.yaml"}`, []string{
			`go test chart: envs/prod.yaml:1: suppression: "# checkov:skip=" hides a finding where no reviewer looks: ` +
				"remove it and fix the cause; a check that is wrong for the project is turned off in kube-linter.yaml or in off of this test, with the reason",
		}},
		{"listed for no chart", "envs/prod.yaml", "image: registry.example.com/shop:1.0.2\n", `"shop": {"envs/prod.yaml"}`, append([]string{
			"go test TestKubernetes: valuesFiles names shop, which is not in chartDirs, so no render uses its files",
		}, unlisted("envs/prod.yaml")...)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			dir := project(t, "clean")
			deploy := filepath.Join(dir, "deploy")
			ruledocs.Example{Files: map[string]string{tt.file: tt.content}}.Write(t, deploy)
			setValuesFiles(t, filepath.Join(deploy, "kubernetes_test.go"), tt.list)

			if got := goTest(t, dir); !slices.Equal(got, tt.want) {
				t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(tt.want, "\n"))
			}
		})
	}
}

// TestValuesOfAnotherChart holds that the values in the folder of a chart are that chart's, also when a chart of
// chartDirs has the same keys.
func TestValuesOfAnotherChart(t *testing.T) {
	t.Parallel()

	const image = "image: registry.example.com/valkey:9.0.0\n"

	dir := project(t, "clean")
	deploy := filepath.Join(dir, "deploy")
	ruledocs.Example{Files: map[string]string{
		"valkey2/Chart.yaml": "apiVersion: v2\nname: valkey2\nversion: 1.0.0\n", "valkey2/values.yaml": image, "valkey2/envs/prod.yaml": image,
		"valkey3/values.yaml": image,
	}}.Write(t, deploy)

	want := []string{"go test TestKubernetes: valkey3/values.yaml: outside-values: it holds values of chart, and no render uses it: " +
		"name it values-<environment>.yaml beside values.yaml, or list it in valuesFiles"}
	if got := goTest(t, dir); !slices.Equal(got, want) {
		t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// TestLinkedValues holds that a folder is read through a link to it, once, and that a link back up ends.
func TestLinkedValues(t *testing.T) {
	t.Parallel()

	dir := project(t, "clean")
	deploy := filepath.Join(dir, "deploy")
	ruledocs.Example{Files: map[string]string{"shared/prod.yaml": "image: registry.example.com/shop:1.0.2\n"}}.Write(t, dir)

	for link, to := range map[string]string{"live": "../shared", "again": "../shared", "up": "..", "gone": "../nowhere"} {
		if err := os.Symlink(to, filepath.Join(deploy, link)); err != nil {
			t.Fatal(err)
		}
	}

	want := []string{"go test TestKubernetes: again/prod.yaml: outside-values: it holds values of chart, and no render uses it: " +
		"name it values-<environment>.yaml beside values.yaml, or list it in valuesFiles"}
	if got := goTest(t, dir); !slices.Equal(got, want) {
		t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// TestMovingCharts holds each object that makes a controller install a chart to one exact version.
func TestMovingCharts(t *testing.T) {
	t.Parallel()

	const (
		set  = "apiVersion: argoproj.io/v1alpha1\nkind: ApplicationSet\nmetadata:\n  name: %s\n  namespace: argocd\nspec:\n  template:\n    spec:\n      "
		one  = set + "source: {repoURL: https://charts.example.com, chart: valkey, targetRevision: %q}\n"
		many = set + "sources: [{repoURL: https://charts.example.com, chart: valkey, targetRevision: %q}, {repoURL: https://example.com/shop.git, path: chart, targetRevision: HEAD}]\n"
		flux = "apiVersion: source.toolkit.fluxcd.io/v1\nkind: HelmChart\nmetadata:\n  name: %s\n  namespace: flux-system\nspec:\n  chart: valkey\n  version: %q\n  sourceRef: {kind: %s, name: charts}\n"
	)

	dir := project(t, "clean")
	ruledocs.Example{Files: map[string]string{"manifests/charts.yaml": strings.Join([]string{
		fmt.Sprintf(one, "one", "9.x"), fmt.Sprintf(many, "many", "*"), fmt.Sprintf(one, "exact", "9.0.0"),
		fmt.Sprintf(one, "given", "{{ .version }}"),
		fmt.Sprintf(flux, "flux", ">=9", "HelmRepository"), fmt.Sprintf(flux, "flux-exact", "9.0.0", "HelmRepository"),
		fmt.Sprintf(flux, "flux-git", "*", "GitRepository"),
	}, "---\n")}}.Write(t, filepath.Join(dir, "deploy"))

	var want []string
	for _, moves := range [][2]string{{"ApplicationSet/argocd/one", "9.x"}, {"ApplicationSet/argocd/many", "*"}, {"HelmChart/flux-system/flux", ">=9"}} {
		want = append(want, fmt.Sprintf("go test manifests: manifests/charts.yaml: %s: chart-dependency-version: chart valkey takes version %q, "+
			"so the controller installs a new release that nobody reviewed: pin one exact version", moves[0], moves[1]))
	}

	if got := goTest(t, dir); !slices.Equal(got, want) {
		t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// TestProbePorts holds that the name a probe asks is one of its own container's ports. A number can be a port that the
// container doesn't list.
func TestProbePorts(t *testing.T) {
	t.Parallel()

	const (
		lists  = "ports: [{name: http, containerPort: 8080}], "
		beside = "}, {name: proxy, ports: [{name: admin, containerPort: 9901}]"
	)

	dir := project(t, "clean")

	var pods, want []string

	for name, tc := range map[string]struct{ container, want string }{
		"misspelt":    {lists + "livenessProbe: {httpGet: {port: htpp}}", `livenessProbe asks port "htpp"`},
		"none-listed": {"readinessProbe: {tcpSocket: {port: http}}", `readinessProbe asks port "http"`},
		"of-another":  {lists + "startupProbe: {httpGet: {port: admin}}" + beside, `startupProbe asks port "admin"`},

		"ok-name":        {lists + "startupProbe: {httpGet: {port: http}}", ""},
		"ok-number":      {lists + "livenessProbe: {httpGet: {port: 10254}}", ""},
		"ok-none-listed": {"livenessProbe: {tcpSocket: {port: 9090}}", ""},
		"ok-grpc":        {lists + "livenessProbe: {grpc: {port: 9090}}", ""},
		"ok-command":     {lists + "livenessProbe: {exec: {command: [/health]}}", ""},
	} {
		pods = append(pods, "apiVersion: v1\nkind: Pod\nmetadata: {name: "+name+"}\nspec: {containers: [{name: app, "+tc.container+"}]}\n")

		if tc.want != "" {
			want = append(want, name+": "+tc.want)
		}
	}

	ruledocs.Example{Files: map[string]string{"manifests/probes.yaml": strings.Join(pods, "---\n")}}.Write(t, filepath.Join(dir, "deploy"))

	var got []string

	for _, line := range goTest(t, dir) {
		if m := probeFinding.FindStringSubmatch(line); m != nil {
			got = append(got, m[1]+": "+m[2])
		}
	}

	slices.Sort(want)
	slices.Sort(got)

	if !slices.Equal(got, want) {
		t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

var probeFinding = regexp.MustCompile(`Pod/(\S+): probe-port: the (\w+ asks port "\w+")`)

// TestValuesFilesAreRendered holds that a listed file goes to Helm: the chart's schema refuses its key.
func TestValuesFilesAreRendered(t *testing.T) {
	t.Parallel()

	dir := project(t, "clean")
	deploy := filepath.Join(dir, "deploy")
	ruledocs.Example{Files: map[string]string{"envs/prod.yaml": "imagee: registry.example.com/shop:1.0.2\n"}}.Write(t, deploy)
	setValuesFiles(t, filepath.Join(deploy, "kubernetes_test.go"), `"chart": {"envs/prod.yaml"}`)

	if got := strings.Join(goTest(t, dir), "\n") + run(t, dir, "", 1, "go", "test", "-count=1", "./deploy/"); !strings.Contains(got, "imagee") {
		t.Errorf("the render did not read envs/prod.yaml:\n%s", got)
	}
}

func setValuesFiles(t *testing.T, file, list string) {
	t.Helper()

	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}

	const none = "valuesFiles = map[string][]string{}"
	if !strings.Contains(string(data), none) {
		t.Fatalf("the template does not hold %q", none)
	}

	data = []byte(strings.Replace(string(data), none, "valuesFiles = map[string][]string{"+list+"}", 1))
	if err = os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
}

// TestUnread holds that a file the template would not read fails it, and that
// a file it reads another way, or that is no manifest or values file, does not.
func TestUnread(t *testing.T) {
	t.Parallel()

	const (
		account = "apiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: jobs\n  namespace: shop\nautomountServiceAccountToken: false\n"
		inJSON  = `{"apiVersion": "v1", "kind": "ServiceAccount", "metadata": {"name": "jobs", "namespace": "shop"}, "automountServiceAccountToken": false}`
	)

	for _, tt := range []struct {
		name      string
		manifests []string
		files     map[string]string
		want      []string
	}{
		{
			"files no step reads",
			[]string{"manifests"},
			map[string]string{
				"manifests/jobs/account.yaml":      account,
				"manifests/jobs/old/account.json":  inJSON,
				"chart/values.staging.yaml":        "{}\n",
				"chart/values-eu.yml":              "{}\n",
				"chart/envs/staging.yaml":          "{}\n",
				"chart/values/staging/shop.yaml":   "{}\n",
				"chart/charts/sub/values-prod.yml": "{}\n",
			},
			[]string{
				"go test chart: chart/envs/staging.yaml: no render uses this values file: name it values-<environment>.yaml beside values.yaml",
				"go test chart: chart/values-eu.yml: no render uses this values file: name it values-<environment>.yaml beside values.yaml",
				"go test chart: chart/values.staging.yaml: no render uses this values file: name it values-<environment>.yaml beside values.yaml",
				"go test chart: chart/values/staging/shop.yaml: no render uses this values file: name it values-<environment>.yaml beside values.yaml",
				"go test manifests: manifests/jobs/account.yaml: no test reads this manifest: add manifests/jobs to manifestDirs",
				"go test manifests: manifests/jobs/old/account.json: no test reads this manifest: add manifests/jobs/old to manifestDirs",
			},
		},
		{
			"files read, or no manifest",
			[]string{"manifests", "./manifests/jobs/"},
			map[string]string{
				"manifests/jobs/account.yaml":        account,
				"manifests/dashboards/orders.json":   `{"title": "Orders"}`,
				"chart/values-eu.yaml":               "{}\n",
				"chart/ci/test-values.yaml":          "{}\n",
				"chart/files/environments/shop.yaml": "{}\n",
			},
			nil,
		},
		{
			"a chart below the manifests",
			[]string{".", "manifests"},
			map[string]string{"account.yaml": account},
			nil,
		},
		{
			"a manifest in JSON",
			[]string{"manifests"},
			map[string]string{"manifests/a.json": inJSON, "manifests/b.yaml": account},
			[]string{"go test manifests: manifests/b.yaml: ServiceAccount/shop/jobs: duplicate-object: an object of the same kind, namespace and name is in " +
				"manifests/a.json: applying both keeps one; rename or remove one; files that are applied one at a time, as alternatives, go in folders of their own"},
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			dir := project(t, "clean")
			deploy := filepath.Join(dir, "deploy")
			ruledocs.Example{Files: tt.files}.Write(t, deploy)
			setDirs(t, filepath.Join(deploy, "kubernetes_test.go"), []string{"chart"}, tt.manifests)

			got := goTest(t, dir)
			slices.Sort(got)

			if !slices.Equal(got, tt.want) {
				t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(tt.want, "\n"))
			}
		})
	}
}

// TestAutoscaledReplicas holds when an autoscaler and spec.replicas disagree. A Deployment at 0 pauses a
// HorizontalPodAutoscaler whose minimum is higher (concepts/workloads/autoscaling/horizontal-pod-autoscale, Implicit
// maintenance-mode deactivation). KEDA scales it up to its own minimum again. An object with no namespace is in default.
func TestAutoscaledReplicas(t *testing.T) {
	t.Parallel()

	const (
		deployment = "apiVersion: apps/v1\nkind: Deployment\nmetadata: {name: %s%s}\nspec:\n  replicas: %d\n  selector: {matchLabels: {app: a}}\n" +
			"  template: {metadata: {labels: {app: a}}, spec: {containers: [{name: app}]}}\n"
		target = "metadata: {name: %[1]s%[2]s}\nspec: {scaleTargetRef: {apiVersion: apps/v1, kind: Deployment, name: %[1]s}, %[3]smaxReplica"
		hpa    = "apiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\n" + target + "s: 9}\n"
		keda   = "apiVersion: keda.sh/v1alpha1\nkind: ScaledObject\n" + target + "Count: 9, triggers: []}\n"
		shop   = ", namespace: shop"
		home   = ", namespace: default"
	)

	dir := project(t, "clean")

	var objects, want []string

	for name, tc := range map[string]struct {
		replicas                     int
		at, scaler, scalerAt, limits string
		isFlagged                    bool
	}{
		"set":             {2, "", hpa, "", "minReplicas: 4, ", true},
		"scales-to-zero":  {0, "", hpa, "", "minReplicas: 0, ", true},
		"keda-at-zero":    {0, "", keda, "", "minReplicaCount: 2, ", true},
		"scaler-says":     {2, "", hpa, home, "", true},
		"deployment-says": {2, home, hpa, "", "", true},

		"ok-paused":           {0, "", hpa, "", "minReplicas: 4, ", false},
		"ok-paused-at-one":    {0, "", hpa, "", "", false},
		"ok-other-namespace":  {2, "", hpa, shop, "", false},
		"ok-other-namespaces": {2, home, hpa, shop, "", false},
	} {
		objects = append(objects, fmt.Sprintf(deployment, name, tc.at, tc.replicas), fmt.Sprintf(tc.scaler, name, tc.scalerAt, tc.limits))

		if tc.isFlagged {
			want = append(want, name)
		}
	}

	ruledocs.Example{Files: map[string]string{"manifests/scaled.yaml": strings.Join(objects, "---\n")}}.Write(t, filepath.Join(dir, "deploy"))

	var got []string

	for _, line := range goTest(t, dir) {
		if m := scaledFinding.FindStringSubmatch(line); m != nil {
			got = append(got, m[1])
		}
	}

	slices.Sort(want)
	slices.Sort(got)

	if !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

var scaledFinding = regexp.MustCompile(`manifests/scaled\.yaml: Deployment/(?:default/)?(\S+): autoscaled-replicas: `)
