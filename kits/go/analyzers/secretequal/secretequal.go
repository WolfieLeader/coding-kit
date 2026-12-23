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
// tokenType). So does a name that ends in a word such as path, env, usage or
// hash (accountPasswordResetPath, apiKeyEnv), but not the hash of a signature
// or a password.
//
// The Sum of an HMAC from hmac.New is a secret whatever its name, and so is a
// variable set from one, through one encoding call or conversion and a constant
// prefix ("sha256="+hex.EncodeToString(mac.Sum(nil))). A plain hash's Sum is a
// checksum anyone can compute, so it is not.
//
// Nobody guesses in these, so they are not reported: a comparison with a
// constant; two fields of one value (r.Password != r.PasswordConfirm), since the
// caller sent both; and one field, other than a password, of two values both
// named as stored (row.Token != current.Token).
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

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// secretWords are the words of a name, in lower case, that mark a secret.
var secretWords = []string{"secret", "token", "password", "passwd", "signature", "hmac", "apikey"}

// cursorWords before "token" make it a pagination cursor, which is no secret.
var cursorWords = []string{"page", "next", "continuation"}

// labelWords after a secret word make the name a label of the secret.
var labelWords = []string{"name", "type", "kind", "id"}

// lastLabelWords do so at the end of the name, whatever stands between:
// accountPasswordResetPath, apiKeyEnv, tokenUsage.
var lastLabelWords = []string{
	"usage", "count", "limit", "path", "url", "endpoint", "env", "prefix", "hash", "fingerprint", "parameter",
}

// hashedWords make a name that ends in hash a secret all the same: signatureHash, passwordHash.
var hashedWords = []string{"signature", "hmac", "password", "passwd"}

// storedWords mark a value the program holds, not one the caller sent.
var storedWords = []string{"row", "record", "stored", "existing", "current", "saved", "persisted", "previous", "prev", "prior"}

// requestWords mark one the caller did send, whatever else the name says: currentReq.
var requestWords = []string{"req", "request", "body", "query", "header", "params", "form"}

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
		vars := hashSums(pass.TypesInfo, insp)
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
				if (n.Op == token.EQL || n.Op == token.NEQ) && comparesSecret(pass, vars, n.X, n.Y) {
					pass.Reportf(n.OpPos, message)
				}
			case *ast.CallExpr:
				fn := typeutil.CalleeFunc(pass.TypesInfo, n)
				if (typeutil.IsFunc(fn, "bytes", "Equal") || typeutil.IsFunc(fn, "strings", "EqualFold")) &&
					len(n.Args) == 2 && comparesSecret(pass, vars, n.Args[0], n.Args[1]) {
					pass.Reportf(n.Pos(), message)
				}
			}

			return true
		})
	})
}

// macVars holds the variables set from hmac.New (macs) and from an HMAC's Sum (sums).
type macVars struct{ macs, sums map[types.Object]bool }

// hashSums finds the variables set from hmac.New and from an HMAC's Sum.
func hashSums(info *types.Info, insp *inspector.Inspector) macVars {
	macs := map[types.Object]bool{} // variables set from hmac.New
	assignments(insp, func(id *ast.Ident, value ast.Expr) {
		if call, ok := ast.Unparen(value).(*ast.CallExpr); ok && typeutil.IsFunc(typeutil.CalleeFunc(info, call), "crypto/hmac", "New") {
			if obj := info.ObjectOf(id); obj != nil {
				macs[obj] = true
			}
		}
	})

	sums := map[types.Object]bool{}
	assignments(insp, func(id *ast.Ident, value ast.Expr) {
		if isMACSum(info, macs, unwrap(info, value)) {
			if obj := info.ObjectOf(id); obj != nil {
				sums[obj] = true
			}
		}
	})

	return macVars{macs, sums}
}

// assignments calls record with each identifier an assignment or a var
// declaration sets, and its value.
func assignments(insp *inspector.Inspector, record func(id *ast.Ident, value ast.Expr)) {
	insp.Preorder([]ast.Node{(*ast.AssignStmt)(nil), (*ast.ValueSpec)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if len(n.Lhs) != len(n.Rhs) {
				return
			}
			for i, l := range n.Lhs {
				if id, ok := ast.Unparen(l).(*ast.Ident); ok {
					record(id, n.Rhs[i])
				}
			}
		case *ast.ValueSpec:
			if len(n.Names) != len(n.Values) {
				return
			}
			for i, id := range n.Names {
				record(id, n.Values[i])
			}
		}
	})
}

