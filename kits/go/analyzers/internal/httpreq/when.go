package httpreq

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"maps"
	"regexp"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// ofGo names the packages of Go that work on text. What they say about one isn't an answer to "is it ours?".
	ofGo = regexp.MustCompile(`^(?:bufio|bytes|encoding|fmt|html|io|log|maps|mime|net|os|path|reflect|regexp|slices|strconv|strings|text|time|unicode)(?:/|$)`)
	// checks names a function that says with an error that its argument isn't one of ours.
	checks = regexp.MustCompile(`(?i)^(?:is)?(?:allow|check|ensure|must|require|valid|verify)`)
	// finds holds the words of a function that looks something up: siteByHost, FindTenant.
	finds = []string{"by", "fetch", "find", "for", "get", "load", "lookup", "match", "resolve"}
	// refuses holds the words of a question whose yes means "not ours".
	refuses = []string{"disallowed", "external", "foreign", "invalid", "unknown", "unlisted", "untrusted"}
	// shapes holds the words of a check that looks at how a text is written: validateTokenFormat.
	shapes = []string{"format", "length", "shape", "size", "syntax"}

	// noSuch names an error that answers the question: sql.ErrNoRows, fs.ErrNotExist.
	noSuch = regexp.MustCompile(`(?i)no(?:Cookie|Document|Rows?|Such)|not(?:Exist|Found)|missing`)

	// ownDomain is the end of a host that nobody else can register: .example.com.
	ownDomain = regexp.MustCompile(`(?i)^\.[a-z\d-]+(?:\.[a-z\d-]+)+$`)
	// ownSite is the start of an address up to the end of its host.
	ownSite = regexp.MustCompile(`(?i)^[a-z][a-z\d+.-]*://[^/:]+[:/]`)
)

// Fact is a condition that the code asked, and the answer it got.
type Fact struct {
	Cond ast.Expr
	Is   bool
}

// answers says, for each yes or no in a variable, whether it proves that a value is
// one of ours. While we look for that, it counts as a yes.
type answers map[answer]bool

type answer struct {
	in *types.Var
	is bool
}

// Says reports whether f holds something that isIt knows in one of its parts: in
// a && b that was true one part is enough, and in a || b both have to say it.
func (f Fact) Says(isIt func(Fact) bool) bool {
	switch e := ast.Unparen(f.Cond).(type) {
	case *ast.UnaryExpr:
		return e.Op == token.NOT && Fact{e.X, !f.Is}.Says(isIt)
	case *ast.BinaryExpr:
		if e.Op != token.LAND && e.Op != token.LOR {
			break
		}

		x, y := Fact{e.X, f.Is}.Says(isIt), Fact{e.Y, f.Is}.Says(isIt)
		if f.Is == (e.Op == token.LAND) {
			return x || y
		}

		return x && y
	}

	return isIt(Fact{ast.Unparen(f.Cond), f.Is})
}

// When returns what is known when n runs: the conditions around it, and those
// before it whose other answer leaves.
func (s *Scope) When(n ast.Node) []Fact { return s.when(n, Leaves) }

// IsChecked reports whether e is held against something of the program's own
// before it is used here: a value, a list, a map, or a function of the program.
// A question that changes nothing says nothing, and neither does one that is
// answered "no" and passes: origin == "null".
func (s *Scope) IsChecked(e ast.Expr) bool {
	s.index()

	return s.isChecked(e, map[*types.Var]bool{})
}

// IsCheckedAt reports whether at runs only where e is one of ours.
func (s *Scope) IsCheckedAt(e ast.Expr, at ast.Node) bool {
	return slices.ContainsFunc(s.When(at), func(f Fact) bool { return s.proves(f, s.about(e), answers{}) })
}

// IsHeld is IsChecked and IsCheckedAt for a caller that says itself which expressions hold the value of e, such as
// not filepath.Base(name) for name.
func (s *Scope) IsHeld(e ast.Expr, at ast.Node, isIt func(ast.Expr) bool) bool {
	v := s.Var(e)
	ends := func(body []ast.Stmt) bool { return Leaves(body) || v != nil && s.replaces(body, v) }

	return slices.ContainsFunc(append(s.when(e, ends), s.when(at, ends)...), func(f Fact) bool { return s.proves(f, isIt, answers{}) })
}

