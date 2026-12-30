// Package slogsafe reports structured-logging calls that risk leaking secrets
// or PII through log/slog:
//
//  1. Logging raw URLs or query parameters (r.URL, r.URL.String(),
//     r.URL.Redacted(), r.URL.RawQuery, r.URL.Query(), r.URL.User, r.Form,
//     r.Form.Encode(), r.RequestURI), which routinely carry tokens, OAuth
//     codes, signed parameters or a password. Log r.URL.Path instead.
//  2. Logging net/http.Header directly (leaks Authorization and Cookie headers).
//  3. Logging an http.Cookie, whose value is often the session itself, or
//     os.Environ(), which holds every secret of the process.
//  4. Logging a field named for a secret (password, access_token), or for the
//     hash of a password, which anyone can test guesses against. A value named
//     for one counts under any key, also through a variable (text := password),
//     and so does r.Header.Get("Authorization").
//  5. Logging a whole struct value that doesn't say how it is written: with
//     LogValue, Error, MarshalJSON, MarshalJSONTo or MarshalText. The JSON
//     handler never calls String, so a struct that has only that one passes
//     when JSON writes no text of it that is named for a secret. A struct of
//     numbers and flags passes.
//  6. Logging a list or a map of such structs. slog calls LogValue and Error
//     only on the value itself, so on the struct they don't help here.
//  7. Logging the whole body of a request, or what was decoded from it.
package slogsafe

import (
	"go/ast"
	"go/constant"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unsafe log/slog attribute values (raw URLs/queries, http.Header, raw structs).
var Analyzer = &analysis.Analyzer{
	Name:     "slogsafe",
	Doc:      "report log/slog calls logging raw URL queries, headers, cookies, the environment, or structs without LogValuer",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

var (
	kvFuncsNoCtx   = []string{"Debug", "Info", "Warn", "Error"}
	kvFuncsWithCtx = []string{"DebugContext", "InfoContext", "WarnContext", "ErrorContext"}
)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		from := sourcesOf(pass.TypesInfo, insp)

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			call, _ := n.(*ast.CallExpr)

			fn := typeutil.CalleeFunc(pass.TypesInfo, call)
			if fn == nil {
				return true
			}

			for _, field := range slogFields(pass.TypesInfo, fn, call) {
				checkField(pass, from, field)
			}

			return true
		})
	})
}

func checkField(pass *analysis.Pass, from sources, field logField) {
	name := secretIn(pass.TypesInfo, field)
	if name == "" {
		name = from.secretBehind(field.value)
	}

	if name != "" {
		if sensitive.PasswordHash(name) {
			pass.Reportf(field.value.Pos(), "logging the hash of a password; leave it out: whoever reads it can test guesses against it")
		} else {
			pass.Reportf(field.value.Pos(), "logging a field named for a secret; leave it out, or log a hash of it")
		}

		return
	}

	if from.isWholeBody(field.value) {
		pass.Reportf(field.value.Pos(), "logging the whole body of a request; it holds whatever was sent, a password included; log the fields you need")

		return
	}

	checkLoggedValue(pass, field.value)
}

// logField is a key and its value in a log/slog call.
type logField struct{ key, value ast.Expr }

// hides are words of a helper or a value that hides a secret: redact(token),
// maskedToken. masks are those that also hide a password: a hash of it can be
// guessed. describes are last words of a value that tells about a secret,
// and is not the secret: secret.Name.
var (
	hides     = []string{"redact", "redacted", "mask", "masked", "hash", "hashed", "digest", "sha256"}
	masks     = []string{"redact", "redacted", "mask", "masked"}
	describes = []string{"name", "id", "type", "kind"}
)

// secretIn returns the name of the secret that the field holds, or "": its key
// names one, and the value is text that may hold it: no constant, no number or
// flag, no error, no type with its own LogValue, and nothing that hides or only
// describes it.
func secretIn(info *types.Info, field logField) string {
	key := info.Types[field.key].Value
	if key == nil || key.Kind() != constant.String {
		return ""
	}

	name := constant.StringVal(key)
	if !namesSecret(name) {
		return ""
	}

	value := info.Types[field.value]
	if basic, ok := value.Type.Underlying().(*types.Basic); value.Value != nil || ok && basic.Info()&types.IsString == 0 {
		return ""
	}

	if typeutil.HasMethod(value.Type, "LogValue", "Error") {
		return ""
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
		return name
	}

	words, hiding := typeutil.Words(id.Name), hides
	if sensitive.PasswordHash(id.Name) {
		name = id.Name
	}

	if sensitive.PasswordHash(name) {
		hiding = masks
	}

	if slices.ContainsFunc(words, func(w string) bool { return slices.Contains(hiding, w) }) ||
		!isCall && slices.Contains(describes, words[len(words)-1]) {
		return ""
	}

	return name
}

