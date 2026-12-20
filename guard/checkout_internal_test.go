package guard

import "testing"

func TestCheckoutPath(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct{ in, want string }{
		{"/Work/Repo/.claude/worktrees/a/src/Main.go", "/Work/Repo/src/Main.go"},
		{"/Work/Repo/.CLAUDE/Worktrees/a/src/Main.go", "/Work/Repo/src/Main.go"},
		{"/r/.claude/worktrees/a/.claude/worktrees/b/x.go", "/r/x.go"},
		{"/r/.claude/worktrees/a/.claude/settings.json", "/r/.claude/settings.json"},
		{"/r/.claude/worktrees/a", "/r/.claude/worktrees/a"},
		{"/r/.claude/worktrees/a/", "/r/.claude/worktrees/a/"},
		{"/r/.claude/worktrees", "/r/.claude/worktrees"},
		{"/r/.claude/settings.json", "/r/.claude/settings.json"},
		{"/r/src/.claude/worktrees.md", "/r/src/.claude/worktrees.md"},
	} {
		if got := checkoutPath(tc.in); got != tc.want {
			t.Errorf("checkoutPath(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}
