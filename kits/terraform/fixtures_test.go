package terraform

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// finding is one thing TFLint or check-terraform.ts reports.
type finding struct {
	file          string
	line          int
	rule, message string
}

func (f finding) String() string {
	return fmt.Sprintf("%s:%d: %s: %s", f.file, f.line, f.rule, f.message)
}

// short drops the message, after the findings TFLint reports twice (in a
// module's directory and through the root module that calls it): want.txt
// lists where each finding is and its rule.
func short(found []finding) []string {
	full := make([]string, 0, len(found))
	for _, f := range found {
		full = append(full, f.String())
	}

	slices.Sort(full)

	lines := make([]string, 0, len(found))
	for _, f := range slices.Compact(full) {
		lines = append(lines, scriptLine.ReplaceAllString(f, "$1:$2: $3"))
	}

	slices.Sort(lines)

	return lines
}

// run runs a program in dir and returns what it printed and its exit code,
// failing the test when it cannot start or exits with a code not in codes.
func run(t *testing.T, dir string, env []string, codes []int, name string, args ...string) (stdout, stderr string, code int) {
	t.Helper()

	var out, errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdout, cmd.Stderr = &out, &errOut

	var exit *exec.ExitError
	if err := cmd.Run(); errors.As(err, &exit) {
		code = exit.ExitCode()
	} else if err != nil {
		t.Fatalf("%s: %v", name, err)
	}

	if !slices.Contains(codes, code) {
		t.Fatalf("%s %s exited %d:\n%s%s", name, strings.Join(args, " "), code, out.String(), errOut.String())
	}

	return out.String(), errOut.String(), code
}

