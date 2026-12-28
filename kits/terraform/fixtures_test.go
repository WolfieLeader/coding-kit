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
		}, []string{"main.tf:2: literal-pins", "main.tf:4: literal-pins"}},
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

// TestDynamoDBLock covers dynamodb_table, which locks S3 state under both
// engines. OpenTofu keeps it (website/docs/language/settings/backends/s3.mdx:24
// at v1.13.13) and Terraform deprecated it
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
