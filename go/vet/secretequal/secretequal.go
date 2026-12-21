// Package secretequal reports secrets compared with ==, !=, bytes.Equal or
// strings.EqualFold. Each returns at the first byte that differs, so the time
// a comparison takes tells an attacker how much of a guess was right.
// crypto/subtle.ConstantTimeCompare and hmac.Equal take the same time for any
// input of a given length.
//
// A secret is text or bytes held in a name that says so. The name is cut into
// words at underscores and at case changes (apiToken, auth_token, HMACKey), and
// one word must be one of secretWords, or "api" followed by "key". A word
// that only contains a secret word does not count, so plurals (formatTokens,
// maxTokens) and other words (tokenizer) are not secrets. Two cases of a secret
// word are not secrets either: a token after page, next or continuation is a
// pagination cursor (nextPageToken, NextToken), and a secret word followed by
// name, type, kind or id labels a secret without holding it (secretName,
// tokenType). A hash.Hash's Sum, such as an HMAC, is a secret too, and so is
// a variable set from one (expectedMAC := mac.Sum(nil)). A comparison with a
// constant is not reported, nor one of two fields of the same value
// (r.Password != r.PasswordConfirm): the caller sent both.
package secretequal

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
)

// secretWords are the words of a name, in lower case, that mark a secret.
var secretWords = []string{"secret", "token", "password", "passwd", "signature", "hmac", "apikey"}

// cursorWords before "token" make it a pagination cursor, which is no secret.
var cursorWords = []string{"page", "next", "continuation"}

// labelWords after a secret word make the name a label of the secret.
var labelWords = []string{"name", "type", "kind", "id"}

// Analyzer reports secrets compared in variable time.
var Analyzer = &analysis.Analyzer{
	Name:     "secretequal",
	Doc:      "report secrets compared with ==, !=, bytes.Equal or strings.EqualFold; use subtle.ConstantTimeCompare or hmac.Equal",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const message = "compare secrets in constant time with subtle.ConstantTimeCompare or hmac.Equal: " +
	"this comparison stops at the first byte that differs, and the time it takes tells an attacker how much of a guess was right"

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		sums := hashSums(pass.TypesInfo, insp)
		nodes := []ast.Node{(*ast.File)(nil), (*ast.BinaryExpr)(nil), (*ast.CallExpr)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				// A test compares what it made itself; nothing there is timed by an attacker.
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.BinaryExpr:
				if (n.Op == token.EQL || n.Op == token.NEQ) && comparesSecret(pass, sums, n.X, n.Y) {
					pass.Reportf(n.OpPos, message)
				}
			case *ast.CallExpr:
				fn := typeutil.CalleeFunc(pass.TypesInfo, n)
				if (typeutil.IsFunc(fn, "bytes", "Equal") || typeutil.IsFunc(fn, "strings", "EqualFold")) &&
					len(n.Args) == 2 && comparesSecret(pass, sums, n.Args[0], n.Args[1]) {
					pass.Reportf(n.Pos(), message)
				}
			}

			return true
		})
	})
}

// hashSums returns the variables set from a hash.Hash's Sum.
func hashSums(info *types.Info, insp *inspector.Inspector) map[types.Object]bool {
	sums := map[types.Object]bool{}
	record := func(lhs []*ast.Ident, rhs []ast.Expr) {
		for i, id := range lhs {
			if id == nil || len(lhs) != len(rhs) || !isHashSum(info, rhs[i]) {
				continue
			}

			if obj := info.ObjectOf(id); obj != nil {
				sums[obj] = true
			}
		}
	}

	insp.Preorder([]ast.Node{(*ast.AssignStmt)(nil), (*ast.ValueSpec)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			var ids []*ast.Ident
			for _, l := range n.Lhs {
				id, _ := ast.Unparen(l).(*ast.Ident)
				ids = append(ids, id)
			}

			record(ids, n.Rhs)
		case *ast.ValueSpec:
			record(n.Names, n.Values)
		}
	})

	return sums
}

// isHashSum says whether e calls Sum on a hash.Hash (a type that also has
// BlockSize, Size and Reset).
func isHashSum(info *types.Info, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(info, call)
	if fn == nil || fn.Name() != "Sum" || fn.Signature().Recv() == nil {
		return false
	}

	mset := types.NewMethodSet(fn.Signature().Recv().Type())

	return mset.Lookup(nil, "BlockSize") != nil && mset.Lookup(nil, "Size") != nil && mset.Lookup(nil, "Reset") != nil
}

