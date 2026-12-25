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
	// maxLeaks is how many fields with a password a value is asked for. One is enough
	// for a report, and the others count when the code clears the first.
	maxLeaks = 16
	// maxPath is how many steps to a password are kept. No code clears one deeper down.
	maxPath = 32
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
	// uses are the places of each variable in a declaration, in their order.
	uses map[*httpreq.Scope]map[*types.Var][]use
	// clears are what a declaration takes a secret out of, by the variable that holds it.
	clears map[*httpreq.Scope]map[*types.Var][]clearing
}

func run(pass *analysis.Pass) (any, error) {
	c := &checker{pass, map[*types.Func][]param{}, map[*httpreq.Scope]map[*types.Var][]use{}, map[*httpreq.Scope]map[*types.Var][]clearing{}}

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
			// A helper that takes a User is reported itself, or clears it.
			if (as == asV1 || as == asV2) && len(c.answer(s, call, as).leaksIn(s.Info.TypeOf(value), true)) > 0 {
				continue
			}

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

		// (*server).send(s, w, user) has its receiver before the arguments.
		if chosen := s.Info.Selections[sel]; chosen != nil && chosen.Kind() == types.MethodExpr {
			to, args = args[0], args[1:]
		}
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
		switch leaks := c.answer(s, call, as).leaksOf(value, false); {
		case len(leaks) == 0:
		case leaks[0].isKey:
			c.pass.Reportf(sent.value.Pos(), "the answer sends %s to whoever asks: leave it out", leaks[0].name)
		default:
			c.pass.Reportf(sent.value.Pos(), "the answer sends the field %s to whoever asks: tag it `json:\"-\"`, "+
				"or write a struct with only the fields that the caller needs", leaks[0].name)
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
	if _, isItem := ast.Unparen(e).(*ast.IndexExpr); isItem || isOfAbout(c.pass.TypesInfo, e) {
		return ""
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

// isOfAbout reports errs.Password and errs["password"].
func isOfAbout(info *types.Info, e ast.Expr) bool {
	var of ast.Expr

	switch e := ast.Unparen(e).(type) {
	case *ast.IndexExpr:
		of = e.X
	case *ast.SelectorExpr:
		of = e.X
	default:
		return false
	}

	name := typeutil.UsedIdent(of)

	return name != nil && isAbout(name.Name) || isAbout(typeName(info.TypeOf(of)))
}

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

// leak is a password that JSON writes.
type leak struct {
	name string
	// isKey is a key of a map, and not a field.
	isKey bool
	// path leads to it from the value: Login and Password of account.Login.Password.
	path []string
	// top is the field at the start of the path.
	top *types.Var
}

// under returns the leaks of a value as those of what holds it in the field or key step.
func under(step string, top *types.Var, leaks []leak) []leak {
	all := make([]leak, len(leaks))
	for i, one := range leaks {
		one.path, one.top = append([]string{step}, one.path[:min(len(one.path), maxPath-1)]...), top
		all[i] = one
	}

	return all
}

// add adds more to leaks, each once.
func add(leaks, more []leak) []leak {
	for _, one := range more {
		if len(leaks) >= maxLeaks {
			break
		}

		if !slices.ContainsFunc(leaks, func(other leak) bool { return slices.Equal(one.path, other.path) }) {
			leaks = append(leaks, one)
		}
	}

	return leaks
}

// use is one place of a variable: the whole of v.Rows[0].ID, and what stands around it.
type use struct {
	id     *ast.Ident
	used   ast.Expr
	around ast.Node
}

// clearing is a place that takes a secret out of a variable: of the field at path,
// and of all that is in it.
type clearing struct {
	end  token.Pos
	path []string
	// fields are the names of an embedded struct's fields, which stand beside those around it.
	fields []string
	// value is what users[i] = user puts there, which can still hold the secret.
	value ast.Expr
}

// answer is one call that writes JSON into the answer.
type answer struct {
	*httpreq.Scope
	call   *ast.CallExpr
	as     kind
	uses   map[*types.Var][]use
	clears map[*types.Var][]clearing
	// known holds what each variable was found to leak, so that no variable is
	// followed twice. One that is made of itself finds nothing there yet.
	known map[*types.Var][]leak
	// active are the variables that are being followed.
	active map[*types.Var]bool
	// clean says which values were found to hold no secret of their type.
	clean map[ast.Expr]bool
}

func (c *checker) answer(s *httpreq.Scope, call *ast.CallExpr, as kind) *answer {
	if c.uses[s] == nil {
		c.uses[s], c.clears[s] = usesIn(s), clearsIn(s)
	}

	return &answer{s, call, as, c.uses[s], c.clears[s], map[*types.Var][]leak{}, map[*types.Var]bool{}, map[ast.Expr]bool{}}
}

// leaksOf returns the passwords that JSON writes for e.
func (a *answer) leaksOf(e ast.Expr, isAddressable bool) []leak {
	e = ast.Unparen(e)
	if hidesSecret(e) {
		return nil
	}

	if addr, ok := e.(*ast.UnaryExpr); ok && addr.Op == token.AND {
		e, isAddressable = ast.Unparen(addr.X), true
	}

	t := a.Info.TypeOf(e)
	if t == nil || a.writesItself(t, isAddressable) {
		return nil
	}

	v := a.Var(e)
	if v == nil {
		return a.uncleared(e, a.leaksMade(e, t, isAddressable))
	}

	if leaks, isKnown := a.known[v]; isKnown {
		return leaks
	}

	a.known[v], a.active[v] = nil, true
	defer delete(a.active, v)

	leaks, isBuilt := a.leaksBuilt(v)
	if !isBuilt {
		leaks = a.leaksIn(t, isAddressable)
	}

	// The text under errs["password"] is about one.
	if isAbout(v.Name()) {
		leaks = slices.DeleteFunc(leaks, func(one leak) bool { return one.isKey })
	}

	a.known[v] = a.uncleared(e, leaks)

	return a.known[v]
}

// leaksMade returns the passwords in what e makes: a literal, append(list, user),
// or another expression of type t.
func (a *answer) leaksMade(e ast.Expr, t types.Type, isAddressable bool) []leak {
	var leaks []leak

	if call, ok := e.(*ast.CallExpr); ok {
		if made, isMade := a.madeOf(call); isMade {
			for _, part := range made {
				leaks = add(leaks, a.leaksOf(part, true))
			}

			return leaks
		}
	}

	list, isList := e.(*ast.CompositeLit)
	if !isList {
		return a.leaksIn(t, isAddressable)
	}

	str := structOf(t)
	for i, item := range list.Elts {
		pair, isPair := item.(*ast.KeyValueExpr)

		switch {
		case str != nil && isPair:
			leaks = add(leaks, a.leaksGiven(str, a.Var(pair.Key), pair.Value))
		case str != nil:
			leaks = add(leaks, a.leaksGiven(str, str.Field(i), item))
		case isPair:
			leaks = add(leaks, a.leaksUnder(a.Text(pair.Key), pair.Value))
		default:
			leaks = add(leaks, a.leaksOf(item, true))
		}
	}

	return leaks
}

// madeOf returns the arguments of append, none for make and new, and false for another call.
func (a *answer) madeOf(call *ast.CallExpr) (parts []ast.Expr, isMade bool) {
	switch builtin(a.Info, call) {
	case "append":
		return call.Args, true
	case "make", "new":
		return nil, true
	}

	return nil, false
}

// builtin returns the name of the function of Go itself that call calls, or "".
func builtin(info *types.Info, call *ast.CallExpr) string {
	id, ok := ast.Unparen(call.Fun).(*ast.Ident)
	if !ok {
		return ""
	}

	if _, ok = info.Uses[id].(*types.Builtin); !ok {
		return ""
	}

	return id.Name
}

// leaksUnder returns the passwords that JSON writes for value under a key of a map,
// which is "" when the code doesn't show it.
func (a *answer) leaksUnder(key string, value ast.Expr) []leak {
	switch {
	case key == "":
		return a.leaksOf(value, true)
	case isWrittenOut(a.Scope, value) || hidesSecret(value) || isAbout(key):
		return nil
	case !typeutil.IsText(a.Info.TypeOf(value)):
		return under(quoted(key), nil, a.leaksOf(value, true))
	}

	isHash := sensitive.PasswordHash(key)
	if !isHash && !(a.as == asV2 && sensitive.Password(key)) || isOfAbout(a.Info, value) {
		return nil
	}

	// {"password": err.Error()} says what is wrong with one.
	if call, ok := ast.Unparen(value).(*ast.CallExpr); ok && !isHash && !a.Info.Types[call.Fun].IsType() {
		return nil
	}

	return []leak{{key, true, []string{quoted(key)}, nil}}
}

// quoted returns a key as a step of a path. No field has a name like it.
func quoted(key string) string { return `"` + key }

// leaksGiven returns the passwords that JSON writes for value, when it stands in a
// field of str.
func (a *answer) leaksGiven(str *types.Struct, to *types.Var, value ast.Expr) []leak {
	shown := typeutil.JSONFields(str)
	if i := slices.IndexFunc(shown, func(field typeutil.JSONField) bool { return field.Var == to }); i >= 0 {
		switch {
		case isWrittenOut(a.Scope, value) || isAbout(to.Name()) || hidesSecret(value):
			return nil
		case a.isLeak(shown[i], false):
			return []leak{{to.Name(), false, []string{to.Name()}, to}}
		}

		return under(to.Name(), to, a.leaksOf(value, true))
	}

	if !to.Embedded() {
		return nil
	}

	// What an embedded struct shows, the struct around it can hide.
	return slices.DeleteFunc(slices.Clone(a.leaksOf(value, true)), func(one leak) bool {
		return !slices.ContainsFunc(shown, func(field typeutil.JSONField) bool { return field.Var == one.top })
	})
}

// usesIn returns the places of each variable in the declaration.
func usesIn(s *httpreq.Scope) map[*types.Var][]use {
	uses := map[*types.Var][]use{}

	ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
		id, ok := n.(*ast.Ident)
		if !ok {
			return true
		}

		v, ok := s.Info.ObjectOf(id).(*types.Var)
		if !ok {
			return true
		}

		used, around := ast.Expr(id), stack[len(stack)-1]
		for _, up := range slices.Backward(stack[:len(stack)-1]) {
			outer, isExpr := around.(ast.Expr)
			if !isExpr || !isPartOf(outer, used) {
				break
			}

			used, around = outer, up
		}

		uses[v] = append(uses[v], use{id, used, around})

		return true
	})

	return uses
}

// leaksBuilt returns the passwords in what this function put in v before the call,
// and false when something else can fill v, such as rows.Scan(&v.ID).
func (a *answer) leaksBuilt(v *types.Var) (leaks []leak, isKnown bool) {
	if v.Pos() < a.Decl.Pos() || a.Decl.End() <= v.Pos() {
		return nil, false
	}

	for _, one := range a.uses[v] {
		if one.id.Pos() >= a.call.Pos() {
			break
		}

		isShared := isPointer(a.Info.TypeOf(one.used))

		switch at := one.around.(type) {
		case *ast.AssignStmt:
			i := slices.Index(at.Lhs, one.used)

			switch {
			case i < 0 && isShared, i >= 0 && len(at.Lhs) != len(at.Rhs):
				return nil, false
			case i >= 0:
				leaks = add(leaks, a.leaksPut(one.used, at.Rhs[i]))
			}
		case *ast.ValueSpec:
			i := slices.Index(at.Names, one.id)

			switch {
			case i < 0 && isShared, i >= 0 && len(at.Values) > 0 && len(at.Values) != len(at.Names):
				return nil, false
			case i >= 0 && len(at.Values) > 0:
				leaks = add(leaks, a.leaksOf(at.Values[i], true))
			}
		case *ast.CallExpr:
			if isShared || a.isPointerMethod(one.used) {
				return nil, false
			}
		case *ast.UnaryExpr:
			if at.Op == token.AND {
				return nil, false
			}
		case *ast.Field, *ast.RangeStmt, *ast.CompositeLit, *ast.KeyValueExpr, *ast.ReturnStmt:
			if isShared || a.isGiven(at, one.id) {
				return nil, false
			}
		}
	}

	return leaks, true
}

// isGiven reports the name of a parameter, and of what a loop gives.
func (a *answer) isGiven(around ast.Node, id *ast.Ident) bool {
	_, isParam := around.(*ast.Field)
	loop, isLoop := around.(*ast.RangeStmt)

	return isParam || isLoop && (loop.Key == id || loop.Value == id)
}

// leaksPut returns the passwords that value brings into to, which is the variable,
// a field of it or something deeper.
func (a *answer) leaksPut(to, value ast.Expr) []leak {
	if item, ok := to.(*ast.IndexExpr); ok {
		return a.leaksUnder(a.Text(item.Index), value)
	}

	sel, ok := to.(*ast.SelectorExpr)
	if !ok {
		return a.leaksOf(value, true)
	}

	str, field := structOf(a.Info.TypeOf(sel.X)), a.Var(sel.Sel)
	if str == nil || field == nil {
		return nil
	}

	if slices.Contains(slices.Collect(str.Fields()), field) {
		return a.leaksGiven(str, field, value)
	}

	// One of an embedded struct.
	for _, one := range typeutil.JSONFields(str) {
		if one.Var == field {
			return a.leaksGiven(types.NewStruct([]*types.Var{field}, []string{`json:"` + one.Name + `"`}), field, value)
		}
	}

	return nil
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

// leaksIn returns the passwords that JSON writes for a value of type t.
func (a *answer) leaksIn(t types.Type, isAddressable bool) []leak {
	type place struct {
		types.Type
		isAddressable bool
	}

	// A type that holds itself finds nothing there yet.
	known := map[place][]leak{}

	var in func(t types.Type, isAddressable bool) []leak

	in = func(t types.Type, isAddressable bool) []leak {
		at := place{t, isAddressable}
		if leaks, isKnown := known[at]; isKnown {
			return leaks
		}

		if t == nil || len(known) > typeutil.MaxTypes || a.writesItself(t, isAddressable) || isAbout(typeName(t)) {
			return nil
		}

		known[at] = nil

		var leaks []leak

		switch u := t.Underlying().(type) {
		case *types.Pointer:
			leaks = in(u.Elem(), true)
		case *types.Slice:
			leaks = in(u.Elem(), true)
		case *types.Array:
			leaks = in(u.Elem(), isAddressable)
		case *types.Map:
			leaks = in(u.Elem(), false)
		case *types.Struct:
			for _, field := range typeutil.JSONFields(u) {
				name := field.Var.Name()

				switch {
				case a.isLeak(field, isAddressable):
					leaks = add(leaks, []leak{{name, false, []string{name}, field.Var}})
				case !isAbout(name):
					leaks = add(leaks, under(name, field.Var, in(field.Var.Type(), isAddressable)))
				}
			}
		}

		known[at] = leaks

		return leaks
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

// uncleared returns the leaks of e that the code doesn't clear before the answer is written.
func (a *answer) uncleared(e ast.Expr, leaks []leak) []leak {
	root, path := pathOf(a.Scope, e, 0)
	if root == nil || len(a.clears[root]) == 0 {
		return leaks
	}

	return slices.DeleteFunc(slices.Clone(leaks), func(one leak) bool {
		whole := slices.Concat(path, one.path)

		for i, cleared := range a.clears[root] {
			if cleared.end < a.call.Pos() && cleared.covers(whole) && (cleared.value == nil || a.isClean(cleared, a.clears[root][i+1:])) {
				return true
			}
		}

		return false
	})
}

// isClean reports user = User{ID: user.ID}, and users[i] = user after user.Password = "",
// when nothing later before the call takes its place.
func (a *answer) isClean(put clearing, later []clearing) bool {
	if slices.ContainsFunc(later, func(next clearing) bool {
		return next.value != nil && next.end < a.call.Pos() && slices.Equal(next.path, put.path)
	}) {
		return false
	}

	if isClean, isKnown := a.clean[put.value]; isKnown {
		return isClean
	}

	a.clean[put.value] = false
	if a.active[a.Var(put.value)] || len(a.leaksIn(a.Info.TypeOf(put.value), true)) == 0 {
		return false
	}

	a.clean[put.value] = len(a.leaksOf(put.value, true)) == 0

	return a.clean[put.value]
}

// covers reports whether what was cleared holds the secret at path. The code can
// clear byID["me"].Password where the path has only Password.
func (c clearing) covers(path []string) bool {
	for _, step := range c.path {
		switch {
		case len(path) > 0 && path[0] == step:
			path = path[1:]
		case !strings.HasPrefix(step, `"`) || len(path) > 0 && strings.HasPrefix(path[0], `"`):
			return false
		}
	}

	return c.fields == nil || len(path) > 0 && slices.Contains(c.fields, path[0])
}

// clearsIn returns what the declaration clears: user.Password = "", account.Login = nil,
// user = sanitize(user), user.Sanitize() and delete(user, "password").
func clearsIn(s *httpreq.Scope) map[*types.Var][]clearing {
	clears := map[*types.Var][]clearing{}

	note := func(at ast.Node, e, value ast.Expr, steps ...string) {
		root, path := pathOf(s, e, 0)
		if root == nil {
			return
		}

		cleared := clearing{at.End(), append(path, steps...), nil, value}

		if sel, ok := ast.Unparen(e).(*ast.SelectorExpr); ok && isInlined(s.Var(sel.Sel)) {
			for _, field := range typeutil.JSONFields(structOf(s.Info.TypeOf(e))) {
				cleared.fields = append(cleared.fields, field.Var.Name())
			}
		}

		clears[root] = append(clears[root], cleared)
	}

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				value := n.Rhs[min(i, len(n.Rhs)-1)]

				switch {
				case len(n.Lhs) == len(n.Rhs) && (isWrittenOut(s, value) || hidesSecret(value)):
					note(n, to, nil)
				case n.Tok == token.ASSIGN && !typeutil.IsText(s.Info.TypeOf(to)):
					note(n, to, value)
				}
			}
		case *ast.CallExpr:
			if sel, ok := ast.Unparen(n.Fun).(*ast.SelectorExpr); ok && hasWord(sel.Sel.Name, hides) {
				note(n, sel.X, nil)
			} else if builtin(s.Info, n) == "delete" && s.Text(n.Args[1]) != "" {
				note(n, n.Args[0], nil, quoted(s.Text(n.Args[1])))
			}
		}
	}

	return clears
}

// pathOf returns the variable that holds e, and the fields and keys from it to e:
// account, and Login, for account.Login. The item of a list has no step of its own,
// and a pointer stands for what it points to: each user of a []*User is in the list.
func pathOf(s *httpreq.Scope, e ast.Expr, depth int) (root *types.Var, path []string) {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		v := s.Var(e)
		if held := s.Held(e); v != nil && isPointer(v.Type()) && len(held) == 1 && depth < maxDepth {
			if of, steps := pathOf(s, held[0], depth+1); of != nil && of != v {
				return of, steps
			}
		}

		return v, nil
	case *ast.StarExpr:
		return pathOf(s, e.X, depth)
	case *ast.UnaryExpr:
		return pathOf(s, e.X, depth)
	case *ast.IndexExpr:
		root, path = pathOf(s, e.X, depth)
		if key := s.Text(e.Index); key != "" {
			path = append(path, quoted(key))
		}
	case *ast.CallExpr:
		if s.Info.Types[e.Fun].IsType() {
			return pathOf(s, e.Args[0], depth)
		}
	case *ast.SelectorExpr:
		v := s.Var(e.Sel)
		if v == nil || !v.IsField() {
			return v, nil
		}

		root, path = pathOf(s, e.X, depth)
		if !isInlined(v) {
			path = append(path, v.Name())
		}
	}

	return root, path
}

// isInlined reports an embedded struct, whose fields JSON writes beside those around it.
func isInlined(field *types.Var) bool {
	return field != nil && field.Embedded() && structOf(field.Type()) != nil
}
