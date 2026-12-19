package guard

import (
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"mvdan.cc/sh/v3/syntax"
)

// pidFinders are programs whose output searches for or lists process IDs.
var pidFinders = map[string]bool{
	"pgrep":   true,
	"pidof":   true,
	"lsof":    true,
	"ps":      true,
	"ss":      true,
	"netstat": true,
	"fuser":   true,
	"jps":     true,
}

// stmtFindsPIDs reports whether n (or any stage in its pipeline / subshell) runs a
// process-lookup command like pgrep, lsof, pidof, or ps, OR prints/expands a variable
// already known to hold PIDs from an earlier search (e.g. `echo "$pids" | xargs kill`).
func (c *checker) stmtFindsPIDs(n syntax.Node) bool {
	if n == nil {
		return false
	}

	found := false
	syntax.Walk(n, func(node syntax.Node) bool {
		if found {
			return false
		}

		switch x := node.(type) {
		case *syntax.CallExpr:
			if len(x.Args) > 0 && finderName(x.Args) != "" {
				found = true

				return false
			}
		case *syntax.ParamExp:
			if x.Param != nil && c.st.pidVars[x.Param.Value] {
				found = true

				return false
			}
		}

		return true
	})

	return found
}

// staticWordText extracts literal text from a shell word including single- and double-quoted
// literals (e.g. `'pgrep'` or `"pgrep"`).
func staticWordText(w *syntax.Word) string {
	if w == nil {
		return ""
	}
	if lit := w.Lit(); lit != "" {
		return lit
	}

	var b strings.Builder
	for _, part := range w.Parts {
		switch p := part.(type) {
		case *syntax.Lit:
			b.WriteString(p.Value)
		case *syntax.SglQuoted:
			b.WriteString(p.Value)
		case *syntax.DblQuoted:
			for _, dp := range p.Parts {
				if l, ok := dp.(*syntax.Lit); ok {
					b.WriteString(l.Value)
				}
			}
		}
	}

	return b.String()
}

// finderName unwraps leading wrapper commands and their option values/assignments to find
// the real program name, returning it when it is in pidFinders.
func finderName(args []*syntax.Word) string {
	words := make([]word, len(args))
	for i, w := range args {
		words[i] = word{s: staticWordText(w), known: true}
	}

	for range maxWraps {
		if len(words) == 0 {
			return ""
		}

		name := filepath.Base(words[0].s)
		if pidFinders[name] {
			return name
		}

		rest := words[1:]
		switch {
		case name == "env":
			rest = skipEnvPrefix(rest)
		case name == "timeout":
			rest = skipOpts(rest, wrappers["timeout"])
			if len(rest) > 0 {
				rest = rest[1:] // duration operand
			}
		case wrappers[name] != "" || name == "builtin" || name == "command" || name == "nohup" || name == "busybox" || name == "toybox":
			rest = skipOpts(rest, wrappers[name])
			// Strip leading VAR=val after sudo/doas/env-like wrappers.
			for len(rest) > 0 && isAssign(rest[0].s) {
				rest = rest[1:]
			}
		default:
			return ""
		}

		words = rest
	}

	return ""
}

// skipEnvPrefix skips env flags (-u, -C, -S, --chdir, --unset, -i, etc.) and VAR=value pairs.
func skipEnvPrefix(a []word) []word {
	rest := skipOpts(a, "-u -C -S --unset --chdir --split-string")
	for len(rest) > 0 && isAssign(rest[0].s) {
		rest = rest[1:]
	}

	return rest
}

// wordFindsPIDs reports whether any command substitution inside w searches for PIDs.
func (c *checker) wordFindsPIDs(w *syntax.Word) bool {
	if w == nil {
		return false
	}

	found := false
	syntax.Walk(w, func(n syntax.Node) bool {
		if found {
			return false
		}

		if cs, ok := n.(*syntax.CmdSubst); ok {
			for _, st := range cs.Stmts {
				if c.stmtFindsPIDs(st) {
					found = true

					return false
				}
			}
		}

		return true
	})

	return found
}

// wordUsesPidVar reports whether w expands any variable listed in pidVars.
func wordUsesPidVar(w *syntax.Word, pidVars map[string]bool) bool {
	if w == nil || len(pidVars) == 0 {
		return false
	}

	found := false
	syntax.Walk(w, func(n syntax.Node) bool {
		if found {
			return false
		}

		if pe, ok := n.(*syntax.ParamExp); ok && pe.Param != nil && pidVars[pe.Param.Value] {
			found = true

			return false
		}

		return true
	})

	return found
}

// assignCarriesPIDs reports whether an assignment's scalar value or array elements derive from
// a PID finder or an already-tainted PID variable (e.g. `pids=($(pgrep node))`, `other=$pids`).
func (c *checker) assignCarriesPIDs(a *syntax.Assign) bool {
	if a.Value != nil && (c.wordFindsPIDs(a.Value) || wordUsesPidVar(a.Value, c.st.pidVars)) {
		return true
	}
	if a.Array != nil {
		for _, elem := range a.Array.Elems {
			if elem.Value != nil && (c.wordFindsPIDs(elem.Value) || wordUsesPidVar(elem.Value, c.st.pidVars)) {
				return true
			}
		}
	}

	return false
}

