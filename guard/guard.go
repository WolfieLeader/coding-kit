// Package guard decides whether a coding agent may run a shell command.
//
// It is built for an honest agent that makes mistakes: each rule stops a
// costly action an agent can take with a plain command, such as a force
// push, a recursive delete of the home folder, or printing a secret file,
// and says what to do instead. It is not a security boundary; a container
// or virtual machine is.
//
// The guard parses the command with mvdan.cc/sh/v3, visits every simple
// command the shell would run, and expands words with what the command
// itself sets. A word it cannot expand blocks only where a rule needs its
// value.
package guard

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"mvdan.cc/sh/v3/syntax"
)

// Verdict is the decision on one command or file.
type Verdict struct {
	// Allowed reports whether the command may run.
	Allowed bool
	// Family names the rule family that blocked it, such as git or secrets.
	Family string
	// Reason says in one line why, and what to do instead.
	Reason string
}

// Options says where a command runs.
type Options struct {
	// Cwd is the directory the command starts in. Empty means the
	// process's working directory.
	Cwd string
	// Home is the user's home directory, for ~ and $HOME. Empty means
	// os.UserHomeDir.
	Home string
	// GrepSkipsIgnored says grep -r skips what .gitignore lists and reads
	// hidden files, as the ugrep that Claude Code's shell runs as grep on
	// macOS, Linux, and WSL does (code.claude.com/docs/en/tools-reference,
	// Glob tool behavior). Otherwise grep -r is GNU grep, which reads both.
	GrepSkipsIgnored bool
	// Guard is the path of the guard binary, which commands may not
	// overwrite or delete. Empty means os.Executable.
	Guard string
}

// Rule families. Each block names one.
const (
	famGit     = "git"
	famGitHub  = "github"
	famSecrets = "secrets"
	famRM      = "rm"
	famOps     = "ops"
	famProcess = "process"
	famSelf    = "self-protection"
	famParse   = "parse"
	famGuard   = "guard"
	maxReason  = 240
	gitTimeout = 2 * time.Second
)

// blocked is the error a rule returns to block the command.
type blocked struct{ family, reason string }

func (b *blocked) Error() string { return b.family + ": " + b.reason }

func deny(family, format string, args ...any) error {
	return &blocked{family: family, reason: fmt.Sprintf(format, args...)}
}

// Check parses command and decides whether it may run where opts says.
// ctx bounds the git commands a few rules run.
func Check(ctx context.Context, command string, opts Options) Verdict {
	return verdict(func() error {
		c := newChecker(ctx, opts)
		c.run(command)
		c.fail(c.bodyChanged())

		return c.err
	})
}

// CheckFile decides whether a file tool (Read, NotebookRead, Grep, Edit,
// Write, MultiEdit, or NotebookEdit) may access path: read/search tools may
// not open or glob secret files, and write tools may not modify protected
// guard/hook/config/git paths or secret files.
func CheckFile(ctx context.Context, tool, path, glob string, opts Options) Verdict {
	return verdict(func() error { return newChecker(ctx, opts).fileTool(tool, path, glob) })
}

// verdict runs check and turns its error, or a panic, into a verdict.
func verdict(check func() error) (v Verdict) {
	defer func() {
		if r := recover(); r != nil {
			v = Verdict{Family: famGuard, Reason: oneLine(fmt.Sprintf("internal error: %v", r))}
		}
	}()

	err := check()
	if err == nil {
		return Verdict{Allowed: true}
	}

	if b, ok := errors.AsType[*blocked](err); ok {
		return Verdict{Family: b.family, Reason: oneLine(b.reason)}
	}

	return Verdict{Family: famGuard, Reason: oneLine(err.Error())}
}

// oneLine keeps a reason on one printable line of bounded length.
func oneLine(s string) string {
	s = strings.Join(strings.FieldsFunc(s, unicode.IsControl), " ")
	if r := []rune(s); len(r) > maxReason {
		s = string(r[:maxReason-1]) + "…"
	}

	return s
}