func (s *Scope) isChecked(e ast.Expr, seen map[*types.Var]bool) bool {
	if sum, ok := ast.Unparen(e).(*ast.BinaryExpr); ok && sum.Op == token.ADD {
		return !slices.ContainsFunc([]ast.Expr{sum.X, sum.Y}, func(part ast.Expr) bool { return s.Read(part) != nil && !s.isChecked(part, seen) })
	}

	v, about := s.Var(e), s.about(e)
	given := slices.DeleteFunc(slices.Clone(s.holds[v]), func(held ast.Expr) bool { return s.Read(held) == nil })

	ends := func(body []ast.Stmt) bool { return Leaves(body) || v != nil && s.replaces(body, v) }

	for _, f := range s.when(e, ends) {
		isOlder := slices.ContainsFunc(given, func(held ast.Expr) bool { return f.Cond.End() < held.Pos() && held.Pos() < e.Pos() })
		if !isOlder && s.proves(f, about, answers{}) {
			return true
		}
	}

	if len(given) == 0 || seen[v] {
		return len(given) > 0 // link += name: as sure as the rest of link
	}

	seen[v] = true

	return !slices.ContainsFunc(given, func(held ast.Expr) bool { return !s.isChecked(held, seen) })
}

// about returns a function that says whether an expression is made of the same part of the request as e.
func (s *Scope) about(e ast.Expr) func(ast.Expr) bool {
	v, text := s.Var(e), types.ExprString(ast.Unparen(e))

	var place string
	if from := s.Read(e); from != nil {
		place = types.ExprString(from)
	}

	return func(other ast.Expr) bool {
		if v != nil && s.Var(other) == v || types.ExprString(ast.Unparen(other)) == text {
			return true
		}

		from := s.Read(other)

		return from != nil && place != "" && types.ExprString(from) == place
	}
}

// replaces reports if !ok { v = "one of ours" }.
func (s *Scope) replaces(body []ast.Stmt, v *types.Var) bool {
	return slices.ContainsFunc(body, func(stmt ast.Stmt) bool {
		assign, ok := stmt.(*ast.AssignStmt)

		return ok && assign.Tok == token.ASSIGN && len(assign.Lhs) == 1 && len(assign.Rhs) == 1 && s.Var(assign.Lhs[0]) == v && s.Read(assign.Rhs[0]) == nil
	})
}

func (s *Scope) when(n ast.Node, ends func([]ast.Stmt) bool) []Fact {
	s.index()

	var facts []Fact

	for child, parent := n, s.parents[n]; parent != nil; child, parent = parent, s.parents[parent] {
		switch parent := parent.(type) {
		case *ast.IfStmt:
			switch child {
			case ast.Node(parent.Body):
				facts = append(facts, Fact{parent.Cond, true})
			case ast.Node(parent.Else):
				facts = append(facts, Fact{parent.Cond, false})
			}
		case *ast.ForStmt:
			if child == ast.Node(parent.Body) && parent.Cond != nil {
				facts = append(facts, Fact{parent.Cond, true})
			}
		case *ast.BinaryExpr:
			if child == ast.Node(parent.Y) && (parent.Op == token.LAND || parent.Op == token.LOR) {
				facts = append(facts, Fact{parent.X, parent.Op == token.LAND})
			}
		case *ast.BlockStmt:
			facts = append(facts, s.before(parent.List, child, ends)...)
		case *ast.CommClause:
			facts = append(facts, s.before(parent.Body, child, ends)...)
		case *ast.CaseClause:
			facts = append(facts, s.before(parent.Body, child, ends)...)
			if sw, ok := s.parents[s.parents[parent]].(*ast.SwitchStmt); ok {
				facts = append(facts, inCase(sw, parent)...)
			}
		}
	}

	return facts
}

// before returns what the statements before child settle.
func (s *Scope) before(list []ast.Stmt, child ast.Node, ends func([]ast.Stmt) bool) []Fact {
	var facts []Fact

	for _, stmt := range list {
		if ast.Node(stmt) == child {
			break
		}

		switch stmt := stmt.(type) {
		case *ast.IfStmt:
			facts = append(facts, afterIf(stmt, ends)...)
		case *ast.SwitchStmt:
			facts = append(facts, s.afterSwitch(stmt, ends)...)
		}
	}

	return facts
}

