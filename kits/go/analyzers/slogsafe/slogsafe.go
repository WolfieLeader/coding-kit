// Package slogsafe reports structured-logging calls that risk leaking secrets
// or PII through log/slog:
//
//  1. Logging raw URLs or query parameters (r.URL, r.URL.String(),
//     r.URL.Redacted(), r.URL.RawQuery, r.URL.Query(), r.URL.User, r.Form,
//     r.Form.Encode(), r.RequestURI), which routinely carry tokens, OAuth
//     codes, signed parameters or a password. Log r.URL.Path instead.
//  2. Logging net/http.Header directly (leaks Authorization and Cookie headers).
//  3. Logging a field named for a secret (password, access_token).
//  4. Logging a whole struct value that does not implement slog.LogValuer,
//     error, or fmt.Stringer (dumps all fields including secrets/PII), unless
//     its fields hold only numbers and flags.
//  5. Logging a list or a map of such structs. slog calls LogValue only on the
//     value itself, so a LogValue on the struct doesn't help here.
package slogsafe

import (
	"go/ast"
	"go/constant"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unsafe log/slog attribute values (raw URLs/queries, http.Header, raw structs).
var Analyzer = &analysis.Analyzer{
	Name:     "slogsafe",
	Doc:      "report log/slog calls logging raw URL queries, http.Header, or structs without LogValuer",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

var (
	kvFuncsNoCtx   = []string{"Debug", "Info", "Warn", "Error"}
	kvFuncsWithCtx = []string{"DebugContext", "InfoContext", "WarnContext", "ErrorContext"}
)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			call, isCall := n.(*ast.CallExpr)
			if !isCall {
				return true
			}

			fn := typeutil.CalleeFunc(pass.TypesInfo, call)
			if fn == nil {
				return true
			}

			for _, field := range slogFields(pass.TypesInfo, fn, call) {
				if holdsSecret(pass.TypesInfo, field) {
					pass.Reportf(field.value.Pos(), "logging a field named for a secret; leave it out, or log a hash of it")

					continue
				}

				checkLoggedValue(pass, field.value)
			}

			return true
		})
	})
}

// logField is a key and its value in a log/slog call.
type logField struct{ key, value ast.Expr }

// hides are words of a helper or a value that hides a secret: redact(token),
// maskedToken. describes are last words of a value that tells about a secret,
// and is not the secret: secret.Name.
var (
	hides     = []string{"redact", "redacted", "mask", "masked", "hash", "hashed", "digest", "sha256"}
	describes = []string{"name", "id", "type", "kind"}
)

// holdsSecret says whether the key names a secret and the value is text that
// may hold it: no constant, no number or flag, no error, no type with its own
// LogValue, and nothing that hides or only describes it.
func holdsSecret(info *types.Info, field logField) bool {
	key := info.Types[field.key].Value
	if key == nil || key.Kind() != constant.String || !sensitive.Secret(constant.StringVal(key)) {
		return false
	}

	value := info.Types[field.value]
	if basic, ok := value.Type.Underlying().(*types.Basic); value.Value != nil || ok && basic.Info()&types.IsString == 0 {
		return false
	}

	methods := types.NewMethodSet(value.Type)
	if methods.Lookup(nil, "LogValue") != nil || methods.Lookup(nil, "Error") != nil {
		return false
	}

	source := ast.Unparen(field.value)

	call, isCall := source.(*ast.CallExpr)
	if isCall {
		source = ast.Unparen(call.Fun)
	}

	if sel, ok := source.(*ast.SelectorExpr); ok {
		source = sel.Sel
	}

	id, ok := source.(*ast.Ident)
	if !ok {
		return true
	}

	words := typeutil.Words(id.Name)

	return !slices.ContainsFunc(words, func(w string) bool { return slices.Contains(hides, w) }) &&
		(isCall || !slices.Contains(describes, words[len(words)-1]))
}

// slogFields extracts the fields logged by a log/slog function or Logger method.
func slogFields(info *types.Info, fn *types.Func, call *ast.CallExpr) []logField {
	if typeutil.IsFunc(fn, "log/slog", "Any") || typeutil.IsFunc(fn, "log/slog", "String") {
		if len(call.Args) == 2 {
			return []logField{{call.Args[0], call.Args[1]}}
		}

		return nil
	}

	isPkg := fn.Pkg() != nil && fn.Pkg().Path() == "log/slog"
	isLogger := typeutil.IsMethod(fn, "log/slog", "Logger", fn.Name())
	if !isPkg && !isLogger {
		return nil
	}

	var start int

	switch {
	case slices.Contains(kvFuncsNoCtx, fn.Name()):
		start = 1 // (msg, args...)
	case slices.Contains(kvFuncsWithCtx, fn.Name()):
		start = 2 // (ctx, msg, args...)
	case fn.Name() == "Log":
		start = 3 // (ctx, level, msg, args...)
	case fn.Name() == "With":
		start = 0 // (args...)
	case fn.Name() == "Group" && isPkg:
		start = 1 // (name, args...)
	default:
		return nil
	}

	if start >= len(call.Args) {
		return nil
	}

	// Walk slog alternating key-value pairs; slog.Attr arguments consume 1 slot
	// (their inner values are checked at the slog.Any/slog.String call site).
	var fields []logField

	args := call.Args[start:]
	for i := 0; i < len(args); {
		if typeutil.IsNamedType(info.TypeOf(args[i]), "log/slog", "Attr") {
			i++

			continue
		}

		if i+1 < len(args) {
			fields = append(fields, logField{args[i], args[i+1]})
		}

		i += 2
	}

	return fields
}

