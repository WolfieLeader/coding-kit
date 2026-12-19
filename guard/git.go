package guard

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// repo is where a repository keeps its files: the work tree's top, the
// git directory, and the common directory a linked worktree shares.
type repo struct{ top, gitDir, common string }

// findRepo finds the repository that holds dir, following the .git file
// of a linked worktree (gitrepository-layout(5)).
func findRepo(dir string) (repo, bool) {
	for d := dir; d != "" && d != "."; d = filepath.Dir(d) {
		g := filepath.Join(d, ".git")
		if fi, err := os.Stat(g); err == nil && fi.IsDir() {
			return repo{top: d, gitDir: g, common: g}, true
		}

		if text, ok := readFile(g, smallFile); ok {
			if gd, found := strings.CutPrefix(strings.TrimSpace(text), "gitdir:"); found {
				r := repo{top: d, gitDir: abs(d, strings.TrimSpace(gd))}
				r.common = r.gitDir
				if cd, ok := readFile(filepath.Join(r.gitDir, "commondir"), smallFile); ok {
					r.common = abs(r.gitDir, strings.TrimSpace(cd))
				}

				return r, true
			}
		}

		if d == filepath.Dir(d) {
			break
		}
	}

	return repo{}, false
}

// smallFile bounds what the guard reads of one of git's small files, such
// as HEAD, and packedRefs of packed-refs.
const (
	smallFile  = 4 << 10
	packedRefs = 4 << 20
)

// readFile reads the first limit bytes of p.
func readFile(p string, limit int64) (string, bool) {
	f, err := os.Open(filepath.Clean(p))
	if err != nil {
		return "", false
	}

	b, err := io.ReadAll(io.LimitReader(f, limit))
	err = errors.Join(err, f.Close())

	return string(b), err == nil
}

// branch returns the branch checked out in dir, "" when HEAD is detached,
// and false when the guard cannot tell. A git checkout or switch earlier
// in the command decides first.
func (c *checker) branch(dir string) (string, bool) {
	r, ok := findRepo(dir)
	if !ok {
		return "", false
	}

	if b, moved := c.st.branches[r.top]; moved {
		return b, b != ""
	}

	head, ok := readFile(filepath.Join(r.gitDir, "HEAD"), smallFile)
	if !ok {
		return "", false
	}

	ref, sym := strings.CutPrefix(strings.TrimSpace(head), "ref:")
	if !sym {
		return "", true
	}

	return strings.TrimPrefix(strings.TrimSpace(ref), "refs/heads/"), true
}

// isDefault reports whether branch is main, master, or a branch a remote's
// HEAD points at, as git clone and git remote set-head record it in
// refs/remotes/<remote>/HEAD.
func isDefault(dir, branch string) bool {
	if branch == "main" || branch == "master" {
		return true
	}

	r, ok := findRepo(dir)
	if !ok {
		return false
	}

	heads, err := filepath.Glob(filepath.Join(r.common, "refs", "remotes", "*", "HEAD"))
	if err != nil {
		return false
	}

	for _, h := range heads {
		text, _ := readFile(h, smallFile)
		remote := filepath.Base(filepath.Dir(h))
		if strings.TrimSpace(text) == "ref: refs/remotes/"+remote+"/"+branch {
			return true
		}
	}

	return false
}

// gitGlobals are git's options before the subcommand whose value is the
// next word (git.c handle_options).
var gitGlobals = []string{"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--shallow-file", "--attr-source"}

const letHooksRun = "let the hooks run and fix what they report"