func afterIf(stmt *ast.IfStmt, ends func([]ast.Stmt) bool) []Fact {
	var facts []Fact

	bodyEnds := ends(stmt.Body.List)
	if bodyEnds {
		facts = append(facts, Fact{stmt.Cond, false})
	}

	switch other := stmt.Else.(type) {
	case *ast.BlockStmt:
		if ends(other.List) {
			facts = append(facts, Fact{stmt.Cond, true})
		}
	case *ast.IfStmt:
		if bodyEnds {
			facts = append(facts, afterIf(other, ends)...)
		}
	}

	return facts
}

// inCase returns what is known inside one case: its own condition, and that the ones before it don't hold.
func inCase(sw *ast.SwitchStmt, at *ast.CaseClause) []Fact {
	var facts []Fact

	for _, stmt := range sw.Body.List {
		clause, _ := stmt.(*ast.CaseClause)
		if clause == at && at.List != nil {
			return append(facts, Fact{oneOf(sw.Tag, clause.List), true})
		}

		if clause.List != nil {
			facts = append(facts, Fact{oneOf(sw.Tag, clause.List), false})
		}
	}

	return facts
}

func (s *Scope) afterSwitch(sw *ast.SwitchStmt, ends func([]ast.Stmt) bool) []Fact {
	var (
		facts  []Fact
		passes []ast.Expr // the cases that go on
		others bool       // so does a value that no case names
	)

	others = true

	for _, stmt := range sw.Body.List {
		clause, _ := stmt.(*ast.CaseClause)

		switch goesOn := !ends(clause.Body) || s.goesOn(clause.Body, s.parents[sw]); {
		case clause.List == nil:
			others = goesOn
		case goesOn:
			passes = append(passes, oneOf(sw.Tag, clause.List))
		case len(passes) == 0:
			facts = append(facts, Fact{oneOf(sw.Tag, clause.List), false})
		}
	}

	if !others && len(passes) > 0 {
		facts = append(facts, Fact{oneOf(nil, passes), true})
	}

	return facts
}

// goesOn reports a break or a continue in body that only ends something inside
// of end, so that the code after it, in end, still runs.
func (s *Scope) goesOn(body []ast.Stmt, end ast.Node) bool {
	return slices.ContainsFunc(body, func(stmt ast.Stmt) bool {
		for n := range ast.Preorder(stmt) {
			if branch, ok := n.(*ast.BranchStmt); ok {
				to := s.target(branch, end)
				if to != nil && to.Pos() < body[0].Pos() {
					return true
				}
			}
		}

		return false
	})
}

// target returns the loop, switch or select inside of end that branch ends or
// goes on with, or nil.
func (s *Scope) target(branch *ast.BranchStmt, end ast.Node) ast.Node {
	for at := s.parents[branch]; at != nil && at != end; at = s.parents[at] {
		switch at := at.(type) {
		case *ast.LabeledStmt:
			if branch.Label != nil && branch.Label.Name == at.Label.Name {
				return at
			}
		case *ast.ForStmt, *ast.RangeStmt:
			if branch.Label == nil {
				return at
			}
		case *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
			if branch.Label == nil && branch.Tok == token.BREAK {
				return at
			}
		}
	}

	return nil
}

// oneOf returns the condition tag == a || tag == b, and a || b without a tag.
func oneOf(tag ast.Expr, list []ast.Expr) ast.Expr {
	var all ast.Expr

	for _, e := range list {
		if tag != nil {
			e = &ast.BinaryExpr{X: tag, OpPos: e.Pos(), Op: token.EQL, Y: e}
		}

		if all == nil {
			all = e
		} else {
			all = &ast.BinaryExpr{X: all, OpPos: e.Pos(), Op: token.LOR, Y: e}
		}
	}

	return all
}