// unwrap looks through a constant prefix ("sha256="+x) and one encoding
// call or conversion: hex.EncodeToString(x), base64.StdEncoding.EncodeToString(x), string(x).
func unwrap(info *types.Info, e ast.Expr) ast.Expr {
	e = ast.Unparen(e)
	if bin, ok := e.(*ast.BinaryExpr); ok && bin.Op == token.ADD && info.Types[bin.X].Value != nil {
		e = ast.Unparen(bin.Y)
	}

	call, ok := e.(*ast.CallExpr)
	if !ok || len(call.Args) != 1 {
		return e
	}

	fn := typeutil.CalleeFunc(info, call)
	if tv := info.Types[call.Fun]; tv.IsType() || typeutil.IsFunc(fn, "encoding/hex", "EncodeToString") ||
		typeutil.IsMethod(fn, "encoding/base64", "Encoding", "EncodeToString") {
		return ast.Unparen(call.Args[0])
	}

	return e
}

// isMACSum says whether e calls Sum on an HMAC: hmac.New(...).Sum(nil), or
// mac.Sum(nil) with mac in macs.
func isMACSum(info *types.Info, macs map[types.Object]bool, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Sum" {
		return false
	}

	switch x := ast.Unparen(sel.X).(type) {
	case *ast.Ident:
		return macs[info.Uses[x]]
	case *ast.CallExpr:
		return typeutil.IsFunc(typeutil.CalleeFunc(info, x), "crypto/hmac", "New")
	}

	return false
}

// comparesSecret says whether x and y are text or bytes, neither a constant
// nor both fields of one value, and one of them a secret.
func comparesSecret(pass *analysis.Pass, vars macVars, x, y ast.Expr) bool {
	if constant(pass, x) || constant(pass, y) || !textual(pass.TypesInfo.TypeOf(x)) || !textual(pass.TypesInfo.TypeOf(y)) ||
		sameValueFields(pass.TypesInfo, x, y) {
		return false
	}

	if holdsMAC(pass, vars, x) || holdsMAC(pass, vars, y) {
		return true
	}

	return (secretName(pass, x) || secretName(pass, y)) &&
		!storedFields(pass.TypesInfo, x, y)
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

// storedFields says whether x and y are the same field, no password, of two
// values both named as stored: row.Token and current.Token.
func storedFields(info *types.Info, x, y ast.Expr) bool {
	sx, okX := ast.Unparen(x).(*ast.SelectorExpr)
	sy, okY := ast.Unparen(y).(*ast.SelectorExpr)

	return okX && okY && sx.Sel.Name == sy.Sel.Name && info.Selections[sx] != nil && info.Selections[sy] != nil &&
		!containsAny(words(sx.Sel.Name), []string{"password", "passwd"}) &&
		stored(sx.X) && stored(sy.X)
}

func stored(e ast.Expr) bool {
	names := pathWords(e)

	return containsAny(names, storedWords) && !containsAny(names, requestWords)
}

// pathWords returns the words of every name in a.b.c.
func pathWords(e ast.Expr) []string {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		return words(e.Name)
	case *ast.SelectorExpr:
		return append(pathWords(e.X), words(e.Sel.Name)...)
	}

	return nil
}

func containsAny(names, set []string) bool {
	return slices.ContainsFunc(names, func(name string) bool { return slices.Contains(set, name) })
}

// holdsMAC says whether e is an HMAC's Sum, or a variable set from one.
func holdsMAC(pass *analysis.Pass, vars macVars, e ast.Expr) bool {
	inner := unwrap(pass.TypesInfo, e)
	if id, ok := inner.(*ast.Ident); ok && vars.sums[pass.TypesInfo.Uses[id]] {
		return true
	}

	return isMACSum(pass.TypesInfo, vars.macs, inner)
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
	if n := len(ws); n > 1 && slices.Contains(lastLabelWords, ws[n-1]) && ws[n-2] != "from" { // not tokenFromEnv
		return ws[n-1] == "hash" && containsAny(ws, hashedWords)
	}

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
