// Package osroot reports a file that is opened under a name from the request: ../../etc/passwd leads out of
// the folder that it is joined to, and so does a symbolic link in it.
//
// An os.Root can't leave its folder, whatever the name is, so the fix is one that a check can't get wrong.
// gosec's G703 reports some of the same. It doesn't follow a decoded body, and names no way out.
//
// A name that comes from a flag, the environment or the settings is the operator's, and passes. So does one that
// the function has held against a list of its own, or that can't leave: filepath.IsLocal(name), filepath.Base(name)
// where a .. does nothing, or a path that is compared with the folder after it is joined. os.RemoveAll asks for more:
// all of these but the last can be the folder itself, which it deletes.
package osroot

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// target is an argument with a path in it.
type target struct {
	arg int
	// isFolder marks a call that also does its work on a folder: the .. that filepath.Base can return is the one above.
	isFolder bool
}

// opens names the functions that work on a path, each with a counterpart that can't leave an os.Root.
var opens = map[string][]target{
	"net/http.ServeFile": {{2, true}},
	"os.Chmod":           {{0, true}},
	"os.Chown":           {{0, true}},
	"os.Chtimes":         {{0, true}},
	"os.Create":          {{0, false}},
	"os.DirFS":           {{0, true}},
	"os.Lchown":          {{0, true}},
	"os.Link":            {{0, false}, {1, false}},
	"os.Lstat":           {{0, false}},
	"os.Mkdir":           {{0, false}},
	"os.MkdirAll":        {{0, false}},
	"os.Open":            {{0, false}},
	"os.OpenFile":        {{0, false}},
	"os.OpenRoot":        {{0, true}},
	"os.ReadDir":         {{0, true}},
	"os.ReadFile":        {{0, false}},
	"os.Readlink":        {{0, false}},
	"os.Remove":          {{0, false}},
	"os.RemoveAll":       {{0, true}},
	"os.Rename":          {{0, true}, {1, false}},
	"os.Stat":            {{0, false}},
	"os.Symlink":         {{0, true}, {1, false}},
	"os.Truncate":        {{0, false}},
	"os.WriteFile":       {{0, false}},
}

// Analyzer reports a path from the request that is opened outside of an os.Root.
var Analyzer = &analysis.Analyzer{
	Name: "osroot",
	Doc:  "report os.Open and the like with a path from the request; open it through an os.Root",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			for _, to := range opens[fn.FullName()] {
				p := &path{s, call, fn, to.isFolder, map[ast.Expr]bool{}}
				if len(call.Args) <= to.arg {
					continue
				}

				if p.leaves(call.Args[to.arg], place{}) {
					pass.Reportf(call.Args[to.arg].Pos(), "the caller picks this path, and ../../etc/passwd leads out of the folder: "+
						"open the folder with os.OpenRoot, and call %s, which can't leave it", instead(fn))

					continue
				}

				p.seen = map[ast.Expr]bool{}
				if fn.FullName() == "os.RemoveAll" && p.isWhole(call.Args[to.arg]) {
					pass.Reportf(call.Args[to.arg].Pos(), "the caller can pick the folder itself, with a name such as . or a/.., and RemoveAll deletes it "+
						`with all that is in it: go on only when strings.HasPrefix(file, dir+"/") holds for the joined path`)
				}
			}
		}
	})

	return nil, nil
}

// instead names what does the work of fn on an os.Root.
func instead(fn *types.Func) string {
	switch fn.FullName() {
	case "net/http.ServeFile":
		return "http.ServeFileFS with the FS of that os.Root"
	case "os.ReadDir":
		return "fs.ReadDir with the FS of that os.Root"
	case "os.Truncate":
		return "OpenFile on that os.Root and Truncate on what it returns"
	case "os.DirFS":
		return "OpenRoot on that os.Root and FS on what it returns"
	}

	return fn.Name() + " on that os.Root"
}

// path follows how one path was put together, up to the call that opens it.
type path struct {
	*httpreq.Scope

	at       *ast.CallExpr
	fn       *types.Func // what at calls
	isFolder bool
	seen     map[ast.Expr]bool
}

