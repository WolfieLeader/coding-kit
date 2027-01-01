package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis/multichecker"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

// project is a module whose reports need more than one package: a fact about a function, a driver that only an
// import's import has, a rule that one registers for all, and files that only a test or another platform sees.
var project = map[string]string{
	"go.mod": `module example.com/app

go 1.27

require (
	example.com/shared v1.0.0
	github.com/go-playground/validator/v10 v10.0.0
	modernc.org/sqlite v1.0.0
)

replace (
	example.com/shared => ./shared
	github.com/go-playground/validator/v10 => ./validator
	modernc.org/sqlite => ./sqlite
)
`,
	"shared/go.mod": "module example.com/shared\n\ngo 1.27\n",
	"shared/shared.go": `package shared

import (
	"context"
	"database/sql"
)

func Touch(ctx context.Context, db *sql.DB, ids []string) error {
	for _, id := range ids {
		if _, err := db.ExecContext(ctx, "UPDATE users SET seen = true WHERE id = $1", id); err != nil {
			return err
		}
	}
	return nil
}
`,
	"validator/go.mod": "module github.com/go-playground/validator/v10\n\ngo 1.27\n",
	"validator/validator.go": `package validator

type Validate struct{}

func New() *Validate { return &Validate{} }

func (*Validate) RegisterValidation(tag string, fn func() bool) error { return nil }

func (*Validate) Struct(s any) error { return nil }
`,
	"rules/rules.go": `package rules

import "github.com/go-playground/validator/v10"

func Register(v *validator.Validate) error {
	return v.RegisterValidation("emails", func() bool { return true })
}
`,
	"setup/setup.go": `package setup

import (
	"github.com/go-playground/validator/v10"

	"example.com/app/rules"
)

func New() (*validator.Validate, error) {
	v := validator.New()
	return v, rules.Register(v)
}
`,
	"api/api.go": `package api

import "example.com/app/setup"

type Invite struct {
	To []string ` + "`validate:\"emails\"`" + `
}

func Check(in Invite) error {
	v, err := setup.New()
	if err != nil {
		return err
	}
	return v.Struct(in)
}
`,
	"sqlite/go.mod":    "module modernc.org/sqlite\n\ngo 1.27\n",
	"sqlite/sqlite.go": "package sqlite\n",
	"store/store.go": `package store

import (
	"context"
	"database/sql"

	_ "modernc.org/sqlite"
)

func Find(ctx context.Context, db *sql.DB, table string) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT * FROM "+table)
}
`,
	"jobs/jobs.go": `package jobs

import (
	"context"
	"database/sql"
	"os"
	"time"

	"example.com/app/store"
)

func Show(ctx context.Context, db *sql.DB) (*sql.Rows, error) { return store.Find(ctx, db, os.Args[1]) }

func Touch(ctx context.Context, db *sql.DB, ids []string) error {
	for _, id := range ids {
		if _, err := db.ExecContext(ctx, "UPDATE users SET seen = 1 WHERE id = ?", id); err != nil {
			return err
		}
	}
	return nil
}

func Same(a, b time.Time) bool { return a == b }
`,
	"jobs/jobs_test.go": `package jobs

import (
	"testing"
	"time"
)

var cases = []struct {
	in   time.Time
	want bool
}{{time.Time{}, true}}

func TestSame(t *testing.T) {
	for _, tt := range cases {
		if !Same(tt.in, tt.in) {
			t.Fail()
		}
	}
}
`,
	"jobs/outside_test.go": `package jobs_test

import (
	"testing"
	"time"

	"example.com/app/jobs"
)

func TestOutside(t *testing.T) {
	a := time.Now()
	if a == time.Now() || !jobs.Same(a, a) {
		t.Fail()
	}
}
`,
	"cmd/app/main.go": `package main

import (
	"context"
	"os/signal"
	"os"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	<-ctx.Done()
}
`,
}

const asChecker = "checker"

