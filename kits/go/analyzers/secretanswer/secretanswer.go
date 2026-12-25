// Package secretanswer reports a secret that an HTTP answer gives to whoever
// asks:
//
//  1. JSON with a password in it, or the hash of one: a struct field that is
//     named for it, at any depth, and has no `json:"-"`.
//  2. Plain text that is a token or a key and nothing else, such as
//     fmt.Fprint(w, accessToken), and any text with a password in it.
//
// {"access_token": "..."} passes on purpose: an endpoint may hand its owner a
// new token, and the name in the answer says that it means to. A password and
// its hash go back to nobody.
//
// Only what surely goes to an http.ResponseWriter counts: written to it, to a
// writer or an encoder made for it, or through a function of the same package.
// gosec's G117 has the field Password in encoding/json, and not in
// encoding/json/v2, and it doesn't know password_hash in either.
package secretanswer

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports a secret in an HTTP answer.
var Analyzer = &analysis.Analyzer{
	Name: "secretanswer",
	Doc:  "report a password, its hash or a bare token in what is written to an http.ResponseWriter",
	Run:  run,
}

const (
	jsonV1 = "encoding/json"
	jsonV2 = "encoding/json/v2"

	// maxDepth ends a variable that is made of itself.
	maxDepth = 8
)

var (
	// onlyValue is a format that writes the value and nothing beside it.
	onlyValue = regexp.MustCompile(`^\s*%[+#]?[qsvxX]\s*$`)
	// hides are words of a function that leaves no secret in what it returns, or in its receiver.
	hides = regexp.MustCompile(`^(?:clear(?:ed)?|hid(?:e|den)|mask(?:ed)?|omit|public|redact(?:ed)?|saniti[sz]ed?|scrub(?:bed)?|strip(?:ped)?|without)$`)
	// about are words of what tells about a password: the errors of a form, the links of a page.
	about = regexp.MustCompile(`^(?:err|error|failure|hint|issue|label|link|message|msg|placeholder|problem|url|validation)s?$`)
	// forThePage are words of a secret that is made to be sent: a CSRF token goes back in the next request.
	forThePage = []string{"csrf", "nosurf", "public", "publishable", "xsrf"}
)

type kind int

const (
	text  kind = iota // the whole answer, or a value that is written as it is
	named             // text beside other text, which says what it is
	asV1              // a value that encoding/json writes
	asV2              // a value that encoding/json/v2 writes
)

// sink is a value that a call writes into the answer.
type sink struct {
	value ast.Expr
	kind  kind
}

// param is a parameter that a function writes into the answer.
type param struct {
	index int
	kind  kind
}

type checker struct {
	pass *analysis.Pass
	// helpers are the functions of the package that write a parameter into the answer.
	helpers map[*types.Func][]param
}

func run(pass *analysis.Pass) (any, error) {
	c := &checker{pass, map[*types.Func][]param{}}

	var scopes []*httpreq.Scope
	httpreq.Decls(pass, func(s *httpreq.Scope) { scopes = append(scopes, s) })

	// A helper can call another one that stands below it.
	for isNew := true; isNew; {
		isNew = false
		for _, s := range scopes {
			isNew = c.readHelper(s) || isNew
		}
	}

	for _, s := range scopes {
		for call, fn := range s.Calls {
			for _, sent := range c.sinks(s, call, fn) {
				c.check(s, call, sent)
			}
		}
	}

	return nil, nil
}

// readHelper notes func writeJSON(w http.ResponseWriter, v any), which writes v,
// and reports whether it was new.
func (c *checker) readHelper(s *httpreq.Scope) bool {
	decl, ok := s.Decl.(*ast.FuncDecl)
	if !ok {
		return false
	}

	fn, ok := s.Info.Defs[decl.Name].(*types.Func)
	if !ok || fn.Signature().Variadic() {
		return false
	}

	before := len(c.helpers[fn])

	for call, callee := range s.Calls {
		for _, sent := range c.sinks(s, call, callee) {
			value, as := c.written(s, sent)
			for i := range fn.Signature().Params().Len() {
				if p := (param{i, as}); s.Var(value) == fn.Signature().Params().At(i) && !slices.Contains(c.helpers[fn], p) {
					c.helpers[fn] = append(c.helpers[fn], p)
				}
			}
		}
	}

	return len(c.helpers[fn]) > before
}

