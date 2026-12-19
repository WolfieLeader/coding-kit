package guard

import (
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"mvdan.cc/sh/v3/expand"
	"mvdan.cc/sh/v3/syntax"
)

const (
	// maxDepth bounds nested bash -c and eval code.
	maxDepth = 4
	// maxFields and maxValue bound what one word expands to, so that
	// {a,b}{a,b}… and x=$x$x stay cheap. Past them the word is unknown.
	maxFields = 1024
	maxValue  = 64 << 10
	maxWraps  = 16
	// maxItems bounds the items of a for loop the guard walks one by one,
	// and maxUnrolled the walks of all loops and find -exec roots together.
	maxItems    = 16
	maxUnrolled = 256
	// unknownDir stands for $PWD after a cd the guard cannot follow.
	unknownDir = "/\x00unknown"
)

var errUnknown = errors.New("unknown value")

// state is what the shell knows at one point of the command.
type state struct {
	// dir is the working directory, or "" after a cd to an unknown path.
	dir string
	// vars holds the variables whose value is known.
	vars map[string]string
	// assigned records variable names assigned in this command, even when their value is unknown.
	assigned map[string]bool
	// dirs is the pushd stack.
	dirs []string
	// branches holds, by a repository's top, the branch a git checkout or
	// switch in the command moved it to, or "" when the guard cannot tell.
	branches map[string]string
	// pidVars holds variable names populated from a PID search (e.g. `for p in $(pgrep x)` or `pids=$(lsof -t ...)`).
	pidVars map[string]bool
	// aliases holds shell aliases defined earlier in the command (e.g. `alias g=git`).
	aliases map[string]string
}

func (s state) clone() state {
	return state{
		dir:      s.dir,
		vars:     maps.Clone(s.vars),
		assigned: maps.Clone(s.assigned),
		dirs:     slices.Clone(s.dirs),
		branches: maps.Clone(s.branches),
		pidVars:  maps.Clone(s.pidVars),
		aliases:  maps.Clone(s.aliases),
	}
}

// word is one expanded field of a command.
type word struct {
	// s is the value, or for an unknown word its source text.
	s     string
	known bool
	// pats are the glob patterns of the word the field came from.
	pats []string
}

// call is one simple command, as the rules see it.
type call struct {
	argv []word
	// vars are the variables it sees: the shell's and its own prefix
	// assignments.
	vars map[string]string
	// assigned records variable names set via prefix assignments on this call.
	assigned []string
	dir      string
	// stdin reports that standard input is a pipe, a file, or text in the
	// command; input is that text when the command holds it.
	stdin bool
	input string
	// quiet reports that standard output goes to a pipe, a file, or a $( ).
	quiet bool
	// pids reports that this call received arguments or piped input from a PID search
	// (e.g. pgrep, lsof, pidof, ps).
	pids bool
}

func (k *call) name() string { return filepath.Base(k.argv[0].s) }

func (k *call) args() []word { return k.argv[1:] }

// with returns the call that runs argv in k's place.
func (k *call) with(argv []word) *call {
	n := *k
	n.argv = argv

	return &n
}

func (c *checker) fail(err error) {
	if c.err == nil {
		c.err = err
	}
}

// run parses src and checks each command in it.
func (c *checker) run(src string) {
	if c.depth > maxDepth {
		c.fail(deny(famParse, "shell code nested more than %d levels deep; run the inner command directly", maxDepth))

		return
	}

	f, err := syntax.NewParser(syntax.Variant(syntax.LangBash)).Parse(strings.NewReader(src), "")
	if err != nil {
		// zsh code, such as ls **/*.ts(N), that bash cannot parse.
		zf, zerr := syntax.NewParser(syntax.Variant(syntax.LangZsh)).Parse(strings.NewReader(src), "")
		if zerr != nil {
			c.fail(deny(famParse, "cannot parse the command (%v); fix the quoting or split it into steps", err))

			return
		}

		f = zf
	}

	for _, s := range f.Stmts {
		c.walk(s)
	}
}

// nested checks shell code that a command runs, such as bash -c's, with
// the variables the command sees.
func (c *checker) nested(src string, vars map[string]string) {
	c.nestedWithPIDs(src, vars, nil, false)
}

func (c *checker) nestedWithPIDs(src string, vars map[string]string, assigned []string, pids bool) {
	saved := c.st.clone()
	savedPid := c.inPidPipe
	if pids {
		c.inPidPipe = true
	}
	maps.Copy(c.st.vars, vars)
	for _, name := range assigned {
		if c.st.assigned == nil {
			c.st.assigned = map[string]bool{}
		}
		c.st.assigned[name] = true
		if _, ok := vars[name]; !ok {
			delete(c.st.vars, name)
		}
	}
	c.depth++
	c.run(src)
	c.depth--
	c.st = saved
	c.inPidPipe = savedPid
}

// scoped checks statements that run in a subshell, whose cd and
// assignments do not last.
func (c *checker) scoped(stmts ...*syntax.Stmt) {
	saved := c.st.clone()
	for _, s := range stmts {
		c.walk(s)
	}

	c.st = saved
}

// walk visits every command under node in the order the shell runs them.
func (c *checker) walk(node syntax.Node) {
	syntax.Walk(node, func(n syntax.Node) bool {
		if c.err != nil {
			return false
		}

		switch n := n.(type) {
		case *syntax.Stmt:
			c.stmt(n)

			return false
		case *syntax.Subshell:
			c.scoped(n.Stmts...)

			return false
		case *syntax.CmdSubst:
			// $( ) captures what it prints, unless echo or printf prints that.
			quiet := c.quiet
			c.quiet = !c.printing
			c.scoped(n.Stmts...)
			c.quiet = quiet

			return false
		case *syntax.ProcSubst:
			c.scoped(n.Stmts...)

			return false
		case *syntax.FuncDecl:
			// A function is checked where it is declared.
			c.scoped(n.Body)

			return false
		case *syntax.BinaryCmd:
			if n.Op == syntax.Pipe || n.Op == syntax.PipeAll {
				// A pipeline nests to the left: a | b | c is (a | b) | c.
				c.feeds[n.X], c.piped[n.Y] = true, c.echoed(n.X)
				if c.pidPiped[n.X] || c.stmtFindsPIDs(n.X) {
					c.pidPiped[n.Y] = true
				}
			}
		case *syntax.ForClause:
			if it, ok := n.Loop.(*syntax.WordIter); ok {
				c.forLoop(n, it)

				return false
			}
		}

		return true
	})
}