// checker holds what one Check call knows.
type checker struct {
	// ls lists, relative to dir, the files git does not track and
	// .gitignore does not list, or with tracked the files git tracks. It
	// reports false when git fails, as outside a repository.
	ls        func(dir string, tracked bool) ([]string, bool)
	lsIgnored func(dir string) ([]string, bool)
	home      string
	start string
	// grepSkips is Options.GrepSkipsIgnored.
	grepSkips bool
	guard     []string
	st        state
	depth     int
	unrolled  int
	err       error
	// piped holds the statements whose standard input is a pipe, with the
	// text an echo writes to it; feeds holds those that write to a pipe;
	// pidPiped holds statements whose pipeline upstream runs a PID search.
	piped    map[*syntax.Stmt]string
	feeds    map[*syntax.Stmt]bool
	pidPiped map[*syntax.Stmt]bool
	// inPidPipe is true while checking nested shell code (e.g. xargs sh -c 'kill {}')
	// invoked with input from a PID search.
	inPidPipe bool
	// aliasStdin/aliasInput carry piped or heredoc input into an expanded shell alias.
	aliasStdin bool
	aliasInput string
	// quiet reports that the output of the statement being walked goes to
	// a pipe, a file, or a $( ) instead of the terminal; printing, that the
	// words being walked are ones echo or printf prints there.
	quiet, printing bool
	// posted are the files gh posts, written the files the command
	// writes, "" for one the guard cannot name, and changers the calls
	// that may change files, nil for one the guard cannot read.
	posted   []posted
	written  []string
	changers []*call
}

func newChecker(ctx context.Context, opts Options) *checker {
	c := &checker{
		home: opts.Home, start: opts.Cwd, grepSkips: opts.GrepSkipsIgnored, piped: map[*syntax.Stmt]string{},
		feeds: map[*syntax.Stmt]bool{}, pidPiped: map[*syntax.Stmt]bool{},
	}
	c.ls = func(dir string, tracked bool) ([]string, bool) {
		gctx, cancel := context.WithTimeout(ctx, gitTimeout)
		defer cancel()

		// The index can name a core.fsmonitor hook that git runs when it
		// reads the index (git-config(1) core.fsmonitor); the guard's own
		// lookups run nothing.
		cmd := exec.CommandContext(gctx, "git", "-c", "core.fsmonitor=false", "ls-files", "-z", "--others", "--exclude-standard")
		if tracked {
			cmd = exec.CommandContext(gctx, "git", "-c", "core.fsmonitor=false", "ls-files", "-z")
		}

		cmd.Dir = dir

		out, err := cmd.Output()
		if err != nil {
			return nil, false
		}

		return strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00"), true
	}
	c.lsIgnored = func(dir string) ([]string, bool) {
		gctx, cancel := context.WithTimeout(ctx, gitTimeout)
		defer cancel()

		cmd := exec.CommandContext(gctx, "git", "-c", "core.fsmonitor=false", "ls-files", "-z", "--others", "--ignored", "--exclude-standard")
		cmd.Dir = dir

		out, err := cmd.Output()
		if err != nil {
			return nil, false
		}

		return strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00"), true
	}

	if c.start == "" {
		if wd, err := os.Getwd(); err == nil {
			c.start = wd
		}
	}

	if c.home == "" {
		if home, err := os.UserHomeDir(); err == nil {
			c.home = home
		}
	}

	c.start, c.home = clean(c.start), clean(c.home)

	bin := opts.Guard
	if bin == "" {
		if exe, err := os.Executable(); err == nil {
			bin = exe
		}
	}

	if bin != "" {
		c.guard = []string{filepath.Clean(bin), realPath(bin)}
	}

	c.st = state{dir: c.start, vars: map[string]string{}, branches: map[string]string{}}

	return c
}

// clean makes dir absolute and clean, or returns "".
func clean(dir string) string {
	if dir == "" {
		return ""
	}

	abs, err := filepath.Abs(dir)
	if err != nil {
		return ""
	}

	return abs
}

// realPath resolves the symlinks in p. filepath.EvalSymlinks fails on a
// link loop, so a loop is read as the path itself.
func realPath(p string) string {
	if r, err := filepath.EvalSymlinks(p); err == nil {
		return r
	}

	return p
}

// abs joins p to dir. It returns "" when p is relative and dir unknown.
func abs(dir, p string) string {
	if filepath.IsAbs(p) {
		return filepath.Clean(p)
	}

	if dir == "" {
		return ""
	}

	return filepath.Join(dir, p)
}