// loginCode matches the words of a name that holds a code that signs someone in, or lets them pick a new password.
var loginCode = regexp.MustCompile(`(?:^| )(?:[ht]?otp|passcode|(?:[ht]?otp|one time|recovery|reset|two factor|verification) code)$`)

// validates matches the kit's own module, which reads and decodes a body in one call.
var validates = regexp.MustCompile(`^github\.com/WolfieLeader/coding-kit/kits/go/validate(?:/|$)`)

// openPEMs are words of a PEM that everyone may have.
var openPEMs = []string{"ca", "cert", "certificate", "chain", "crt", "csr", "public", "root"}

// namesSecret says whether something with this name holds a secret, the hash of
// a password, a code that signs someone in, or a key as PEM.
func namesSecret(name string) bool {
	words := typeutil.Words(name)
	isKeyPEM := len(words) > 1 && words[len(words)-1] == "pem" &&
		!slices.ContainsFunc(words, func(w string) bool { return slices.Contains(openPEMs, w) })

	return sensitive.Secret(name) || sensitive.PasswordHash(name) || isKeyPEM ||
		words[0] != "has" && words[0] != "is" && loginCode.MatchString(strings.Join(words, " "))
}

// sources says where the variables of a package get their values from.
type sources struct {
	info *types.Info
	// given holds what a variable is set to, when that happens once.
	given map[types.Object]ast.Expr
	// bodies holds the variables that last got the body of a request, or what was decoded from it.
	bodies map[types.Object]bool
}

func sourcesOf(info *types.Info, insp *inspector.Inspector) sources {
	from := sources{info, map[types.Object]ast.Expr{}, map[types.Object]bool{}}
	set := func(id *ast.Ident, values []ast.Expr, i, names int) {
		obj := info.ObjectOf(id)
		if obj == nil { // the blank identifier
			return
		}

		// What it held before is gone: body = redact(body).
		delete(from.given, obj)
		delete(from.bodies, obj)

		switch {
		case i == 0 && len(values) == 1 && from.readsBody(values[0]):
			from.bodies[obj] = true
		case info.Defs[id] != nil && len(values) == names:
			from.given[obj] = values[i]
		}
	}

	insp.Preorder([]ast.Node{(*ast.AssignStmt)(nil), (*ast.ValueSpec)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				if id, ok := ast.Unparen(to).(*ast.Ident); ok {
					set(id, n.Rhs, i, len(n.Lhs))
				}
			}
		case *ast.ValueSpec:
			for i, id := range n.Names {
				set(id, n.Values, i, len(n.Names))
			}
		case *ast.CallExpr:
			if obj := from.decoded(n); obj != nil {
				from.bodies[obj] = true
			}
		}
	})

	return from
}

// source follows variables and conversions: password for string(text) after text := password.
func (from sources) source(e ast.Expr) ast.Expr {
	for range 5 {
		e = ast.Unparen(e)
		if call, ok := e.(*ast.CallExpr); ok && len(call.Args) == 1 && from.info.Types[call.Fun].IsType() {
			e = call.Args[0]
		} else if id, ok := e.(*ast.Ident); ok && from.given[from.info.Uses[id]] != nil {
			e = from.given[from.info.Uses[id]]
		}
	}

	return ast.Unparen(e)
}

// readsBody reports io.ReadAll(r.Body), also with a limit around the body, dec.ReadValue() of a decoder that reads
// one, and what the kit's validate returns for a request or its body.
func (from sources) readsBody(e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(from.info, call)
	isValidate := fn != nil && fn.Pkg() != nil && validates.MatchString(fn.Pkg().Path())

	switch {
	case typeutil.IsFunc(fn, "io", "ReadAll"):
		return from.mentionsBody(call)
	case typeutil.IsMethod(fn, "encoding/json/jsontext", "Decoder", "ReadValue"):
		sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr)

		return isMethod && from.mentionsBody(from.source(sel.X))
	case isValidate && fn.Name() == "Decode":
		return true
	case isValidate && strings.HasPrefix(fn.Name(), "Parse"):
		return slices.ContainsFunc(call.Args, from.isBody)
	}

	return false
}

// mentionsBody says whether n reads the Body of a request. The one of a response is another server's.
func (from sources) mentionsBody(n ast.Node) bool {
	for part := range ast.Preorder(n) {
		sel, ok := part.(*ast.SelectorExpr)
		if ok && sel.Sel.Name == "Body" && typeutil.IsNamedOrPtr(from.info.TypeOf(sel.X), "net/http", "Request") {
			return true
		}
	}

	return false
}