// echoed returns the text s prints when it is echo or printf of words the
// guard knows, or cat of a here-document, so that echo 'DROP TABLE t;' |
// psql reads as SQL.
func (c *checker) echoed(s *syntax.Stmt) string {
	ce, ok := s.Cmd.(*syntax.CallExpr)
	if ok && len(ce.Args) == 1 && ce.Args[0].Lit() == "cat" {
		// cat with no file writes its here-document or here-string.
		for _, r := range s.Redirs {
			if r.Hdoc != nil {
				return hdoc(r.Hdoc)
			}

			if r.Op == syntax.WordHdoc {
				t, _ := c.literal(r.Word)

				return t
			}
		}
	}

	if !ok || len(ce.Args) < 2 || ce.Args[0].Lit() != "echo" && ce.Args[0].Lit() != "printf" {
		return ""
	}

	parts := make([]string, len(ce.Args)-1)
	for i, w := range ce.Args[1:] {
		if parts[i], ok = c.literal(w); !ok {
			return ""
		}
	}

	if ce.Args[0].Lit() == "printf" && len(parts) >= 2 && strings.Contains(parts[0], "%") {
		return expandPrintf(parts[0], parts[1:])
	}

	return strings.Join(parts, " ")
}

// expandPrintf formats simple `printf '%s' 'cmd'` / `printf '%s\n' 'cmd'` pipes
// so piped shell/SQL inspection sees the actual emitted command text.
func expandPrintf(format string, args []string) string {
	var b strings.Builder
	argIdx := 0
	for i := 0; i < len(format); i++ {
		if format[i] == '\\' && i+1 < len(format) {
			switch format[i+1] {
			case 'n':
				b.WriteByte('\n')
			case 't':
				b.WriteByte('\t')
			case '\\':
				b.WriteByte('\\')
			default:
				b.WriteByte(format[i+1])
			}
			i++
			continue
		}
		if format[i] == '%' && i+1 < len(format) {
			if format[i+1] == '%' {
				b.WriteByte('%')
				i++
				continue
			}
			if (format[i+1] == 's' || format[i+1] == 'b') && argIdx < len(args) {
				b.WriteString(args[argIdx])
				argIdx++
				i++
				continue
			}
		}
		b.WriteByte(format[i])
	}
	for argIdx < len(args) {
		b.WriteByte('\n')
		b.WriteString(args[argIdx])
		argIdx++
	}
	return b.String()
}

// forLoop walks the body of a for loop once per item, with the variable
// set, when the guard knows at most maxItems items; otherwise once, with
// the variable unknown. zsh's for a b in … sets several names.
func (c *checker) forLoop(f *syntax.ForClause, it *syntax.WordIter) {
	c.walkWords(it.Items...)

	findsPIDs := slices.ContainsFunc(it.Items, func(item *syntax.Word) bool {
		return c.wordFindsPIDs(item) || wordUsesPidVar(item, c.st.pidVars)
	})
	savedPidVars := maps.Clone(c.st.pidVars)
	if findsPIDs {
		if c.st.pidVars == nil {
			c.st.pidVars = map[string]bool{}
		}
		for _, n := range append([]*syntax.Lit{it.Name}, it.Names...) {
			if n != nil {
				c.st.pidVars[n.Value] = true
			}
		}
	} else {
		for _, n := range append([]*syntax.Lit{it.Name}, it.Names...) {
			if n != nil {
				delete(c.st.pidVars, n.Value)
			}
		}
	}
	defer func() { c.st.pidVars = savedPidVars }()

	var values []word
	for _, item := range it.Items {
		values = append(values, c.fields(item)...)
	}

	for _, n := range append([]*syntax.Lit{it.Name}, it.Names...) {
		if n != nil {
			if c.st.assigned == nil {
				c.st.assigned = map[string]bool{}
			}
			c.st.assigned[n.Value] = true
		}
	}

	if c.unrolled += len(values); it.Name == nil || len(values) == 0 || len(values) > maxItems || c.unrolled > maxUnrolled ||
		slices.ContainsFunc(values, func(w word) bool { return !w.known }) {
		for _, n := range append([]*syntax.Lit{it.Name}, it.Names...) {
			if n != nil {
				delete(c.st.vars, n.Value)
			}
		}

		values = []word{{}}
	}

	for _, v := range values {
		if v.known {
			c.st.vars[it.Name.Value] = v.s
		}

		for _, s := range f.Do {
			c.walk(s)
		}
	}
}

func (c *checker) stmt(s *syntax.Stmt) {
	if s.Background || s.Coprocess {
		saved := c.st.clone()
		defer func() { c.st = saved }()
	}

	// The statements in a { } or ( ) whose output goes to a pipe or a file
	// are quiet too; statements receiving a PID-search pipeline propagate inPidPipe.
	quiet, printing, inPidPipe := c.quiet, c.printing, c.inPidPipe
	defer func() { c.quiet, c.printing, c.inPidPipe = quiet, printing, inPidPipe }()

	c.quiet, c.printing = quiet || c.feeds[s] || slices.ContainsFunc(s.Redirs, toFile), false
	c.inPidPipe = inPidPipe || c.pidPiped[s] || c.redirFindsPIDs(s.Redirs)
	for _, r := range s.Redirs {
		c.walkWords(r.Word, r.Hdoc)
	}

	switch cmd := s.Cmd.(type) {
	case *syntax.CallExpr:
		for _, a := range cmd.Assigns {
			c.walkAssign(a)
		}

		// echo or printf, run alone or by a wrapper such as sudo, prints its words.
		c.printing = !c.quiet && slices.ContainsFunc(cmd.Args, func(w *syntax.Word) bool {
			return slices.Contains([]string{"echo", "printf"}, filepath.Base(w.Lit()))
		})
		c.walkWords(cmd.Args...)
		c.printing = false

		if c.err == nil {
			c.fail(c.call(s, cmd))
		}
	case *syntax.DeclClause:
		for _, a := range cmd.Args {
			c.walkAssign(a)
		}

		if c.err == nil {
			c.fail(c.decl(s, cmd))
		}
	default:
		if c.err == nil {
			c.fail(c.redirects(s, &call{dir: c.st.dir}))
		}

		if s.Cmd != nil {
			c.walk(s.Cmd)
		}
	}
}

