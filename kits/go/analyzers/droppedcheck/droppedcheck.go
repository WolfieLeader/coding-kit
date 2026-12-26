// Package droppedcheck reports a check whose answer nobody reads, as in a
// statement that is only hmac.Equal(got, want): the code goes on whatever the
// answer was. It knows the comparisons and signature checks of crypto, and a
// function of any package, or in a variable, that answers only yes or no and is
// named as a question (IsAdmin, canEdit, checkAccess, verifySignature).
//
// A check that returns an error is left to errcheck, and `_ = f()` passes: it
// says that the answer is dropped on purpose. So does a function that takes a
// format, such as verifyf(ok, "want %d", n): it writes the failure down itself.
package droppedcheck

import (
	"go/ast"
	"go/types"
	"regexp"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// compares names the functions of Go that hold one secret or signature against another.
	compares = regexp.MustCompile(`^(?:bytes\.Equal|crypto/hmac\.Equal|crypto/subtle\.ConstantTime(?:ByteEq|Compare|Eq)|crypto/(?:dsa|ecdsa|ed25519)\.Verify\w*)$`)
	question = regexp.MustCompile(`^(?i:is|has|can|may|allow(?:ed|s)|authorized?|check|valid(?:ate)?|verif(?:y|ied))(?:[A-Z]|$)`)
)

// Analyzer reports a check whose answer nobody reads.
var Analyzer = &analysis.Analyzer{
	Name: "droppedcheck",
	Doc:  "report a check, such as hmac.Equal, whose answer nobody reads",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for n := range ast.Preorder(s.Decl) {
			var call *ast.CallExpr

			switch n := n.(type) {
			case *ast.ExprStmt:
				call, _ = ast.Unparen(n.X).(*ast.CallExpr)
			case *ast.DeferStmt:
				call = n.Call
			case *ast.GoStmt:
				call = n.Call
			}

			if call == nil {
				continue
			}

			if no := refusal(s.Info, call); no != "" {
				pass.Reportf(call.Pos(), "nobody reads the answer of %s, so the code goes on when the check fails: "+
					"stop there, as in if "+no+" { return }", types.ExprString(call.Fun))
			}
		}
	})

	return nil, nil
}

// refusal returns how to read the answer of a check, and "" for a call that is none.
func refusal(info *types.Info, call *ast.CallExpr) string {
	sig, ok := typeutil.Under[*types.Signature](info.TypeOf(call.Fun))
	if !ok || sig.Results().Len() != 1 || takesFormat(sig) {
		return ""
	}

	answer, ok := typeutil.Under[*types.Basic](sig.Results().At(0).Type())
	if !ok {
		return ""
	}

	fn := typeutil.CalleeFunc(info, call)
	isCompare := fn != nil && compares.MatchString(fn.FullName())

	switch name := typeutil.UsedIdent(call.Fun); {
	case isCompare && answer.Kind() != types.Bool:
		return "%[1]s(...) != 1"
	case isCompare, answer.Kind() == types.Bool && name != nil && question.MatchString(name.Name):
		return "!%[1]s(...)"
	}

	return ""
}

// takesFormat reports func(ok bool, format string, args ...any) bool, and not
// func(user string, roles ...string) bool.
func takesFormat(sig *types.Signature) bool {
	n := sig.Params().Len()
	if !sig.Variadic() || n < 2 {
		return false
	}

	args, ok := typeutil.Under[*types.Slice](sig.Params().At(n - 1).Type())
	if !ok {
		return false
	}

	if arg, ok := typeutil.Under[*types.Interface](args.Elem()); !ok || !arg.Empty() {
		return false
	}

	b, ok := typeutil.Under[*types.Basic](sig.Params().At(n - 2).Type())

	return ok && b.Kind() == types.String
}