// Leaves reports statements after which the code below them doesn't run.
func Leaves(body []ast.Stmt) bool {
	if len(body) == 0 {
		return false
	}

	switch last := body[len(body)-1].(type) {
	case *ast.ReturnStmt:
		return true
	case *ast.BranchStmt:
		return last.Tok != token.FALLTHROUGH
	case *ast.BlockStmt:
		return Leaves(last.List)
	case *ast.IfStmt:
		if other, ok := last.Else.(*ast.IfStmt); ok {
			return Leaves(last.Body.List) && Leaves([]ast.Stmt{other})
		}

		other, ok := last.Else.(*ast.BlockStmt)

		return ok && Leaves(last.Body.List) && Leaves(other.List)
	case *ast.ExprStmt:
		call, ok := ast.Unparen(last.X).(*ast.CallExpr)
		if !ok {
			return false
		}

		switch fun := ast.Unparen(call.Fun).(type) {
		case *ast.Ident:
			return fun.Name == "panic"
		case *ast.SelectorExpr:
			pkg := types.ExprString(fun.X)

			return pkg == "os" && fun.Sel.Name == "Exit" || pkg == "log" && strings.HasPrefix(fun.Sel.Name, "Fatal")
		}
	}

	return false
}

// proves reports whether f says that a value is one of ours. isIt knows the value.
func (s *Scope) proves(f Fact, isIt func(ast.Expr) bool, seen answers) bool {
	return f.Says(func(f Fact) bool {
		switch e := f.Cond.(type) {
		case *ast.BinaryExpr:
			switch e.Op {
			case token.EQL, token.NEQ:
				isEqual := f.Is == (e.Op == token.EQL)

				return s.isOurs(e.X, e.Y, isEqual, isIt) || s.isOurs(e.Y, e.X, isEqual, isIt)
			case token.LSS, token.GEQ, token.GTR, token.LEQ:
				return s.isFound(e.X, e.Op, s.Info.Types[e.Y].Value, f.Is, isIt)
			}
		case *ast.IndexExpr:
			return f.Is && s.finds(e, isIt)
		case *ast.CallExpr:
			return s.vouches(e, f.Is, isIt, seen)
		case *ast.Ident:
			return s.wasProved(s.Var(e), f.Is, isIt, seen)
		}

		return false
	})
}

// wasProved reports whether a yes or no in a variable was only given where the value is one of ours.
func (s *Scope) wasProved(v *types.Var, is bool, isIt func(ast.Expr) bool, seen answers) bool {
	asked := answer{v, is}
	if proved, ok := seen[asked]; ok {
		return proved // ok = ok || site == origin: as sure as the rest of it
	}

	// Nobody here has checked what the caller gives. A variable without a value starts as a no.
	if v == nil || !s.settled[v] && !(is && s.empty[v]) {
		return false
	}

	within := maps.Clone(seen)
	within[asked] = true

	given := slices.DeleteFunc(slices.Clone(s.holds[v]), func(held ast.Expr) bool { return s.isAnswer(held, !is) })
	proved := len(given) > 0 && !slices.ContainsFunc(given, func(held ast.Expr) bool {
		if !s.isAnswer(held, is) && s.proves(Fact{held, is}, isIt, within) {
			return false
		}

		return !slices.ContainsFunc(s.When(held), func(f Fact) bool { return s.proves(f, isIt, within) })
	})

	if !proved { // so what was only as sure as this one isn't either
		maps.DeleteFunc(within, func(_ answer, proved bool) bool { return proved })
	}

	maps.Copy(seen, within)
	seen[asked] = proved

	return proved
}

func (s *Scope) isAnswer(e ast.Expr, is bool) bool {
	value := s.Info.Types[e].Value

	return value != nil && value.Kind() == constant.Bool && constant.BoolVal(value) == is
}

// isOurs reads x == y, or x != y.
func (s *Scope) isOurs(x, y ast.Expr, isEqual bool, isIt func(ast.Expr) bool) bool {
	if typeutil.IsError(s.Info.TypeOf(x)) {
		call := s.ErrorOf(x)

		return isEqual && s.Info.Types[y].IsNil() && call != nil && s.accepts(call, isIt)
	}

	switch value := s.Info.Types[y].Value; {
	case s.IsNothing(y): // tenants[host] != nil
		return !isEqual && slices.ContainsFunc(s.Held(x), func(held ast.Expr) bool { return s.finds(held, isIt) })
	case value != nil && value.Kind() == constant.Int:
		return s.isFound(x, token.EQL, value, isEqual, isIt)
	}

	return isEqual && isIt(x) && (s.Read(y) == nil || s.isOwnHost(y) && !s.isOwnHost(x))
}

