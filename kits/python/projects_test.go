package python

import (
	"slices"
	"testing"
)

// projects are flagged examples that one readable file can't show: a rule
// about several files, about pyproject.toml, or about a character that an
// editor doesn't show.
var projects = []struct {
	name  string
	files map[string]string
	want  []finding
}{
	{
		"a class that inherits from itself through another file",
		map[string]string{
			"first.py":  "from second import Second\n\n\nclass First(Second):\n    pass\n",
			"second.py": "from first import First\n\n\nclass Second(First):\n    pass\n",
		},
		[]finding{{"first.py", "cyclic-class-definition", 4}, {"second.py", "cyclic-class-definition", 4}},
	},
	{
		"a module whose __getattr__ takes no name",
		map[string]string{
			"orders.py": "def __getattr__() -> str:\n    return \"\"\n",
			"main.py":   "from orders import missing\n\nprint(missing)\n",
		},
		[]finding{{"main.py", "invalid-module-getattr-call", 1}, {"main.py", "T201", 3}},
	},
	{
		"a module that imports itself",
		map[string]string{"shop/__init__.py": "", "shop/orders.py": "import shop.orders\n\nTOTAL = shop.orders\n"},
		[]finding{{"shop/orders.py", "PLW0406", 1}},
	},
	{
		"a comment with the old name of a rule",
		map[string]string{"main.py": "def total() -> str:\n    return 1  # ty: ignore[invalid-return-type]\n"},
		[]finding{{"main.py", "renamed-rule-in-ignore-comment", 2}},
	},
	{
		"an argument that Pydantic drops",
		map[string]string{
			"main.py": "from pydantic import BaseModel\n\n\nclass User(BaseModel):\n    name: str\n    admin: bool = False\n\n\n" +
				"USER = User(name=\"a\", admni=True)\n",
		},
		[]finding{{"main.py", "pydantic-discarded-extra-argument", 9}},
	},
	{
		"characters that nobody sees",
		map[string]string{"main.py": "A = \"\b\"\nB = \"\x1a\"\nC = \"\x1b\"\nD = \"\x00\"\nE = \"\u200b\"\n"},
		[]finding{{"main.py", "PLE2510", 1}, {"main.py", "PLE2512", 2}, {"main.py", "PLE2513", 3}, {"main.py", "PLE2514", 4}, {"main.py", "PLE2515", 5}},
	},
}

// TestProjects: the profile reports each of them as it says, and nothing more.
func TestProjects(t *testing.T) {
	t.Parallel()

	for _, p := range projects {
		t.Run(p.name, func(t *testing.T) {
			t.Parallel()

			dir := project(t, "service", p.files)
			compare(t, slices.Concat(ruff(t, dir), ty(t, dir)), p.want)
		})
	}
}

// unread are files that Ruff can't read. ty stops at the first with an error
// of its own, and doesn't look at the second.
var unread = []struct {
	files map[string]string
	want  finding
}{
	{map[string]string{"main.py": "A = \"\xff\"\n"}, finding{"main.py", "E902", 1}},
	{map[string]string{"shop/pyproject.toml": "[project]\nname = 1\n"}, finding{"shop/pyproject.toml", "RUF200", 2}},
}

func TestUnread(t *testing.T) {
	t.Parallel()

	for _, u := range unread {
		compare(t, ruff(t, project(t, "service", u.files)), []finding{u.want})
	}
}