// decoded returns order for json.Unmarshal(body, &order), json.NewDecoder(r.Body).Decode(&order), and their like in
// encoding/json/v2, which take options after it.
func (from sources) decoded(call *ast.CallExpr) types.Object {
	fn := typeutil.CalleeFunc(from.info, call)

	isBody, into := false, len(call.Args)-1

	switch {
	case typeutil.IsFunc(fn, "encoding/json/v2", "Unmarshal"):
		isBody, into = from.isBody(call.Args[0]), 1
	case typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalRead"), typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalDecode"):
		isBody, into = from.mentionsBody(from.source(call.Args[0])), 1
	case typeutil.IsFunc(fn, "encoding/json", "Unmarshal"):
		isBody = from.isBody(call.Args[0])
	case typeutil.IsMethod(fn, "encoding/json", "Decoder", "Decode"):
		sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr)
		isBody = isMethod && from.mentionsBody(from.source(sel.X))
	}

	if !isBody || into >= len(call.Args) {
		return nil
	}

	address, _ := ast.Unparen(call.Args[into]).(*ast.UnaryExpr)
	if address == nil {
		return nil
	}

	id, _ := ast.Unparen(address.X).(*ast.Ident)

	return from.info.Uses[id]
}

func (from sources) isBody(e ast.Expr) bool {
	id, ok := from.source(e).(*ast.Ident)

	return ok && from.bodies[from.info.Uses[id]]
}

// isWholeBody reports a body, and what it was decoded into: a map or an any. A
// number is one field, and a struct is checked by its fields.
func (from sources) isWholeBody(e ast.Expr) bool {
	t := from.info.TypeOf(e)
	if !from.isBody(e) || typeutil.HasMethod(t, "LogValue") {
		return false
	}

	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&types.IsString != 0
	case *types.Struct, *types.Pointer:
		return false
	}

	return true
}

// text returns the constant text of e, or "".
func (from sources) text(e ast.Expr) string {
	if value := from.info.Types[e].Value; value != nil {
		return constant.StringVal(value)
	}

	return ""
}

// secretBehind returns the name of the secret that the value is, whatever its
// key says, or "". A bare token can be one of a text, or of a page.
func (from sources) secretBehind(value ast.Expr) string {
	t := from.info.TypeOf(value)
	if from.info.Types[value].Value != nil || !typeutil.IsText(t) || typeutil.HasMethod(t, "LogValue", "Error") {
		return ""
	}

	var name string

	switch e := from.source(value).(type) {
	case *ast.Ident:
		name = e.Name
	case *ast.SelectorExpr:
		name = e.Sel.Name
	case *ast.CallExpr:
		if typeutil.IsMethod(typeutil.CalleeFunc(from.info, e), "net/http", "Header", "Get") {
			name = from.text(e.Args[0])
		}
	case *ast.IndexExpr:
		// r.Header["Authorization"][0]
		values, ok := from.source(e.X).(*ast.IndexExpr)
		if ok && typeutil.IsNamedType(from.info.TypeOf(values.X), "net/http", "Header") {
			name = from.text(values.Index)
		}
	}

	words := typeutil.Words(name)
	if strings.EqualFold(name, "token") || !namesSecret(name) || slices.ContainsFunc(words, func(w string) bool { return slices.Contains(masks, w) }) {
		return ""
	}

	return name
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

	if readsEnviron(pass.TypesInfo, expr) {
		pass.Reportf(expr.Pos(), "logging every variable of the environment writes each secret in it; log the settings you need by name")

		return
	}

	if holdsCookie(pass.TypesInfo, expr) {
		pass.Reportf(expr.Pos(), "logging an http.Cookie writes its value, which can be the session itself; log its Name")

		return
	}

	t := pass.TypesInfo.TypeOf(expr)
	if typeutil.IsNamedType(t, "net/http", "Header") {
		pass.Reportf(expr.Pos(), "logging net/http.Header may leak Authorization/Cookie headers; log specific safe header values instead")

		return
	}

	if isUnsafeStruct(t) {
		pass.Reportf(expr.Pos(), "logging struct %s directly may leak sensitive fields; implement slog.LogValuer or log explicit fields (the JSON handler never calls String)",
			types.TypeString(t, (*types.Package).Name))

		return
	}

	if item, isAddressable := itemType(t); item != nil && !saysItself(t) && !typeutil.WritesOwnJSON(item, isAddressable) && holdsText(item) {
		pass.Reportf(expr.Pos(), "logging %s writes every field of each %s, and slog doesn't call LogValue inside a list or a map; log their IDs or a count",
			types.TypeString(t, (*types.Package).Name), types.TypeString(item, (*types.Package).Name))
	}
}

