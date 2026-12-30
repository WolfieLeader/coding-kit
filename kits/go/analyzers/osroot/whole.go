package osroot

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// cleans are the functions whose result has one way to write the folder itself: "." or "/", and not "./" or "a/..".
var cleans = []string{
	"path.Base", "path.Clean", "path/filepath.Base", "path/filepath.Clean", "path/filepath.Localize", "path/filepath.Rel",
}

// lastText matches a format that ends in a text of its own, as "%s/%s" does and "%s/%s.json" doesn't.
var lastText = regexp.MustCompile(`(?:^|/)%[sv]/*$`)

// isWhole reports whether e, a path that doesn't lead out of the folder, can be the folder itself: filepath.Join(dir, name)
// is dir for "", ".", "/" and "a/..", and filepath.IsLocal passes two of these.
func (p *path) isWhole(e ast.Expr) bool {
	e = ast.Unparen(e)
	if p.seen[e] || p.Read(e) == nil || p.isBelow(e) {
		return false
	}

	p.seen[e] = true

	switch e := e.(type) {
	case *ast.Ident:
		if held := p.Held(e); len(held) > 0 {
			return slices.ContainsFunc(held, p.isWhole)
		}
	case *ast.BinaryExpr:
		if p.isSlash(e.Y) {
			return p.isWhole(e.X)
		}

		return (p.isSlash(e.X) || p.endsInSlash(e.X)) && p.isWhole(e.Y)
	case *ast.CallExpr:
		return p.callIsWhole(e)
	}

	return true
}

func (p *path) callIsWhole(call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(p.Info, call)
	if fn == nil { // string(name)
		return p.isWhole(call.Args[0])
	}

	last := call.Args[max(len(call.Args), 1)-1:]

	switch fn.FullName() {
	case "path.Join", "path/filepath.Join":
		isDir := func(f httpreq.Fact) bool {
			return p.differs(f, func(checked, from ast.Expr) bool {
				return p.isSame(checked, call) && types.ExprString(from) == types.ExprString(call.Args[0])
			})
		}

		return !p.says(isDir) && slices.ContainsFunc(last, p.isWhole)
	case "fmt.Sprintf":
		return lastText.MatchString(p.Text(call.Args[0])) && slices.ContainsFunc(last, p.isWhole)
	}

	switch fn.Pkg().Path() {
	case "path", "path/filepath", "strings":
		return slices.ContainsFunc(call.Args, p.isWhole)
	}

	return true
}

// isBelow reports whether the call runs only where e is one of the function's own names, or names something in the folder.
func (p *path) isBelow(e ast.Expr) bool {
	isIt := func(checked ast.Expr) bool { return p.isSame(checked, e) }

	if p.IsHeld(e, p.at, isIt) || p.says(func(f httpreq.Fact) bool { return p.startsInFolder(f, isIt) }) {
		return true
	}

	isDot := p.isNot(e, ".")

	switch {
	case p.isRooted(e):
		return p.isNot(e, "/")
	case p.isFrom(e, "path/filepath.Localize"), p.says(func(f httpreq.Fact) bool { return p.isLocal(f, isIt) || p.isRel(f, isIt) }):
		return isDot
	}

	return isDot && p.isNot(e, "/")
}

// isNot reports whether the call runs only where e, once it is clean, isn't text.
func (p *path) isNot(e ast.Expr, text string) bool {
	return p.says(func(f httpreq.Fact) bool {
		return p.differs(f, func(checked, from ast.Expr) bool {
			isText := p.Text(from) == text || text == "/" && p.isSlash(from)

			return isText && (p.isSame(checked, e) && p.isClean(checked) || p.isRelOf(checked, func(file ast.Expr) bool { return p.isSame(file, e) }))
		})
	})
}

// isClean reports whether e always holds what one of cleans returns, also in small letters.
func (p *path) isClean(e ast.Expr) bool {
	return p.Always(e, func(e ast.Expr) bool {
		if field, ok := ast.Unparen(e).(*ast.SelectorExpr); ok {
			return p.isUpload(field)
		}

		call, ok := ast.Unparen(e).(*ast.CallExpr)
		if !ok {
			return false
		}

		fn := typeutil.CalleeFunc(p.Info, call)
		if typeutil.IsFunc(fn, "strings", "ToLower") || typeutil.IsFunc(fn, "strings", "ToUpper") {
			return p.isClean(call.Args[0])
		}

		return fn != nil && slices.Contains(cleans, fn.FullName())
	})
}

// differs reports a fact that says x != y, asked either way around.
func (p *path) differs(f httpreq.Fact, isIt func(checked, from ast.Expr) bool) bool {
	asks, ok := f.Cond.(*ast.BinaryExpr)
	if !ok || asks.Op != token.EQL && asks.Op != token.NEQ || f.Is != (asks.Op == token.NEQ) {
		return false
	}

	return isIt(asks.X, asks.Y) || isIt(asks.Y, asks.X)
}

// asked returns the two arguments of a call to the function name that f asks, or nothing.
func (p *path) asked(f httpreq.Fact, name string) []ast.Expr {
	call, ok := f.Cond.(*ast.CallExpr)
	if !ok {
		return nil
	}

	if fn := typeutil.CalleeFunc(p.Info, call); fn == nil || fn.FullName() != name {
		return nil
	}

	return call.Args
}

// isLocal reads filepath.IsLocal(name).
func (p *path) isLocal(f httpreq.Fact, isIt func(ast.Expr) bool) bool {
	args := p.asked(f, "path/filepath.IsLocal")

	return f.Is && len(args) == 1 && isIt(args[0])
}

// isRel reads !strings.HasPrefix(rel, "..") of what filepath.Rel(dir, file) returns.
func (p *path) isRel(f httpreq.Fact, isIt func(ast.Expr) bool) bool {
	args := p.asked(f, "strings.HasPrefix")

	return !f.Is && len(args) == 2 && p.Text(args[1]) == ".." && p.isFrom(args[0], "path/filepath.Rel") && (isIt(args[0]) || p.isRelOf(args[0], isIt))
}

// isRelOf reports the rel of rel, err := filepath.Rel(dir, file) for file.
func (p *path) isRelOf(rel ast.Expr, isIt func(ast.Expr) bool) bool {
	return p.isFrom(rel, "path/filepath.Rel") && p.Always(rel, func(rel ast.Expr) bool {
		of, _ := ast.Unparen(rel).(*ast.CallExpr)

		return isIt(of.Args[1])
	})
}

// startsInFolder reads strings.HasPrefix(file, dir+"/").
func (p *path) startsInFolder(f httpreq.Fact, isIt func(ast.Expr) bool) bool {
	args := p.asked(f, "strings.HasPrefix")

	return f.Is && len(args) == 2 && p.endsInSlash(args[1]) && isIt(args[0]) &&
		p.isFrom(args[0], "path.Join", "path/filepath.Join", "path/filepath.Clean", "path/filepath.Abs")
}