// sinks returns what call writes into the answer.
func (c *checker) sinks(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) []sink {
	args := call.Args
	// What is written to: the w of w.Write(data) and of fmt.Fprint(w, name).
	var to ast.Expr
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fn.Signature().Recv() != nil {
		to = sel.X
	} else if len(args) > 0 {
		to = args[0]
	}

	isEncode := typeutil.IsMethod(fn, jsonV1, "Encoder", "Encode")
	isWrite := fn.Signature().Recv() != nil && len(args) == 1 && (fn.Name() == "Write" || fn.Name() == "WriteString")

	switch {
	case isEncode && isAnswer(s, to, 0):
		return []sink{{args[0], asV1}}
	case isWrite && isAnswer(s, to, 0):
		return []sink{{args[0], text}}
	case typeutil.IsFunc(fn, "io", "WriteString") && isAnswer(s, to, 0):
		return []sink{{args[1], text}}
	case (typeutil.IsFunc(fn, jsonV2, "MarshalWrite") || typeutil.IsFunc(fn, jsonV2, "MarshalEncode")) && isAnswer(s, to, 0):
		return []sink{{args[1], asV2}}
	case (typeutil.IsFunc(fn, "fmt", "Fprint") || typeutil.IsFunc(fn, "fmt", "Fprintln")) && isAnswer(s, to, 0):
		return printed(args[1:], len(args) == 2)
	case typeutil.IsFunc(fn, "fmt", "Fprintf") && isAnswer(s, to, 0):
		return printed(args[2:], onlyValue.MatchString(s.Text(args[1])))
	}

	var sent []sink
	for _, p := range c.helpers[fn.Origin()] {
		sent = append(sent, sink{args[p.index], p.kind})
	}

	return sent
}

func printed(args []ast.Expr, isWhole bool) []sink {
	as := named
	if isWhole {
		as = text
	}

	sent := make([]sink, len(args))
	for i, arg := range args {
		sent[i] = sink{arg, as}
	}

	return sent
}

// isAnswer reports an http.ResponseWriter, a type of the program or a router
// that is one, and what was made for one: gzip.NewWriter(w), json.NewEncoder(w).
func isAnswer(s *httpreq.Scope, e ast.Expr, depth int) bool {
	t := s.Info.TypeOf(e)
	if typeutil.HasMethod(t, "WriteHeader") && typeutil.HasMethod(t, "Header") {
		return true
	}

	held := s.Held(e)
	if len(held) != 1 || depth > maxDepth {
		return false
	}

	call, ok := ast.Unparen(held[0]).(*ast.CallExpr)
	if !ok || len(call.Args) == 0 {
		return false
	}

	fn := typeutil.CalleeFunc(s.Info, call)

	return fn != nil && strings.HasPrefix(fn.Name(), "New") && isAnswer(s, call.Args[0], depth+1)
}

// written returns what stands behind a text: accessToken in []byte(accessToken),
// and user, as JSON, in the data that json.Marshal(user) gave.
func (c *checker) written(s *httpreq.Scope, sent sink) (ast.Expr, kind) {
	value := ast.Unparen(sent.value)
	if sent.kind == asV1 || sent.kind == asV2 {
		return value, sent.kind
	}

	for range maxDepth {
		held := s.Held(value)
		if len(held) == 1 {
			if data, as := marshaled(s.Info, held[0]); data != nil {
				return data, as
			}
		}

		if call, ok := value.(*ast.CallExpr); ok && s.Info.Types[call.Fun].IsType() {
			value = ast.Unparen(call.Args[0])

			continue
		}

		// The i of for i := range password is a number.
		basic, isBasic := typeutil.Under[*types.Basic](s.Info.TypeOf(value))
		if len(held) != 1 || isBasic && basic.Info()&types.IsString == 0 || c.nameOf(value) != "" {
			break
		}

		value = ast.Unparen(held[0])
	}

	return value, sent.kind
}