// isOwnHost reports r.Host in "https://" + r.Host: the browser writes the host
// beside the origin, and a page of another site can't change it.
func (s *Scope) isOwnHost(e ast.Expr) bool {
	sel, ok := s.Read(e).(*ast.SelectorExpr)

	return ok && sel.Sel.Name == "Host"
}

// IsNothing reports nil and "".
func (s *Scope) IsNothing(e ast.Expr) bool {
	tv := s.Info.Types[e]

	return tv.IsNil() || tv.Value != nil && tv.Value.Kind() == constant.String && constant.StringVal(tv.Value) == ""
}

// isFound reports whether x op y, answered with is, says that x has found the value:
// slices.Index(allowed, origin) >= 0, visits[name] > 0. What x gives for a value that
// isn't there has to be on the other side: 0 from a map, and -1 from slices.Index. A
// function of the program's own can do either, and siteID(host) != 0 says which.
func (s *Scope) isFound(x ast.Expr, op token.Token, y constant.Value, is bool, isIt func(ast.Expr) bool) bool {
	look := s.lookup(x, isIt, map[*types.Var]bool{})
	if look == nil || y == nil || y.Kind() != constant.Int && y.Kind() != constant.Float {
		return false
	}

	missing := int64(-1)
	if call, isCall := look.(*ast.CallExpr); !isCall || op == token.EQL && constant.Sign(y) == 0 && !isOfGo(typeutil.CalleeFunc(s.Info, call)) {
		missing = 0
	}

	return constant.Compare(constant.MakeInt64(missing), op, y) != is
}

// finds reports whether e looks the value up in something of the program's own: known[name], siteByHost(host).
func (s *Scope) finds(e ast.Expr, isIt func(ast.Expr) bool) bool {
	return s.lookup(e, isIt, map[*types.Var]bool{}) != nil
}

// lookup returns the place where e, or what the variable e was given, looks the value up, or nil.
func (s *Scope) lookup(e ast.Expr, isIt func(ast.Expr) bool, seen map[*types.Var]bool) ast.Expr {
	switch e := ast.Unparen(e).(type) {
	case *ast.IndexExpr:
		if _, isMap := typeutil.Under[*types.Map](s.Info.TypeOf(e.X)); isMap && s.Read(e.X) == nil && isIt(e.Index) {
			return e
		}
	case *ast.Ident:
		v := s.Var(e)
		if seen[v] {
			return nil
		}

		seen[v] = true

		for _, held := range s.holds[v] {
			if look := s.lookup(held, isIt, seen); look != nil {
				return look
			}
		}
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(s.Info, e)
		if fn != nil && slices.ContainsFunc(e.Args, isIt) && (!isOfGo(fn) || strings.HasPrefix(fn.FullName(), "slices.Index")) {
			return e
		}
	}

	return nil
}

func isOfGo(fn *types.Func) bool {
	return fn != nil && fn.Pkg() != nil && ofGo.MatchString(fn.Pkg().Path())
}

// vouches reports whether the answer of a call means that the value is one of ours.
func (s *Scope) vouches(call *ast.CallExpr, is bool, isIt func(ast.Expr) bool, seen answers) bool {
	fn := typeutil.CalleeFunc(s.Info, call)
	if !slices.ContainsFunc(call.Args, isIt) {
		return fn != nil && is && fn.FullName() == "slices.ContainsFunc" && !s.isFilledByOne(call) && s.asksEach(call, isIt, seen)
	}

	if fn == nil {
		return is // a function in a variable: cfg.AllowOrigin(origin)
	}

	words := typeutil.Words(fn.Name())
	has := func(list []string) bool {
		return slices.ContainsFunc(words, func(word string) bool { return slices.Contains(list, word) })
	}

	if !isOfGo(fn) {
		return is != has(refuses) && !has(shapes)
	}

	if !is || s.isFilledByOne(call) {
		return false
	}

	switch fn.FullName() {
	case "slices.Contains", "strings.EqualFold":
		return s.Read(call.Args[0]) == nil || s.Read(call.Args[1]) == nil
	case "strings.HasSuffix":
		end, dot := call.Args[1], First(call.Args[1])

		return ownDomain.MatchString(s.Text(end)) || dot != end && s.Text(dot) == "." // "." + domain
	case "strings.HasPrefix":
		return ownSite.MatchString(s.Text(call.Args[1]))
	}

	return fn.Pkg().Path() == "regexp" && strings.HasPrefix(fn.Name(), "Match")
}

