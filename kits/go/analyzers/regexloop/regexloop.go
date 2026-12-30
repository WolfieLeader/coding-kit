// Package regexloop reports a pattern that a loop compiles again on each round.
//
// regexp.Compile parses the pattern and builds a program for it, which takes far
// longer than most matches, so a loop over 10,000 lines spends its time on that.
// staticcheck's SA6000 reports regexp.MatchString in a loop, and leaves Compile alone.
//
// Only a pattern that is the same on each round is reported, because only that one
// can move out of the loop: a constant, or a text made of variables that the loop
// leaves as they are. One that comes from the list which the loop goes over, from a
// call, or that is compiled on the first round alone (if re == nil) passes.
package regexloop

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	compiles = []string{"regexp.Compile", "regexp.CompilePOSIX", "regexp.MustCompile", "regexp.MustCompilePOSIX"}
	// repeats names the functions that make the same text of the same arguments.
	repeats = regexp.MustCompile(`^(?:fmt\.Sprint|regexp\.QuoteMeta$|strconv\.|strings\.)`)
)

// Analyzer reports a pattern that is compiled in a loop and is the same on each round.
var Analyzer = &analysis.Analyzer{
	Name: "regexloop",
	Doc:  "report regexp.MustCompile and regexp.Compile of the same pattern on each round of a loop",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok || len(call.Args) != 1 {
				return true
			}

			fn := typeutil.CalleeFunc(s.Info, call)
			if fn == nil || !slices.Contains(compiles, fn.FullName()) {
				return true
			}

			if loops := s.LoopsAround(call, stack); len(loops) > 0 && !changes(s, loops[0], call.Args[0]) {
				pass.Reportf(call.Pos(), "this pattern is the same on each round, and is compiled again on each: "+
					"compile it once before the loop, or in a var of the package")
			}

			return true
		})
	})

	return nil, nil
}

// changes reports whether the pattern can be another text on the next round of loop.
func changes(s *httpreq.Scope, loop ast.Node, pattern ast.Expr) bool {
	if s.Info.Types[pattern].Value != nil {
		return false
	}

	for n := range ast.Preorder(pattern) {
		switch n := n.(type) {
		case *ast.CallExpr:
			fn := typeutil.CalleeFunc(s.Info, n)
			if !s.Info.Types[n.Fun].IsType() && (fn == nil || !repeats.MatchString(fn.FullName())) {
				return true
			}
		case *ast.UnaryExpr:
			if n.Op == token.ARROW {
				return true
			}
		case *ast.Ident:
			if v, ok := s.Info.Uses[n].(*types.Var); ok && !v.IsField() && isSetIn(s, loop, v, pattern) {
				return true
			}
		}
	}

	return false
}

// isSetIn reports whether loop declares v, gives it a value, or hands it to code that may change it.
func isSetIn(s *httpreq.Scope, loop ast.Node, v *types.Var, pattern ast.Expr) bool {
	if s.Sets(loop, v) {
		return true
	}

	if _, isPlain := typeutil.Under[*types.Basic](v.Type()); isPlain {
		return false
	}

	isSet := false

	ast.Inspect(loop, func(n ast.Node) bool {
		if call, ok := n.(*ast.CallExpr); ok {
			sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr)
			isSet = isSet || slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return s.Var(e) == v }) ||
				isMethod && s.Var(httpreq.Root(sel.X)) == v
		}

		return !isSet && n != ast.Node(pattern)
	})

	return isSet
}