// marshaled returns user of json.Marshal(user), and nil for another expression.
func marshaled(info *types.Info, e ast.Expr) (ast.Expr, kind) {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok || len(call.Args) == 0 {
		return nil, text
	}

	fn := typeutil.CalleeFunc(info, call)

	switch {
	case typeutil.IsFunc(fn, jsonV2, "Marshal"):
		return call.Args[0], asV2
	case typeutil.IsFunc(fn, jsonV1, "Marshal") || typeutil.IsFunc(fn, jsonV1, "MarshalIndent"):
		return call.Args[0], asV1
	}

	return nil, text
}

func (c *checker) check(s *httpreq.Scope, call *ast.CallExpr, sent sink) {
	value, as := c.written(s, sent)

	if as == asV1 || as == asV2 {
		a := &answer{s, call, as, map[*types.Var]bool{}}
		if field := a.fieldOf(value, false); field != "" && !a.isCleared(field) {
			c.pass.Reportf(sent.value.Pos(), "the answer sends the field %s to whoever asks: tag it `json:\"-\"`, "+
				"or write a struct with only the fields that the caller needs", field)
		}

		return
	}

	for _, part := range parts(s.Info, value) {
		name, t := c.nameOf(part), s.Info.TypeOf(part)

		switch {
		// A type with a String of its own may hide the secret.
		case name == "" || !typeutil.IsText(t) || typeutil.HasMethod(t, "String") || isWrittenOut(s, part):
		case isPassword(name):
			c.pass.Reportf(sent.value.Pos(), "the answer sends %s to whoever asks: leave it out", name)
		case as == text && part == value && sensitive.Secret(name) && !isForThePage(s, part, name) && !isStreamed(s, part, name):
			c.pass.Reportf(sent.value.Pos(), "%s is the whole answer, and nothing in it says that the caller should get it: "+
				"leave it out, or send it to its owner as a named field of JSON", name)
		}
	}
}

// parts returns a, b and c of a + b + c, and of fmt.Sprint(a, b, c).
func parts(info *types.Info, e ast.Expr) []ast.Expr {
	e = ast.Unparen(e)

	var inside []ast.Expr

	switch e := e.(type) {
	case *ast.BinaryExpr:
		if e.Op == token.ADD {
			inside = []ast.Expr{e.X, e.Y}
		}
	case *ast.CallExpr:
		if fn := typeutil.CalleeFunc(info, e); fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "fmt" && strings.HasPrefix(fn.Name(), "Sprint") {
			inside = e.Args
		}
	}

	if inside == nil {
		return []ast.Expr{e}
	}

	var all []ast.Expr
	for _, part := range inside {
		all = append(all, parts(info, part)...)
	}

	return all
}

// nameOf returns the name of a variable or a field, when it is one of a secret.
// Neither secret["username"] nor errs.Password is one.
func (c *checker) nameOf(e ast.Expr) string {
	switch e := ast.Unparen(e).(type) {
	case *ast.IndexExpr:
		return ""
	case *ast.SelectorExpr:
		if of := typeutil.UsedIdent(e.X); of != nil && isAbout(of.Name) || isAbout(typeName(c.pass.TypesInfo.TypeOf(e.X))) {
			return ""
		}
	}

	id := typeutil.UsedIdent(e)
	if id == nil || !sensitive.Secret(id.Name) && !isPassword(id.Name) {
		return ""
	}

	if _, ok := c.pass.TypesInfo.Uses[id].(*types.Var); !ok {
		return ""
	}

	return id.Name
}

func isPassword(name string) bool { return sensitive.Password(name) || sensitive.PasswordHash(name) }

func hasWord(name string, words *regexp.Regexp) bool {
	return slices.ContainsFunc(typeutil.Words(name), words.MatchString)
}

func isAbout(name string) bool { return hasWord(name, about) }

// typeName returns User for User and *User, and "" for a type without a name.
func typeName(t types.Type) string {
	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	if of, ok := types.Unalias(t).(*types.Named); ok {
		return of.Obj().Name()
	}

	return ""
}

// isWrittenOut reports a value that the code itself holds, as "********".
func isWrittenOut(s *httpreq.Scope, e ast.Expr) bool {
	isConstant := func(e ast.Expr) bool { return s.Info.Types[e].Value != nil || s.Info.Types[e].IsNil() }

	return isConstant(e) || s.Var(e) != nil && s.Always(e, isConstant)
}