func (c *checker) walkWords(words ...*syntax.Word) {
	for _, w := range words {
		if w != nil {
			c.walk(w)
		}
	}
}

func (c *checker) walkAssign(a *syntax.Assign) {
	c.walkWords(a.Value)

	if a.Array != nil {
		c.walk(a.Array)
	}
}

// call checks a simple command: its assignments, redirects, and program.
func (c *checker) call(s *syntax.Stmt, ce *syntax.CallExpr) error {
	vars := c.st.vars
	persistPidVars := len(ce.Args) == 0
	if len(ce.Args) > 0 {
		// Prefix assignments are for the program only; its words expand
		// without them and must not clobber shell-level pidVars.
		vars = maps.Clone(vars)
	}

	var prefixAssigned []string
	for _, a := range ce.Assigns {
		if !persistPidVars && a.Name != nil && !a.Naked {
			prefixAssigned = append(prefixAssigned, a.Name.Value)
		}
		c.assign(vars, a, persistPidVars)
	}

	input, piped := c.piped[s]
	if !piped && c.aliasStdin {
		piped = true
	}
	if input == "" && c.aliasInput != "" {
		input = c.aliasInput
	}
	c.aliasStdin, c.aliasInput = false, ""
	k := &call{
		vars:     vars,
		assigned: prefixAssigned,
		dir:      c.st.dir,
		stdin:    piped,
		input:    input,
		quiet:    c.quiet,
		pids:     c.pidPiped[s] || c.inPidPipe || c.redirFindsPIDs(s.Redirs),
	}
	for _, w := range ce.Args {
		if c.wordFindsPIDs(w) || wordUsesPidVar(w, c.st.pidVars) {
			k.pids = true
		}
		k.argv = append(k.argv, c.fields(w)...)
	}

	if err := c.redirects(s, k); err != nil || len(k.argv) == 0 {
		return err
	}

	return c.command(k)
}

// assign records a variable assignment in vars.
func (c *checker) assign(vars map[string]string, a *syntax.Assign, persistPidVars bool) {
	if a.Name == nil || a.Naked {
		return
	}

	name := a.Name.Value
	if persistPidVars {
		if c.st.assigned == nil {
			c.st.assigned = map[string]bool{}
		}
		c.st.assigned[name] = true
		if c.assignCarriesPIDs(a) {
			if c.st.pidVars == nil {
				c.st.pidVars = map[string]bool{}
			}
			c.st.pidVars[name] = true
		} else {
			delete(c.st.pidVars, name)
		}
	}

	v, ok := "", false
	if a.Array == nil && a.Index == nil {
		v, ok = c.literal(a.Value)
	}

	if old, had := vars[name]; a.Append {
		v, ok = old+v, ok && had
	}

	if !ok || len(v) > maxValue {
		delete(vars, name)

		return
	}

	vars[name] = v
}

// decl checks export, declare, local, readonly, and typeset.
func (c *checker) decl(s *syntax.Stmt, d *syntax.DeclClause) error {
	flags, names := "", 0
	var printed []string

	for _, a := range d.Args {
		if a.Naked && a.Name == nil && a.Value != nil {
			if v, ok := c.literal(a.Value); ok && strings.HasPrefix(v, "-") {
				flags += v[1:]

				continue
			}
		}

		names++
		if a.Naked {
			if a.Name != nil {
				printed = append(printed, a.Name.Value)
			} else if a.Value != nil {
				if v, ok := c.literal(a.Value); ok {
					printed = append(printed, v)
				}
			}
		}

		c.assign(c.st.vars, a, true)
	}

	label := d.Variant.Value
	if flags != "" {
		label += " -" + flags
	}

	// Bare export, export -p, declare -p, and declare -x list the shell's
	// variables (bash(1) SHELL BUILTIN COMMANDS).
	lists, ok := map[string]string{"export": "p", "declare": "px", "typeset": "px"}[d.Variant.Value]
	if ok && names == 0 && (flags == "" || strings.ContainsAny(flags, lists)) {
		return deny(famSecrets, "%s "+everyVar, label)
	}

	// declare -p NAME / typeset -p NAME prints the value of NAME.
	if ok && !c.quiet && strings.ContainsRune(flags, 'p') {
		for _, name := range printed {
			if _, set := c.st.vars[name]; !set && isSecretVarName(name) {
				return deny(famSecrets, "%s prints $%s, a secret; use it without printing it, or print its length with ${#%s}", label, name, name)
			}
		}
	}

	return c.redirects(s, &call{dir: c.st.dir})
}

// shellEnv is the environment words expand in: the variables the command
// set, HOME, and PWD. Reading any other variable marks the word unknown.
type shellEnv struct {
	vars      map[string]string
	assigned  map[string]bool
	home, pwd string
	unknown   *bool
}

func (e shellEnv) Get(name string) expand.Variable {
	v, ok := e.vars[name]

	switch name {
	case "IFS":
		return expand.Variable{}
	case "HOME":
		v, ok = e.home, e.home != ""
	case "PWD":
		v, ok = e.pwd, true
	case "TMPDIR":
		if !ok && !e.assigned["TMPDIR"] {
			tmp := filepath.Clean(os.TempDir())
			if tmp != "" && tmp != "/" && tmp != e.home {
				v, ok = tmp, true
			}
		}
	}

	if !ok {
		*e.unknown = true

		return expand.Variable{}
	}

	return expand.Variable{Set: true, Kind: expand.String, Str: v}
}

func (shellEnv) Each(func(string, expand.Variable) bool) {}