// place is what is known of the place that a text has in the path.
type place struct {
	// isInside says that a folder of the program's own stands before it, so /etc/passwd leads nowhere.
	isInside bool
	// isNotUp says that it isn't "..".
	isNotUp bool
}

// leaves reports whether e holds a text of the request that can lead out of the folder.
func (p *path) leaves(e ast.Expr, in place) bool {
	e = ast.Unparen(e)
	if p.seen[e] || p.Read(e) == nil || p.staysIn(e, in) {
		return false
	}

	p.seen[e] = true
	in.isNotUp = in.isNotUp || p.isNotUp(e)

	switch e := e.(type) {
	case *ast.Ident:
		if held := p.Held(e); len(held) > 0 {
			return slices.ContainsFunc(held, func(e ast.Expr) bool { return p.leaves(e, in) })
		}
	case *ast.BinaryExpr:
		return p.anyLeaves([]ast.Expr{e.X, e.Y}, in)
	case *ast.SelectorExpr:
		if p.isUpload(e) {
			return p.isAbove(in)
		}

		return !in.isInside || !p.isRefused(e)
	case *ast.CallExpr:
		return p.callLeaves(e, in)
	}

	return true
}

// anyLeaves goes through the parts of one path, from its start.
func (p *path) anyLeaves(parts []ast.Expr, in place) bool {
	for _, part := range parts {
		if p.leaves(part, place{isInside: in.isInside}) {
			return true
		}

		in.isInside = in.isInside || !p.IsNothing(part) && !p.isSlash(part)
	}

	return false
}