// hookEnv blocks the variables of a git command that turn the
// repository's hooks off: husky's HUSKY=0
// (typicode.github.io/husky/how-to.html#skipping-git-hooks), lefthook's
// LEFTHOOK=0 or false (lefthook.dev/usage/envs/LEFTHOOK.html), pre-commit's
// SKIP (pre-commit.com/#temporarily-disabling-hooks), and core.hooksPath
// set through GIT_CONFIG_KEY_<n> or GIT_CONFIG_PARAMETERS (git(1)
// ENVIRONMENT).
// dangerousGitEnvVars execute arbitrary commands or redirect git config when set.
var dangerousGitEnvVars = []string{
	"GIT_SSH_COMMAND",
	"GIT_SSH",
	"GIT_EDITOR",
	"GIT_SEQUENCE_EDITOR",
	"GIT_ASKPASS",
	"GIT_TEMPLATE_DIR",
	"GIT_EXTERNAL_DIFF",
	"GIT_CONFIG_GLOBAL",
	"GIT_CONFIG_SYSTEM",
}

// isSafeGitPager allows standard read-only pagers such as `cat`, `more`, or
// `less -FRX` while blocking arbitrary shell commands (e.g. `GIT_PAGER="sh -c ..."`
// or `GIT_PAGER="less +!cmd"`).
func isSafeGitPager(v string) bool {
	fields := strings.Fields(v)
	if len(fields) == 0 {
		return true
	}
	switch fields[0] {
	case "cat":
		return len(fields) == 1
	case "less", "more":
		for _, arg := range fields[1:] {
			if !strings.HasPrefix(arg, "-") || len(arg) < 2 {
				return false
			}
			for _, r := range arg[1:] {
				if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_') {
					return false
				}
			}
		}
		return true
	default:
		return false
	}
}

func hookEnv(vars map[string]string) error {
	if vars["HUSKY"] == "0" || vars["LEFTHOOK"] == "0" || vars["LEFTHOOK"] == "false" || vars["SKIP"] != "" {
		return deny(famGit, "HUSKY=0, LEFTHOOK=0, and pre-commit's SKIP turn the git hooks off; %s", letHooksRun)
	}

	for name, v := range vars {
		if name == "GIT_PAGER" && !isSafeGitPager(v) {
			return deny(famGit, "GIT_PAGER runs a custom command; use a standard pager like cat or less instead")
		}
		if slices.Contains(dangerousGitEnvVars, name) && v != "" {
			return deny(famGit, "%s overrides git command/config execution; run git without overriding %s", name, name)
		}
		if strings.HasPrefix(name, "GIT_CONFIG_KEY_") {
			if kind, blocked := blockedGitConfigKey(v); blocked {
				return deny(famGit, "%s sets %s, which bypasses repository hooks or command checks; %s", name, kind, letHooksRun)
			}
		}
		if name == "GIT_CONFIG_PARAMETERS" {
			if kind, blocked := blockedGitConfigParams(v); blocked {
				if kind == "alias.*" {
					return deny(famGit, "%s sets a git alias, which can run shell commands the guard cannot see; run the command directly", name)
				}
				return deny(famGit, "%s sets %s, which bypasses repository hooks or command checks; %s", name, kind, letHooksRun)
			}
		}
	}

	return nil
}

// blockedGitConfigKey reports whether a git config key (from -c, --config-env,
// GIT_CONFIG_KEY_<n>, or git config) touches a sensitive setting that can bypass
// hooks, redirect pushes, or execute arbitrary commands.
func blockedGitConfigKey(s string) (string, bool) {
	key, _, _ := strings.Cut(s, "=")
	low := strings.ToLower(strings.TrimSpace(key))
	switch {
	case strings.Contains(low, "core.hookspath"):
		return "core.hooksPath", true
	case strings.HasPrefix(low, "alias."):
		return "alias.*", true
	case strings.HasPrefix(low, "remote."):
		return "remote.*", true
	case low == "push.default":
		return "push.default", true
	case low == "core.sshcommand":
		return "core.sshCommand", true
	case low == "core.pager":
		return "core.pager", true
	case low == "core.fsmonitor":
		return "core.fsmonitor", true
	case low == "core.editor":
		return "core.editor", true
	case low == "credential.helper" || (strings.HasPrefix(low, "credential.") && strings.HasSuffix(low, ".helper")):
		return "credential.helper", true
	}
	return "", false
}