// redirFindsPIDs reports whether any redirect on a statement feeds PIDs from a process
// substitution (`< <(pgrep node)`), command substitution (`<<< "$(pgrep node)"`), or tainted
// variable (`<<< "$pids"`).
func (c *checker) redirFindsPIDs(redirs []*syntax.Redirect) bool {
	for _, r := range redirs {
		if r.Word == nil {
			continue
		}

		if c.wordFindsPIDs(r.Word) || wordUsesPidVar(r.Word, c.st.pidVars) {
			return true
		}

		found := false
		syntax.Walk(r.Word, func(n syntax.Node) bool {
			if found {
				return false
			}

			if ps, ok := n.(*syntax.ProcSubst); ok {
				for _, st := range ps.Stmts {
					if c.stmtFindsPIDs(st) {
						found = true

						return false
					}
				}
			}

			return true
		})

		if found {
			return true
		}
	}

	return false
}

// processRule returns the process-family rule for name, or nil.
func processRule(name string) func(*checker, *call) error {
	switch name {
	case "pkill", "killall", "killall5", "skill":
		return (*checker).killByName
	case "kill-port", "fkill":
		return (*checker).killPort
	case "fuser":
		return (*checker).fuser
	case "taskkill", "taskkill.exe":
		return (*checker).taskkill
	case "kill":
		return (*checker).killCmd
	}

	return nil
}

func (c *checker) killByName(k *call) error {
	if hasWord(k.args(), "--help", "-h", "-V", "--version") {
		return nil
	}

	return deny(famProcess, "%s kills processes by name and can stop services you did not start; track the PID you launched or ask the user", k.name())
}

func (c *checker) killPort(k *call) error {
	if hasWord(k.args(), "--help", "-h", "-V", "--version") {
		return nil
	}

	return deny(famProcess, "%s kills whatever process holds a port; inspect the listener and ask before stopping a process you did not start", k.name())
}

func (c *checker) fuser(k *call) error {
	if flag(k.args(), "k", "", "--kill") {
		return deny(famProcess, "fuser -k kills processes holding a file or port; inspect the PID first and stop only processes you started")
	}

	return nil
}

func (c *checker) taskkill(k *call) error {
	for _, w := range k.args() {
		upper := strings.ToUpper(w.s)
		if upper == "/IM" || upper == "-IM" || upper == "/FI" || upper == "-FI" {
			return deny(famProcess, "taskkill %s kills processes by image name or filter; use taskkill /PID <pid> for a process you started", w.s)
		}
	}

	return nil
}

func (c *checker) killCmd(k *call) error {
	args := k.args()
	if hasWord(args, "-l", "-L", "--list", "--table") {
		return nil
	}

	if k.pids || c.inPidPipe {
		return deny(famProcess, "kill on PIDs from a process search can terminate processes you did not start; record the PID when you launch it")
	}

	// Parse kill options (`-s SIG`, `-n NUM`, `-q VAL`, `-SIG`, `-9`, `--`) to inspect PID operands.
	pids := killPIDOperands(args)
	for _, p := range pids {
		if n, err := strconv.Atoi(p.s); err == nil {
			if n <= 0 {
				return deny(famProcess, "kill %s signals an entire process group or all processes; specify the exact PID you started", p.s)
			}
			if n == 1 {
				return deny(famProcess, "kill %s targets PID 1 (init/container entrypoint); specify the exact PID you started", p.s)
			}
		}
		if strings.HasPrefix(p.s, "-") && len(p.s) > 1 {
			return deny(famProcess, "kill %s signals an entire process group or all processes; specify the exact PID you started", p.s)
		}
	}

	return nil
}

// killPIDOperands extracts target PID arguments from a kill invocation, skipping signal and
// queue-value flags such as `-9`, `-0`, `-TERM`, `-s KILL`, `-n 9`, `-q 0`, and `--`.
func killPIDOperands(args []word) []word {
	var out []word

	for i := 0; i < len(args); i++ {
		s := args[i].s

		switch {
		case s == "--":
			return append(out, args[i+1:]...)
		case s == "-s" || s == "-n" || s == "-q" || s == "--signal" || s == "--queue":
			i++ // skip option value
		case strings.HasPrefix(s, "--signal=") || strings.HasPrefix(s, "--queue="):
			continue
		case i == 0 && len(s) > 1 && s[0] == '-' && isKillSignalFlag(s[1:]):
			// Leading `-9`, `-0`, `-TERM`, `-SIGKILL` is a signal spec, not a PID.
			if s == "-1" && len(args) == 1 {
				out = append(out, args[i])
			}
		case len(s) > 1 && s[0] == '-' && !isNegativeNumber(s):
			// Any other `-TERM` / `-SIG*` option.
			continue
		default:
			out = append(out, args[i])
		}
	}

	return out
}

func isNegativeNumber(s string) bool {
	if len(s) < 2 || s[0] != '-' {
		return false
	}

	_, err := strconv.Atoi(s[1:])

	return err == nil
}

func isKillSignalFlag(s string) bool {
	if s == "" {
		return false
	}

	if _, err := strconv.Atoi(s); err == nil {
		return true
	}

	for _, r := range s {
		if (r < 'A' || r > 'Z') && (r < '0' || r > '9') && r != '+' && r != '-' {
			return false
		}
	}

	return !slices.Contains([]string{"", "-"}, s)
}