func (c *checker) config(unknown *bool, glob bool) *expand.Config {
	pwd := c.st.dir
	if pwd == "" {
		pwd = unknownDir
	}

	cfg := &expand.Config{
		Env:       shellEnv{vars: c.st.vars, assigned: c.st.assigned, home: c.home, pwd: pwd, unknown: unknown},
		CmdSubst:  c.subst,
		ProcSubst: func(*syntax.ProcSubst) (string, error) { return "/dev/fd/63", nil },
	}

	if glob && c.st.dir != "" {
		cfg.ReadDir2 = os.ReadDir
	}

	return cfg
}

// expand returns the fields of w, and false when it holds a value the
// guard does not know or grows past the bounds.
func (c *checker) expand(w *syntax.Word, glob bool) ([]string, bool) {
	unknown, size := false, 0

	var out []string

	for s, err := range expand.FieldsSeq(c.config(&unknown, glob), w) {
		size += len(s)
		if err != nil || unknown || len(out) >= maxFields || size > maxValue || strings.Contains(s, unknownDir) {
			return nil, false
		}

		out = append(out, s)
	}

	return out, !unknown
}

// fields expands one word of a command, globs included.
func (c *checker) fields(w *syntax.Word) []word {
	pats, ok := c.expand(w, false)
	if ok && hasGlob(w) {
		if files, globOK := c.expand(w, true); globOK {
			out := make([]word, len(files))
			for i, f := range files {
				out[i] = word{s: f, known: true, pats: pats}
			}

			return out
		}
		// Glob expansion failed on disk (e.g. inside a not-yet-created mktemp dir);
		// keep the known pattern so rmTree still inspects `*` / `/*` against the target dir.
		out := make([]word, len(pats))
		for i, p := range pats {
			out[i] = word{s: p, known: true, pats: pats}
		}

		return out
	}

	if !ok {
		return []word{{s: source(w)}}
	}

	out := make([]word, len(pats))
	for i, p := range pats {
		out[i] = word{s: p, known: true}
	}

	return out
}

// literal expands w as one string, as in an assignment or a redirect.
func (c *checker) literal(w *syntax.Word) (string, bool) {
	if w == nil {
		return "", true
	}

	unknown := false

	s, err := expand.Literal(c.config(&unknown, false), w)
	if err != nil || unknown || len(s) > maxValue || strings.Contains(s, unknownDir) {
		return source(w), false
	}

	return s, true
}

// hasGlob reports whether w holds an unquoted glob character.
func hasGlob(w *syntax.Word) bool {
	for _, p := range w.Parts {
		if l, ok := p.(*syntax.Lit); ok && strings.ContainsAny(l.Value, "*?[") {
			return true
		}
	}

	return false
}

func source(w *syntax.Word) string {
	var b strings.Builder
	if err := syntax.NewPrinter().Print(&b, w); err != nil {
		return "…"
	}

	return b.String()
}

// subst gives the output of the few command substitutions the guard
// knows: the current branch, the repository's top, pwd, and mktemp. Any
// other makes the word unknown.
func (c *checker) subst(w io.Writer, cs *syntax.CmdSubst) error {
	if len(cs.Stmts) != 1 || slices.ContainsFunc(cs.Stmts[0].Redirs, func(r *syntax.Redirect) bool {
		// 2>/dev/null drops only the errors.
		return r.N == nil || r.N.Value != "2" || r.Word == nil || r.Word.Lit() != "/dev/null"
	}) {
		return errUnknown
	}

	ce, ok := cs.Stmts[0].Cmd.(*syntax.CallExpr)
	if !ok || len(ce.Assigns) > 0 || len(ce.Args) == 0 {
		return errUnknown
	}

	argv := make([]string, len(ce.Args))
	for i, a := range ce.Args {
		if argv[i] = a.Lit(); argv[i] == "" {
			return errUnknown
		}
	}

	out, ok := "", false

	switch strings.Join(argv, " ") {
	case "git branch --show-current", "git rev-parse --abbrev-ref HEAD":
		out, ok = c.branch(c.st.dir)
	case "git rev-parse --show-toplevel":
		r, found := findRepo(c.st.dir)
		out, ok = r.top, found
	case "pwd":
		out, ok = c.st.dir, c.st.dir != ""
	default:
		// mktemp makes a new file or folder in the default temporary directory only when
		// it does not override the target directory (-p/--tmpdir) or pass a path template with '/'.
		if argv[0] == "mktemp" && isDefaultTempMktemp(argv[1:]) {
			out, ok = filepath.Join(os.TempDir(), "tmp.agent-guard"), true
		}
	}

	if !ok || out == "" {
		return errUnknown
	}

	_, err := io.WriteString(w, out)

	return err
}

// redirects checks the files a statement's redirects read and write, and
// records its standard input in k.
func (c *checker) redirects(s *syntax.Stmt, k *call) error {
	for _, r := range s.Redirs {
		if r.N == nil || r.N.Value == "0" {
			k.stdin = k.stdin || slices.Contains(inputOps, r.Op)
		}

		switch {
		case r.Hdoc != nil:
			k.input = hdoc(r.Hdoc)
		case r.Op == syntax.WordHdoc:
			k.input, _ = c.literal(r.Word)
		case r.Op == syntax.RdrIn || r.Op == syntax.RdrInOut:
			if p, ok := c.literal(r.Word); ok && c.isSecret(k.dir, p) {
				return deny(famSecrets, "reading %s, a secret file, puts its values in the output%s", p, readInstead)
			}
		}

		if slices.Contains(writeOps, r.Op) {
			if err := c.redirectWrite(k.dir, r.Word); err != nil {
				return err
			}
		}
	}

	return nil
}