// blockedGitConfigParams checks GIT_CONFIG_PARAMETERS for any dangerous config key.
func blockedGitConfigParams(v string) (string, bool) {
	low := strings.ToLower(v)
	for _, entry := range [][2]string{
		{"core.hookspath", "core.hooksPath"},
		{"alias.", "alias.*"},
		{"remote.", "remote.*"},
		{"push.default", "push.default"},
		{"core.sshcommand", "core.sshCommand"},
		{"core.pager", "core.pager"},
		{"core.fsmonitor", "core.fsmonitor"},
		{"core.editor", "core.editor"},
		{"credential.helper", "credential.helper"},
	} {
		if strings.Contains(low, entry[0]) {
			return entry[1], true
		}
	}
	return "", false
}

// gitSubOpts lists canonical long options per git subcommand so unambiguous
// abbreviated prefixes (as git's parse-options accepts) expand to their full
// flag names before rules inspect them. Sibling options that share prefixes
// with blocked flags are included so ambiguous or benign prefixes never
// mis-expand.
var gitSubOpts = map[string][]string{
	"push": {
		"--all", "--atomic", "--branches", "--delete", "--dry-run", "--exec", "--follow-tags",
		"--force", "--force-if-includes", "--force-with-lease", "--ipv4", "--ipv6", "--mirror",
		"--no-verbose", "--no-verify", "--porcelain", "--progress", "--prune", "--push-option",
		"--quiet", "--receive-pack", "--recurse-submodules", "--repo", "--set-upstream",
		"--signed", "--tags", "--thin", "--verbose", "--verify",
	},
	"reset": {
		"--auto-advance", "--hard", "--intent-to-add", "--inter-hunk-context", "--keep",
		"--merge", "--mixed", "--no-refresh", "--no-verbose", "--no-verify", "--patch",
		"--pathspec-file-nul", "--pathspec-from-file", "--quiet", "--recurse-submodules",
		"--refresh", "--soft", "--unified",
	},
	"clean": {
		"--dry-run", "--exclude", "--force", "--interactive", "--no-verbose", "--no-verify", "--quiet",
	},
	"branch": {
		"--abbrev", "--all", "--color", "--column", "--contains", "--copy", "--delete",
		"--edit-description", "--force", "--format", "--list", "--merged", "--move",
		"--no-contains", "--no-merged", "--no-verbose", "--no-verify", "--points-at",
		"--quiet", "--recurse-submodules", "--remotes", "--set-upstream-to",
		"--show-current", "--sort", "--track", "--unset-upstream", "--verbose",
	},
	"restore": {
		"--conflict", "--ignore-skip-worktree-bits", "--ignore-unmerged", "--merge",
		"--no-verbose", "--no-verify", "--ours", "--overlay", "--patch", "--pathspec-file-nul",
		"--pathspec-from-file", "--progress", "--quiet", "--recurse-submodules", "--source",
		"--staged", "--theirs", "--worktree",
	},
	"checkout": {
		"--auto-advance", "--conflict", "--detach", "--force", "--guess",
		"--ignore-other-worktrees", "--ignore-skip-worktree-bits", "--inter-hunk-context",
		"--merge", "--no-verbose", "--no-verify", "--orphan", "--ours", "--overlay",
		"--overwrite-ignore", "--patch", "--pathspec-file-nul", "--pathspec-from-file",
		"--progress", "--quiet", "--recurse-submodules", "--theirs", "--track", "--unified",
	},
	"switch": {
		"--conflict", "--create", "--detach", "--discard-changes", "--force", "--force-create",
		"--guess", "--ignore-other-worktrees", "--merge", "--no-verbose", "--no-verify",
		"--orphan", "--overwrite-ignore", "--progress", "--quiet", "--recurse-submodules", "--track",
	},
	"worktree": {
		"--checkout", "--detach", "--dry-run", "--expire", "--force", "--guess-remote",
		"--lock", "--no-verbose", "--no-verify", "--orphan", "--porcelain", "--quiet",
		"--reason", "--track", "--verbose",
	},
	"config": {
		"--add", "--blob", "--edit", "--file", "--get", "--get-all", "--get-regexp",
		"--get-urlmatch", "--global", "--list", "--local", "--no-verbose", "--no-verify",
		"--remove-section", "--rename-section", "--replace-all", "--system", "--unset",
		"--unset-all", "--worktree",
	},
	"add": {
		"--all", "--chmod", "--dry-run", "--edit", "--force", "--ignore-errors",
		"--ignore-missing", "--intent-to-add", "--interactive", "--no-verbose", "--no-verify",
		"--patch", "--pathspec-from-file", "--refresh", "--renormalize", "--update", "--verbose",
	},
	"rm": {
		"--cached", "--dry-run", "--force", "--ignore-unmatch", "--no-verbose", "--no-verify",
		"--pathspec-from-file", "--quiet", "--sparse",
	},
	"log": {
		"--no-patch", "--no-verbose", "--no-verify", "--oneline", "--patch", "--pretty", "--stat",
	},
	"rebase": {
		"--abort", "--apply", "--autosquash", "--autostash", "--continue", "--edit-todo", "--empty",
		"--exec", "--force-rebase", "--gpg-sign", "--ignore-date", "--ignore-whitespace", "--interactive",
		"--keep-base", "--merge", "--no-autosquash", "--no-autostash", "--no-ff", "--no-gpg-sign",
		"--no-keep-empty", "--no-reapply-cherry-picks", "--no-rerere-autoupdate", "--no-stat",
		"--no-verbose", "--no-verify", "--onto", "--quiet", "--reapply-cherry-picks", "--rebase-merges",
		"--rerere-autoupdate", "--reset-author-date", "--root", "--show-current-patch", "--signoff",
		"--skip", "--stat", "--strategy", "--strategy-option", "--update-refs", "--verbose", "--verify",
		"--whitespace",
	},
}