// comparesSecret says whether x and y are text or bytes, neither a constant
// nor both fields of one value, and one of them a secret.
func comparesSecret(pass *analysis.Pass, sums map[types.Object]bool, x, y ast.Expr) bool {
	if constant(pass, x) || constant(pass, y) || !textual(pass.TypesInfo.TypeOf(x)) || !textual(pass.TypesInfo.TypeOf(y)) ||
		sameValueFields(pass.TypesInfo, x, y) {
		return false
	}

	return secret(pass, sums, x) || secret(pass, sums, y)
}

// sameValueFields says whether x and y are fields of the same value, such as
// r.Password and r.PasswordConfirm.
func sameValueFields(info *types.Info, x, y ast.Expr) bool {
	sx, okX := ast.Unparen(x).(*ast.SelectorExpr)
	sy, okY := ast.Unparen(y).(*ast.SelectorExpr)
	if !okX || !okY {
		return false
	}

	selX, selY := info.Selections[sx], info.Selections[sy]

	return selX != nil && selY != nil && selX.Kind() == types.FieldVal && selY.Kind() == types.FieldVal &&
		types.ExprString(sx.X) == types.ExprString(sy.X)
}

// secret says whether e is named like a secret, or holds a hash.Hash's Sum.
func secret(pass *analysis.Pass, sums map[types.Object]bool, e ast.Expr) bool {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		if sums[pass.TypesInfo.Uses[e]] {
			return true
		}
	case *ast.CallExpr:
		if tv, ok := pass.TypesInfo.Types[e.Fun]; ok && tv.IsType() && len(e.Args) == 1 {
			return secret(pass, sums, e.Args[0])
		}

		if isHashSum(pass.TypesInfo, e) {
			return true
		}
	}

	return secretName(pass, e)
}

func constant(pass *analysis.Pass, e ast.Expr) bool {
	tv, ok := pass.TypesInfo.Types[e]

	return ok && (tv.Value != nil || tv.IsNil())
}

// textual says whether t is a string or a byte slice, named or not.
func textual(t types.Type) bool {
	if t == nil {
		return false
	}

	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&types.IsString != 0
	case *types.Slice:
		elem, ok := u.Elem().Underlying().(*types.Basic)

		return ok && elem.Kind() == types.Byte
	}

	return false
}

// secretName says whether e is held in a name that marks a secret: a
// variable, a field, a method's result, or a conversion of one of those.
func secretName(pass *analysis.Pass, e ast.Expr) bool {
	var name string

	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		name = e.Name
	case *ast.SelectorExpr:
		name = e.Sel.Name
	case *ast.CallExpr:
		if tv, ok := pass.TypesInfo.Types[e.Fun]; ok && tv.IsType() && len(e.Args) == 1 {
			return secretName(pass, e.Args[0])
		}

		return secretName(pass, e.Fun)
	}

	return secretWordsIn(words(name))
}

// secretWordsIn says whether the words of a name mark a secret.
func secretWordsIn(ws []string) bool {
	for i, w := range ws {
		next := i + 1
		if w == "api" && next < len(ws) && ws[next] == "key" {
			w, next = "apikey", next+1
		}

		if !slices.Contains(secretWords, w) {
			continue
		}

		if w == "token" && i > 0 && slices.Contains(cursorWords, ws[i-1]) {
			continue
		}

		if next < len(ws) && slices.Contains(labelWords, ws[next]) {
			continue
		}

		return true
	}

	return false
}

// words cuts a Go name into lower-case words at underscores and case changes:
// apiToken is api, token; HMACKey is hmac, key; sha256Sum is sha256, sum.
func words(name string) []string {
	var (
		ws    []string
		start int
	)

	runes := []rune(name)
	for i, r := range runes {
		switch {
		case r == '_':
			if i > start {
				ws = append(ws, strings.ToLower(string(runes[start:i])))
			}

			start = i + 1
		case i > start && unicode.IsUpper(r) &&
			(!unicode.IsUpper(runes[i-1]) || i+1 < len(runes) && unicode.IsLower(runes[i+1])):
			ws = append(ws, strings.ToLower(string(runes[start:i])))
			start = i
		}
	}

	if start < len(runes) {
		ws = append(ws, strings.ToLower(string(runes[start:])))
	}

	return ws
}