// redirectWrite checks the file a redirect writes; one the guard cannot
// name may be any file. Globs targeting protected folders (e.g. `.gi*/config`)
// are matched both on disk and against canonical protected segment names.
func (c *checker) redirectWrite(dir string, w *syntax.Word) error {
	p, ok := c.literal(w)
	if !ok || abs(dir, p) == "" {
		c.changers = append(c.changers, nil)
	}

	targets := []word{{s: p, known: ok}}
	if ok && strings.ContainsAny(p, "*?[") {
		if pat := abs(dir, p); pat != "" {
			if matches, err := filepath.Glob(pat); err == nil {
				for _, m := range matches {
					targets = append(targets, word{s: m, known: true})
				}
			}
		}
		if matchesProtectedGlob(p) {
			return deny(famSelf, "a redirect writes %s, a glob matching a protected git or agent configuration path; ask the user to change it", p)
		}
	}

	return c.wrote("a redirect", dir, targets)
}

func matchesProtectedGlob(raw string) bool {
	dotProtected := []string{".git", ".claude", ".codex", ".githooks"}
	for seg := range strings.SplitSeq(filepath.ToSlash(raw), "/") {
		if seg == "" || !strings.ContainsAny(seg, "*?[") {
			continue
		}
		low := strings.ReplaceAll(foldPath(seg), "[!", "[^")
		// POSIX shell globs require a literal leading '.' to match dot-prefixed directories.
		if strings.HasPrefix(low, ".") {
			for _, target := range dotProtected {
				if ok, err := filepath.Match(low, target); err == nil && ok {
					return true
				}
			}
		} else if low != "*" && low != "**" {
			if ok, err := filepath.Match(low, "guard"); err == nil && ok {
				return true
			}
		}
	}
	return false
}

// writeOps are the redirects that write a file, and inputOps those that
// give a command its standard input.
var (
	writeOps = []syntax.RedirOperator{
		syntax.RdrOut, syntax.AppOut, syntax.RdrInOut, syntax.RdrClob, syntax.RdrAll, syntax.AppAll,
		syntax.RdrAllClob, syntax.AppAllClob,
	}
	inputOps = []syntax.RedirOperator{syntax.RdrIn, syntax.RdrInOut, syntax.Hdoc, syntax.DashHdoc, syntax.WordHdoc}
)

// toFile reports whether r sends standard output to a file.
func toFile(r *syntax.Redirect) bool {
	return slices.Contains(writeOps, r.Op) && (r.N == nil || r.N.Value == "1")
}

// hdoc returns the text of a here-document, without expanding it.
func hdoc(w *syntax.Word) string {
	if w == nil {
		return ""
	}

	var b strings.Builder

	syntax.Walk(w, func(n syntax.Node) bool {
		if l, ok := n.(*syntax.Lit); ok {
			b.WriteString(l.Value)
		}

		return true
	})

	return b.String()
}

// command unwraps the programs that run another, such as sudo and xargs,
// and checks the command they run.
func (c *checker) command(k *call) error {
	for i := range maxWraps {
		if len(k.argv) == 0 || !k.argv[0].known {
			// A program the guard cannot read, or one a wrapper runs from
			// words it cannot read, may change any file.
			if len(k.argv) > 0 || i > 0 {
				c.changers = append(c.changers, nil)
			}

			return nil
		}

		if len(k.argv) > 0 && k.argv[0].known && !strings.Contains(k.argv[0].s, "/") {
			if exp, aliased := c.st.aliases[k.argv[0].s]; aliased && exp != "" {
				var b strings.Builder
				b.WriteString(exp)
				for _, arg := range k.args() {
					b.WriteByte(' ')
					if arg.known {
						b.WriteByte('\'')
						b.WriteString(strings.ReplaceAll(arg.s, "'", `'\''`))
						b.WriteByte('\'')
					} else {
						b.WriteString(arg.s)
					}
				}
				// Temporarily remove this alias so self-referential aliases like `alias git='git -c ...'` don't loop.
				name := k.argv[0].s
				delete(c.st.aliases, name)
				savedStdin, savedInput := c.aliasStdin, c.aliasInput
				c.aliasStdin, c.aliasInput = k.stdin, k.input
				c.nestedWithPIDs(b.String(), k.vars, k.assigned, k.pids)
				c.aliasStdin, c.aliasInput = savedStdin, savedInput
				c.st.aliases[name] = exp
				return c.err
			}
		}

		next, err := c.unwrap(k)
		if err != nil {
			return err
		}

		if next == k {
			return c.dispatch(k)
		}

		k = next
	}

	return deny(famParse, "more than %d wrappers around one command; run it directly", maxWraps)
}

// wrappers are programs that run the rest of their words as a command,
// with the options whose value is the next word. python runs a module
// with -m, or a script, as in python manage.py flush.
var wrappers = map[string]string{
	"builtin": "", "command": "", "nohup": "", "busybox": "", "toybox": "",
	"exec": "-a", "time": "-f -o --format --output", "nice": "-n --adjustment",
	"doas": "-C -u", "stdbuf": "-i -o -e --input --output --error", "timeout": "-s -k --signal --kill-after",
	"sudo": "-u -g -C -D -h -p -r -t -T -U -R --user --group --close-from --chdir --host --prompt --role --type " +
		"--command-timeout --other-user --chroot",
	"xargs":    "-I -J -L -n -P -s -E -d -a -R -S --arg-file --delimiter --max-args --max-procs --max-chars --max-lines",
	"parallel": "-j --jobs -I --replace -N --max-args --colsep",
	"npx":      "-p --package", "bunx": "-p --package", "pnpx": "--package", "uvx": "--from --with -p --python",
	"dotenv": "-e -v -c", "python": "-W -X", "python3": "-W -X",
}

// runners are tools whose subcommand runs a program: package managers,
// and launchers that set up an environment first. A launcher's program
// follows the first of its separators when one is there, as in aws-vault
// exec prod -- cmd.
var runners = map[string]string{
	"pnpm": "exec dlx", "npm": "exec x", "yarn": "exec dlx", "bun": "x", "uv": "run",
	"bundle": "exec --", "poetry": "run --", "pipenv": "run --", "aws-vault": "exec --", "doppler": "run --", "op": "run --",
	"infisical": "run --", "dotenvx": "run --", "mise": "exec x --", "asdf": "exec --", "devbox": "run --",
	"nix": "develop shell -c --command",
}