var gitDefaultOpts = []string{"--no-verbose", "--no-verify", "--verbose", "--verify"}

// expandGitFlags expands unambiguous long-option prefixes on a git subcommand
// before "--" so abbreviated flags like --mirr, --har, --no-verif, --for, or
// --del cannot slip past subcommand rules.
func expandGitFlags(sub string, a []word) []word {
	opts, ok := gitSubOpts[sub]
	if !ok {
		opts = gitDefaultOpts
	}

	var out []word
	for i, w := range a {
		if w.s == "--" {
			break
		}
		if !w.known || !strings.HasPrefix(w.s, "--") || len(w.s) <= 2 {
			continue
		}

		name, val, hasEq := strings.Cut(w.s, "=")
		if slices.Contains(opts, name) {
			continue
		}

		var match string
		count := 0
		for _, cand := range opts {
			if strings.HasPrefix(cand, name) {
				match = cand
				count++
			}
		}

		if count == 1 {
			if out == nil {
				out = slices.Clone(a)
			}
			if hasEq {
				out[i].s = match + "=" + val
			} else {
				out[i].s = match
			}
		}
	}

	if out != nil {
		return out
	}

	return a
}

// gitCmd checks a git command, and records the branch a checkout or
// switch moves to.
func (c *checker) gitCmd(k *call) error {
	a, dir := k.args(), k.dir
	if err := hookEnv(k.vars); err != nil {
		return err
	}

	i := 0
	for ; i < len(a) && strings.HasPrefix(a[i].s, "-"); i++ {
		s := a[i].s
		if v, ok := strings.CutPrefix(s, "--config-env="); ok {
			if kind, blocked := blockedGitConfigKey(v); blocked {
				return deny(famGit, "git --config-env %s bypasses repository hooks or command checks; %s", kind, letHooksRun)
			}
		}

		if !slices.Contains(gitGlobals, s) || i+1 >= len(a) {
			continue
		}

		i++

		switch v := a[i]; {
		case s == "-C" && v.known:
			dir = abs(dir, v.s)
		case s == "-C":
			dir = ""
		case s == "-c" || s == "--config-env":
			if kind, blocked := blockedGitConfigKey(v.s); blocked {
				return deny(famGit, "git %s %s=… bypasses repository hooks or command checks; %s", s, kind, letHooksRun)
			}
		}
	}

	if i >= len(a) || !a[i].known {
		return nil
	}

	sub, rest := a[i].s, expandGitFlags(a[i].s, a[i+1:])
	c.switchTo(dir, sub, rest)

	return c.gitSub(k, dir, sub, rest)
}

