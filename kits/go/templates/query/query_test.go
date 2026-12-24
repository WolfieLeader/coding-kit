package query

import (
	"go/ast"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"strings"
	"testing"
)

func TestJoin(t *testing.T) {
	t.Parallel()

	filters := []SQL{Text("active"), Text("name = @name")}
	got := Join(" ", Text("SELECT id FROM"), Name("users"), Text("WHERE"), Join(" AND ", filters...))

	if want := `SELECT id FROM "users" WHERE active AND name = @name`; got.String() != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

func TestNameStaysInItsQuotes(t *testing.T) {
	t.Parallel()

	if got, want := Name("a\"; DROP TABLE users; --\x00").String(), `"a""; DROP TABLE users; --"`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}

// TestCompilerRefusesValues compiles each line in a function of another package, with a caller's name.
func TestCompilerRefusesValues(t *testing.T) {
	t.Parallel()

	for code, wants := range map[string]string{
		`query.Text("name = @name")`:                      "",
		`query.Text("SELECT " + columns + " FROM users")`: "",
		`query.Name(name)`:                                "",
		`query.Text(name)`:                                "as query.written value",
		`query.Text("name = '" + name + "'")`:             "as query.written value",
		`query.Text(fmt.Sprintf("ORDER BY %s", name))`:    "as query.written value",
		`query.Join(name, query.Text("a"))`:               "as query.written value",
		`query.Text(query.written(name))`:                 "written not exported",
		`query.SQL{name}`:                                 "unexported field",
		`query.SQL{text: name}`:                           "unexported field",
		`query.SQL(struct{ text string }{name})`:          "cannot convert",
	} {
		t.Run(code, func(t *testing.T) {
			t.Parallel()

			err := compile(t, "package user\n\nimport (\n\"fmt\"\n\"query\"\n)\n\nconst columns = \"id\"\n\nvar _ = fmt.Sprint\n\nfunc f(name string) any { return "+code+" }")

			switch {
			case wants == "" && err != nil:
				t.Errorf("doesn't compile: %v", err)
			case wants != "" && (err == nil || !strings.Contains(err.Error(), wants)):
				t.Errorf("got %v, want an error with %q", err, wants)
			}
		})
	}
}

// compile checks code that imports this package.
func compile(t *testing.T, code string) error {
	t.Helper()

	files := token.NewFileSet()

	own, err := parser.ParseFile(files, "query.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}

	user, err := parser.ParseFile(files, "user.go", code, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}

	from := &imports{Importer: importer.ForCompiler(files, "source", nil)}

	from.own, err = (&types.Config{Importer: from.Importer}).Check("query", files, []*ast.File{own}, nil)
	if err != nil {
		t.Fatal(err)
	}

	_, err = (&types.Config{Importer: from}).Check("user", files, []*ast.File{user}, nil)

	return err
}

// imports finds this package by the name query, and the rest in Go itself.
type imports struct {
	types.Importer

	own *types.Package
}

func (i *imports) Import(path string) (*types.Package, error) {
	if path == "query" {
		return i.own, nil
	}

	return i.Importer.Import(path)
}