func isForThePage(s *httpreq.Scope, e ast.Expr, name string) bool {
	isOne := func(name string) bool {
		return slices.ContainsFunc(typeutil.Words(name), func(word string) bool { return slices.Contains(forThePage, word) })
	}

	return isOne(name) || slices.ContainsFunc(s.Held(e), func(held ast.Expr) bool {
		for n := range ast.Preorder(held) {
			if id, ok := n.(*ast.Ident); ok && isOne(id.Name) {
				return true
			}
		}

		return false
	})
}

// isStreamed reports a token of a language model: one of a loop or a channel, or
// what a callback gets, with no more of a name than token.
func isStreamed(s *httpreq.Scope, e ast.Expr, name string) bool {
	v := s.Var(e)
	if v == nil || !strings.EqualFold(name, "token") {
		return false
	}

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.RangeStmt:
			if n.Key != nil && s.Var(n.Key) == v || n.Value != nil && s.Var(n.Value) == v {
				return true
			}
		case *ast.FuncLit:
			sig, ok := s.Info.TypeOf(n).(*types.Signature)
			if ok && slices.Contains(slices.Collect(sig.Params().Variables()), v) {
				return true
			}
		}
	}

	return slices.ContainsFunc(s.Held(e), func(held ast.Expr) bool {
		from, ok := ast.Unparen(held).(*ast.UnaryExpr)

		return ok && from.Op == token.ARROW
	})
}

// answer is one call that writes JSON into the answer.
type answer struct {
	*httpreq.Scope
	call *ast.CallExpr
	as   kind
	// seen are the variables on the way: one can be made of itself.
	seen map[*types.Var]bool
}

// fieldOf returns the field with a password that JSON writes for e, or "".
func (a *answer) fieldOf(e ast.Expr, isAddressable bool) string {
	e = ast.Unparen(e)
	if hidesSecret(e) {
		return ""
	}

	if addr, ok := e.(*ast.UnaryExpr); ok && addr.Op == token.AND {
		e, isAddressable = ast.Unparen(addr.X), true
	}

	t := a.Info.TypeOf(e)
	if t == nil || a.writesItself(t, isAddressable) {
		return ""
	}

	if v := a.Var(e); v != nil {
		if a.seen[v] { // the list of list = append(list, user)
			return ""
		}

		a.seen[v] = true
		field, isKnown := a.builtField(v)
		delete(a.seen, v)

		if isKnown {
			return field
		}
	}

	if call, ok := e.(*ast.CallExpr); ok {
		if made, isMade := a.madeOf(call); isMade {
			for _, part := range made {
				if field := a.fieldOf(part, true); field != "" {
					return field
				}
			}

			return ""
		}
	}

	list, isList := e.(*ast.CompositeLit)
	if !isList {
		return a.fieldIn(t, isAddressable)
	}

	str := structOf(t)
	for i, item := range list.Elts {
		pair, isPair := item.(*ast.KeyValueExpr)
		if isPair {
			item = pair.Value
		}

		field := ""

		switch {
		case str == nil:
			field = a.fieldOf(item, true)
		case isPair:
			field = a.fieldGiven(str, a.Var(pair.Key), item)
		default:
			field = a.fieldGiven(str, str.Field(i), item)
		}

		if field != "" {
			return field
		}
	}

	return ""
}

// madeOf returns the arguments of append, none for make and new, and false for another call.
func (a *answer) madeOf(call *ast.CallExpr) (parts []ast.Expr, isMade bool) {
	name := typeutil.UsedIdent(call.Fun)
	if name == nil {
		return nil, false
	}

	switch a.Info.Uses[name] {
	case types.Universe.Lookup("append"):
		return call.Args, true
	case types.Universe.Lookup("make"), types.Universe.Lookup("new"):
		return nil, true
	}

	return nil, false
}