// command runs this program on a module, or the checker of x/tools with the same analyzers.
func command(t *testing.T, dir, as string, env []string, args ...string) (stdout, stderr string, code int) {
	t.Helper()

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}

	var out, errs bytes.Buffer

	cmd := exec.CommandContext(t.Context(), self, args...)
	cmd.Dir = dir
	cmd.Env = append(append(os.Environ(), asCommand+"="+as, "GOWORK=off", "GOFLAGS=-mod=mod", "CGO_ENABLED=0"), env...)
	cmd.Stdout, cmd.Stderr = &out, &errs

	if err := cmd.Run(); err != nil {
		exit, ok := errors.AsType[*exec.ExitError](err)
		if !ok {
			t.Fatal(err)
		}

		code = exit.ExitCode()
	}

	return out.String(), errs.String(), code
}

func writeFiles(t *testing.T, dir string, files map[string]string) {
	t.Helper()

	for name, text := range files {
		name = filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(name), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(name, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func checker() {
	all := analyzers.All()
	for i, a := range all {
		all[i] = named(a)
	}

	multichecker.Main(all...)
}

// damage writes text over each file of the cache that holds one text, and not another.
func damage(t *testing.T, goCache, files, holds, not, text string) []string {
	t.Helper()

	all, err := filepath.Glob(filepath.Join(goCache, "coding-kit", files))
	if err != nil {
		t.Fatal(err)
	}

	var damaged []string

	for _, name := range all {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}

		if !bytes.Contains(data, []byte(holds)) || bytes.Contains(data, []byte(not)) {
			continue
		}

		damaged = append(damaged, name)
		if err := os.WriteFile(name, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	if len(damaged) == 0 {
		t.Fatalf("no file of the cache holds %s", holds)
	}

	return damaged
}

// TestUnitsSayWhatTheCheckerSays changes the project step by step, in one cache, and asks both after each step.
func TestUnitsSayWhatTheCheckerSays(t *testing.T) {
	t.Parallel()

	dir, goCache, driver := t.TempDir(), t.TempDir(), t.TempDir()
	writeFiles(t, dir, project)

	if err := os.WriteFile(filepath.Join(driver, "gopackagesdriver"), []byte("#!/bin/sh\nexit 4\n"), 0o700); err != nil {
		t.Fatal(err)
	}

	cached := "GOCACHE=" + goCache
	before := ""

	// The facts of store, which its importers read.
	var damaged []string

	for _, step := range []struct {
		name string
		edit map[string]string
		harm func()
		env  string
		args []string
		// has is part of a report that this step brings, or with a - before it takes away.
		has string
	}{
		{name: "first run", has: "(sqltext)"},
		{name: "JSON", args: []string{"-json", "./..."}, has: `"posn"`},
		{name: "an entry without a result", harm: func() { damage(t, goCache, "*.json", "main.go", "jobs.go", "{}") }},
		{name: "a package of a replaced module", args: []string{"./...", "example.com/shared/..."}, has: "shared.go:10"},
		{name: "no package", args: []string{"example.com/other/..."}, has: "matched no packages"},
		{name: "no package, as JSON", args: []string{"-json", "example.com/other/..."}},
		{name: "a driver in the environment", env: "GOPACKAGESDRIVER=false", has: "false: exit status 1"},
		{name: "a driver in PATH", env: "PATH=" + driver + string(filepath.ListSeparator) + os.Getenv("PATH"), has: "exit status 4"},
		{name: "no driver", env: "GOPACKAGESDRIVER=off", has: "(sqltext)"},
		{name: "the role", env: "CODING_KIT_ROLE=cli", has: "-(shutdown)"},
		{
			name: "facts that are damaged", edit: map[string]string{"jobs/jobs.go": project["jobs/jobs.go"] + `
func All(ctx context.Context, db *sql.DB, table string) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT id FROM "+table)
}
`},
			harm: func() { damaged = damage(t, goCache, "*.facts", "example.com/app/store", "example.com/app/jobs", "") },
			has:  "jobs.go:",
		},
		{name: "a flag", args: []string{"-sqltext=false", "./..."}, has: "-(sqltext)"},
		{name: "a rule that nobody registers", edit: map[string]string{"rules/rules.go": strings.Replace(project["rules/rules.go"], "emails", "phone", 1)}, has: "unknown rule"},
		{name: "a file for another platform", edit: map[string]string{"jobs/jobs_plan9.go": "package jobs\n\nvar _ = cases\n"}, has: "-(unreadcase)"},
		{name: "an import without its driver", edit: map[string]string{"store/store.go": strings.Replace(project["store/store.go"], "\t_ \"modernc.org/sqlite\"\n", "", 1)}, has: "(queryloop)"},
		{name: "code that doesn't compile", edit: map[string]string{"jobs/jobs.go": project["jobs/jobs.go"] + "\nvar x int = \"\"\n"}, has: "cannot use"},
	} {
		writeFiles(t, dir, step.edit)

		if step.harm != nil {
			step.harm()
		}

		env, args := []string{cached, step.env}, step.args
		if args == nil {
			args = []string{"./..."}
		}

		wantOut, wantErr, wantCode := command(t, dir, asChecker, env, args...)
		for _, run := range []string{"", " again"} {
			gotOut, gotErr, gotCode := command(t, dir, "1", env, args...)
			if gotOut != wantOut || gotErr != wantErr || gotCode != wantCode {
				t.Errorf("%s%s: exit %d\n%s%s\nthe checker: exit %d\n%s%s", step.name, run, gotCode, gotOut, gotErr, wantCode, wantOut, wantErr)
			}
		}

		part, isGone := strings.CutPrefix(step.has, "-")
		if part != "" && (strings.Contains(before, part) != isGone || strings.Contains(wantOut+wantErr, part) == isGone) {
			t.Errorf("%s: this step doesn't change %s, so it tests nothing:\n%s%s", step.name, step.has, wantOut, wantErr)
		}

		before = wantOut + wantErr
	}

	for _, name := range damaged {
		if sum, err := sumFile(name); err != nil || sum+".facts" != filepath.Base(name) {
			t.Errorf("%s is still damaged, so each run asks the checker of x/tools: %v", name, err)
		}
	}
}

// TestUnitsWhileAFileIsSaved puts other code in a file while its package is read, and the old code back after that.
// Nothing may keep the reports of the one under the key of the other.
func TestUnitsWhileAFileIsSaved(t *testing.T) {
	dir := t.TempDir()
	writeFiles(t, dir, map[string]string{
		"go.mod":  "module example.com/saved\n\ngo 1.27\n",
		"a.go":    "package saved\n\nfunc A() int { return 1 }\n",
		"b.txt":   "package saved\n\nfunc A() int { return 2 }\n",
		"unit.sh": "#!/bin/sh\n/bin/cp a.go a.txt && /bin/cp b.txt a.go\n\"$0.program\" \"$@\"\ncode=$?\n/bin/cp a.txt a.go\nexit $code\n",
	})
	t.Chdir(dir)
	t.Setenv("GOCACHE", t.TempDir())
	t.Setenv("GOWORK", "off")

	u, _, err := load(t.Context(), nil, []string{"."})
	if err != nil {
		t.Fatal(err)
	}

	if err := os.Symlink(u.self, filepath.Join(dir, "unit.sh.program")); err != nil {
		t.Fatal(err)
	}

	u.self = filepath.Join(dir, "unit.sh")
	if err := os.Chmod(u.self, 0o700); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()

	if err := u.runAll(ctx, cancel); !errors.Is(err, errNeedsSource) {
		t.Errorf("want errNeedsSource for a file that was saved in the meantime, got %v", err)
	}
}

// TestUnitsWithoutCache: Go says "off" for its cache then, which is no folder to write to.
func TestUnitsWithoutCache(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	writeFiles(t, dir, project)

	_, stderr, _ := command(t, dir, "1", []string{"GOCACHE=off"}, "./...")
	if _, err := os.Stat(filepath.Join(dir, "off")); err == nil || !strings.Contains(stderr, "GOCACHE=off") {
		t.Errorf("want Go's own message and no folder named off, got %v and %s", err, stderr)
	}
}

// TestUnitsNeedsSourceWhenCompiledGoFilesEmpty falls back to x/tools when go list reports GoFiles without CompiledGoFiles.
func TestUnitsNeedsSourceWhenCompiledGoFilesEmpty(t *testing.T) {
	t.Parallel()

	u := &units{}
	p := &pkg{
		ImportPath: "example.com/app/onlygo",
		GoFiles:    []string{"a.go"},
	}

	if _, err := u.find(t.Context(), p); !errors.Is(err, errNeedsSource) {
		t.Fatalf("want errNeedsSource when GoFiles is non-empty and CompiledGoFiles is empty, got %v", err)
	}
}