// project writes files into a new git repository and stages them, ignored
// ones too: check-terraform.ts reads the files git tracks.
func project(t *testing.T, files map[string]string) string {
	t.Helper()

	dir := t.TempDir()
	env := []string{"GIT_CONFIG_GLOBAL=" + os.DevNull, "GIT_CONFIG_NOSYSTEM=1"}
	run(t, dir, env, []int{0}, "git", "init", "-q")

	for name, content := range files {
		if err := os.MkdirAll(filepath.Join(dir, path.Dir(name)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	run(t, dir, env, []int{0}, "git", "add", "--force", "--all")

	return dir
}

// fixture reads the files of testdata/fixtures/<name> and the findings its
// want.txt lists.
func fixture(t *testing.T, name string) (files map[string]string, want []string) {
	t.Helper()

	root := filepath.Join("testdata", "fixtures", name)
	files = map[string]string{}

	err := filepath.WalkDir(root, func(file string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}

		data, err := os.ReadFile(file)
		if err != nil {
			return err
		}

		rel, err := filepath.Rel(root, file)
		files[filepath.ToSlash(rel)] = string(data)

		return err
	})
	if err != nil {
		t.Fatal(err)
	}

	if list, ok := files["want.txt"]; ok {
		want = strings.Split(strings.TrimSpace(list), "\n")
		delete(files, "want.txt")
	}

	return files, want
}

// scriptLine is one line check-terraform.ts reports: file:line: check: message.
var scriptLine = regexp.MustCompile(`^(.+?):([0-9]+): ([a-z0-9_-]+): (.+)$`)

// checkTerraform runs scripts/check-terraform.ts in dir as a project runs its
// copy. It fails the test when the script prints a line that is not a
// finding, or its exit status disagrees with its findings.
func checkTerraform(t *testing.T, dir string, args ...string) []finding {
	t.Helper()

	script, err := filepath.Abs(filepath.Join("scripts", "check-terraform.ts"))
	if err != nil {
		t.Fatal(err)
	}

	_, stderr, code := run(t, dir, nil, []int{0, 1}, "node", append([]string{script}, args...)...)

	var out []finding

	for line := range strings.Lines(stderr) {
		m := scriptLine.FindStringSubmatch(strings.TrimSuffix(line, "\n"))
		if m == nil {
			t.Errorf("check-terraform.ts printed a line that is not a finding: %q", line)

			continue
		}

		n, _ := strconv.Atoi(m[2])
		out = append(out, finding{m[1], n, m[3], m[4]})
	}

	if (code == 1) != (len(out) > 0) {
		t.Errorf("check-terraform.ts exited %d with findings %v", code, out)
	}

	return out
}

// pinned fails the test when the installed binary is not the release the kit
// decides: another release has other rules.
func pinned(t *testing.T, want string, name string, args ...string) {
	t.Helper()

	stdout, _, _ := run(t, ".", nil, []int{0}, name, args...)
	if first, _, _ := strings.Cut(stdout, "\n"); first != want {
		t.Fatalf("%s reports %q, and the Terraform kit pins %q: kits/repo/tools/README.md says how to install it", name, first, want)
	}
}

// lint writes the project's .tflint.hcl from the kit's tflint/terraform.hcl
// and the files of the rulesets named, and runs the pinned TFLint in dir as
// the quick start does, with the ruleset binaries on PATH as its plugins.
func lint(t *testing.T, k *Kit, dir, config string, rulesets ...string) []finding {
	t.Helper()

	pinned(t, "TFLint version "+k.TFLint, "tflint", "--version")

	if config == "" {
		for _, name := range append([]string{bundled}, rulesets...) {
			data, err := os.ReadFile(filepath.Join("tflint", name+".hcl"))
			if err != nil {
				t.Fatal(err)
			}

			config += string(data)
		}
	}

	if err := os.WriteFile(filepath.Join(dir, ".tflint.hcl"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}

	// TFLint finds a plugin at <dir>/<source>/<version>/tflint-ruleset-<name>
	// (plugin/discovery.go:94-100 and plugin/install.go:61-63 at v0.66.0).
	plugins := t.TempDir()

	for _, name := range rulesets {
		r := k.Rulesets[name]
		binary := "tflint-ruleset-" + name

		found, err := exec.LookPath(binary)
		if err != nil {
			t.Fatalf("%s is not installed: %v", binary, err)
		}

		target := filepath.Join(plugins, filepath.FromSlash(r.Source), r.Version, binary)
		if err = os.MkdirAll(filepath.Dir(target), 0o750); err != nil {
			t.Fatal(err)
		}

		if err = os.Symlink(found, target); err != nil {
			t.Fatal(err)
		}
	}

	// 2: TFLint found issues (cmd/cli.go:24-26 at v0.66.0). A relative --config
	// is read in each directory --recursive enters, so it is absolute
	// (docs/user-guide/working-directory.md:13-16).
	stdout, _, _ := run(t, dir, []string{"TFLINT_PLUGIN_DIR=" + plugins}, []int{0, 2},
		"tflint", "--recursive", "--config", filepath.Join(dir, ".tflint.hcl"), "--format", "json", "--no-color")

	var result struct {
		Issues []struct {
			Rule struct {
				Name string `json:"name"`
			} `json:"rule"`
			Message string `json:"message"`
			Range   struct {
				Filename string `json:"filename"`
				Start    struct {
					Line int `json:"line"`
				} `json:"start"`
			} `json:"range"`
		} `json:"issues"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}

	if err := json.Unmarshal([]byte(stdout), &result); err != nil {
		t.Fatalf("read TFLint's output: %v\n%s", err, stdout)
	}

	if len(result.Errors) > 0 {
		t.Fatalf("TFLint failed: %v", result.Errors)
	}

	out := make([]finding, 0, len(result.Issues))
	for _, issue := range result.Issues {
		out = append(out, finding{path.Clean(filepath.ToSlash(issue.Range.Filename)), issue.Range.Start.Line, issue.Rule.Name, issue.Message})
	}

	return out
}

// TestFixtures runs what a project runs over each fixture: check-terraform.ts
// and TFLint with the kit's configuration and the aws ruleset. flagged finds
// what its want.txt lists, which holds every check, and clean finds nothing.
func TestFixtures(t *testing.T) {
	t.Parallel()

	k := built(t)

	for _, name := range []string{"clean", "flagged"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			files, want := fixture(t, name)
			dir := project(t, files)
			found := append(checkTerraform(t, dir, "--engine=tofu"), lint(t, k, dir, "", "aws")...)

			if got := short(found); !slices.Equal(got, want) {
				t.Errorf("got\n%s\nwant\n%s\nfindings:\n%v", strings.Join(got, "\n"), strings.Join(want, "\n"), found)
			}

			if name != "flagged" {
				return
			}

			for _, c := range k.Checks {
				if !slices.ContainsFunc(want, func(line string) bool { return strings.HasSuffix(line, ": "+c.ID) }) {
					t.Errorf("want.txt has no finding of %s", c.ID)
				}
			}
		})
	}
}

// TestTFLintKnowsEveryRule turns every decided rule of every ruleset on and
// runs the pinned TFLint with it: a rule name the release does not have is an
// error there ("Rule not found", tflint/config.go:687-690 at v0.66.0), so
// testdata/rules cannot keep a rule the binary dropped.
func TestTFLintKnowsEveryRule(t *testing.T) {
	t.Parallel()

	k := built(t)

	var (
		config strings.Builder
		clouds []string
	)

	for _, name := range slices.Sorted(maps.Keys(k.Rulesets)) {
		every := *k.Rulesets[name]
		every.Groups = []Group{{State: "on", Why: "every rule", Rules: every.Rules()}}
		// The rules that cannot run without a setting get one.
		every.Settings = map[string]map[string]any{}

		for _, rule := range []string{"aws_resource_missing_tags", "aws_provider_missing_default_tags", "azurerm_resource_missing_tags"} {
			if slices.Contains(every.Rules(), rule) {
				every.Settings[rule] = map[string]any{"tags": []any{}}
			}
		}

		config.WriteString(render(&every))

		if !every.Bundled {
			clouds = append(clouds, name)
		}
	}

	lint(t, k, project(t, map[string]string{"main.tf": "locals {}\n"}), config.String(), clouds...)
}

// TestChecks covers the forms of each check beyond the fixtures, and the HCL
// the script's reader must read as comments, strings and heredocs.
func TestChecks(t *testing.T) {
	t.Parallel()

	lock := "provider \"registry.terraform.io/hashicorp/aws\" {\n  hashes = [\"h1:a\", \"h1:b\", \"h1:c\"]\n}\n"

	for _, tc := range []struct {
		name  string
		files map[string]string
		want  []string
	}{
		{"partial s3 backend, every file locks", map[string]string{
			"main.tf":           "terraform {\n  backend \"s3\" {}\n}\n",
			"prod.s3.tfbackend": "use_lockfile = true\n",
		}, nil},
		{"partial s3 backend, one file does not lock", map[string]string{
			"main.tf":            "terraform {\n  backend \"s3\" {}\n}\n",
			"prod.s3.tfbackend":  "use_lockfile = true\n",
			"stage.s3.tfbackend": "bucket = \"b\"\n# use_lockfile = true\n",
		}, []string{"stage.s3.tfbackend:1: state-locking"}},
		{"s3 locks in its block", map[string]string{
			"main.tf": "terraform {\n  backend \"s3\" { use_lockfile = true }\n}\n",
		}, nil},
		{"http backend without a lock address", map[string]string{
			"main.tf": "terraform {\n  backend \"http\" {\n    address = \"https://example.com\"\n  }\n}\n",
		}, []string{"main.tf:2: state-locking"}},
		{"oss with an empty tablestore_table", map[string]string{
			"main.tf": "terraform {\n  backend \"oss\" {\n    tablestore_table = \"\"\n  }\n}\n",
		}, []string{"main.tf:2: state-locking"}},
		{"consul with its lock off", map[string]string{
			"main.tf": "terraform {\n  backend \"consul\" {\n    lock = false\n  }\n}\n",
		}, []string{"main.tf:3: state-locking"}},
		{"inmem", map[string]string{"main.tf": "terraform {\n  backend \"inmem\" {}\n}\n"}, []string{"main.tf:2: state-locking"}},
		{"cloud and pg lock by themselves", map[string]string{
			"a/main.tf": "terraform {\n  cloud {}\n}\n",
			"b/main.tf": "terraform {\n  backend \"pg\" {}\n}\n",
		}, nil},
		{"a cloud block makes a root module", map[string]string{
			"main.tf": "terraform {\n  cloud {\n    organization = \"o\"\n  }\n}\nprovider \"aws\" {}\n",
		}, []string{".terraform.lock.hcl:1: lock-file"}},
		{"a root with providers and a lock file", map[string]string{
			"main.tf":             "terraform {\n  backend \"pg\" {}\n}\nresource \"aws_s3_bucket\" \"b\" {}\n",
			".terraform.lock.hcl": lock,
		}, nil},
		{"a root with a provider block and no lock file", map[string]string{
			"live/main.tf": "terraform {\n  backend \"pg\" {}\n}\nprovider \"aws\" {}\n",
		}, []string{"live/.terraform.lock.hcl:1: lock-file"}},
		{"a lock file from the other registry, short of platforms", map[string]string{
			"main.tf":             "terraform {\n  backend \"pg\" {}\n}\n",
			".terraform.lock.hcl": "# provider \"registry.opentofu.org/x/y\" {}\n\nprovider \"registry.opentofu.org/hashicorp/aws\" {\n  hashes = [\n    \"h1:a\",\n    \"zh:b\",\n  ]\n}\n",
		}, []string{".terraform.lock.hcl:3: lock-file", ".terraform.lock.hcl:3: lock-file"}},
		{"a root of terraform_data alone needs no lock file", map[string]string{
			"main.tf": "terraform {\n  backend \"pg\" {}\n}\nresource \"terraform_data\" \"d\" {}\n",
		}, nil},
		{"variables in provider requirements and required_version", map[string]string{
			"main.tf": "terraform {\n  required_version = var.v\n  required_providers {\n    aws = {\n      source  = \"hashicorp/aws\"\n      version = var.aws\n    }\n" +
				"    null = {\n      source  = \"hashicorp/null\"\n      version = \"3.2.4\" # var.null\n    }\n  }\n}\n",
		}, []string{"main.tf:2: literal-pins", "main.tf:6: literal-pins"}},
		{"the providers a module is handed are no pin", map[string]string{
			"main.tf": "terraform {\n  required_providers {\n    aws = {\n      source                = \"hashicorp/aws\"\n      version               = \"6.0.0\"\n" +
				"      configuration_aliases = [aws.east]\n    }\n    null = \"3.2.4\"\n    random = var.random\n  }\n}\n",
		}, []string{"main.tf:9: literal-pins"}},
		{"interpolation, a function and a local in pins", map[string]string{
			"main.tf": "module \"a\" {\n  source  = \"org/a/aws\"\n  version = \"${local.v}\"\n}\nmodule \"b\" {\n  source  = format(\"%s\", \"org/b/aws\")\n  version = \"1.0.0\"\n}\n" +
				"module \"c\" {\n  source  = \"org/c/aws\"\n  version = \"$${not_interpolated}\"\n}\n",
		}, []string{"main.tf:3: literal-pins", "main.tf:6: literal-pins"}},
		{"module sources in JSON", map[string]string{
			"main.tf.json": "{\n  \"module\": {\n    \"a\": {\"source\": \"github.com/org/repo?ref=main\"},\n" +
				"    \"b\": [{\"source\": \"git::ssh://git@example.com/r.git?ref=0123456789abcdef0123456789abcdef01234567\"}],\n" +
				"    \"c\": {\"source\": \"${var.source}\"}\n  }\n}\n",
		}, []string{"main.tf.json:3: module-source-pin", "main.tf.json:5: literal-pins"}},
		{"a source with no ref", map[string]string{
			"main.tf": "module \"a\" {\n  source = \"git@github.com:org/repo.git\"\n}\n",
		}, []string{"main.tf:2: module-source-pin"}},
		{"Mercurial at rev, and a commit after a subdirectory", map[string]string{
			"main.tf": "module \"a\" {\n  source = \"hg::https://example.com/r?rev=tip\"\n}\n" +
				"module \"b\" {\n  source = \"git::https://example.com/r.git//sub?ref=0123456789abcdef0123456789abcdef01234567\"\n}\n",
		}, []string{"main.tf:2: module-source-pin"}},
		// Each getter reads its own parameter, and takes the default branch when only the other one is there
		// (go-getter v1.8.10: get_hg.go:59, get_git.go:71).
		{"a commit in the parameter that the source's getter doesn't read", map[string]string{
			"main.tf": "module \"a\" {\n  source = \"hg::https://example.com/a?ref=0123456789abcdef0123456789abcdef01234567\"\n}\n" +
				"module \"b\" {\n  source = \"hg::https://example.com/b?rev=0123456789abcdef0123456789abcdef01234567\"\n}\n" +
				"module \"c\" {\n  source = \"git::https://example.com/c.git?rev=0123456789abcdef0123456789abcdef01234567\"\n}\n" +
				"module \"d\" {\n  source = \"github.com/org/d?rev=0123456789abcdef0123456789abcdef01234567\"\n}\n",
		}, []string{"main.tf:2: module-source-pin", "main.tf:8: module-source-pin", "main.tf:11: module-source-pin"}},
		// The engines get such an address over HTTP, so its ref pins nothing: only git:: makes it a repository.
		{"a repository's https address without git::, whatever its ref", map[string]string{
			"main.tf": "module \"a\" {\n  source = \"https://example.com/org/a.git\"\n}\nmodule \"b\" {\n  source = \"https://example.com/org/b.git?ref=main\"\n}\n" +
				"module \"c\" {\n  source = \"https://example.com/org/c.git//modules/c?ref=0123456789abcdef0123456789abcdef01234567\"\n}\n" +
				"module \"d\" {\n  source = \"https://example.com/org/d.git/archive/v1.2.0.zip\"\n}\nmodule \"e\" {\n  source = \"https://example.com/e.gitops.zip?from=x.git\"\n}\n",
		}, []string{"main.tf:2: module-source-pin", "main.tf:5: module-source-pin", "main.tf:8: module-source-pin"}},
		{"OCI sources: a tag moves, a digest does not", map[string]string{
			"main.tf": "module \"a\" {\n  source = \"oci://ghcr.io/org/a?tag=v1.2.0\"\n}\nmodule \"b\" {\n  source = \"oci://ghcr.io/org/b\"\n}\n" +
				"module \"c\" {\n  source = \"oci://ghcr.io/org/c//sub?digest=sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\"\n}\n",
		}, []string{"main.tf:2: module-source-pin", "main.tf:5: module-source-pin"}},
		{"blocks in JSON arrays, at every level", map[string]string{
			"live/main.tf.json": "{\n  \"terraform\": [{\"backend\": [{\n    \"local\": [{}]}]}],\n  \"module\": [{\n    \"a\": [{\"source\": \"github.com/org/a\"}]}],\n" +
				"  \"variable\": [{\n    \"password\": [{\n      \"type\": \"string\"}]}]\n}\n",
			"top/main.tf.json":  "[{\"terraform\": {\n  \"backend\": {\"inmem\": {}}}}]\n",
			"good/main.tf.json": "[{\"terraform\": [{\"backend\": [{\"s3\": [{\"use_lockfile\": true}]}]}], \"output\": [{\"module\": [{\"value\": [\"a\"]}]}]}]\n",
		}, []string{
			"live/.terraform.lock.hcl:1: lock-file", "live/main.tf.json:3: state-locking", "live/main.tf.json:5: module-source-pin",
			"live/main.tf.json:7: secret-variables", "top/main.tf.json:2: state-locking",
		}},
		{"a root with a provider block and no backend keeps local state", map[string]string{
			"live/main.tf":      "resource \"aws_s3_bucket\" \"b\" {}\nmodule \"m\" {\n  source = local.source\n}\n",
			"live/providers.tf": "\nprovider \"aws\" {}\nprovider \"null\" {}\n",
		}, []string{"live/main.tf:3: literal-pins", "live/providers.tf:2: state-locking"}},
		{"a provider block in a called module, an example and a test", map[string]string{
			"main.tf":                "terraform {\n  cloud {}\n}\nmodule \"a\" {\n  source = \"./modules/a/\"\n}\n",
			".terraform.lock.hcl":    lock,
			"modules/a/main.tf":      "provider \"aws\" {}\n",
			"examples/basic/main.tf": "provider \"aws\" {}\n",
			"modules/a/test/main.tf": "provider \"aws\" {}\n",
			"modules/b/main.tf":      "resource \"aws_s3_bucket\" \"b\" {}\n",
		}, nil},
		{"registry, local and archive sources", map[string]string{
			"main.tf": "module \"a\" {\n  source  = \"org/name/aws\"\n  version = \"1.0.0\"\n}\nmodule \"b\" {\n  source = \"../b\"\n}\nmodule \"c\" {\n  source = \"https://example.com/m.zip\"\n}\n",
		}, nil},
		{"secret variables", map[string]string{
			"main.tf": "variable \"client_secret\" {\n  type      = string\n  ephemeral = true\n}\n" +
				"variable \"password\" {\n  type      = string\n  sensitive = true\n  default   = null\n}\n" +
				"variable \"token_ttl\" {\n  type = number\n}\n" +
				"variable \"github_token\" {\n  type = string\n}\n" +
				"variable \"key\" {\n  sensitive = true\n  default   = {\n    a = \"b\"\n  }\n}\n",
		}, []string{"main.tf:13: secret-variables", "main.tf:18: secret-variables"}},
		{"switches and empty defaults hold no secret", map[string]string{
			"main.tf": "variable \"enable_api_token\" {\n  type = bool\n}\nvariable \"create_secret\" {\n  default = true\n}\n" +
				"variable \"keys\" {\n  type      = map(string)\n  sensitive = true\n  default   = {\n  }\n}\nvariable \"tokens\" {\n  sensitive = true\n  default   = []\n}\n" +
				"variable \"pins\" {\n  sensitive = true\n  default   = [1234]\n}\n",
			"more.tf.json": "{\"variable\": {\"rotate_password\": {\"type\": \"bool\"}, \"keys\": {\"sensitive\": true, \"default\": {}}}}\n",
		}, []string{"main.tf:19: secret-variables"}},
		{"suppressions in comments, not in strings or heredocs", map[string]string{
			"main.tf": "locals {\n  a = \"tflint-ignore: all # // /*\" # trivy:ignore:AVD-AWS-0001\n  // checkov:skip=CKV_AWS_1\n  /* one\n  kics-scan ignore */\n" +
				"  b = <<-EOT\n    # tflint-ignore: all\n    ${\"}\"} # tfsec:ignore\n  EOT\n  c = \"${lookup(local.m, \"#tflint-ignore\")}\"\n  # bridgecrew:skip=X\n}\n",
			"test.tftest.hcl": "# tflint-ignore-file: all\n",
			"x.tfvars":        "# tfsec:ignore:aws-s3\n# cortex:skip=CKV_AWS_1\n",
		}, []string{
			"main.tf:2: inline-suppression", "main.tf:3: inline-suppression", "main.tf:4: inline-suppression", "main.tf:11: inline-suppression",
			"test.tftest.hcl:1: inline-suppression", "x.tfvars:1: inline-suppression", "x.tfvars:2: inline-suppression",
		}},
		{"a Checkov skip with its reason is a written decision", map[string]string{
			"main.tf": "#checkov:skip=CKV_AWS_18 :The bucket holds the access logs itself\n# bridgecrew:skip=CKV2_AWS_5: Attached in the module that takes it\n" +
				"# checkov:skip=CKV_AWS_18:\n# checkov:skip=CKV_AWS_18: \n# trivy:ignore:AVD-AWS-0089 The bucket holds the access logs itself\n" +
				"# checkov:skip=CKV_AWS_18:It holds the logs tfsec:ignore:aws-s3-enable-bucket-logging\n",
		}, []string{"main.tf:3: inline-suppression", "main.tf:4: inline-suppression", "main.tf:5: inline-suppression", "main.tf:6: inline-suppression"}},
		{"a Checkov skip whose reason says nothing", map[string]string{
			"main.tf": "# checkov:skip=CKV_AWS_18:.\n# checkov:skip=CKV_AWS_19: TODO\n# checkov:skip=CKV_AWS_20:fixme: say why\n" +
				"# checkov:skip=CKV_AWS_21:The files of the TODO app are public\n# checkov:skip=CKV_AWS_22:(the load balancer ends TLS)\n" +
				"# checkov:skip=CKV_AWS_23:x\n# checkov:skip=CKV_AWS_24: skip\n# checkov:skip=CKV_AWS_25:n/a\n# checkov:skip=CKV_AWS_26:Intentional.\n" +
				"# checkov:skip=CKV_AWS_27:公開サイト用のバケット\n# checkov:skip=CKV_AWS_28:Not needed\n",
		}, []string{
			"main.tf:1: inline-suppression", "main.tf:2: inline-suppression", "main.tf:3: inline-suppression", "main.tf:6: inline-suppression",
			"main.tf:7: inline-suppression", "main.tf:8: inline-suppression", "main.tf:9: inline-suppression",
		}},
		{"a heredoc does not end the block", map[string]string{
			"main.tf": "terraform {\n  backend \"s3\" {\n    key = <<EOT\n}\nEOT\n    use_lockfile = true\n  }\n}\n",
		}, nil},
		{"OpenTofu's own files", map[string]string{
			"a.tofu.json": "{}", "b.tofutest.hcl": "", "c.tftest.hcl": "", "d.tofu": "",
		}, []string{"a.tofu.json:1: tofu-files", "b.tofutest.hcl:1: tofu-files", "d.tofu:1: tofu-files"}},
		{"state and the working folder", map[string]string{
			"x/terraform.tfstate.1700000000.backup": "{}", ".terraform/modules/modules.json": "{}", "testdata/terraform.tfstate": "{}",
			"terraform.tfstate.d/dev/terraform.tfstate": "{}",
		}, []string{".terraform/modules/modules.json:1: state-in-git", "terraform.tfstate.d/dev/terraform.tfstate:1: state-in-git", "x/terraform.tfstate.1700000000.backup:1: state-in-git"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			if got := short(checkTerraform(t, project(t, tc.files), "--engine=terraform")); !slices.Equal(got, slices.Sorted(slices.Values(tc.want))) {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}
}

// oidcRole is an aws_iam_role whose trust policy is a jsonencode of one
// statement with the condition given.
func oidcRole(condition string) string {
	return "resource \"aws_iam_role\" \"deploy\" {\n  assume_role_policy = jsonencode({\n    Statement = [{\n      Effect    = \"Allow\"\n" +
		"      Action    = \"sts:AssumeRoleWithWebIdentity\"\n      Principal = { Federated = \"arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com\" }\n" +
		"      " + condition + "\n    }]\n  })\n}\n"
}

// oidcDocument is an aws_iam_policy_document of one statement with the
// conditions given.
func oidcDocument(conditions string) string {
	return "data \"aws_iam_policy_document\" \"trust\" {\n  statement {\n    actions = [\"sts:AssumeRoleWithWebIdentity\"]\n    principals {\n      type        = \"Federated\"\n" +
		"      identifiers = [\"arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com\"]\n    }\n" + conditions + "  }\n}\n"
}

func oidcCondition(test, claim, values string) string {
	return "    condition {\n      test     = \"" + test + "\"\n      variable = \"token.actions.githubusercontent.com:" + claim + "\"\n      values   = " + values + "\n    }\n"
}

// TestOIDCWildcardSub covers how each cloud writes its trust in GitHub
// Actions, and what a subject may leave open.
func TestOIDCWildcardSub(t *testing.T) {
	t.Parallel()

	const (
		aud  = "\"token.actions.githubusercontent.com:aud\" = \"sts.amazonaws.com\""
		sub  = "\"token.actions.githubusercontent.com:sub\" = "
		gcp  = "resource \"google_iam_workload_identity_pool_provider\" \"github\" {\n  oidc {\n    issuer_uri = \"https://token.actions.githubusercontent.com\"\n  }\n"
		flex = "resource \"azuread_application_flexible_federated_identity_credential\" \"github\" {\n  issuer = \"https://token.actions.githubusercontent.com\"\n  claims_matching_expression = "
		azr  = "resource \"azurerm_federated_identity_credential\" \"github\" {\n  issuer = \"https://token.actions.githubusercontent.com\"\n"
	)

	google := func(condition string) string {
		return gcp + "  attribute_condition = \"" + condition + "\"\n}\n"
	}

	heredoc := func(subject string) string {
		return "resource \"aws_iam_role\" \"deploy\" {\n  assume_role_policy = <<-JSON\n    {\n      \"Statement\": {\n        \"Effect\": \"Allow\",\n" +
			"        \"Principal\": {\"Federated\": \"${aws_iam_openid_connect_provider.github.arn}\"},\n        \"Action\": [\"sts:AssumeRoleWithWebIdentity\"],\n" +
			"        \"Condition\": {\n          \"StringLike\": {\"token.actions.githubusercontent.com:sub\": \"" + subject + "\"}\n        }\n      }\n    }\n  JSON\n}\n"
	}

	for _, tc := range []struct {
		name, config string
		line         int // of the finding, or 0 for none
	}{
		{"every repository of an organization", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme/*\" } }"), 7},
		{"every repository, on one branch", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme/*:ref:refs/heads/main\" } }"), 7},
		{"a prefix that another repository can take", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme/api*\" } }"), 7},
		{"any organization", oidcRole("Condition = { StringLike = { " + sub + "\"repo:*/api:*\" } }"), 7},
		{"a star alone", oidcRole("Condition = { StringLike = { " + sub + "\"*\" } }"), 7},
		{"one wide subject among good ones", oidcRole("Condition = { StringLike = { " + sub + "[\"repo:acme/api:*\", \"repo:acme/*\"] } }"), 7},
		{"no sub, only the audience", oidcRole("Condition = { StringEquals = { " + aud + " } }"), 3},
		{"no condition", oidcRole(""), 3},
		{"a sub that only leaves one out", oidcRole("Condition = { StringNotEquals = { " + sub + "\"repo:acme/web:pull_request\" } }"), 3},
		{"an organization from a variable", oidcRole("Condition = { StringLike = { " + sub + "\"repo:${var.org}/*\" } }"), 7},
		{"JSON in a heredoc", heredoc("repo:acme/*"), 9},
		{"a policy document", oidcDocument(oidcCondition("StringLike", "sub", "[\"repo:acme/*\"]")), 11},
		{"a policy document with no sub", oidcDocument(oidcCondition("StringEquals", "aud", "[\"sts.amazonaws.com\"]")), 2},
		{"Google with no condition", gcp + "}\n", 1},
		{"Google with every repository", gcp + "  attribute_condition = \"assertion.sub.startsWith('repo:acme/')\"\n}\n", 5},
		{"Azure with a wide expression", flex + "\"claims['sub'] matches 'repo:acme/*' and claims['repository_owner_id'] eq '123456'\"\n}\n", 3},
		{"Azure with a wide subject", azr + "  subject = \"repo:acme/*\"\n}\n", 3},

		{"a subject that names the owner alone", oidcRole("Condition = { StringLike = { " + sub + "\"repository_owner:acme:*\" } }"), 7},
		{"a subject of an owner and an environment", oidcRole("Condition = { StringEquals = { " + sub + "\"environment:prod:repository_owner:acme\" } }"), 7},
		{"a subject of an owner's ID and every repository", oidcRole("Condition = { StringLike = { " + sub + "\"repository_owner_id:123456:repository:acme/*\" } }"), 7},
		{"Google with a branch of any repository", google("assertion.ref == 'refs/heads/main'"), 5},
		{"Google with a condition that always holds", google("true"), 5},
		{"Google with every repository but one", google("assertion.repository != 'acme/web'"), 5},
		{"Google with a negated condition", google("!(assertion.repository == 'acme/web')"), 5},
		{"Google with a claim that is only there", google("has(assertion.repository) && assertion.repository.endsWith('/api')"), 5},
		{"Google with one wide branch", google("assertion.repository == 'acme/api' || assertion.ref == 'refs/heads/main'"), 5},
		{"Google with one wide branch in brackets", google("assertion.ref == 'refs/heads/main' && (assertion.repository == 'acme/api' || assertion.actor == 'octocat')"), 5},
		{"Google with a wide branch of a subject", google("assertion.repository == 'acme/api' || assertion.sub.startsWith('repo:acme/')"), 5},
		{"Google with a pattern that starts anywhere", google("assertion.repository.matches('acme/api$')"), 5},
		{"Google with a pattern that ends anywhere", google("assertion.repository.matches('^acme/api')"), 5},
		{"Google with one anchor for each half of a pattern", google("assertion.repository.matches('^acme/api|acme/web$')"), 5},
		{"Google with a pattern of every repository", google("assertion.repository.matches('^acme/[^/]+$')"), 5},
		{"Google with an owner's prefix", google("assertion.repository_owner.startsWith('acme')"), 5},
		{"Google with an attribute that holds the branch", google("attribute.source == 'refs/heads/main'\"\n  attribute_mapping = { \"attribute.source\" = \"assertion.ref\" }\n  description = \""), 5},
		{"Google with one key in brackets that is not the repository", google("assertion['ref'] == 'refs/heads/main'"), 5},

		{"a workflow of every repository of an owner", oidcRole("Condition = { StringLike = { " + sub + "\"job_workflow_ref:acme/*\" } }"), 7},
		{"a subject of an environment alone", oidcRole("Condition = { StringEquals = { " + sub + "\"environment:production\" } }"), 7},
		{"Azure with one narrow branch and one of the audience", flex + "\"claims['sub'] eq 'repo:acme/api:ref:refs/heads/main' or claims['aud'] eq 'api://AzureADTokenExchange'\"\n}\n", 1},
		{"Azure with a wide branch in brackets", flex + "\"claims['aud'] eq 'api://AzureADTokenExchange' and (claims['repository'] eq 'acme/api' or claims['sub'] matches 'repo:acme/*')\"\n}\n", 3},

		{"a subject that names the owner and the repository", oidcRole("Condition = { StringLike = { " + sub + "\"repository_owner:acme:repository:acme/api:*\" } }"), 0},
		{"a subject that names the owner and a workflow", oidcRole("Condition = { StringLike = { " + sub + "\"repository_owner:acme:job_workflow_ref:acme/deploy/.github/workflows/deploy.yml@*\" } }"), 0},
		{"a subject whose end is a variable", oidcRole("Condition = { StringLike = { " + sub + "\"repository_owner:acme:${var.rest}\" } }"), 0},
		{"Google with a key in brackets", google("assertion['repository'] == 'acme/api'"), 0},
		{"Google with a key in brackets and double quotes", google("assertion[\\\"repository\\\"] == \\\"acme/api\\\""), 0},
		{"Google with a value first", google("'acme/api' == assertion.repository"), 0},
		{"Google with a list of repositories", google("assertion.repository in ['acme/api', 'acme/web']"), 0},
		{"Google with two narrow branches", google("(assertion.repository == 'acme/api' && assertion.ref == 'refs/heads/main') || assertion.repository_id == '1296269'"), 0},
		{"Google with a wide term beside a narrow one", google("assertion.ref != 'refs/heads/dev' && assertion.repository == 'acme/api'"), 0},
		{"Google with an owner's ID in a branch", google("assertion.repository_owner_id == '123456' || assertion.repository == 'acme/api'"), 0},
		{"Google with a whole pattern", google("assertion.sub.matches('^repo:acme/(?:api|web):ref:refs/heads/.*$')"), 0},
		{"Google with a workflow", google("assertion.job_workflow_ref == 'acme/deploy/.github/workflows/deploy.yml@refs/heads/main'"), 0},
		{"Google with a value that has the operators in it", google("assertion.repository == 'acme/api' && assertion.workflow == 'a || b'"), 0},
		{"Google with an attribute that holds the repository", google("attribute.source == 'acme/api'\"\n  attribute_mapping = { \"attribute.source\" = \"assertion.repository\" }\n  description = \""), 0},
		{"Google with a condition from a variable", google("${var.condition} && assertion.ref == 'refs/heads/main'"), 0},
		{"Google with repositories from a variable", google("assertion.repository in ${jsonencode(var.repositories)}"), 0},
		{"Google with a function of the claim", google("assertion.repository.lowerAscii() == 'acme/api'"), 0},
		{"a branch", oidcRole("Condition = { StringEquals = { " + aud + ", " + sub + "\"repo:acme/api:ref:refs/heads/main\" } }"), 0},
		{"an environment", oidcRole("Condition = { StringEquals = { " + sub + "\"repo:acme/api:environment:prod\" } }"), 0},
		{"one repository, whatever runs in it", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme/api:*\" } }"), 0},
		{"a repository with its immutable IDs left open", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme@*/api@*:ref:refs/heads/main\" } }"), 0},
		{"a repository from a variable", oidcRole("Condition = { StringLike = { " + sub + "\"repo:${var.repository}:*\" } }"), 0},
		{"a whole condition from a variable", oidcRole("Condition = var.condition"), 0},
		{"a list built by an expression", oidcRole("Condition = { StringLike = { " + sub + "[for r in var.repositories : \"repo:acme/${r}:*\"] } }"), 0},
		{"another claim that names the repository", oidcRole("Condition = { StringLike = { " + sub + "\"repo:acme/*\" }, StringEquals = { \"token.actions.githubusercontent.com:repository_id\" = \"1296269\" } }"), 0},
		{"a heredoc that names the repository", heredoc("repo:acme/api:ref:refs/heads/main"), 0},
		{"a policy document that names it", oidcDocument(oidcCondition("StringEquals", "aud", "[\"sts.amazonaws.com\"]") + oidcCondition("StringLike", "sub", "[\"repo:acme/api:*\"]")), 0},
		{"conditions made by a dynamic block", oidcDocument("    dynamic \"condition\" {\n      for_each = var.conditions\n      content {\n        test     = \"StringLike\"\n        variable = condition.key\n        values   = condition.value\n      }\n    }\n"), 0},
		{"Google with one repository", gcp + "  attribute_condition = \"assertion.repository == 'acme/api'\"\n}\n", 0},
		{"Google with an owner, narrowed by its bindings", gcp + "  attribute_condition = \"assertion.repository_owner == 'acme'\"\n}\n", 0},
		{"Google with a branch prefix of one repository", gcp + "  attribute_condition = \"assertion.sub.startsWith('repo:acme/api:')\"\n}\n", 0},
		{"Azure with one repository", flex + "\"claims['sub'] matches 'repo:acme/*' and claims['repository_id'] eq '456789'\"\n}\n", 0},
		{"Azure with two narrow branches", flex + "\"claims['sub'] eq 'repo:acme/api:ref:refs/heads/main' or claims['sub'] eq 'repo:acme/web:environment:this or that'\"\n}\n", 0},
		{"Azure with a branch in brackets beside one repository", flex + "\"(claims['ref'] eq 'refs/heads/main' or claims['ref'] eq 'refs/heads/next') and claims['repository_id'] eq '456789'\"\n}\n", 0},
		{"Azure with a branch from a variable", flex + "\"claims['repository'] eq 'acme/api' or ${var.more}\"\n}\n", 0},
		{"a workflow of one repository", oidcRole("Condition = { StringLike = { " + sub + "\"job_workflow_ref:acme/deploy/.github/workflows/deploy.yml@*\" } }"), 0},
		{"a repository's ID in a subject", oidcRole("Condition = { StringLike = { " + sub + "\"repository_id:1296269:*\" } }"), 0},
		{"a whole subject from two variables", oidcRole("Condition = { StringLike = { " + sub + "\"${var.prefix}${var.repository}:*\" } }"), 0},
		{"Azure with one subject", azr + "  subject = \"repo:acme/api:environment:prod\"\n}\n", 0},
		{"another provider's subject", "resource \"aws_iam_role\" \"pods\" {\n  assume_role_policy = jsonencode({\n    Statement = [{\n      Action    = \"sts:AssumeRoleWithWebIdentity\"\n      Condition = { StringLike = { \"oidc.eks.example.com:sub\" = \"system:serviceaccount:*\" } }\n    }]\n  })\n}\n", 0},
		{"a policy that manages the provider", "data \"aws_iam_policy_document\" \"admin\" {\n  statement {\n    actions   = [\"iam:GetOpenIDConnectProvider\"]\n    resources = [\"arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com\"]\n  }\n}\n", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var want []string
			if tc.line > 0 {
				want = []string{fmt.Sprintf("main.tf:%d: oidc-wildcard-sub", tc.line)}
			}

			if got := short(checkTerraform(t, project(t, map[string]string{"main.tf": tc.config}), "--engine=tofu")); !slices.Equal(got, want) {
				t.Errorf("got %v, want %v\n%s", got, want, tc.config)
			}
		})
	}
}

// TestPublicDatabasePort covers each resource that opens a port, and the
// ports and sources that are fine.
func TestPublicDatabasePort(t *testing.T) {
	t.Parallel()

	inline := func(ingress string) string {
		return "resource \"aws_security_group\" \"db\" {\n" + ingress + "}\n"
	}
	ingress := func(from, to, protocol, source string) string {
		return inline("  ingress {\n    from_port = " + from + "\n    to_port = " + to + "\n    protocol = \"" + protocol + "\"\n    " + source + "\n  }\n")
	}
	rule := func(kind, port, source string) string {
		return "resource \"aws_security_group_rule\" \"db\" {\n  type = \"" + kind + "\"\n  from_port = " + port + "\n  to_port = " + port + "\n  protocol = \"tcp\"\n  " + source + "\n}\n"
	}
	google := func(body string) string {
		return "resource \"google_compute_firewall\" \"db\" {\n" + body + "}\n"
	}
	azure := func(access, port, source string) string {
		return "resource \"azurerm_network_security_rule\" \"db\" {\n  direction = \"Inbound\"\n  access = \"" + access + "\"\n  protocol = \"Tcp\"\n  " + port + "\n  " + source + "\n}\n"
	}

	sql := func(address, network string) string {
		return "resource \"google_sql_database_instance\" \"db\" {\n  settings {\n    ip_configuration {\n      " + address + "\n\n      authorized_networks {\n        value = \"" + network + "\"\n      }\n    }\n  }\n}\n"
	}
	firewall := func(kind, suffix, from, to string) string {
		return "resource \"" + kind + "\" \"db\" {\n  start_" + suffix + " = \"" + from + "\"\n  end_" + suffix + " = \"" + to + "\"\n}\n"
	}
	cache := func(name, public string) string {
		return "resource \"azurerm_redis_cache\" \"" + name + "\" {\n  public_network_access_enabled = " + public + "\n}\n"
	}
	redis := func(here bool, name string) string {
		if here {
			name = "azurerm_redis_cache." + name + ".name"
		} else {
			name = "var." + name
		}

		return "resource \"azurerm_redis_firewall_rule\" \"db\" {\n  redis_cache_name = " + name + "\n  start_ip = \"0.0.0.0\"\n  end_ip = \"255.255.255.255\"\n}\n"
	}

	const (
		world = "cidr_blocks = [\"0.0.0.0/0\"]"
		any6  = "ipv6_cidr_blocks = [\"::/0\"]"
	)

	for _, tc := range []struct {
		name, config string
		line         int
	}{
		{"PostgreSQL in a rule", rule("ingress", "5432", world), 1},
		{"MySQL over IPv6", rule("ingress", "3306", any6), 1},
		{"Valkey in a rule of its own kind", "resource \"aws_vpc_security_group_ingress_rule\" \"db\" {\n  cidr_ipv4 = \"0.0.0.0/0\"\n  from_port = 6379\n  to_port = 6379\n  ip_protocol = \"tcp\"\n}\n", 1},
		{"MongoDB inline", ingress("27017", "27017", "tcp", world), 2},
		{"a range that holds SQL Server", ingress("1000", "2000", "tcp", world), 2},
		{"every protocol", ingress("0", "0", "-1", world), 2},
		{"the world beside another source", ingress("9092", "9092", "tcp", "cidr_blocks = [var.office, \"0.0.0.0/0\"]"), 2},
		{"a list of objects", inline("  ingress = [{\n    from_port = 4222\n    to_port = 4222\n    protocol = \"tcp\"\n    " + world + "\n  }]\n"), 2},
		{"a dynamic block", inline("  dynamic \"ingress\" {\n    for_each = var.sources\n    content {\n      from_port = 9200\n      to_port = 9200\n      protocol = \"tcp\"\n      " + world + "\n    }\n  }\n"), 4},
		{"Memcached over UDP", ingress("11211", "11211", "udp", world), 2},
		{"Google", google("  source_ranges = [\"0.0.0.0/0\"]\n  allow {\n    protocol = \"tcp\"\n    ports = [\"443\", \"5432\"]\n  }\n"), 3},
		{"Google with no port, which is each one", google("  source_ranges = [\"0.0.0.0/0\"]\n  allow {\n    protocol = \"tcp\"\n  }\n"), 3},
		{"Google with no source, which is every address", google("  allow {\n    protocol = \"tcp\"\n    ports = [\"5432\"]\n  }\n"), 2},
		{"every protocol in capitals", "resource \"aws_vpc_security_group_ingress_rule\" \"db\" {\n  cidr_ipv4 = \"0.0.0.0/0\"\n  ip_protocol = \"ALL\"\n}\n", 1},
		{"Azure from anywhere", azure("Allow", "destination_port_range = \"1433\"", "source_address_prefix = \"*\""), 1},
		{"Azure from the internet, in a range", azure("Allow", "destination_port_ranges = [\"443\", \"5000-6000\"]", "source_address_prefix = \"Internet\""), 1},
		{"Azure inline", "resource \"azurerm_network_security_group\" \"db\" {\n  security_rule {\n    direction = \"Inbound\"\n    access = \"Allow\"\n    protocol = \"*\"\n    destination_port_range = \"*\"\n    source_address_prefix = \"0.0.0.0/0\"\n  }\n}\n", 2},

		{"Redshift", rule("ingress", "5439", world), 1},
		{"etcd, which holds a cluster's secrets", ingress("2379", "2380", "tcp", world), 2},
		{"RabbitMQ", rule("ingress", "5672", world), 1},
		{"Oracle", rule("ingress", "1521", world), 1},
		{"CouchDB", rule("ingress", "5984", world), 1},
		{"Cassandra", rule("ingress", "9042", world), 1},
		{"Cloud SQL", sql("ipv4_enabled = true", "0.0.0.0/0"), 6},
		{"Cloud SQL with a public address by default", sql("", "0.0.0.0/0"), 6},
		{"Cloud SQL from half of the internet, in a dynamic block", "resource \"google_sql_database_instance\" \"db\" {\n  settings {\n    ip_configuration {\n      dynamic \"authorized_networks\" {\n" +
			"        for_each = var.halves\n        content {\n          value = \"128.0.0.0/1\"\n        }\n      }\n    }\n  }\n}\n", 6},
		{"an Azure database from every address", firewall("azurerm_postgresql_flexible_server_firewall_rule", "ip_address", "0.0.0.0", "255.255.255.255"), 1},
		{"an Azure database from all but the first address", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.1", "255.255.255.255"), 1},
		{"Azure's Redis, which names them otherwise", firewall("azurerm_redis_firewall_rule", "ip", "0.0.0.0", "255.255.255.255"), 1},
		{"an Azure database from all but the first 1/256", firewall("azurerm_mssql_firewall_rule", "ip_address", "1.0.0.0", "255.255.255.255"), 1},
		{"an Azure database from all but the last 1/256", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.0", "254.255.255.255"), 1},
		{"an Azure database from the first half of the internet", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.0", "127.255.255.255"), 1},
		{"an Azure database from the second half", firewall("azurerm_mssql_firewall_rule", "ip_address", "128.0.0.0", "255.255.255.255"), 1},
		{"every service on Azure, also of other customers", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.0", "0.0.0.0"), 1},

		{"half of the internet, twice", ingress("5432", "5432", "tcp", "cidr_blocks = [\"0.0.0.0/1\", \"128.0.0.0/1\"]"), 2},
		{"half of the internet over IPv6", ingress("5432", "5432", "tcp", "ipv6_cidr_blocks = [\"8000::/1\"]"), 2},

		{"Cloud SQL from the office", sql("", "203.0.113.0/24"), 0},
		{"Cloud SQL that asks for a client certificate", sql("ssl_mode = \"TRUSTED_CLIENT_CERTIFICATE_REQUIRED\"", "0.0.0.0/0"), 0},
		{"Cloud SQL with no public address", sql("ipv4_enabled = false", "0.0.0.0/0"), 0},
		{"Cloud SQL with a public address where a variable says so", sql("ipv4_enabled = var.public", "0.0.0.0/0"), 0},
		{"an Azure database with no public address, further on", redis(true, "a") + cache("a", "false"), 0},
		{"an Azure database with a public address, beside one without", redis(true, "b") + cache("a", "false") + cache("b", "true"), 1},
		{"an Azure database that another folder makes", redis(false, "a") + cache("a", "false"), 1},
		{"an address that Azure's Redis never sees", firewall("azurerm_redis_firewall_rule", "ip", "0.0.0.0", "0.0.0.0"), 0},
		{"an Azure database from less than half", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.1", "127.255.255.255"), 0},
		{"an Azure database from a variable", firewall("azurerm_mssql_firewall_rule", "ip_address", "0.0.0.0", "${var.last}"), 0},
		{"an Azure database from the office", firewall("azurerm_mssql_firewall_rule", "ip_address", "203.0.113.0", "203.0.113.255"), 0},
		{"a network whose size starts with 1", ingress("5432", "5432", "tcp", "cidr_blocks = [\"10.0.0.0/16\"]"), 0},
		{"a web server", ingress("443", "443", "tcp", world), 0},
		{"ports that many other servers use", inline("  ingress {\n    from_port = 8080\n    to_port = 8123\n    protocol = \"tcp\"\n    " + world + "\n  }\n  ingress {\n    from_port = 9000\n    to_port = 9000\n    protocol = \"tcp\"\n    " + world + "\n  }\n  ingress {\n    from_port = 80\n    to_port = 80\n    protocol = \"tcp\"\n    " + world + "\n  }\n"), 0},
		{"the database's own network", ingress("5432", "5432", "tcp", "cidr_blocks = [\"10.0.0.0/8\"]"), 0},
		{"another security group", ingress("5432", "5432", "tcp", "security_groups = [aws_security_group.api.id]"), 0},
		{"what goes out", rule("egress", "5432", world), 0},
		{"a ping", ingress("-1", "-1", "icmp", world), 0},
		{"media over UDP", ingress("10000", "60000", "udp", world), 0},
		{"a port from a variable", ingress("var.port", "var.port", "tcp", world), 0},
		{"Google's own network", google("  source_ranges = [\"10.0.0.0/8\"]\n  allow {\n    protocol = \"tcp\"\n    ports = [\"5432\"]\n  }\n"), 0},
		{"Google from a tag", google("  source_tags = [\"api\"]\n  allow {\n    protocol = \"tcp\"\n    ports = [\"5432\"]\n  }\n"), 0},
		{"Google from a service account", google("  source_service_accounts = [var.account]\n  allow {\n    protocol = \"tcp\"\n    ports = [\"5432\"]\n  }\n"), 0},
		{"Google from a variable", google("  source_ranges = var.ranges\n  allow {\n    protocol = \"tcp\"\n    ports = [\"5432\"]\n  }\n"), 0},
		{"Google, what goes out", google("  direction = \"EGRESS\"\n  source_ranges = [\"0.0.0.0/0\"]\n  allow {\n    protocol = \"all\"\n  }\n"), 0},
		{"Google, turned off", google("  disabled = true\n  source_ranges = [\"0.0.0.0/0\"]\n  allow {\n    protocol = \"all\"\n  }\n"), 0},
		{"Azure, denied", azure("Deny", "destination_port_range = \"*\"", "source_address_prefix = \"*\""), 0},
		{"Azure's virtual network", azure("Allow", "destination_port_range = \"5432\"", "source_address_prefix = \"VirtualNetwork\""), 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var want []string
			if tc.line > 0 {
				want = []string{fmt.Sprintf("main.tf:%d: public-database-port", tc.line)}
			}

			if got := short(checkTerraform(t, project(t, map[string]string{"main.tf": tc.config}), "--engine=tofu")); !slices.Equal(got, want) {
				t.Errorf("got %v, want %v\n%s", got, want, tc.config)
			}
		})
	}
}

// TestPublicBucket holds what makes a bucket public in each cloud. S3 keeps a new bucket private when nothing
// is said (https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html), and
// aws_s3_bucket_public_access_block turns off each setting that it leaves out.
func TestPublicBucket(t *testing.T) {
	t.Parallel()

	block := func(kind, name, body string) string {
		return "resource \"" + kind + "\" \"" + name + "\" {\n  " + strings.ReplaceAll(body, "; ", "\n  ") + "\n}\n"
	}

	const (
		private = "bucket = aws_s3_bucket.a.id; block_public_acls = true; ignore_public_acls = true; block_public_policy = true; "
		open    = "bucket = aws_s3_bucket.a.id; block_public_policy = false"
		site    = "bucket = google_storage_bucket.a.name; role = \"roles/storage.objectViewer\"; member = \"allUsers\""
		read    = "Effect = \"Allow\", Action = \"s3:GetObject\", Resource = \"*\""
	)

	policy := func(statement string) string {
		return block("aws_s3_bucket_policy", "a", "bucket = aws_s3_bucket.a.id; policy = jsonencode({ Statement = [{ "+statement+" }] })")
	}
	document := func(statement string) string {
		return "data " + strings.TrimPrefix(block("aws_iam_policy_document", "a", "statement {; "+statement+"; }"), "resource ") +
			block("aws_s3_bucket_policy", "a", "bucket = aws_s3_bucket.a.id; policy = data.aws_iam_policy_document.a.json")
	}
	grant := func(uri string) string {
		return "grant {; grantee {; type = \"Group\"; uri = \"http://acs.amazonaws.com/groups/" + uri + "\"; }; permission = \"READ\"; }"
	}
	reader := func(member string) string {
		return "data " + strings.TrimPrefix(block("google_iam_policy", "a", "binding {; role = \"roles/storage.objectViewer\"; members = [\""+member+"\"]; }"), "resource ") +
			block("google_storage_bucket_iam_policy", "a", "bucket = google_storage_bucket.a.name; policy_data = data.google_iam_policy.a.policy_data")
	}
	// The website is one bucket, and the other one is open.
	beside := func(site, opened string) string {
		return block("aws_s3_bucket_website_configuration", "site", "bucket = "+site) +
			block("aws_s3_bucket_public_access_block", "a", "bucket = "+opened+"; block_public_policy = false")
	}

	for _, tc := range []struct {
		name  string
		files []string
		want  bool
	}{
		{"a public ACL", []string{block("aws_s3_bucket_acl", "a", "acl = \"public-read\"")}, true},
		{"an ACL that lets anyone write", []string{block("aws_s3_bucket", "a", "acl = \"public-read-write\"")}, true},
		{"an ACL for every AWS account", []string{block("aws_s3_object", "a", "acl = \"authenticated-read\"")}, true},
		{"a setting that is off", []string{block("aws_s3_bucket_public_access_block", "a", private+"restrict_public_buckets = false")}, true},
		{"a setting that is left out", []string{block("aws_s3_bucket_public_access_block", "a", private)}, true},
		{"the settings of the whole account", []string{block("aws_s3_account_public_access_block", "a", "block_public_acls = true")}, true},
		{"everyone on Google Cloud", []string{block("google_storage_bucket_iam_member", "a", site)}, true},
		{"everyone in a list", []string{block("google_storage_bucket_iam_binding", "a", "members = [var.reader, \"allAuthenticatedUsers\"]")}, true},
		{"everyone in Google's ACL", []string{block("google_storage_bucket_acl", "a", "role_entity = [\"READER:allUsers\"]")}, true},
		{"everyone as an entity", []string{block("google_storage_default_object_access_control", "a", "entity = \"allUsers\"")}, true},
		{"a named ACL of Google", []string{block("google_storage_bucket_acl", "a", "predefined_acl = \"publicRead\"")}, true},
		{"an account on Azure", []string{block("azurerm_storage_account", "a", "allow_nested_items_to_be_public = true")}, true},
		{"a container on Azure", []string{block("azurerm_storage_container", "a", "container_access_type = \"blob\"")}, true},
		{"only the grant is called public", []string{block("google_storage_bucket_iam_member", "public", site)}, true},
		{"a name that says it is not public", []string{block("azurerm_storage_container", "non_public", "container_access_type = \"blob\"")}, true},
		{"another bucket is the website", []string{block("google_storage_bucket", "b", "website {}") + block("google_storage_bucket_iam_member", "a", site)}, true},
		{"a policy for everyone", []string{policy(read + ", Principal = \"*\"")}, true},
		{"a policy for every account", []string{policy(read + ", Principal = { AWS = \"*\" }")}, true},
		{"a policy for every account in a list", []string{policy(read + ", Principal = { AWS = [\"*\"] }")}, true},
		{"a policy that only asks for TLS", []string{policy(read + ", Principal = \"*\", Condition = { Bool = { \"aws:SecureTransport\" = \"true\" } }")}, true},
		{"a policy in a heredoc", []string{block("aws_s3_bucket_policy", "a", "bucket = aws_s3_bucket.a.id; policy = <<EOF\n{\"Statement\": {\"Effect\": \"Allow\", \"Principal\": \"*\", \"Action\": \"s3:GetObject\", \"Resource\": \"*\"}}\nEOF")}, true},
		{"a policy document", []string{document("principals {; type = \"*\"; identifiers = [\"*\"]; }")}, true},
		{"a grant to everyone", []string{block("aws_s3_bucket_acl", "a", "access_control_policy {; "+grant("global/AllUsers")+"; }")}, true},
		{"a grant to every account", []string{block("aws_s3_bucket_acl", "a", "access_control_policy {; "+grant("global/AuthenticatedUsers")+"; }")}, true},
		{"a grant of the bucket", []string{block("aws_s3_bucket", "a", "grant {; type = \"Group\"; uri = \"http://acs.amazonaws.com/groups/global/AllUsers\"; }")}, true},
		{"a policy of Google Cloud", []string{reader("allUsers")}, true},
		{"anyone with an account in Google's ACL", []string{block("google_storage_bucket_acl", "a", "predefined_acl = \"authenticatedRead\"")}, true},
		{"another output of the module is the website", []string{beside("module.s3.site_bucket_id", "module.s3.invoices_bucket_id")}, true},
		{"another local is the website", []string{beside("local.buckets.site", "local.buckets.invoices")}, true},
		{"another name is the website", []string{beside("\"shop.example.com\"", "\"shop.example.net\"")}, true},
		{"another variable is the website", []string{beside("\"${var.site}\"", "\"${var.invoices}\"")}, true},
		{"a website that names no bucket", []string{block("aws_s3_bucket_website_configuration", "a", "index_document {; }") + block("aws_s3_account_public_access_block", "a", "block_public_acls = true")}, true},
		{"a name that says in its middle it is not public", []string{block("azurerm_storage_container", "internal_non_public", "container_access_type = \"blob\"")}, true},
		{"a bucket that is only called public", []string{block("aws_s3_bucket_public_access_block", "assets", "bucket = aws_s3_bucket.public_assets.id; block_public_policy = false")}, true},
		{"a container that is only called public", []string{block("azurerm_storage_container", "public", "container_access_type = \"blob\"")}, true},
		{"a container of an account called public", []string{block("azurerm_storage_container", "images", "storage_account_id = azurerm_storage_account.public_assets.id; container_access_type = \"blob\"")}, true},
		{"a container beside a website", []string{block("azurerm_storage_account", "a", "static_website {; }") + block("azurerm_storage_container", "invoices", "storage_account_id = azurerm_storage_account.a.id; container_access_type = \"blob\"")}, true},

		{"another one of the set is the website", []string{beside("aws_s3_bucket.this[\"site\"].id", "aws_s3_bucket.this[\"invoices\"].id")}, true},
		{"another one of the set, in quotes", []string{beside("\"${aws_s3_bucket.this[\"site\"].id}\"", "aws_s3_bucket.this[\"invoices\"].id")}, true},
		{"another one of the list is the website", []string{beside("aws_s3_bucket.this[0].id", "aws_s3_bucket.this[1].id")}, true},
		{"another local of the map is the website", []string{beside("local.buckets[\"site\"]", "local.buckets[\"invoices\"]")}, true},
		{"each of other buckets is the website", []string{beside("each.key; for_each = local.sites", "each.key; for_each = local.private")}, true},
		{"each value of other buckets is the website", []string{beside("each.value.bucket; for_each = local.sites", "each.value.bucket; for_each = local.private")}, true},
		{"each name put together of other buckets", []string{beside("\"shop-${each.key}\"; for_each = local.sites", "\"shop-${each.key}\"; for_each = local.private")}, true},
		{"each of nobody knows what", []string{beside("each.key", "each.key")}, true},
		{"the count of other buckets", []string{beside("var.sites[count.index]; count = 2", "var.sites[count.index]; count = 9")}, true},
		{"a website's bucket that a set names", []string{block("aws_s3_bucket", "site", "for_each = local.sites; bucket = each.key; website {; }") + block("aws_s3_bucket_public_access_block", "a", "for_each = local.private; bucket = each.key; block_public_policy = false")}, true},
		{"a website on Azure, which needs no public account", []string{block("azurerm_storage_account", "a", "allow_nested_items_to_be_public = true; static_website {; index_document = \"index.html\"; }")}, true},
		{"a website on Azure, beside its account", []string{block("azurerm_storage_account", "a", "allow_nested_items_to_be_public = true") + block("azurerm_storage_account_static_website", "a", "storage_account_id = azurerm_storage_account.a.id")}, true},

		{"a policy that refuses", []string{policy("Effect = \"Deny\", Principal = \"*\", Action = \"s3:*\", Resource = \"*\"")}, false},
		{"a policy for one account", []string{policy(read + ", Principal = { AWS = \"arn:aws:iam::123456789012:root\" }")}, false},
		{"a policy for a service", []string{policy(read + ", Principal = { Service = \"cloudfront.amazonaws.com\" }")}, false},
		{"a policy for one network", []string{policy(read + ", Principal = \"*\", Condition = { StringEquals = { \"aws:SourceVpce\" = \"vpce-1\" } }")}, false},
		{"a policy with a condition of its own", []string{policy(read + ", Principal = \"*\", Condition = var.condition")}, false},
		{"a policy document for one organization", []string{document("principals {; type = \"AWS\"; identifiers = [\"*\"]; }; condition {; test = \"StringEquals\"; variable = \"aws:PrincipalOrgID\"; values = [\"o-1\"]; }")}, false},
		{"a policy document that refuses", []string{document("effect = \"Deny\"; principals {; type = \"*\"; identifiers = [\"*\"]; }")}, false},
		{"a grant for the logs", []string{block("aws_s3_bucket_acl", "a", "access_control_policy {; "+grant("s3/LogDelivery")+"; }")}, false},
		{"a policy of Google Cloud for one account", []string{reader("serviceAccount:api@shop.iam.gserviceaccount.com")}, false},
		{"a policy of a website", []string{policy(read+", Principal = \"*\"") + block("aws_s3_bucket_website_configuration", "a", "bucket = aws_s3_bucket.a.id")}, false},
		{"a website in quotes", []string{beside("\"${aws_s3_bucket.site.id}\"", "aws_s3_bucket.site.id")}, false},
		{"a website with a name put together", []string{beside("\"${var.name}-site\"", "\"${var.name}-site\"")}, false},
		{"a website by the name of its bucket", []string{block("aws_s3_bucket", "site", "bucket = local.site_name; website {; }") + block("aws_s3_bucket_public_access_block", "a", "bucket = local.site_name; block_public_policy = false")}, false},
		{"a website out of a module", []string{beside("module.s3.site_bucket_id", "module.s3.site_bucket_name")}, false},
		{"the same one of the set", []string{beside("aws_s3_bucket.this[\"site\"].id", "\"${aws_s3_bucket.this[\"site\"].bucket}\"")}, false},
		{"the set that the website is one of", []string{beside("aws_s3_bucket.this[each.key].id; for_each = local.sites", "aws_s3_bucket.this[\"site\"].id")}, false},
		{"a website with a count", []string{block("aws_s3_bucket", "a", "count = 1; acl = \"public-read\"") + block("aws_s3_bucket_website_configuration", "a", "bucket = aws_s3_bucket.a[0].id")}, false},
		{"each of the same buckets", []string{beside("each.key; for_each = local.sites", "each.key; for_each = local.sites")}, false},
		{"one of the website's buckets", []string{beside("aws_s3_bucket.site[0].id", "aws_s3_bucket.site[each.key].bucket")}, false},
		{"every setting is on", []string{block("aws_s3_bucket_public_access_block", "a", private+"restrict_public_buckets = true")}, false},
		{"a new bucket is private", []string{block("aws_s3_bucket", "a", "bucket = \"files\"")}, false},
		{"a private ACL", []string{block("aws_s3_bucket_acl", "a", "acl = \"private\"")}, false},
		{"a module's own choice", []string{block("aws_s3_bucket_public_access_block", "a", private+"restrict_public_buckets = var.is_private")}, false},
		{"one account on Google Cloud", []string{block("google_storage_bucket_iam_member", "a", "member = \"serviceAccount:api@shop.iam.gserviceaccount.com\"")}, false},
		{"a public service that is no bucket", []string{block("google_cloud_run_v2_service_iam_member", "a", "member = \"allUsers\"")}, false},
		{"private on Azure", []string{block("azurerm_storage_account", "a", "allow_nested_items_to_be_public = false") + block("azurerm_storage_container", "a", "container_access_type = \"private\"")}, false},
		{"a website on S3, in another file", []string{block("aws_s3_bucket_public_access_block", "a", open), block("aws_s3_bucket_website_configuration", "a", "bucket = aws_s3_bucket.a.id")}, false},
		{"a website with its own ACL", []string{block("aws_s3_bucket", "a", "bucket = \"shop-site\"; acl = \"public-read\"; website {; index_document = \"index.html\"; }")}, false},
		{"a website on Google Cloud", []string{block("google_storage_bucket", "a", "website {; main_page_suffix = \"index.html\"; }") + block("google_storage_bucket_iam_member", "a", site)}, false},
		{"files behind a load balancer", []string{block("google_compute_backend_bucket", "a", "bucket_name = google_storage_bucket.a.name") + block("google_storage_bucket_iam_member", "a", site)}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			files := map[string]string{}
			for i, content := range tc.files {
				files[fmt.Sprintf("f%d.tf", i)] = content
			}

			got := short(checkTerraform(t, project(t, files), "--engine=tofu"))
			if is := len(got) == 1 && strings.HasSuffix(got[0], ": public-bucket"); is != tc.want || !tc.want && len(got) > 0 {
				t.Errorf("got %v, want a report: %t\n%s", got, tc.want, tc.files)
			}
		})
	}
}

// TestExposureInJSON: a .tf.json file writes the same blocks as objects.
func TestExposureInJSON(t *testing.T) {
	t.Parallel()

	dir := project(t, map[string]string{"main.tf.json": "{\n  \"resource\": {\n    \"aws_security_group\": {\"db\": {\"ingress\": [\n" +
		"      {\"from_port\": 443, \"to_port\": 443, \"protocol\": \"tcp\", \"cidr_blocks\": [\"0.0.0.0/0\"]},\n" +
		"      {\"from_port\": 5432, \"to_port\": 5432, \"protocol\": \"tcp\", \"cidr_blocks\": [\"0.0.0.0/0\"]}\n    ]}}\n  },\n" +
		"  \"data\": {\"aws_iam_policy_document\": {\"trust\": {\"statement\": {\n    \"actions\": [\"sts:AssumeRoleWithWebIdentity\"],\n" +
		"    \"condition\": {\"test\": \"StringLike\", \"variable\": \"token.actions.githubusercontent.com:sub\",\n      \"values\": [\"repo:acme/*\"]}\n  }}}}\n}\n"})

	want := []string{"main.tf.json:11: oidc-wildcard-sub", "main.tf.json:5: public-database-port"}
	if got := short(checkTerraform(t, dir, "--engine=tofu")); !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestPublicBucketInJSON(t *testing.T) {
	t.Parallel()

	dir := project(t, map[string]string{"main.tf.json": `{
  "data": {"google_iam_policy": {"all": {"binding": {"role": "roles/storage.objectViewer", "members": ["allUsers"]}}}},
  "resource": {
    "google_storage_bucket_iam_policy": {"all": {
      "bucket": "${google_storage_bucket.a.name}", "policy_data": "${data.google_iam_policy.all.policy_data}"}},
    "aws_s3_bucket_acl": {"all": {"access_control_policy": {
      "grant": {"permission": "READ", "grantee": {"type": "Group", "uri": "http://acs.amazonaws.com/groups/global/AllUsers"}}}}}
  }
}`})

	want := []string{"main.tf.json:4: public-bucket", "main.tf.json:6: public-bucket"}
	if got := short(checkTerraform(t, dir, "--engine=tofu")); !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// TestDynamoDBLock covers dynamodb_table, which locks S3 state under both
// engines. OpenTofu keeps it (website/docs/language/settings/backends/s3.mdx:24
// at v1.13.14) and Terraform deprecated it
// (internal/backend/remote-state/s3/backend.go:151-155 at v1.15.0).
func TestDynamoDBLock(t *testing.T) {
	t.Parallel()

	const (
		partial    = "terraform {\n  backend \"s3\" {}\n}\n"
		table      = "dynamodb_table = \"locks\"\n"
		deprecated = "state-locking: backend s3 locks state with dynamodb_table, which is deprecated in Terraform: set use_lockfile = true"
		tofuNone   = "state-locking: backend s3 locks state only when use_lockfile or dynamodb_table is set: set use_lockfile = true"
		none       = "state-locking: backend s3 locks state only when use_lockfile is set: set use_lockfile = true"
	)

	block := func(setting string) string { return "terraform {\n  backend \"s3\" {\n    " + setting + "  }\n}\n" }

	for _, tc := range []struct {
		name            string
		files           map[string]string
		tofu, terraform []string
	}{
		{"in its block", map[string]string{"main.tf": block(table)}, nil, []string{"main.tf:2: " + deprecated}},
		{"with use_lockfile too", map[string]string{"main.tf": block(table + "use_lockfile = true\n")}, nil, nil},
		{
			"an empty name locks nothing",
			map[string]string{"main.tf": block("dynamodb_table = \"\"\n")},
			[]string{"main.tf:2: " + tofuNone},
			[]string{"main.tf:2: " + none},
		},
		{
			"in one partial file of two",
			map[string]string{"main.tf": partial, "prod.s3.tfbackend": table, "stage.s3.tfbackend": "bucket = \"b\"\n"},
			[]string{"stage.s3.tfbackend:1: " + tofuNone},
			[]string{"prod.s3.tfbackend:1: " + deprecated, "stage.s3.tfbackend:1: " + none},
		},
		{
			"a block's table and a partial file",
			map[string]string{"main.tf": block(table), "prod.s3.tfbackend": "bucket = \"b\"\n"},
			nil,
			[]string{"prod.s3.tfbackend:1: " + deprecated},
		},
	} {
		for engine, want := range map[string][]string{"tofu": tc.tofu, "terraform": tc.terraform} {
			t.Run(tc.name+", "+engine, func(t *testing.T) {
				t.Parallel()

				var got []string
				for _, f := range checkTerraform(t, project(t, tc.files), "--engine="+engine) {
					got = append(got, f.String())
				}

				if !slices.Equal(got, want) {
					t.Errorf("got\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
				}
			})
		}
	}
}

// TestCheckTerraformReport holds the script's report line for line, its
// --platforms, and its usage errors (exit 2).
func TestCheckTerraformReport(t *testing.T) {
	t.Parallel()

	dir := project(t, map[string]string{
		"main.tf": "terraform {\n  backend \"local\" {}\n}\nmodule \"m\" {\n  source = \"github.com/org/m\"\n}\n" +
			"module \"h\" {\n  source = \"hg::https://example.com/h?rev=tip\"\n}\n",
		".terraform.lock.hcl": "provider \"registry.terraform.io/hashicorp/aws\" {\n  hashes = [\"h1:a\", \"h1:b\"]\n}\n",
	})

	want := []string{
		".terraform.lock.hcl:1: lock-file: registry.terraform.io/hashicorp/aws comes from terraform's registry, and the project's engine is tofu: " +
			"run tofu init -upgrade and commit the lock file it writes",
		"main.tf:2: state-locking: backend local keeps state on one machine, where nobody else sees it or its lock: use a remote backend that locks",
		"main.tf:5: module-source-pin: module m takes github.com/org/m at its default branch, which can move: " +
			"pin the full commit ID with ?ref=<40 hex characters>, and name the tag in a comment",
		"main.tf:8: module-source-pin: module h takes hg::https://example.com/h at tip, which can move: " +
			"pin the full commit ID with ?rev=<40 hex characters>, and name the tag in a comment",
	}

	var got []string
	for _, f := range checkTerraform(t, dir, "--engine=tofu", "--platforms=linux_amd64,darwin_arm64") {
		got = append(got, f.String())
	}

	if !slices.Equal(got, want) {
		t.Errorf("check-terraform.ts reported\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	script, err := filepath.Abs(filepath.Join("scripts", "check-terraform.ts"))
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		dir  string
		args []string
	}{{dir, nil}, {dir, []string{"--engine=opentofu"}}, {dir, []string{"--engine=tofu", "--platforms=linux"}}, {dir, []string{"--engine=tofu", "."}}, {t.TempDir(), []string{"--engine=tofu"}}} {
		run(t, tc.dir, []string{"GIT_CEILING_DIRECTORIES=" + filepath.Dir(tc.dir)}, []int{2}, "node", append([]string{script}, tc.args...)...)
	}
}

// validate runs the engine's validate in each root module as the quick start
// does: a warning fails too, which validate alone passes with exit 0.
const validate = `tofu -chdir="$1" validate -no-color
tofu -chdir="$1" validate -json | grep -q '"warning_count": 0,'`

// TestValidate runs the quick start's init and validate over a module with
// no providers, offline: an error and a warning fail, and a clean one passes.
func TestValidate(t *testing.T) {
	t.Parallel()

	k := built(t)
	pinned(t, "OpenTofu v"+k.Engines["opentofu"].Version, "tofu", "version")

	child := "variable \"x\" {\n  type        = number\n  description = \"x\"\n  default     = 1\n  deprecated  = \"x is going\"\n}\n"

	for _, tc := range []struct {
		name, call string
		code       int
	}{
		{"clean", "module \"m\" {\n  source = \"./m\"\n}\n", 0},
		{"warning", "module \"m\" {\n  source = \"./m\"\n  x      = 2\n}\n", 1},
		{"error", "module \"m\" {\n  source = \"./m\"\n  y      = 2\n}\n", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := project(t, map[string]string{"live/main.tf": tc.call, "live/m/main.tf": child})
			run(t, dir, nil, []int{0}, "tofu", "-chdir=live", "init", "-backend=false", "-input=false", "-lockfile=readonly", "-no-color")
			run(t, dir, nil, []int{tc.code}, "sh", "-ec", validate, "validate", "live")
		})
	}
}

func TestNoTerraformFiles(t *testing.T) {
	t.Parallel()
	for _, files := range []map[string]string{{}, {"README.md": "", "testdata/main.tf": ""}} {
		found := checkTerraform(t, project(t, files), "--engine=terraform")
		if len(found) != 1 || !strings.Contains(found[0].message, "no tracked Terraform files") {
			t.Errorf("empty scan: %v", found)
		}
	}
}