// unwrap returns the command k runs, k itself when k is not a wrapper, or
// a call with no words when it runs nothing the guard can read.
func (c *checker) unwrap(k *call) (*call, error) {
	name, a := k.name(), k.args()

	if subs, ok := runners[name]; ok {
		return runner(k, subs), nil
	}

	values, ok := wrappers[name]
	rest := skipOpts(a, values)
	lead := a[:len(a)-len(rest)]

	switch {
	case name == "env":
		return c.env(k)
	case name == "watch":
		return c.watch(k)
	case name == "parallel":
		if len(rest) > 0 && rest[0].known && strings.ContainsAny(rest[0].s, " \t;|") {
			c.nestedWithPIDs(rest[0].s, k.vars, k.assigned, k.pids)

			return k.with(nil), nil
		}
	case name == "docker" || name == "docker-compose":
		return dockerExec(k), nil
	case !ok:
		return k, nil
	case name == "command" && hasWord(lead, "-v", "-V"):
		return k.with(nil), nil
	case (name == "npx" || name == "pnpx") && hasWord(lead, "-c", "--call"):
		c.code(k, "-c", "--call")

		return k.with(nil), nil
	case name == "timeout" && len(rest) > 0:
		rest = rest[1:] // the duration
	case strings.HasPrefix(name, "python") && (len(rest) == 0 || !hasWord(lead, "-m") && !strings.HasSuffix(rest[0].s, ".py")):
		return k, nil
	}

	n := k.with(dropAssigns(rest, k))
	if name == "npx" || name == "bunx" || name == "pnpx" || name == "uvx" {
		n.argv = stripRunnerPkgVersion(n.argv)
	}
	if name == "xargs" {
		// xargs adds the words it reads to the command, whose standard
		// input is /dev/null (GNU xargs(1), -a).
		n.stdin = false
		if len(rest) == 0 {
			n.argv = []word{{s: "echo", known: true}}
		}
	}

	return n, nil
}

// stripPkgVersion removes a trailing @<version> suffix from a package name
// passed to a package runner (e.g. wrangler@latest -> wrangler,
// @scope/pkg@1.2.3 -> @scope/pkg).
func stripPkgVersion(s string) string {
	if strings.HasPrefix(s, "@") {
		slash := strings.IndexByte(s, '/')
		if slash <= 0 || strings.IndexByte(s[slash+1:], '/') >= 0 {
			return s
		}
		if at := strings.IndexByte(s[slash+1:], '@'); at > 0 {
			return s[:slash+1+at]
		}
		return s
	}

	if strings.ContainsRune(s, '/') {
		return s
	}
	if base, _, ok := strings.Cut(s, "@"); ok && base != "" {
		return base
	}

	return s
}

func stripRunnerPkgVersion(argv []word) []word {
	if len(argv) == 0 || !argv[0].known {
		return argv
	}

	stripped := stripPkgVersion(argv[0].s)
	if stripped == argv[0].s {
		return argv
	}

	out := slices.Clone(argv)
	out[0].s = stripped

	return out
}

// runner returns the program a runner runs, or k.
func runner(k *call, subs string) *call {
	name, words := k.name(), strings.Fields(subs)
	rest := skipOpts(k.args(), "-C --dir -F --filter --cwd")
	pkgRunner := name == "pnpm" || name == "npm" || name == "yarn" || name == "bun"

	if len(rest) > 0 && slices.Contains(words, rest[0].s) {
		after := rest[1:]
		if i := slices.IndexFunc(after, func(w word) bool { return strings.HasPrefix(w.s, "-") && slices.Contains(words, w.s) }); i >= 0 {
			argv := after[i+1:]
			if pkgRunner {
				argv = stripRunnerPkgVersion(argv)
			}
			return k.with(argv)
		}

		argv := skipOpts(after, "--package -p --with --python --from")
		if pkgRunner {
			argv = stripRunnerPkgVersion(argv)
		}
		return k.with(argv)
	}

	// pnpm, yarn, and bun also run a package's program by name, with or
	// without run, as in pnpm drizzle-kit push (pnpm.io/cli/exec,
	// yarnpkg.com/cli/run, bun.com/docs/runtime#resolution-order).
	if len(rest) > 0 && rest[0].s == "run" && name != "npm" {
		rest = rest[1:]
	}

	if len(rest) > 0 && (name == "pnpm" || name == "yarn" || name == "bun") && rest[0].s != name && rules(rest[0].s) != nil {
		return k.with(rest)
	}

	return k
}

// dockerValues are the options of docker exec, and docker compose exec
// and run, whose value is the next word (docker exec --help).
const dockerValues = "-e --env --env-file -u --user -w --workdir --detach-keys --index --cap-add --cap-drop --entrypoint " +
	"--env-from-file -l --label --name -p --publish --pull -v --volume"

// dockerExec returns the command docker exec, or docker compose exec or
// run, runs in a container, or k.
func dockerExec(k *call) *call {
	a, compose := skipOpts(k.args(), toolValues["docker"]), k.name() == "docker-compose"
	if !compose && len(a) > 0 && a[0].s == "compose" {
		a, compose = skipOpts(a[1:], toolValues["docker"]), true
	}

	if len(a) == 0 || a[0].s != "exec" && (!compose || a[0].s != "run") {
		return k
	}

	if rest := skipOpts(a[1:], dockerValues); len(rest) > 1 {
		return k.with(rest[1:]) // after the container or service
	}

	return k
}

// env runs a command with changed variables and directory, or prints the
// environment when it names none (env(1)).
func (c *checker) env(k *call) (*call, error) {
	a, n := k.args(), k.with(nil)

	i := 0

options:
	for ; i < len(a) && strings.HasPrefix(a[i].s, "-"); i++ {
		switch a[i].s {
		case "--":
			i++

			break options
		case "-C", "--chdir":
			n.dir = ""
			if i+1 < len(a) && a[i+1].known {
				n.dir = abs(k.dir, a[i+1].s)
			}

			i++
		case "-u", "-S", "-P", "-a", "--unset", "--split-string", "--argv0":
			i++
		}
	}

	if n.argv = dropAssigns(a[min(i, len(a)):], n); len(n.argv) == 0 {
		return nil, deny(famSecrets, "env with no command "+everyVar)
	}

	return n, nil
}

