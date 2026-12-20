package guard

import (
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// rm checks a recursive rm and rimraf, which delete whole trees.
func (c *checker) rm(k *call) error {
	if k.name() != "rimraf" && !flag(k.args(), "rR", "", "--recursive") {
		return nil
	}

	for _, w := range operands(k.args(), "") {
		if err := c.rmTree(k.dir, w, false); err != nil {
			return err
		}
	}

	return nil
}

// findNarrows are the find tests that pick some files of a tree, so that
// find . -name '*.log' -delete does not delete the tree itself.
var findNarrows = []string{
	"-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-newer", "-mtime", "-mmin",
	"-atime", "-amin", "-ctime", "-cmin", "-size", "-empty", "-user", "-group", "-perm", "-links",
}

// find checks the commands find runs with -exec and the like, and find
// -delete of a whole tree.
func (c *checker) find(k *call) error {
	a := k.args()

	i := 0
	for i < len(a) && slices.Contains([]string{"-H", "-L", "-P", "-E", "-X", "-s", "-x", "-d"}, a[i].s) {
		i++
	}

	roots, expr := a[i:], []word(nil)
	if j := slices.IndexFunc(roots, func(w word) bool { return strings.HasPrefix(w.s, "-") || w.s == "(" || w.s == "!" }); j >= 0 {
		roots, expr = roots[:j], roots[j:]
	}

	if len(roots) == 0 {
		roots = []word{{s: ".", known: true}}
	}

	narrowed, err := c.findExpr(k, roots, expr)
	if err != nil || !hasWord(expr, "-delete") {
		return err
	}

	for _, r := range roots {
		if err := c.rmTree(k.dir, r, narrowed); err != nil {
			return err
		}
	}

	return nil
}

var (
	findSampleNames = []string{"main.go", "README.md", "index.ts", "Makefile", "package.json"}
	findSamplePaths = []string{"./src/main.go", "./README.md", "./docs/guide.txt", "./Makefile", "./package.json"}
	findNoArgTests  = []string{"-empty"}
)

// findExpr checks the commands of find's -exec, -execdir, -ok, and -okdir,
// and reports whether a test narrows which files the expression picks.
func (c *checker) findExpr(k *call, roots, expr []word) (narrowed bool, err error) {
	for j := 0; j < len(expr); j++ {
		s := expr[j].s

		if s == "-o" || s == "-or" {
			narrowed = false

			continue
		}

		if slices.Contains(findNarrows, s) {
			if slices.Contains(findNoArgTests, s) {
				narrowed = true
			} else if j+1 < len(expr) {
				if !isFindMatchAll(s, expr[j+1]) {
					narrowed = true
				}
				j++
			}

			continue
		}

		if !slices.Contains([]string{"-exec", "-execdir", "-ok", "-okdir"}, s) {
			continue
		}

		end := j + 1
		for end < len(expr) && expr[end].s != ";" && expr[end].s != "+" {
			end++
		}

		if err := c.findExec(k, expr[j+1:end], roots, narrowed); err != nil {
			return false, err
		}

		j = end
	}

	return narrowed, nil
}

// isFindMatchAll reports whether a find name/path/regex predicate argument
// matches essentially every file (such as '*', '?*', '**', './*', or '.*'),
// or is an unknown expansion that could be one.
func isFindMatchAll(pred string, w word) bool {
	if !w.known {
		return true
	}

	pat := w.s
	switch pred {
	case "-name", "-iname":
		if strings.Contains(pat, "*") && strings.Trim(pat, "*?") == "" {
			return true
		}

		p := strings.ReplaceAll(pat, "[!", "[^")
		if pred == "-iname" {
			p = strings.ToLower(p)
		}

		for _, sample := range findSampleNames {
			if pred == "-iname" {
				sample = strings.ToLower(sample)
			}
			if ok, err := path.Match(p, sample); err != nil || !ok {
				return false
			}
		}

		return true

	case "-path", "-ipath", "-wholename", "-iwholename":
		if strings.Contains(pat, "*") && strings.Trim(strings.TrimPrefix(pat, "./"), "*?/") == "" {
			return true
		}

		re := findPathGlobRegex(pat, pred == "-ipath" || pred == "-iwholename")
		if re == nil {
			return false
		}

		for _, sample := range findSamplePaths {
			if !re.MatchString(sample) && !re.MatchString(strings.TrimPrefix(sample, "./")) {
				return false
			}
		}

		return true

	case "-regex", "-iregex":
		prefix := ""
		if pred == "-iregex" {
			prefix = "(?i)"
		}
		re, err := regexp.Compile(prefix + "^(?:" + pat + ")$")
		if err != nil {
			return false
		}

		for _, sample := range findSamplePaths {
			if !re.MatchString(sample) {
				return false
			}
		}

		return true
	}

	return false
}

// findPathGlobRegex converts a find -path/-wholename glob (where '*' crosses '/')
// into an anchored regular expression.
func findPathGlobRegex(pat string, nocase bool) *regexp.Regexp {
	var b strings.Builder
	if nocase {
		b.WriteString("(?i)")
	}
	b.WriteString("^")
	for i := 0; i < len(pat); i++ {
		switch pat[i] {
		case '*':
			b.WriteString(".*")
		case '?':
			b.WriteString(".")
		case '\\':
			if i+1 < len(pat) {
				i++
				b.WriteString(regexp.QuoteMeta(pat[i : i+1]))
			}
		default:
			b.WriteString(regexp.QuoteMeta(pat[i : i+1]))
		}
	}
	b.WriteString("$")

	re, err := regexp.Compile(b.String())
	if err != nil {
		return nil
	}

	return re
}

// findExec checks the command of an -exec action. With no test before it,
// find runs it on each root too, so it is checked with each root in place
// of {}.
func (c *checker) findExec(k *call, run, roots []word, narrowed bool) error {
	if c.unrolled += len(roots); narrowed || !hasWord(run, "{}") || c.unrolled > maxUnrolled {
		roots = []word{{s: "{}", known: true}}
	}

	for _, r := range roots {
		argv := slices.Clone(run)
		for i := range argv {
			if argv[i].s == "{}" {
				argv[i] = r
			}
		}

		if err := c.command(k.with(argv)); err != nil {
			return err
		}
	}

	return nil
}

// foldPath normalizes a path for case-insensitive filesystems (APFS/NTFS),
// folding ASCII case plus APFS Unicode case-fold equivalents (U+017F ſ -> s, U+212A K -> k).
func foldPath(p string) string {
	s := filepath.ToSlash(p)
	s = strings.ReplaceAll(s, "\u017f", "s")
	s = strings.ReplaceAll(s, "\u212a", "k")
	return strings.ToLower(s)
}

// guardedSubpath reports whether w is a double-quoted ShellCheck SC2115 safe
// guarded expansion like `"${OUT_DIR:?}/dist"` where the shell aborts if the
// variable is unset or empty, the variable was NOT assigned in this command
// (preventing `D=$(cd ~ && pwd); rm -rf "${D:?}/Documents"`), is not a generic
// root/home variable, and the literal subpath has no expansions, globs, "..",
// personal home folders, or protected directory segments.
func guardedSubpath(raw string, assigned map[string]bool) bool {
	if len(raw) < 2 || raw[0] != '"' || raw[len(raw)-1] != '"' {
		return false
	}
	s := raw[1 : len(raw)-1]
	if !strings.HasPrefix(s, "${") {
		return false
	}
	closeIdx := strings.IndexByte(s, '}')
	if closeIdx < 0 {
		return false
	}
	expr := s[2:closeIdx]
	rest := s[closeIdx+1:]
	varName, _, hasColonQ := strings.Cut(expr, ":?")
	if !hasColonQ || varName == "" {
		return false
	}
	if assigned[varName] {
		return false
	}
	switch strings.ToUpper(varName) {
	case "HOME", "PWD", "OLDPWD", "TMPDIR", "USER", "LOGNAME", "DIR", "D", "ROOT", "BASE", "PREFIX":
		return false
	}
	for i, r := range varName {
		isLetter := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || r == '_'
		isDigit := r >= '0' && r <= '9'
		if !isLetter && (i == 0 || !isDigit) {
			return false
		}
	}
	if !strings.HasPrefix(rest, "/") || len(rest) < 2 {
		return false
	}
	if strings.ContainsAny(rest, "$`\\{}*?[") {
		return false
	}
	sub := strings.Trim(rest[1:], "/")
	if sub == "" {
		return false
	}
	firstSeg := ""
	for seg := range strings.SplitSeq(sub, "/") {
		low := foldPath(seg)
		if firstSeg == "" {
			firstSeg = low
		}
		if seg == "" || seg == "." || seg == ".." || low == ".git" || low == ".claude" || low == ".codex" || low == ".githooks" || low == "guard" {
			return false
		}
	}
	switch firstSeg {
	case "desktop", "documents", "downloads", "library", "movies", "music", "pictures", "public", "etc", "usr", "var", "bin", "sbin", "opt", "home", "users", ".ssh", ".aws", ".gnupg", ".config":
		return false
	}
	return true
}

// rmTree blocks a recursive delete of w. narrowed lets it delete some
// files of the working directory or its parents.
func (c *checker) rmTree(dir string, w word, narrowed bool) error {
	if !w.known {
		if guardedSubpath(w.s, c.st.assigned) {
			return nil
		}
		return deny(famRM, "cannot read the path %s a recursive delete removes; an empty variable can make it /, so name the path", w.s)
	}

	// rm -rf dir/* empties dir.
	for _, p := range w.pats {
		if p == "*" || strings.HasSuffix(p, "/*") {
			if err := c.rmPath(dir, p, filepath.Dir(p), narrowed); err != nil {
				return err
			}
		}
	}

	return c.rmPath(dir, w.s, w.s, narrowed)
}

func (c *checker) rmPath(dir, shown, p string, narrowed bool) error {
	if why, local := c.tree(dir, p); why != "" && (!local || !narrowed) {
		return deny(famRM, "a recursive delete of %s removes %s; delete the subfolders you mean by name", shown, why)
	}

	return nil
}

// tree says what deleting the tree at p removes when that is too much,
// such as the home folder, or returns "". local reports that it is the
// working directory or a parent of it.
func (c *checker) tree(dir, p string) (why string, local bool) {
	if p == "" {
		return "", false
	}

	if t := strings.TrimRight(p, "/"); t != "" {
		p = t
	}

	switch foldPath(filepath.Base(p)) {
	case ".git":
		return "the repository's history", false
	case ".claude", ".codex":
		// A narrowed find, as find .claude -name '*.tmp' -delete, passes.
		return "the agent's settings", true
	}

	full := abs(dir, p)
	if full == "" {
		switch cp := filepath.Clean(p); {
		case strings.Trim(cp, "./") == "":
			return "the working directory or a parent of it", true
		case !strings.Contains(cp, "/") || !filepath.IsLocal(cp):
			// An empty variable makes cd go to the home folder, and Documents
			// a folder directly in it.
			return "what may be a folder in the home folder after a cd the guard cannot read", false
		}

		return "", false
	}

	tmpDir := filepath.Clean(os.TempDir())
	tmpReal := realPath(tmpDir)

	for _, x := range []string{full, realPath(full)} {
		switch {
		case x == "/":
			return "the root folder", false
		case filepath.Dir(x) == "/":
			return "a top-level folder", false
		case x == c.home:
			return "the home folder", false
		case filepath.Dir(x) == c.home:
			return "a folder directly in the home folder", false
		case tmpDir != "" && (x == tmpDir || (tmpReal != "" && x == tmpReal)):
			return "the shared temporary folder", false
		case c.start != "" && within(c.start, x):
			// The folder the command started in; one it moved into with cd
			// is a folder like any other.
			return "the working directory or a parent of it", true
		}
	}

	return "", false
}

// agentDir reports whether w names a .claude or .codex folder, which
// holds the settings that run the guard.
func agentDir(w word) bool {
	b := foldPath(filepath.Base(w.s))

	return w.known && (b == ".claude" || b == ".codex")
}

// writes checks the files a program writes or deletes: rm, mv, cp, ln,
// tee, sponge, sed -i, perl -i, yq -i, chmod, truncate, install, dd of=,
// curl -o/--output, wget -O/-P, rsync, and git rm and mv.
func (c *checker) writes(k *call) error {
	a := k.args()

	var targets []word

	switch k.name() {
	case "rm", "rimraf", "tee", "sponge", "chmod", "unlink":
		targets = operands(a, "")
	case "mv":
		srcs, dsts := copies(k)
		targets = append(targets, operands(a, "-S --suffix -t --target-directory")...)
		targets = append(targets, srcs...)
		targets = append(targets, dsts...)
	case "truncate":
		targets = operands(a, "-s --size -r --reference")
	case "cp", "ln", "install":
		_, targets = copies(k)
	case "sed":
		if sedInPlace(a) {
			targets = operands(a, "-e -f -l --expression --file")
		}
	case "yq":
		if flag(a, "i", "opI", "--inplace") {
			targets = operands(a, "-o -p -I")
		}
	case "git":
		if ops := operands(a, strings.Join(gitGlobals, " ")); len(ops) > 0 && (ops[0].s == "rm" || ops[0].s == "mv") && !hasWord(a, "--cached") {
			targets = ops[1:]
		}
	case "perl":
		if flag(a, "i", "eEIMm") {
			targets = operands(a, "-e -E -I -M -m")
		}
	case "dd":
		for _, w := range a {
			if v, ok := strings.CutPrefix(w.s, "of="); ok {
				targets = append(targets, word{s: v, known: w.known})
			}
		}
	case "curl":
		targets = curlOutputs(a)
	case "wget":
		targets = wgetOutputs(a)
	case "rsync":
		targets = rsyncTargets(a)
	}

	return c.wrote(k.name(), k.dir, targets)
}

// curlShortValFlags are curl short flags that consume an argument.
const curlShortValFlags = "AabcDdEeFgHhmKoprTtuUwXx"

// curlOutputs extracts output paths written by curl (-o/--output, clustered
// short flags like -so/-fsSLo, and -O/--remote-name in the working directory).
func curlOutputs(a []word) []word {
	var out []word
	remoteName := false

	for i := 0; i < len(a); i++ {
		s := a[i].s
		if s == "--" {
			break
		}

		switch {
		case s == "-o" || s == "--output":
			if i+1 < len(a) {
				i++
				out = append(out, a[i])
			}
		case strings.HasPrefix(s, "--output="):
			out = append(out, word{s: strings.TrimPrefix(s, "--output="), known: a[i].known})
		case s == "--remote-name" || s == "--remote-name-all":
			remoteName = true
		case len(s) > 1 && s[0] == '-' && s[1] != '-':
			for j := 1; j < len(s); j++ {
				ch := s[j]
				if ch == 'O' {
					remoteName = true
					continue
				}
				if ch == 'o' {
					if j+1 < len(s) {
						out = append(out, word{s: strings.TrimPrefix(s[j+1:], "="), known: a[i].known})
					} else if i+1 < len(a) {
						i++
						out = append(out, a[i])
					}
					break
				}
				if strings.ContainsRune(curlShortValFlags, rune(ch)) {
					if j+1 == len(s) && i+1 < len(a) {
						i++
					}
					break
				}
			}
		}
	}

	if remoteName {
		out = append(out, word{s: ".", known: true})
	}

	return out
}

// wgetOutputs extracts output paths written by wget (-O/--output-document,
// -P/--directory-prefix, and default working-directory download).
func wgetOutputs(a []word) []word {
	var out []word
	hasOutDoc := false

	for i := 0; i < len(a); i++ {
		s := a[i].s
		if s == "--" {
			break
		}

		switch {
		case s == "-O" || s == "--output-document":
			hasOutDoc = true
			if i+1 < len(a) {
				i++
				if a[i].s != "-" {
					out = append(out, a[i])
				}
			}
		case strings.HasPrefix(s, "--output-document="):
			hasOutDoc = true
			if v := strings.TrimPrefix(s, "--output-document="); v != "-" {
				out = append(out, word{s: v, known: a[i].known})
			}
		case s == "-P" || s == "--directory-prefix":
			if i+1 < len(a) {
				i++
				out = append(out, a[i])
			}
		case strings.HasPrefix(s, "--directory-prefix="):
			out = append(out, word{s: strings.TrimPrefix(s, "--directory-prefix="), known: a[i].known})
		case len(s) > 1 && s[0] == '-' && s[1] != '-':
			for j := 1; j < len(s); j++ {
				ch := s[j]
				if ch == 'O' || ch == 'P' {
					if ch == 'O' {
						hasOutDoc = true
					}
					var target word
					if j+1 < len(s) {
						target = word{s: strings.TrimPrefix(s[j+1:], "="), known: a[i].known}
					} else if i+1 < len(a) {
						i++
						target = a[i]
					}
					if ch != 'O' || target.s != "-" {
						out = append(out, target)
					}
					break
				}
			}
		}
	}

	if !hasOutDoc {
		out = append(out, word{s: ".", known: true})
	}

	return out
}

const rsyncValues = "-e --rsh --exclude --exclude-from --include --include-from -f --filter --bwlimit --chmod --chown " +
	"--log-file --files-from --compare-dest --copy-dest --link-dest --backup-dir --suffix -T --temp-dir " +
	"--out-format --max-size --min-size --timeout --contimeout --address --port --sockopts --password-file"

// isRemoteSpec reports whether s looks like an scp/rsync remote target (host:path).
func isRemoteSpec(s string) bool {
	colon := strings.IndexByte(s, ':')
	if colon <= 0 {
		return false
	}
	slash := strings.IndexByte(s, '/')

	return slash < 0 || colon < slash
}

func rsyncTargets(a []word) []word {
	ops := operands(a, rsyncValues)
	if len(ops) < 2 {
		return nil
	}

	var out []word
	if dst := ops[len(ops)-1]; !isRemoteSpec(dst.s) {
		out = append(out, dst)
	}
	if hasWord(a, "--remove-source-files") {
		for _, src := range ops[:len(ops)-1] {
			if !isRemoteSpec(src.s) {
				out = append(out, src)
			}
		}
	}

	return out
}

// wrote blocks writes to the guard's binary, the settings that run it,
// protected guard/hook/config directories, and the repository's git metadata.
func (c *checker) wrote(by, dir string, targets []word) error {
	for _, t := range targets {
		// written notes each file, "" for one the guard cannot name.
		if !t.known || t.s == "" {
			c.written = append(c.written, "")

			continue
		}

		c.written = append(c.written, abs(dir, t.s))

		if err := c.checkProtectedWrite(by, dir, t.s, t.s); err != nil {
			return err
		}
	}

	return nil
}

// checkProtectedWrite blocks writing to the guard binary, .git/hooks/**,
// .git/**, .githooks/**, .claude/**, .codex/**, or guard/**.
// Comparisons case-fold paths so case-insensitive filesystems (APFS/NTFS) cannot bypass.
func (c *checker) checkProtectedWrite(by, dir, shown, target string) error {
	p := abs(dir, target)
	if p == "" {
		p = "/" + filepath.Clean(target)
	}

	for _, x := range []string{p, realPath(p)} {
		lx := foldPath(x)
		if strings.Contains(lx+"/", "/.git/hooks/") {
			return deny(famGit, "%s writes %s, a git hook that runs on every commit or push; ask the user to change the hooks", by, shown)
		}
	}

	if why := c.protected(p); why != "" {
		return deny(famSelf, "%s writes %s, %s; ask the user to change it", by, shown, why)
	}

	return nil
}

// protected says why p must not change, or returns "".
func (c *checker) protected(p string) string {
	for _, x := range []string{p, realPath(p)} {
		cx := checkoutPath(x)
		raw, lx := foldPath(x), foldPath(cx)
		switch {
		case slices.ContainsFunc(c.guard, func(g string) bool { return foldPath(g) == raw || foldPath(g) == lx }):
			return "the guard's own binary"
		case strings.HasSuffix(lx, "/.claude/settings.json"), strings.HasSuffix(lx, "/.claude/settings.local.json"):
			return "Claude Code settings that run the guard"
		case strings.HasSuffix(lx, "/.codex/config.toml"), strings.HasSuffix(lx, "/.codex/hooks.json"):
			return "Codex settings that run the guard"
		case strings.HasSuffix(lx, "/.agents/hooks.json"):
			return "workspace hook settings that run the guard"
		case strings.Contains(lx+"/", "/.opencode/plugins/"), strings.Contains(lx+"/", "/.pi/extensions/"):
			return "a protected harness plugin/extension path"
		case strings.Contains(lx+"/", "/.claude/"):
			return "a protected .claude configuration path"
		case strings.Contains(lx+"/", "/.codex/"):
			return "a protected .codex configuration path"
		case strings.Contains(lx+"/", "/.githooks/"):
			return "a protected .githooks path"
		case strings.Contains(lx+"/", "/.git/"):
			return "a protected .git repository metadata path"
		case c.isGuardDir(x), c.isGuardDir(cx):
			return "a protected guard module path"
		}
	}

	return ""
}

// checkoutPath maps a file in a linked worktree that Claude Code makes under
// .claude/worktrees/<name> to the same file in the main checkout, so it is
// protected as a checkout file and not as .claude configuration: a worktree's
// source is writable, and its own .claude, .git, .githooks, and guard are not.
// The worktrees folder and each worktree folder itself stay protected. It keeps
// the path's case, which isGuardDir needs on a case-sensitive file system.
func checkoutPath(p string) string {
	segs := strings.Split(p, "/")
	for i := 0; i+3 < len(segs); i++ {
		if foldPath(segs[i]) == ".claude" && foldPath(segs[i+1]) == "worktrees" && segs[i+2] != "" && segs[i+3] != "" {
			return checkoutPath(strings.Join(append(segs[:i:i], segs[i+3:]...), "/"))
		}
	}

	return p
}

// isGuardDir reports whether x is the repository-top (or start-dir) guard/ directory
// or a file inside it, avoiding false positives on nested paths like src/guard/.
func (c *checker) isGuardDir(x string) bool {
	lx := foldPath(x)
	withinFold := func(target, root string) bool {
		return within(target, foldPath(root))
	}
	if c.start != "" {
		if withinFold(lx, filepath.Join(c.start, "guard")) {
			return true
		}
		if r, ok := findRepo(c.start); ok && withinFold(lx, filepath.Join(r.top, "guard")) {
			return true
		}
	} else if withinFold(lx, "/guard") {
		return true
	}

	if r, ok := findRepo(filepath.Dir(x)); ok && withinFold(lx, filepath.Join(r.top, "guard")) {
		return true
	}

	return false
}