// fieldGiven returns the field with a password that JSON writes for value, when it
// stands in a field of str.
func (a *answer) fieldGiven(str *types.Struct, to *types.Var, value ast.Expr) string {
	shown := typeutil.JSONFields(str)
	if i := slices.IndexFunc(shown, func(field typeutil.JSONField) bool { return field.Var == to }); i >= 0 {
		if isWrittenOut(a.Scope, value) || isAbout(to.Name()) {
			return ""
		}

		if a.isLeak(shown[i], false) {
			if hidesSecret(value) {
				return ""
			}

			return to.Name()
		}

		return a.fieldOf(value, true)
	}

	// What an embedded struct shows, the struct around it can hide.
	field := ""
	if to.Embedded() {
		field = a.fieldOf(value, true)
	}

	if !slices.ContainsFunc(shown, func(one typeutil.JSONField) bool { return one.Var.Name() == field && a.isLeak(one, false) }) {
		return ""
	}

	return field
}

// builtField returns the field with a password in what this function put in v before
// the call, and false when something else can fill v, such as rows.Scan(&v.ID).
func (a *answer) builtField(v *types.Var) (field string, isKnown bool) {
	isKnown = true

	note := func(found string) {
		if field == "" {
			field = found
		}
	}

	ast.PreorderStack(a.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
		if n.Pos() >= a.call.Pos() || !isKnown {
			return false
		}

		id, ok := n.(*ast.Ident)
		if !ok || a.Info.ObjectOf(id) != v {
			return true
		}

		// The whole of v.Rows[0].ID, and what stands around it.
		used, around := ast.Expr(id), stack[len(stack)-1]
		for _, up := range slices.Backward(stack[:len(stack)-1]) {
			outer, isExpr := around.(ast.Expr)
			if !isExpr || !isPartOf(outer, used) {
				break
			}

			used, around = outer, up
		}

		switch at := around.(type) {
		case *ast.AssignStmt:
			i := slices.Index(at.Lhs, used)
			if i < 0 {
				isKnown = !isPointer(a.Info.TypeOf(used))
			} else if len(at.Lhs) != len(at.Rhs) {
				isKnown = false
			} else {
				note(a.fieldPut(used, at.Rhs[i]))
			}
		case *ast.ValueSpec:
			i := slices.Index(at.Names, id)
			if i < 0 {
				isKnown = !isPointer(a.Info.TypeOf(used))
			} else if len(at.Values) == len(at.Names) {
				note(a.fieldOf(at.Values[i], true))
			} else {
				isKnown = len(at.Values) == 0
			}
		case *ast.CallExpr:
			isKnown = !isPointer(a.Info.TypeOf(used)) && !a.isPointerMethod(used)
		case *ast.UnaryExpr:
			isKnown = at.Op != token.AND
		case *ast.Field, *ast.RangeStmt, *ast.CompositeLit, *ast.KeyValueExpr, *ast.ReturnStmt:
			isKnown = !a.isGiven(around, id) && !isPointer(a.Info.TypeOf(used))
		}

		return true
	})

	return field, isKnown && a.Decl.Pos() <= v.Pos() && v.Pos() < a.Decl.End()
}

// isGiven reports the name of a parameter, and of what a loop gives.
func (a *answer) isGiven(around ast.Node, id *ast.Ident) bool {
	_, isParam := around.(*ast.Field)
	loop, isLoop := around.(*ast.RangeStmt)

	return isParam || isLoop && (loop.Key == id || loop.Value == id)
}

// fieldPut returns the field with a password that value brings into to, which is
// the variable, a field of it or something deeper.
func (a *answer) fieldPut(to, value ast.Expr) string {
	sel, ok := to.(*ast.SelectorExpr)
	if !ok {
		return a.fieldOf(value, true)
	}

	str, field := structOf(a.Info.TypeOf(sel.X)), a.Var(sel.Sel)
	if str == nil || field == nil {
		return ""
	}

	if slices.Contains(slices.Collect(str.Fields()), field) {
		return a.fieldGiven(str, field, value)
	}

	// One of an embedded struct.
	for _, one := range typeutil.JSONFields(str) {
		if one.Var == field {
			return a.fieldGiven(types.NewStruct([]*types.Var{field}, []string{`json:"` + one.Name + `"`}), field, value)
		}
	}

	return ""
}

// isPartOf reports x.f, x[i], *x and (x) for x.
func isPartOf(outer, x ast.Expr) bool {
	switch outer := outer.(type) {
	case *ast.SelectorExpr:
		return outer.X == x
	case *ast.IndexExpr:
		return outer.X == x
	case *ast.StarExpr, *ast.ParenExpr:
		return true
	}

	return false
}