// watch runs its words joined as shell code, or as a command with -x
// (watch(1)).
func (c *checker) watch(k *call) (*call, error) {
	rest := skipOpts(k.args(), "-n --interval -q --equexit")
	if hasWord(k.args(), "-x", "--exec") {
		return k.with(rest), nil
	}

	c.script(k, rest)

	return k.with(nil), nil
}

// script checks words of k joined as shell code. Code the guard cannot
// read, such as eval "$(pyenv init -)", is allowed.
func (c *checker) script(k *call, a []word) {
	parts := make([]string, len(a))
	for i, w := range a {
		if !w.known {
			return
		}

		parts[i] = w.s
	}

	c.nested(strings.Join(parts, " "), k.vars)
}

// code checks the shell code given as the value of one of opts.
func (c *checker) code(k *call, opts ...string) {
	a := k.args()
	for i := range len(a) - 1 {
		if slices.Contains(opts, a[i].s) && a[i+1].known {
			c.nested(a[i+1].s, k.vars)
		}
	}
}

// dropAssigns moves the leading VAR=value words of argv into k's variables,
// as env and sudo read them.
func dropAssigns(argv []word, k *call) []word {
	for len(argv) > 0 && isAssign(argv[0].s) {
		name, v, _ := strings.Cut(argv[0].s, "=")
		if argv[0].known {
			k.vars = maps.Clone(k.vars)
			k.vars[name] = v
		}

		argv = argv[1:]
	}

	return argv
}

func isAssign(s string) bool {
	name, _, ok := strings.Cut(s, "=")

	return ok && syntax.ValidName(name)
}

// skipOpts returns the words after the leading options of a, skipping
// the value of each option in values, a space-separated list. Also handles
// clustered short flags whose final letter takes a value (e.g. `sudo -Eu root`).
func skipOpts(a []word, values string) []word {
	opts := strings.Fields(values)

	for i := 0; i < len(a); i++ {
		s := a[i].s

		switch {
		case s == "--":
			return a[i+1:]
		case !strings.HasPrefix(s, "-") || s == "-":
			return a[i:]
		case slices.Contains(opts, s):
			i++
		case len(s) > 2 && s[0] == '-' && s[1] != '-':
			// Walk clustered short flags: if an earlier letter takes a value, the rest
			// of s is its attached argument; if the LAST letter takes a value, consume a[i+1].
			attached := false
			for j := 1; j < len(s)-1; j++ {
				if slices.Contains(opts, "-"+s[j:j+1]) {
					attached = true
					break
				}
			}
			if !attached && slices.Contains(opts, "-"+s[len(s)-1:]) {
				i++
			}
		}
	}

	return nil
}

// operands returns the words of a that are not options, skipping the
// value of each option in values.
func operands(a []word, values string) []word {
	opts := strings.Fields(values)

	var out []word

	for i := 0; i < len(a); i++ {
		s := a[i].s

		switch {
		case s == "--":
			return append(out, a[i+1:]...)
		case !strings.HasPrefix(s, "-") || s == "-":
			out = append(out, a[i])
		case slices.Contains(opts, s):
			i++
		}
	}

	return out
}

func hasWord(a []word, names ...string) bool {
	return slices.ContainsFunc(a, func(w word) bool { return slices.Contains(names, w.s) })
}

// flag reports whether a has one of long, or a cluster of short options,
// such as -rf, that holds one of letters before a letter in values, whose
// value is the rest of the word.
func flag(a []word, letters, values string, long ...string) bool {
	for _, w := range a {
		s := w.s
		if s == "--" {
			return false
		}

		if slices.Contains(long, s) {
			return true
		}

		if len(s) < 2 || s[0] != '-' || s[1] == '-' {
			continue
		}

		for _, r := range s[1:] {
			if strings.ContainsRune(letters, r) {
				return true
			}

			if strings.ContainsRune(values, r) {
				break
			}
		}
	}

	return false
}

// optValue returns the value of option name in a, given as "name value"
// or "name=value", and whether it is there.
func optValue(a []word, name string) (word, bool) {
	for i, w := range a {
		if w.s == name && i+1 < len(a) {
			return a[i+1], true
		}

		if v, ok := strings.CutPrefix(w.s, name+"="); ok {
			return word{s: v, known: w.known}, true
		}
	}

	return word{}, false
}

// shell checks the code given to sh, bash, zsh, or dash with -c, or as a
// here-document (including `bash -s [args...] <<EOF`). -o and -O take the next word.
func (c *checker) shell(k *call) error {
	code, stdinScript, value := false, false, false

	for _, w := range k.args() {
		s := w.s

		switch {
		case value:
			value = false
		case !w.known:
			return nil
		case s == "--" || s == "-":
		case strings.HasPrefix(s, "--"):
		case len(s) > 1 && (s[0] == '-' || s[0] == '+'):
			code = code || strings.ContainsRune(s[1:], 'c')
			stdinScript = stdinScript || strings.ContainsRune(s[1:], 's')
			value = strings.ContainsAny(s[len(s)-1:], "oO")
		case code:
			c.nestedWithPIDs(s, k.vars, k.assigned, k.pids)

			return nil
		case stdinScript:
			// With -s, remaining operands are positional parameters ($1, ...), not a script file.
		default:
			return nil // a script on disk
		}
	}

	if !code && k.input != "" {
		c.nestedWithPIDs(k.input, k.vars, k.assigned, k.pids)
	}

	return nil
}

// fdValueOpts are fd options that take a following argument, so values such as
// `fd --exclude -x` are never mistaken for `-x` / `--exec`.
var fdValueOpts = []string{
	"-d", "--max-depth", "--min-depth", "--exact-depth",
	"-E", "--exclude", "-t", "--type", "-e", "--extension",
	"-S", "--size", "--changed-within", "--changed-before",
	"--owner", "--base-directory", "--path-separator", "--search-path",
	"-c", "--color", "-j", "--threads", "--max-results", "--format",
	"--strip-cwd-prefix", "--and",
}