// Together reports whether one run of the function can reach both a and b: not
// the two branches of an if, and not what comes after a branch that leaves. Each
// round of a loop counts as a run of its own.
func (s *Scope) Together(a, b ast.Node) bool {
	s.index()

	if b.Pos() < a.Pos() {
		a, b = b, a
	}

	toA := map[ast.Node]ast.Node{} // what stands around a, and which part of it leads there
	for child, parent := a, s.parents[a]; parent != nil; child, parent = parent, s.parents[parent] {
		toA[parent] = child
	}

	for child, parent := b, s.parents[b]; parent != nil; child, parent = parent, s.parents[parent] {
		other, isAround := toA[parent]
		if !isAround {
			continue
		}

		switch parent := parent.(type) {
		case *ast.IfStmt:
			return other != ast.Node(parent.Body) || child != ast.Node(parent.Else)
		case *ast.BlockStmt:
			switch child.(type) {
			case *ast.CaseClause, *ast.CommClause:
				return false
			}
		}

		return !s.leavesFrom(a, parent, b)
	}

	return true
}

// Skips reports whether a break, a continue or a goto that can run after from jumps over later:
//
//	if err != nil { ok = true; continue }
//	ok = cached()
func (s *Scope) Skips(from, later ast.Node) bool {
	for n := range ast.Preorder(s.Decl) {
		branch, ok := n.(*ast.BranchStmt)
		if !ok || branch.Tok == token.FALLTHROUGH || branch.Pos() < from.End() || later.Pos() < branch.Pos() || !s.Together(from, branch) {
			continue
		}

		if branch.Tok == token.GOTO {
			if later.Pos() < s.Info.Uses[branch.Label].Pos() {
				return true
			}
		} else if later.End() <= s.target(branch, nil).End() {
			return true
		}
	}

	return false
}

// IsBefore reports whether every way to later has gone through stmt: it stands
// before it, and in no branch of its own.
func (s *Scope) IsBefore(stmt ast.Stmt, later ast.Node) bool {
	s.index()

	list := s.parents[stmt]
	for at := s.parents[later]; at != nil; at = s.parents[at] {
		if at == list {
			return stmt.Pos() < later.Pos()
		}
	}

	return false
}

// leavesFrom reports whether a branch around n, inside of end, leaves before later.
func (s *Scope) leavesFrom(n, end, later ast.Node) bool {
	for at := s.parents[n]; at != nil && at != end; at = s.parents[at] {
		var body []ast.Stmt

		switch at := at.(type) {
		case *ast.BlockStmt:
			body = at.List
		case *ast.CaseClause:
			body = at.Body
		case *ast.CommClause:
			body = at.Body
		}

		// What stands before n can leave without having run it.
		if from := slices.IndexFunc(body, func(stmt ast.Stmt) bool { return n.Pos() < stmt.End() }); from > 0 {
			body = body[from:]
		}

		if Leaves(body) && !s.goesOn(body, end) && !s.jumpsBefore(body, later) {
			return true
		}
	}

	return false
}

// jumpsBefore reports a goto in body whose label stands before later.
func (s *Scope) jumpsBefore(body []ast.Stmt, later ast.Node) bool {
	return slices.ContainsFunc(body, func(stmt ast.Stmt) bool {
		for n := range ast.Preorder(stmt) {
			if branch, ok := n.(*ast.BranchStmt); ok && branch.Tok == token.GOTO && s.Info.Uses[branch.Label].Pos() < later.Pos() {
				return true
			}
		}

		return false
	})
}

// IsShape reports a function that only looks at how a text is written: validateTokenFormat, url.Parse.
func IsShape(fn *types.Func) bool {
	return isOfGo(fn) || slices.ContainsFunc(typeutil.Words(fn.Name()), func(word string) bool { return slices.Contains(shapes, word) })
}