// switchTo records the branch git checkout or git switch leaves HEAD on,
// or "" when the guard cannot tell. --detach, and --track without -b,
// which names the branch after the remote one, leave it unknown. A
// checkout of paths leaves HEAD where it is.
func (c *checker) switchTo(dir, sub string, a []word) {
	if hasWord(a, "--", "--ours", "--theirs", "-p", "--patch") {
		return
	}

	ops, create := operands(a, ""), false
	for _, opt := range []string{"-b", "-B", "-c", "-C", "--create", "--force-create", "--orphan"} {
		if v, ok := optValue(a, opt); ok {
			ops, create = []word{v}, true
		}
	}

	detach := !create && hasOpt(a, "--detach|-d|-t|--track")
	r, ok := findRepo(dir)

	switch {
	case !ok || sub != "checkout" && sub != "switch" || len(ops) == 0 && !detach:
	case detach || !ops[0].known || ops[0].s == "-" || strings.HasPrefix(ops[0].s, "@{-"):
		c.st.branches[r.top] = ""
	default:
		c.st.branches[r.top] = ops[0].s
	}
}

func (c *checker) gitSub(k *call, dir, sub string, a []word) error {
	ops := operands(a, "")

	switch {
	case hasWord(a, "--no-verify"):
		return deny(famGit, "git %s --no-verify skips the hooks; %s", sub, letHooksRun)
	case sub == "rebase":
		return c.gitRebaseExec(k, a)
	case sub == "bisect" && len(ops) >= 2 && ops[0].s == "run":
		if idx := slices.IndexFunc(a, func(w word) bool { return w.s == "run" }); idx >= 0 && idx+1 < len(a) {
			return c.command(k.with(a[idx+1:]))
		}
		return nil
	case sub == "submodule" && len(ops) >= 2 && ops[0].s == "foreach":
		if idx := slices.IndexFunc(a, func(w word) bool { return w.s == "foreach" }); idx >= 0 && idx+1 < len(a) {
			rest := skipOpts(a[idx+1:], "")
			if len(rest) > 0 {
				c.script(k, rest)
				return c.err
			}
		}
		return nil
	case sub == "push":
		return c.push(dir, a)
	case sub == "commit" && flag(a, "n", "mFCctSu"):
		// -n is --no-verify for git commit, but --dry-run for push and
		// --no-stat for merge (git-commit(1), git-push(1), git-merge(1)).
		return deny(famGit, "git commit -n is --no-verify, which skips the hooks; %s", letHooksRun)
	case sub == "reset" && hasWord(a, "--hard"):
		return deny(famGit, "git reset --hard discards uncommitted work; commit or stash it first, or use git reset --soft")
	case sub == "clean" && flag(a, "f", "e", "--force"):
		return deny(famGit, "git clean -f deletes untracked files; run git clean -n and delete the files you mean by name")
	case sub == "branch" && (flag(a, "D", "u") || flag(a, "d", "u", "--delete") && flag(a, "f", "u", "--force")):
		return deny(famGit, "git branch -D deletes a branch even with unmerged work; merge it first, or use git branch -d")
	case sub == "stash" && len(ops) > 0 && (ops[0].s == "drop" || ops[0].s == "clear"):
		return deny(famGit, "git stash %s deletes stashed work; apply it first, or ask the user", ops[0].s)
	case sub == "restore" && !hasWord(a, "--ours", "--theirs") && (!flag(a, "S", "s", "--staged") || flag(a, "W", "s", "--worktree")):
		// Without --staged, restore overwrites the working tree (git-restore(1)).
		return deny(famGit, "git restore discards uncommitted changes in the working tree; commit or stash them first, or unstage with git restore --staged")
	case (sub == "checkout" || sub == "switch") && flag(a, "f", "bBcC", "--force", "--discard-changes"):
		// checkout -f and switch -f throw local changes away (git-checkout(1),
		// git-switch(1)).
		return deny(famGit, "git %s --force discards uncommitted changes; commit or stash them first", sub)
	case sub == "checkout":
		return checkout(dir, a)
	case sub == "worktree" && len(ops) > 0 && ops[0].s == "remove" && flag(a, "f", "", "--force"):
		return deny(famGit, "git worktree remove --force deletes the worktree with its uncommitted changes; commit or stash them first")
	case sub == "config":
		return gitConfig(a)
	case sub == "add":
		return c.gitAdd(dir, a)
	case sub == "credential" && len(ops) > 0 && ops[0].s == "fill", strings.HasPrefix(sub, "credential-") && len(ops) > 0 && ops[0].s == "get":
		// fill and a helper's get print the stored password, which gh auth
		// setup-git makes the gh token (gitcredentials(7)).
		return deny(famSecrets, "git %s %s %s; use gh commands, which the guard checks", sub, ops[0].s, ghToken)
	case sub == "rm" && flag(a, "r", "") && !hasWord(a, "--cached") && slices.ContainsFunc(ops, agentDir):
		return deny(famSelf, "git rm -r of a .claude or .codex folder deletes the settings that run the guard; ask the user to change it")
	}

	return nil
}