func (p *path) callLeaves(call *ast.CallExpr, in place) bool {
	fn := typeutil.CalleeFunc(p.Info, call)
	if fn == nil { // []byte(name)
		return p.leaves(call.Args[0], in)
	}

	switch fn.FullName() {
	case "path.Base", "path/filepath.Base":
		return p.isAbove(in)
	case "path/filepath.Localize":
		return false
	case "path.Join", "path/filepath.Join":
		return p.anyLeaves(call.Args, in)
	case "fmt.Sprintf":
		start, _, _ := strings.Cut(p.Text(call.Args[0]), "%")
		in.isInside = in.isInside || strings.Trim(start, `/\`) != ""

		return p.anyLeaves(call.Args[1:], in)
	}

	switch fn.Pkg().Path() {
	case "fmt", "path", "path/filepath", "strings":
		return slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return p.leaves(e, in) })
	}

	return !in.isInside || !p.isRefused(call)
}

// isAbove reports whether a last part, as filepath.Base returns it, can be the folder above: it is ".." for "..", and "/" for "/".
func (p *path) isAbove(in place) bool { return p.isFolder && (!in.isInside || !in.isNotUp) }

// isUpload reports the name of an uploaded file, which mime/multipart runs through filepath.Base.
func (p *path) isUpload(e *ast.SelectorExpr) bool {
	return e.Sel.Name == "Filename" && typeutil.IsNamedOrPtr(p.Info.TypeOf(e.X), "mime/multipart", "FileHeader")
}

// isRefused reports the path of the address, or a part of it, in http.ServeFile: that answers 400 when it has a .. in it.
func (p *path) isRefused(e ast.Expr) bool {
	if p.fn.FullName() != "net/http.ServeFile" {
		return false
	}

	switch e := e.(type) {
	case *ast.CallExpr:
		name := typeutil.CalleeFunc(p.Info, e).Name()

		return name == "PathValue" || name == "URLParam"
	case *ast.SelectorExpr:
		address, ok := ast.Unparen(e.X).(*ast.SelectorExpr)

		return ok && e.Sel.Name == "Path" && address.Sel.Name == "URL" && httpreq.IsRequest(p.Info.TypeOf(address.X))
	}

	return false
}

// isRooted reports path.Clean("/" + name) and path.Join("/", name): no .. is left of a path that starts at its root,
// so nothing leads out of the folder that it is joined to.
func (p *path) isRooted(e ast.Expr) bool {
	return p.Always(e, func(e ast.Expr) bool {
		call, ok := ast.Unparen(e).(*ast.CallExpr)
		if !ok {
			return false
		}

		switch fn := typeutil.CalleeFunc(p.Info, call); {
		case fn == nil || len(call.Args) == 0:
			return false
		case fn.FullName() == "path.Clean", fn.FullName() == "path/filepath.Clean":
			return p.isSlash(httpreq.First(call.Args[0]))
		case fn.FullName() == "path.Join", fn.FullName() == "path/filepath.Join":
			return p.isSlash(call.Args[0])
		}

		return false
	})
}

// staysIn reports whether the call runs only where the function has settled that e is one of its own names, or that it stays in the folder.
func (p *path) staysIn(e ast.Expr, in place) bool {
	isIt := func(checked ast.Expr) bool { return p.isSame(checked, e) }

	return in.isInside && p.isRooted(e) || p.IsHeld(e, p.at, isIt) || p.says(func(f httpreq.Fact) bool {
		if parts := p.asked(f, "strings.Contains"); len(parts) == 2 {
			return !f.Is && in.isInside && p.Text(parts[1]) == ".." && isIt(parts[0])
		}

		return p.isLocal(f, isIt) || p.isRel(f, isIt) || p.startsInFolder(f, isIt)
	})
}

// isNotUp reports whether the call runs only where e isn't "..".
func (p *path) isNotUp(e ast.Expr) bool {
	return p.says(func(f httpreq.Fact) bool {
		return p.differs(f, func(checked, from ast.Expr) bool { return p.Text(from) == ".." && p.isSame(checked, e) })
	})
}

// says reports whether something is known when the call runs.
func (p *path) says(isIt func(httpreq.Fact) bool) bool {
	return slices.ContainsFunc(p.When(p.at), func(f httpreq.Fact) bool { return f.Says(isIt) })
}

// isSame reports whether a check of the text checked says as much of e. That is not so for another part of the same
// name, such as filepath.Base(name), or where the variable got another one after the check.
func (p *path) isSame(checked, e ast.Expr) bool {
	checked = ast.Unparen(checked)

	if call, ok := checked.(*ast.CallExpr); ok {
		switch fn := typeutil.CalleeFunc(p.Info, call); {
		case fn == nil:
		case slices.Contains([]string{"path.Clean", "path/filepath.Clean", "path/filepath.Abs", "strings.ToLower", "strings.ToUpper", "strings.TrimSpace"}, fn.FullName()):
			if p.isSame(call.Args[0], e) {
				return true
			}
		}
	}

	v := p.Var(checked)
	if v == nil {
		return p.Var(e) == nil && types.ExprString(checked) == types.ExprString(ast.Unparen(e))
	}

	held := slices.DeleteFunc(slices.Clone(p.Given(v)), func(held ast.Expr) bool { return p.Read(held) == nil })
	if p.Var(e) == v {
		return !slices.ContainsFunc(held, func(held ast.Expr) bool { return checked.End() < held.Pos() && held.End() < e.Pos() })
	}

	// for _, name := range names holds names, which isn't the same.
	return len(held) == 1 && types.Identical(p.Info.TypeOf(held[0]), v.Type()) && p.isSame(held[0], e)
}

// isFrom reports whether e always holds what one of the functions returns.
func (p *path) isFrom(e ast.Expr, names ...string) bool {
	return p.Always(e, func(e ast.Expr) bool {
		call, ok := ast.Unparen(e).(*ast.CallExpr)
		if !ok {
			return false
		}

		fn := typeutil.CalleeFunc(p.Info, call)

		return fn != nil && slices.Contains(names, fn.FullName())
	})
}

// endsInSlash reports "/srv/files/" and dir + "/": without the slash, /srv/files-secret starts the same.
func (p *path) endsInSlash(e ast.Expr) bool {
	if strings.HasSuffix(p.Text(e), "/") {
		return true
	}

	return p.Always(e, func(e ast.Expr) bool {
		sum, ok := ast.Unparen(e).(*ast.BinaryExpr)

		return ok && sum.Op == token.ADD && p.isSlash(sum.Y)
	})
}

// isSlash reports "/" and string(filepath.Separator).
func (p *path) isSlash(e ast.Expr) bool {
	value := p.Info.Types[ast.Unparen(e)].Value

	return value != nil && value.Kind() == constant.String && (constant.StringVal(value) == "/" || constant.StringVal(value) == `\`)
}
