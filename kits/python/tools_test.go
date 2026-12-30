package python

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
)

// finding is one thing that Ruff, ty or Opengrep reports.
type finding struct {
	file, rule string
	line       int
}

func (f finding) String() string { return fmt.Sprintf("%s:%d: %s", f.file, f.line, f.rule) }

// packages are the modules from outside the standard library that the Python
// of these tests imports. Each is a stub in which every name is there and has
// the type Any, so the tests need no network and no virtual environment.
var packages = []string{
	"anyio", "app", "cloudpickle", "fastapi", "fastapi.responses", "httpx", "httpx2", "hypothesis", "joblib", "numpy", "paramiko", "psycopg", "psycopg.sql", "psycopg_pool",
	"pydantic", "pydantic_settings", "pytest", "requests", "sqlalchemy", "sqlalchemy.ext", "sqlalchemy.ext.asyncio",
	"sqlalchemy.orm", "starlette", "starlette.testclient", "structlog", "torch", "typer", "typer.testing", "yaml",
}

// project writes files into a new folder, beside the profile of the role as
// its pyproject.toml, as a project has them.
func project(t *testing.T, role string, files map[string]string) string {
	t.Helper()

	dir := t.TempDir()
	write(t, dir, map[string]string{"pyproject.toml": read(t, ProfilePath(role))})
	write(t, dir, files)

	return dir
}

func write(t *testing.T, dir string, files map[string]string) {
	t.Helper()

	for name, content := range files {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// run runs a tool in dir and returns what it printed. A tool exits with 1
// when it reports something, and every other failure fails the test.
func run(t *testing.T, dir, name string, args ...string) []byte {
	t.Helper()

	var out, errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir, cmd.Stdout, cmd.Stderr = dir, &out, &errOut

	var exit *exec.ExitError
	if err := cmd.Run(); err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("%s %v: %v\n%s%s", name, args, err, out.String(), errOut.String())
	}

	return out.Bytes()
}

func decode(t *testing.T, tool string, data []byte, into any) {
	t.Helper()

	if err := json.Unmarshal(data, into, json.RejectUnknownMembers(false)); err != nil {
		t.Fatalf("read what %s reports: %v\n%s", tool, err, data)
	}
}

// ruff runs Ruff in a project, with the project's own pyproject.toml unless args say otherwise.
func ruff(t *testing.T, dir string, args ...string) []finding {
	t.Helper()

	var found []struct {
		Code     *string `json:"code"`
		Filename string  `json:"filename"`
		Location struct {
			Row int `json:"row"`
		} `json:"location"`
	}

	decode(t, "ruff", run(t, dir, "ruff", append([]string{"check", "--no-cache", "--output-format", "json"}, args...)...), &found)

	out := make([]finding, 0, len(found))

	for _, f := range found {
		rule := "invalid-syntax"
		if f.Code != nil {
			rule = *f.Code
		}

		out = append(out, finding{relative(t, dir, f.Filename), rule, f.Location.Row})
	}

	return out
}

// ty runs ty in a project. The stubs of packages are in a folder of their own.
func ty(t *testing.T, dir string) []finding {
	t.Helper()

	stubs := t.TempDir()
	files := map[string]string{}

	for _, name := range packages {
		files[filepath.Join(strings.ReplaceAll(name, ".", "/"), "__init__.pyi")] = "from typing import Any\n\ndef __getattr__(name: str) -> Any: ...\n"
	}

	// As much of Pydantic as ty looks at.
	files["pydantic/__init__.pyi"] += "\nfrom pydantic.main import BaseModel as BaseModel\n"
	files["pydantic/_internal/__init__.pyi"] = ""
	files["pydantic/_internal/_model_construction.pyi"] = "from typing import dataclass_transform\n\n" +
		"@dataclass_transform(kw_only_default=True)\nclass ModelMetaclass(type): ...\n"
	files["pydantic/main.pyi"] = "from typing import Any, ClassVar\n\nfrom pydantic._internal._model_construction import ModelMetaclass\n\n" +
		"class BaseModel(metaclass=ModelMetaclass):\n    model_config: ClassVar[dict[str, Any]]\n"

	write(t, stubs, files)

	var found []struct {
		Rule     string `json:"check_name"`
		Location struct {
			Path      string `json:"path"`
			Positions struct {
				Begin struct {
					Line int `json:"line"`
				} `json:"begin"`
			} `json:"positions"`
		} `json:"location"`
	}

	decode(t, "ty", run(t, dir, "ty", "check", "--no-progress", "--extra-search-path", stubs, "--output-format", "gitlab"), &found)

	out := make([]finding, 0, len(found))
	for _, f := range found {
		out = append(out, finding{relative(t, dir, f.Location.Path), f.Rule, f.Location.Positions.Begin.Line})
	}

	return out
}

// opengrep runs the kit's own rules in a project, as the README's quick start does.
func opengrep(t *testing.T, dir string) []finding {
	t.Helper()

	config, err := filepath.Abs("opengrep/request-input.yaml")
	if err != nil {
		t.Fatal(err)
	}

	var found struct {
		Results []struct {
			Rule  string `json:"check_id"`
			Path  string `json:"path"`
			Start struct {
				Line int `json:"line"`
			} `json:"start"`
		} `json:"results"`
	}

	decode(t, "opengrep", run(t, dir, "opengrep", "scan", "--config", config, "--enable-interfile", "--no-rewrite-rule-ids",
		"--no-git-ignore", "--error", "--quiet", "--json", "."), &found)

	out := make([]finding, 0, len(found.Results))
	for _, f := range found.Results {
		out = append(out, finding{relative(t, dir, f.Path), f.Rule, f.Start.Line})
	}

	return out
}

// findings runs all three tools at once and returns what they report, in the order of the lines.
func findings(t *testing.T, dir string) []finding {
	t.Helper()

	var (
		group sync.WaitGroup
		each  [3][]finding
	)

	for i, tool := range []func(*testing.T, string) []finding{
		func(t *testing.T, dir string) []finding { t.Helper(); return ruff(t, dir) }, ty, opengrep,
	} {
		group.Go(func() { each[i] = tool(t, dir) })
	}

	group.Wait()

	all := slices.Concat(each[0], each[1], each[2])
	slices.SortFunc(all, func(a, b finding) int {
		return strings.Compare(fmt.Sprintf("%s:%06d %s", a.file, a.line, a.rule), fmt.Sprintf("%s:%06d %s", b.file, b.line, b.rule))
	})

	return all
}

// relative returns a file's path in the project. Ruff prints the whole path,
// with the links in a temporary folder's name followed.
func relative(t *testing.T, dir, file string) string {
	t.Helper()

	if !filepath.IsAbs(file) {
		return filepath.ToSlash(filepath.Clean(file))
	}

	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}

	for _, base := range []string{real, dir} {
		if name, err := filepath.Rel(base, file); err == nil && !strings.HasPrefix(name, "..") {
			return filepath.ToSlash(name)
		}
	}

	t.Fatalf("%s is not in %s", file, dir)

	return ""
}