func checkLoggedValue(pass *analysis.Pass, expr ast.Expr) {
	if isUnsafeURLExpr(pass.TypesInfo, expr) {
		pass.Reportf(expr.Pos(), "logging raw URL or query string may leak tokens/credentials; log URL.Path instead")

		return
	}

	t := pass.TypesInfo.TypeOf(expr)
	if t == nil {
		return
	}

	if typeutil.IsNamedType(t, "net/http", "Header") {
		pass.Reportf(expr.Pos(), "logging net/http.Header may leak Authorization/Cookie headers; log specific safe header values instead")

		return
	}

	if isUnsafeStruct(t) {
		pass.Reportf(expr.Pos(), "logging struct %s directly may leak sensitive fields; implement slog.LogValuer or log explicit fields",
			types.TypeString(t, (*types.Package).Name))

		return
	}

	if item := itemType(t); item != nil && !hasMethod(t, "LogValue", "Error", "String") &&
		!hasMethod(item, "Error", "String") && holdsText(item) {
		pass.Reportf(expr.Pos(), "logging %s writes every field of each %s, and slog doesn't call LogValue inside a list or a map; log their IDs or a count",
			types.TypeString(t, (*types.Package).Name), types.TypeString(item, (*types.Package).Name))
	}
}

func isUnsafeURLExpr(info *types.Info, expr ast.Expr) bool {
	// A url.URL is a fmt.Stringer whose String keeps the userinfo password and
	// the query, a url.Userinfo's String keeps the password, and url.Values
	// is the query itself.
	t := info.TypeOf(expr)
	if typeutil.IsNamedOrPtr(t, "net/url", "URL") || typeutil.IsNamedOrPtr(t, "net/url", "Userinfo") ||
		typeutil.IsNamedOrPtr(t, "net/url", "Values") {
		return true
	}

	switch e := ast.Unparen(expr).(type) {
	case *ast.SelectorExpr:
		if e.Sel.Name == "RequestURI" && typeutil.IsNamedOrPtr(info.TypeOf(e.X), "net/http", "Request") {
			return true
		}

		if e.Sel.Name == "RawQuery" && typeutil.IsNamedOrPtr(info.TypeOf(e.X), "net/url", "URL") {
			return true
		}
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(info, e)
		// Redacted hides only the password, not the query.
		if typeutil.IsMethod(fn, "net/url", "URL", "String") || typeutil.IsMethod(fn, "net/url", "URL", "Redacted") ||
			typeutil.IsMethod(fn, "net/url", "Values", "Encode") {
			return true
		}
	}

	return false
}

func isUnsafeStruct(t types.Type) bool {
	if typeutil.IsNamedType(t, "log/slog", "Attr") || typeutil.IsNamedType(t, "log/slog", "Value") {
		return false
	}

	return !hasMethod(t, "LogValue", "Error", "String") && holdsText(t)
}

// itemType is what a list or a map holds, through any number of them, and nil
// for a type that is neither.
func itemType(t types.Type) types.Type {
	var item types.Type

	// A type can hold itself: type tree map[string]tree.
	for range 4 {
		switch u := t.Underlying().(type) {
		case *types.Slice:
			item = u.Elem()
		case *types.Array:
			item = u.Elem()
		case *types.Map:
			item = u.Elem()
		default:
			return item
		}

		t = item
	}

	return item
}

// holdsText says whether t is a struct, or a pointer to one, with a field that
// is more than a number or a flag, or that is named for a secret.
func holdsText(t types.Type) bool {
	base := types.Unalias(t)
	if ptr, ok := base.(*types.Pointer); ok {
		base = types.Unalias(ptr.Elem())
	}

	str, isStruct := base.Underlying().(*types.Struct)
	if !isStruct {
		return false
	}

	for field := range str.Fields() {
		basic, isBasic := field.Type().Underlying().(*types.Basic)
		if !isBasic || basic.Info()&(types.IsNumeric|types.IsBoolean) == 0 || sensitive.Secret(field.Name()) {
			return true
		}
	}

	return false
}

// hasMethod reports whether t (or *t) has one of the named methods.
func hasMethod(t types.Type, names ...string) bool {
	for _, candidate := range []types.Type{t, types.NewPointer(t)} {
		methods := types.NewMethodSet(candidate)
		if slices.ContainsFunc(names, func(name string) bool { return methods.Lookup(nil, name) != nil }) {
			return true
		}
	}

	return false
}