// checkout blocks git checkout of paths, which overwrites their uncommitted
// changes: anything after --, ".", or a file that exists and is not also
// a branch. --ours and --theirs resolve a conflict.
func checkout(dir string, a []word) error {
	if hasWord(a, "--ours", "--theirs") {
		return nil
	}

	if i := slices.IndexFunc(a, func(w word) bool { return w.s == "--" }); i >= 0 && i+1 < len(a) {
		return deny(famGit, "git checkout -- <path> discards uncommitted changes to %s; commit or stash them first", a[i+1].s)
	}

	r, _ := findRepo(dir)
	for _, w := range operands(a, "-b -B --orphan --conflict") {
		if fi, err := os.Stat(abs(dir, w.s)); w.known && (w.s == "." || err == nil && !fi.IsDir() && !hasBranch(r, w.s)) {
			return deny(famGit, "git checkout %s discards uncommitted changes to it; commit or stash them first", w.s)
		}
	}

	return nil
}

// gitConfig blocks git config that sets or unsets core.hooksPath or alias.*,
// and lets them be read.
func gitConfig(a []word) error {
	i := slices.IndexFunc(a, func(w word) bool {
		_, blocked := blockedGitConfigKey(w.s)
		return blocked
	})
	if i < 0 {
		return nil
	}

	kind, _ := blockedGitConfigKey(a[i].s)
	writeFlags := hasWord(a, "--unset", "--unset-all", "unset", "set", "--add", "--replace-all")
	readFlags := hasWord(a, "--get", "--get-all", "--get-regexp", "get")
	if writeFlags || (!readFlags && i+1 < len(a)) {
		if kind == "alias.*" {
			return deny(famGit, "git config %s changes git aliases, which can execute shell commands the guard cannot see; run commands directly", a[i].s)
		}
		if kind == "core.hooksPath" {
			return deny(famGit, "git config core.hooksPath changes which hooks run; %s", letHooksRun)
		}
		return deny(famGit, "git config %s changes %s, which can redirect pushes or execute arbitrary commands; ask the user to change it", a[i].s, kind)
	}

	return nil
}