// readsEnviron reports os.Environ(), also joined into one text.
func readsEnviron(info *types.Info, expr ast.Expr) bool {
	call, ok := ast.Unparen(expr).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(info, call)

	return typeutil.IsFunc(fn, "os", "Environ") || typeutil.IsFunc(fn, "strings", "Join") && readsEnviron(info, call.Args[0])
}

// holdsCookie reports a cookie, a list of them, and cookie.String().
func holdsCookie(info *types.Info, expr ast.Expr) bool {
	t := info.TypeOf(expr)
	if item, _ := itemType(t); item != nil {
		t = item
	}

	if typeutil.IsNamedOrPtr(t, "net/http", "Cookie") {
		return true
	}

	call, ok := ast.Unparen(expr).(*ast.CallExpr)

	return ok && typeutil.IsMethod(typeutil.CalleeFunc(info, call), "net/http", "Cookie", "String")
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

func isUnsafeStruct(t types.Type) bool { return !saysItself(t) && holdsText(t) }

// saysItself reports a value that slog's JSON handler asks what to write.
func saysItself(t types.Type) bool {
	return typeutil.HasMethod(t, "LogValue", "Error") || typeutil.HasMethod(t, typeutil.OwnJSON...)
}

// itemType is what a list or a map holds, through any number of them, and nil
// for a type that is neither. JSON can take the address of what a slice holds,
// and not of what a map holds.
func itemType(t types.Type) (item types.Type, isAddressable bool) {
	// A type can hold itself: type tree map[string]tree.
	for range 4 {
		switch u := t.Underlying().(type) {
		case *types.Slice:
			item, isAddressable = u.Elem(), true
		case *types.Array:
			item = u.Elem()
		case *types.Map:
			item, isAddressable = u.Elem(), false
		default:
			return item, isAddressable
		}

		t = item
	}

	return item, isAddressable
}

// holdsText says whether t is a struct, or a pointer to one, with a field that
// is more than numbers, flags and times, or that is named for a secret. With a String
// method, which the text handler calls, only a secret that JSON writes counts.
func holdsText(t types.Type) bool {
	base := types.Unalias(t)
	if ptr, ok := base.(*types.Pointer); ok {
		base = types.Unalias(ptr.Elem())
	}

	if _, isStruct := base.Underlying().(*types.Struct); !isStruct {
		return false
	}

	if typeutil.HasMethod(t, "String") {
		return showsSecret(t, map[types.Type]bool{})
	}

	return !isPlain(base, map[types.Type]bool{})
}

// isPlain says whether t holds numbers, flags and times only, at any depth, and none named for a secret.
func isPlain(t types.Type, seen map[types.Type]bool) bool {
	if seen[t] || typeutil.IsNamedType(t, "time", "Time") {
		return true
	}

	if len(seen) > typeutil.MaxTypes {
		return false
	}

	seen[t] = true

	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&(types.IsNumeric|types.IsBoolean) != 0
	case *types.Pointer:
		return isPlain(u.Elem(), seen)
	case *types.Slice:
		return !isByte(u.Elem()) && isPlain(u.Elem(), seen)
	case *types.Array:
		return !isByte(u.Elem()) && isPlain(u.Elem(), seen)
	case *types.Struct:
		for field := range u.Fields() {
			if sensitive.Secret(field.Name()) || !isPlain(field.Type(), seen) {
				return false
			}
		}

		return true
	}

	return false
}

// isByte reports a part of a text or a key.
func isByte(t types.Type) bool {
	basic, ok := t.Underlying().(*types.Basic)

	return ok && basic.Kind() == types.Byte
}

// showsSecret says whether JSON writes a text that is named for a secret, at any depth in t.
func showsSecret(t types.Type, seen map[types.Type]bool) bool {
	if seen[t] || len(seen) > typeutil.MaxTypes || len(seen) > 0 && typeutil.WritesOwnJSON(t, true) {
		return false
	}

	seen[t] = true

	switch u := t.Underlying().(type) {
	case *types.Pointer:
		return showsSecret(u.Elem(), seen)
	case *types.Slice:
		return showsSecret(u.Elem(), seen)
	case *types.Array:
		return showsSecret(u.Elem(), seen)
	case *types.Map:
		return showsSecret(u.Elem(), seen)
	case *types.Struct:
		return slices.ContainsFunc(typeutil.JSONFields(u), func(field typeutil.JSONField) bool {
			isSecret := slices.ContainsFunc([]string{field.Name, field.Var.Name()}, func(name string) bool {
				return sensitive.Secret(name) || sensitive.PasswordHash(name)
			})

			return isSecret && typeutil.IsText(field.Var.Type()) && !typeutil.WritesOwnJSON(field.Var.Type(), true) ||
				showsSecret(field.Var.Type(), seen)
		})
	}

	return false
}