// fdCmd checks `fd -x/--exec` and `fd -X/--exec-batch` commands (including
// `--exec=<cmd>`, clustered short flags like `-Hx`, multiple exec clauses, and
// `{}` placeholder substitution with explicit search roots).
func (c *checker) fdCmd(k *call) error {
	a := k.args()
	var positionals []word
	var searchPaths []word
	for i := 0; i < len(a); i++ {
		s := a[i].s
		if s == "--" {
			positionals = append(positionals, a[i+1:]...)
			break
		}
		var execHead []word
		isExec := false
		switch {
		case s == "-x" || s == "--exec" || s == "-X" || s == "--exec-batch":
			isExec = true
		case strings.HasPrefix(s, "--exec="):
			isExec = true
			execHead = append(execHead, word{s: strings.TrimPrefix(s, "--exec="), known: a[i].known})
		case strings.HasPrefix(s, "--exec-batch="):
			isExec = true
			execHead = append(execHead, word{s: strings.TrimPrefix(s, "--exec-batch="), known: a[i].known})
		case len(s) > 2 && s[0] == '-' && s[1] != '-' && (strings.HasSuffix(s, "x") || strings.HasSuffix(s, "X")):
			isExec = true
		case slices.Contains(fdValueOpts, s):
			if i+1 < len(a) {
				if s == "--search-path" {
					searchPaths = append(searchPaths, a[i+1])
				}
				i++
			}
			continue
		case strings.HasPrefix(s, "--search-path="):
			searchPaths = append(searchPaths, word{s: strings.TrimPrefix(s, "--search-path="), known: a[i].known})
			continue
		case !strings.HasPrefix(s, "-"):
			positionals = append(positionals, a[i])
			continue
		}
		if !isExec {
			continue
		}

		run := append([]word(nil), execHead...)
		j := i + 1
		for ; j < len(a); j++ {
			if a[j].s == ";" {
				break
			}
			run = append(run, a[j])
		}
		i = j
		if len(run) == 0 {
			continue
		}

		roots := append([]word(nil), searchPaths...)
		if len(positionals) >= 2 {
			roots = append(roots, positionals[1:]...)
		}
		if len(roots) == 0 {
			roots = []word{{s: "{}", known: true}}
		}
		if err := c.findExec(k, run, roots, false); err != nil {
			return err
		}
	}
	return nil
}

// cd follows cd, pushd, and popd.
func (c *checker) cd(k *call) {
	ops := operands(k.args(), "")

	switch {
	case k.name() == "popd":
		c.st.dir = ""
		if n := len(c.st.dirs); n > 0 {
			c.st.dir, c.st.dirs = c.st.dirs[n-1], c.st.dirs[:n-1]
		}

		return
	case k.name() == "pushd":
		c.st.dirs = append(c.st.dirs, c.st.dir)
	}

	switch {
	case len(ops) == 0:
		c.st.dir = c.home
	case !ops[0].known || ops[0].s == "-":
		c.st.dir = ""
	default:
		c.st.dir = abs(c.st.dir, ops[0].s)
	}
}

// dispatch checks a command by its program.
func (c *checker) dispatch(k *call) error {
	if !readsOnly(k) {
		c.changers = append(c.changers, k)
	}

	if rule := rules(k.name()); rule != nil {
		if err := rule(c, k); err != nil {
			return err
		}
	}

	if err := c.readsSecret(k); err != nil {
		return err
	}

	return c.writes(k)
}

// aliasCmd records shell aliases (`alias g=git`) or removes them (`unalias g`).
func (c *checker) aliasCmd(k *call) {
	if k.name() == "unalias" {
		for _, w := range k.args() {
			if w.s == "-a" {
				clear(c.st.aliases)
				return
			}
			delete(c.st.aliases, w.s)
		}
		return
	}
	for _, w := range operands(k.args(), "") {
		if !w.known {
			continue
		}
		name, val, ok := strings.Cut(w.s, "=")
		if !ok || name == "" {
			continue
		}
		if c.st.aliases == nil {
			c.st.aliases = map[string]string{}
		}
		c.st.aliases[name] = val
	}
}

// isDefaultTempMktemp reports whether mktemp creates its path inside the default
// system temporary directory (no -p/--tmpdir override and no template containing '/').
func isDefaultTempMktemp(args []string) bool {
	for _, arg := range args {
		if arg == "-p" || arg == "--tmpdir" || strings.HasPrefix(arg, "--tmpdir=") || strings.HasPrefix(arg, "-p") && len(arg) > 2 {
			return false
		}
		if !strings.HasPrefix(arg, "-") && strings.Contains(arg, "/") {
			return false
		}
	}
	return true
}

// readCmd marks variable names populated by the shell builtin `read` as assigned with unknown values.
func (c *checker) readCmd(k *call) {
	if c.st.assigned == nil {
		c.st.assigned = map[string]bool{}
	}
	for _, w := range operands(k.args(), "-a -d -i -n -N -p -t -u") {
		if w.known && w.s != "" {
			c.st.assigned[w.s] = true
			delete(c.st.vars, w.s)
		}
	}
}

// rules returns the rule for a program, or nil.
func rules(name string) func(*checker, *call) error {
	switch name {
	case "alias", "unalias":
		return func(c *checker, k *call) error { c.aliasCmd(k); return nil }
	case "read":
		return func(c *checker, k *call) error { c.readCmd(k); return nil }
	case "git":
		return (*checker).gitCmd
	case "gh":
		return (*checker).gh
	case "rm", "rimraf":
		return (*checker).rm
	case "find":
		return (*checker).find
	case "fd", "fdfind":
		return (*checker).fdCmd
	case "grep", "egrep", "fgrep", "rg":
		return (*checker).search
	case "bash", "sh", "zsh", "dash":
		return (*checker).shell
	case "eval":
		return func(c *checker, k *call) error { c.script(k, k.args()); return nil }
	case "cd", "pushd", "popd":
		return func(c *checker, k *call) error { c.cd(k); return nil }
	case "printenv", "set", "echo", "printf":
		return (*checker).printVars
	}

	if pr := processRule(name); pr != nil {
		return pr
	}

	return opsRule(name)
}