// First returns a of a + b + c.
func First(e ast.Expr) ast.Expr {
	for {
		b, ok := ast.Unparen(e).(*ast.BinaryExpr)
		if !ok {
			return e
		}

		e = b.X
	}
}

// asksEach reports slices.ContainsFunc(sites, func(site string) bool { return site == origin }).
func (s *Scope) asksEach(call *ast.CallExpr, isIt func(ast.Expr) bool, seen answers) bool {
	fn, ok := ast.Unparen(call.Args[1]).(*ast.FuncLit)
	if !ok || len(fn.Body.List) != 1 {
		return false
	}

	ret, ok := fn.Body.List[0].(*ast.ReturnStmt)

	return ok && len(ret.Results) == 1 && s.proves(Fact{ret.Results[0], true}, isIt, seen)
}

// accepts reports whether no error from call means that the value is one of
// ours: validateHost(host), siteByHost(host). db.Exec(ctx, query, host) isn't such a call.
func (s *Scope) accepts(call *ast.CallExpr, isIt func(ast.Expr) bool) bool {
	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil || isOfGo(fn) || !slices.ContainsFunc(call.Args, isIt) {
		return false
	}

	words := typeutil.Words(fn.Name())
	has := func(list []string) bool {
		return slices.ContainsFunc(words, func(word string) bool { return slices.Contains(list, word) })
	}

	return !has(shapes) && (checks.MatchString(fn.Name()) || fn.Signature().Results().Len() > 1 && has(finds))
}

// Failed returns the call whose failure leads to f, or nil: that of err in
// err != nil, also in err != nil || !ok. An error that says there is no such row
// is an answer, not a failure.
func (s *Scope) Failed(f Fact) *ast.CallExpr {
	if s.IsAnswer(f) {
		return nil
	}

	var failed *ast.CallExpr

	hasFailed := f.Says(func(f Fact) bool {
		switch e := f.Cond.(type) {
		case *ast.BinaryExpr:
			err, other := e.X, e.Y
			if s.Info.Types[err].IsNil() { // nil != err
				err, other = other, err
			}

			if e.Op != token.EQL && e.Op != token.NEQ || f.Is != (e.Op == token.NEQ) || !s.Info.Types[other].IsNil() {
				return false
			}

			if call := s.ErrorOf(err); call != nil {
				failed = call
				return true
			}
		case *ast.CallExpr:
			if !f.Is || !typeutil.IsFunc(typeutil.CalleeFunc(s.Info, e), "errors", "Is") {
				return false
			}

			if call := s.ErrorOf(e.Args[0]); call != nil {
				failed = call
				return true
			}
		}

		return false
	})
	if !hasFailed {
		return nil // err != nil && !errors.Is(err, errGone) that was false
	}

	return failed
}

// IsAnswer reports a fact that says which error it is, one that answers the
// question: err == sql.ErrNoRows, errors.Is(err, fs.ErrNotExist).
func (s *Scope) IsAnswer(f Fact) bool {
	return f.Says(func(f Fact) bool {
		switch e := f.Cond.(type) {
		case *ast.BinaryExpr:
			names := func(err, one ast.Expr) bool {
				return typeutil.IsError(s.Info.TypeOf(err)) && noSuch.MatchString(types.ExprString(one))
			}

			return f.Is == (e.Op == token.EQL) && (names(e.X, e.Y) || names(e.Y, e.X))
		case *ast.CallExpr:
			return f.Is && typeutil.IsFunc(typeutil.CalleeFunc(s.Info, e), "errors", "Is") && !s.isFilledByOne(e) &&
				noSuch.MatchString(types.ExprString(e.Args[1]))
		}

		return false
	})
}

// ErrorOf returns the call that gave err its value at the place where e reads it, or nil.
func (s *Scope) ErrorOf(e ast.Expr) *ast.CallExpr {
	s.index()

	var last ast.Expr

	for _, held := range s.errors[s.Var(e)] {
		if held.Pos() < e.Pos() && (last == nil || held.Pos() > last.Pos()) {
			last = held
		}
	}

	call, _ := last.(*ast.CallExpr)

	return call
}