func isPointer(t types.Type) bool {
	_, ok := typeutil.Under[*types.Pointer](t)

	return ok
}

// isPointerMethod reports user.Load, which can change user.
func (a *answer) isPointerMethod(e ast.Expr) bool {
	sel, ok := e.(*ast.SelectorExpr)
	if !ok {
		return false
	}

	fn, ok := a.Info.Uses[sel.Sel].(*types.Func)

	return ok && fn.Signature().Recv() != nil && isPointer(fn.Signature().Recv().Type())
}

// structOf returns the struct of User and *User, or nil.
func structOf(t types.Type) *types.Struct {
	if ptr, ok := typeutil.Under[*types.Pointer](t); ok {
		t = ptr.Elem()
	}

	str, _ := typeutil.Under[*types.Struct](t)

	return str
}

// writesItself reports a type that decides what JSON shows of it. Only
// encoding/json leaves a method out for a value that has no address.
func (a *answer) writesItself(t types.Type, isAddressable bool) bool {
	return typeutil.WritesOwnJSON(t, isAddressable || a.as == asV2)
}

// fieldIn returns the field with a password that JSON writes for a value of type t, or "".
func (a *answer) fieldIn(t types.Type, isAddressable bool) string {
	type place struct {
		types.Type
		isAddressable bool
	}

	seen := map[place]bool{}

	var in func(t types.Type, isAddressable bool) string

	in = func(t types.Type, isAddressable bool) string {
		at := place{t, isAddressable}
		if t == nil || seen[at] || len(seen) > typeutil.MaxTypes || a.writesItself(t, isAddressable) || isAbout(typeName(t)) {
			return ""
		}

		seen[at] = true

		switch u := t.Underlying().(type) {
		case *types.Pointer:
			return in(u.Elem(), true)
		case *types.Slice:
			return in(u.Elem(), true)
		case *types.Array:
			return in(u.Elem(), isAddressable)
		case *types.Map:
			return in(u.Elem(), false)
		case *types.Struct:
			for _, field := range typeutil.JSONFields(u) {
				if a.isLeak(field, isAddressable) {
					return field.Var.Name()
				}

				if isAbout(field.Var.Name()) {
					continue
				}

				if found := in(field.Var.Type(), isAddressable); found != "" {
					return found
				}
			}
		}

		return ""
	}

	return in(t, isAddressable)
}

// isLeak reports a field with a password or its hash that JSON writes. gosec
// has the password that encoding/json writes.
func (a *answer) isLeak(field typeutil.JSONField, isAddressable bool) bool {
	if t := field.Var.Type(); !typeutil.IsText(t) || a.writesItself(t, isAddressable) {
		return false
	}

	isHash := sensitive.PasswordHash(field.Name) || sensitive.PasswordHash(field.Var.Name())

	return isHash || a.as == asV2 && (sensitive.Password(field.Name) || sensitive.Password(field.Var.Name()))
}

// hidesSecret reports mask(password) and user.Sanitized(), in place of the secret itself.
func hidesSecret(e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	name := typeutil.UsedIdent(call.Fun)

	return name != nil && hasWord(name.Name, hides)
}

// isCleared reports user.Password = "", account.Login = nil, user = sanitize(user)
// and user.Sanitize() before the answer is written.
func (a *answer) isCleared(field string) bool {
	// Whether e is the field, or holds it.
	hasField := func(e ast.Expr) bool {
		sel, ok := ast.Unparen(e).(*ast.SelectorExpr)

		return ok && sel.Sel.Name == field || a.fieldIn(a.Info.TypeOf(e), true) == field
	}

	for n := range ast.Preorder(a.Decl) {
		if n == nil || n.End() >= a.call.Pos() {
			continue
		}

		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				if len(n.Lhs) == len(n.Rhs) && (isWrittenOut(a.Scope, n.Rhs[i]) || hidesSecret(n.Rhs[i])) && hasField(to) {
					return true
				}
			}
		case *ast.CallExpr:
			if sel, ok := ast.Unparen(n.Fun).(*ast.SelectorExpr); ok && hasWord(sel.Sel.Name, hides) && hasField(sel.X) {
				return true
			}
		}
	}

	return false
}