// push checks git push: no force, no push or delete of the default
// branch, and no push of every branch (git-push(1)).
func (c *checker) push(dir string, a []word) error {
	if hasWord(a, "--all", "--mirror", "--branches") {
		return deny(famGit, "git push --all and --mirror push the default branch too; push one branch by name")
	}

	ops := operands(a, "--repo --receive-pack --exec -o --push-option --recurse-submodules")

	var refs []word
	if len(ops) > 1 {
		refs = ops[1:]
	}

	if flag(a, "n", "o", "--dry-run") {
		return nil
	}

	if hasWord(a, "--prune") {
		return deny(famGit, "git push --prune deletes the remote branches you do not have; delete one by name with git push origin --delete <branch>")
	}

	if flag(a, "f", "o", "--force") || slices.ContainsFunc(refs, func(w word) bool { return strings.HasPrefix(w.s, "+") }) {
		return deny(famGit, "git push --force can overwrite others' commits; use --force-with-lease")
	}

	del := flag(a, "d", "o", "--delete")

	switch {
	case len(refs) == 0 && hasWord(a, "--tags"):
		// --tags is the refspec refs/tags/*, so no branch is pushed
		// (builtin/push.c, cmd_push).
		return nil
	case len(refs) == 0:
		refs = []word{{s: "HEAD", known: true}}
	}

	for _, r := range refs {
		if err := c.pushRef(dir, r, del); err != nil {
			return err
		}
	}

	return nil
}

// pushRef blocks a refspec that pushes to or deletes the default branch.
func (c *checker) pushRef(dir string, r word, del bool) error {
	if !r.known {
		return deny(famGit, "cannot read the branch git push %s pushes to; name the branch", r.s)
	}

	src, dst, colon := strings.Cut(r.s, ":")
	if !colon || del {
		dst = r.s
	}

	if rest, ok := strings.CutPrefix(dst, "refs/heads/"); ok {
		dst = rest
	} else if rest, ok := strings.CutPrefix(dst, "heads/"); ok {
		dst = rest
	}
	if dst == "HEAD" || dst == "@" {
		b, ok := c.branch(dir)
		if !ok {
			return deny(famGit, "cannot tell which branch git push pushes; name it, as in git push origin <branch>")
		}

		dst = b
	}

	if dst == "" || !isDefault(dir, dst) {
		return nil
	}

	verb := "pushes to"
	if del || colon && src == "" {
		verb = "deletes"
	}

	return deny(famGit, "git push %s %s, the default branch; push a feature branch and open a pull request", verb, dst)
}

// gitAdd blocks staging a secret file: one named, or one git add -A, ".",
// or a folder would pick up because .gitignore does not list it.
func (c *checker) gitAdd(dir string, a []word) error {
	ops := operands(a, "--chmod --pathspec-from-file")
	for _, w := range ops {
		if w.known && c.isSecret(dir, w.s) {
			return deny(famSecrets, "git add stages %s, a secret file; list it in .gitignore and stage other files by name", w.s)
		}
	}

	r, ok := findRepo(dir)
	if !ok || flag(a, "u", "", "--update") {
		return nil
	}

	var roots []string

	for _, w := range ops {
		if p := abs(dir, w.s); w.known && p != "" && isDir(p) {
			roots = append(roots, p)
		}
	}

	if len(ops) == 0 && flag(a, "A", "", "--all") {
		roots = append(roots, r.top)
	}

	if len(roots) == 0 {
		return nil
	}

	files, ok := c.ls(r.top, false)
	if !ok {
		return deny(famSecrets, "cannot list untracked files; stage files by name")
	}

	for _, f := range files {
		p := filepath.Join(r.top, f)
		if f == "" || !secretPath(c.home, p) {
			continue
		}

		if slices.ContainsFunc(roots, func(root string) bool { return within(p, root) }) {
			return deny(famSecrets, "git add would stage %s, a secret file that .gitignore does not list; list it in .gitignore and stage other files by name", f)
		}
	}

	// `git add -f` / `--force` stages ignored files too (such as `.env` listed in .gitignore).
	if flag(a, "f", "", "--force") {
		ignored, ok := c.lsIgnored(r.top)
		if !ok {
			return deny(famSecrets, "cannot list ignored files for git add --force; stage files by name without -f")
		}
		for _, f := range ignored {
			p := filepath.Join(r.top, f)
			if f == "" || !secretPath(c.home, p) {
				continue
			}
			if slices.ContainsFunc(roots, func(root string) bool { return within(p, root) }) {
				return deny(famSecrets, "git add --force would stage %s, an ignored secret file; keep it ignored and stage other files by name", f)
			}
		}
	}

	return nil
}

// hasBranch reports whether name is a local branch or a remote's: a ref
// file under the common directory, or a line of packed-refs
// (gitrepository-layout(5)). A ref's parts do not start with a dot, and
// it holds no glob character (git-check-ref-format(1)).
func hasBranch(r repo, name string) bool {
	if r.common == "" || !filepath.IsLocal(name) || strings.ContainsAny(name, `*?[\`) || strings.Contains("/"+name, "/.") {
		return false
	}

	packed, _ := readFile(filepath.Join(r.common, "packed-refs"), packedRefs)

	for _, ref := range []string{"refs/heads/" + name, "refs/remotes/*/" + name} {
		files, err := filepath.Glob(filepath.Join(r.common, ref))
		if err == nil && slices.ContainsFunc(files, func(f string) bool { return !isDir(f) }) {
			return true
		}

		for line := range strings.Lines(packed) {
			if _, p, _ := strings.Cut(strings.TrimSpace(line), " "); globMatch(ref, p, "") {
				return true
			}
		}
	}

	return false
}

// gitRebaseExec checks every -x / --exec / -ix command passed to `git rebase`.
func (c *checker) gitRebaseExec(k *call, a []word) error {
	for i := 0; i < len(a); i++ {
		w := a[i]
		s := w.s
		if s == "--" {
			break
		}
		switch {
		case s == "-x" || s == "--exec":
			if i+1 >= len(a) {
				continue
			}
			i++
			if !a[i].known {
				return deny(famGit, "cannot read the command git rebase %s runs; run it directly", s)
			}
			c.nested(a[i].s, k.vars)
			if c.err != nil {
				return c.err
			}
		case strings.HasPrefix(s, "--exec="):
			cmd := strings.TrimPrefix(s, "--exec=")
			if !w.known {
				return deny(famGit, "cannot read the command git rebase --exec runs; run it directly")
			}
			c.nested(cmd, k.vars)
			if c.err != nil {
				return c.err
			}
		case len(s) > 2 && s[0] == '-' && s[1] != '-':
			if xIdx := strings.IndexByte(s[1:], 'x'); xIdx >= 0 {
				rest := s[1+xIdx+1:]
				if rest != "" {
					if !w.known {
						return deny(famGit, "cannot read the command git rebase -x runs; run it directly")
					}
					c.nested(rest, k.vars)
					if c.err != nil {
						return c.err
					}
				} else if i+1 < len(a) {
					i++
					if !a[i].known {
						return deny(famGit, "cannot read the command git rebase -x runs; run it directly")
					}
					c.nested(a[i].s, k.vars)
					if c.err != nil {
						return c.err
					}
				}
			}
		}
	}
	return nil
}

// isDir reports whether p is an existing directory.
func isDir(p string) bool {
	fi, err := os.Stat(p)

	return err == nil && fi.IsDir()
}

// within reports whether p is root or under it.
func within(p, root string) bool {
	return p == root || root == "/" || strings.HasPrefix(p, root+string(filepath.Separator))
}
