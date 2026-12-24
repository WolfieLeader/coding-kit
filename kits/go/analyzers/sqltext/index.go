package sqltext

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// value is what a variable is given: a result of an expression, or what
// another variable holds. A joined one is added to what is there, and a filled
// one is what the call writes to the variable.
type value struct {
	expr           ast.Expr
	result         int
	of             *types.Var
	joined, filled bool
}

// span is the code that relies on a check. The value counts as ours in it, with
// what it is given since the check.
type span struct {
	since, from, until token.Pos

	returns bool // a value that fails ends the function
}

// check holds a value against our own list or pattern.
type check struct {
	span

	name string // the value as the code writes it: order, parts[0], in.Role
}

// lookup is a value that the code looks for in a list or a map.
type lookup struct {
	span

	list, key ast.Expr
}

func (c *checker) fillTable(files []*ast.File) {
	for _, f := range files {
		ast.Inspect(f, c.findLits)
	}

	for _, f := range files {
		c.around, c.until = f, f.End()
		c.index(f, nil)
	}

	for _, v := range c.params {
		if len(c.holds[v]) == 0 {
			c.from[v] = unknown // the function that gets the literal calls it
		}
	}

	for _, f := range files {
		for _, d := range f.Decls {
			if fn, ok := d.(*ast.FuncDecl); ok {
				if obj, isFunc := c.pass.TypesInfo.Defs[fn.Name].(*types.Func); isFunc {
					c.callers(obj, c.asks[fn.Body])
				}
			}
		}
	}

	for _, l := range c.lookups {
		if c.isOurs(l.list) {
			c.check(l.key, l.span)
		}
	}
}

// findLits notes which variable is a function, so that its calls can be followed.
func (c *checker) findLits(n ast.Node) bool {
	add := func(to, val ast.Expr) {
		if lit, ok := ast.Unparen(val).(*ast.FuncLit); ok && c.varOf(to) != nil {
			c.lits[c.varOf(to)] = append(c.lits[c.varOf(to)], c.signature(lit))
		}
	}

	switch n := n.(type) {
	case *ast.AssignStmt:
		for i, val := range n.Rhs {
			add(n.Lhs[i], val)
		}
	case *ast.ValueSpec:
		for i, val := range n.Values {
			add(n.Names[i], val)
		}
	case *ast.KeyValueExpr:
		add(n.Key, n.Value)
	}

	return true
}

func (c *checker) signature(lit *ast.FuncLit) *types.Signature {
	sig, _ := c.pass.TypesInfo.TypeOf(lit).(*types.Signature)

	return sig
}

// varOf returns the variable or field that e names, points to, or is a part of.
func (c *checker) varOf(e ast.Expr) *types.Var {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		if v, ok := c.pass.TypesInfo.ObjectOf(e).(*types.Var); ok {
			return v.Origin()
		}
	case *ast.SelectorExpr:
		return c.varOf(e.Sel)
	case *ast.IndexExpr:
		return c.varOf(e.X)
	case *ast.StarExpr:
		return c.varOf(e.X)
	case *ast.UnaryExpr:
		return c.varOf(e.X)
	}

	return nil
}

// nameOf returns e as the code writes it, without what only points to it.
func nameOf(e ast.Expr) string {
	for {
		switch x := e.(type) {
		case *ast.ParenExpr:
			e = x.X
		case *ast.StarExpr:
			e = x.X
		case *ast.UnaryExpr:
			e = x.X
		default:
			return types.ExprString(e)
		}
	}
}

func (c *checker) give(v *types.Var, val value) {
	if v == nil {
		return
	}

	v = v.Origin()
	c.holds[v] = append(c.holds[v], val)

	if _, isPtr := typeutil.Under[*types.Pointer](v.Type()); isPtr && !v.IsField() {
		if of := c.varOf(val.expr); of != nil {
			c.holds[of] = append(c.holds[of], value{of: v}) // what is written through the pointer
		}
	}
}

// giveAll pairs n variables with the values, which one call may return all of.
func (c *checker) giveAll(n int, to func(int) *types.Var, from []ast.Expr) {
	for i := range n {
		switch len(from) {
		case n:
			c.give(to(i), value{expr: from[i]})
		case 1:
			c.give(to(i), value{expr: from[0], result: i})
		}
	}
}

// since returns the code from pos on, up to where a check that is made now counts.
func (c *checker) since(pos token.Pos) span {
	return span{since: pos, from: pos, until: c.until, returns: c.returns}
}

func (c *checker) check(e ast.Expr, s span) {
	v := c.varOf(e)
	if v == nil {
		return
	}

	c.checked[v] = append(c.checked[v], check{s, nameOf(e)})

	if s.returns {
		s.returns = false
		c.check(c.elems[v], s) // every name in the list passed, or the function ended
	}
}

// index fills the table from root. The results are those of the function around it.
func (c *checker) index(root ast.Node, results *types.Tuple) {
	info := c.pass.TypesInfo

	ast.Inspect(root, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncDecl:
			if fn, ok := info.Defs[n.Name].(*types.Func); ok && n.Body != nil {
				around, until := c.around, c.until
				c.around, c.until = n.Body, n.Body.End()
				c.index(n.Body, fn.Signature().Results())
				c.around, c.until = around, until
			}

			return false
		case *ast.FuncLit:
			sig, until, returns := c.signature(n), c.until, c.returns
			c.until, c.returns = n.Body.End(), false
			c.params = slices.AppendSeq(c.params, sig.Params().Variables())
			c.index(n.Body, sig.Results())
			c.until, c.returns = until, returns

			return false
		case *ast.IfStmt:
			c.branch(n, results)

			return false
		case *ast.ReturnStmt:
			c.giveAll(results.Len(), results.At, n.Results)
		case *ast.AssignStmt:
			c.assign(n)
		case *ast.ValueSpec:
			c.giveAll(len(n.Names), func(i int) *types.Var { return c.varOf(n.Names[i]) }, n.Values)
		case *ast.SendStmt:
			c.give(c.varOf(n.Chan), value{expr: n.Value})
		case *ast.RangeStmt:
			c.give(c.varOf(n.Key), value{expr: n.X})
			c.give(c.varOf(n.Value), value{expr: n.X})
			c.elems[c.varOf(n.Value)] = n.X
		case *ast.CompositeLit:
			c.fields(n)
		case *ast.SelectorExpr:
			if s, ok := info.Selections[n]; ok && settings.MatchString(typeutil.TypeName(s.Recv())) {
				c.settings[c.varOf(n)] = true
			}
		case *ast.IndexExpr:
			if m, ok := typeutil.Under[*types.Map](info.TypeOf(n.X)); ok && isSet(m) {
				c.lookups = append(c.lookups, lookup{c.since(n.End()), n.X, n.Index})
			}
		case *ast.SwitchStmt:
			if n.Tag != nil {
				c.cases(n)
			}
		case *ast.TypeSwitchStmt:
			if a, ok := n.Assign.(*ast.AssignStmt); ok {
				for _, clause := range n.Body.List {
					v, _ := info.Implicits[clause].(*types.Var)
					c.give(v, value{expr: a.Rhs[0]})
				}
			}
		case *ast.CallExpr:
			c.follow(n)
		}

		return true
	})
}

// callers says what callers that we don't see may give to fn. The arguments of a
// constructor are settings, and a text that fn only returns is judged where it is used.
func (c *checker) callers(fn *types.Func, asks bool) {
	sig := fn.Signature()
	if fn.Exported() && sig.Recv() != nil {
		c.from[sig.Recv()] = unknown
	}

	for v := range sig.Params().Variables() {
		switch {
		case strings.HasPrefix(fn.Name(), "New"), strings.HasPrefix(fn.Name(), "Open"):
			c.from[v] = setting
		case !fn.Exported() && len(c.holds[v]) > 0:
		case givesText(sig) && !asks:
			c.from[v] = unknown
		default:
			c.from[v] = outside
		}
	}
}

func (c *checker) assign(n *ast.AssignStmt) {
	if n.Tok == token.ADD_ASSIGN {
		c.give(c.varOf(n.Lhs[0]), value{expr: n.Rhs[0], joined: true})

		return
	}

	c.giveAll(len(n.Lhs), func(i int) *types.Var { return c.varOf(n.Lhs[i]) }, n.Rhs)

	if len(n.Rhs) != 1 {
		return
	}

	switch from := ast.Unparen(n.Rhs[0]).(type) {
	case *ast.IndexExpr:
		if len(n.Lhs) == 2 {
			c.lookups = append(c.lookups, lookup{c.since(n.End()), from.X, from.Index}) // a name that is not in the map gets ok == false
		}
	case *ast.CallExpr:
		if fn := typeutil.CalleeFunc(c.pass.TypesInfo, from); fn != nil && makesSafe(fn) {
			c.check(n.Lhs[0], c.since(n.End())) // the variable now holds the quoted name
		}
	}
}

// branch indexes an if. What it checks counts for the rest of the function when a
// bad value leaves or is dealt with, and else only for its body.
func (c *checker) branch(n *ast.IfStmt, results *types.Tuple) {
	until, returns := c.until, c.returns
	sets := assigned(n.Body.List)
	settled := leaves(n.Body.List) || len(sets) > 0

	if c.affirms(n.Cond) {
		other, ok := n.Else.(*ast.BlockStmt)
		settled = ok && leaves(other.List)
	}

	if !settled {
		c.until = n.Body.End()
	}

	c.returns = settled && ends(n.Body.List)

	if n.Init != nil {
		c.index(n.Init, results)
	}

	c.index(n.Cond, results)

	for _, e := range c.refused(n.Cond) {
		if leaves(n.Body.List) || slices.Contains(sets, nameOf(e)) {
			c.check(e, span{n.Cond.End(), n.Body.End(), until, c.returns})
		} else if n.Else != nil {
			c.check(e, span{n.Cond.End(), n.Else.Pos(), n.Else.End(), false})
		}
	}

	c.check(c.compared(n.Cond, token.LOR, token.EQL), span{n.Cond.End(), n.Cond.End(), n.Body.End(), false})

	c.until, c.returns = until, returns
	c.index(n.Body, results)

	if n.Else != nil {
		c.index(n.Else, results)
	}
}

// affirms reports a condition that is true for a good value: valid(name), err == nil.
func (c *checker) affirms(cond ast.Expr) bool {
	switch e := ast.Unparen(cond).(type) {
	case *ast.UnaryExpr:
		return e.Op != token.NOT
	case *ast.BinaryExpr:
		if e.Op == token.LAND || e.Op == token.LOR {
			return c.affirms(e.X) && c.affirms(e.Y)
		}

		return e.Op == token.EQL && c.pass.TypesInfo.Types[e.Y].IsNil()
	}

	return true
}

// refused returns the values that are one of our constants when cond is false:
// order != "id" && order != "name".
func (c *checker) refused(cond ast.Expr) []ast.Expr {
	if b, ok := ast.Unparen(cond).(*ast.BinaryExpr); ok && b.Op == token.LOR {
		return append(c.refused(b.X), c.refused(b.Y)...)
	}

	return []ast.Expr{c.compared(cond, token.LAND, token.NEQ)}
}

// compared returns the one value that every part of cond compares with a constant, or nil.
func (c *checker) compared(cond ast.Expr, and, op token.Token) ast.Expr {
	b, ok := ast.Unparen(cond).(*ast.BinaryExpr)

	switch {
	case !ok:
	case b.Op == and:
		x, y := c.compared(b.X, and, op), c.compared(b.Y, and, op)
		if nameOf(x) == nameOf(y) {
			return x
		}
	case b.Op == op && c.pass.TypesInfo.Types[b.Y].Value != nil:
		return b.X
	}

	return nil
}

// cases notes that the tag is one of our constants: in each case that lists only
// constants, and after the switch when the default leaves or sets it again.
func (c *checker) cases(s *ast.SwitchStmt) {
	isOther := func(e ast.Expr) bool { return c.pass.TypesInfo.Types[e].Value == nil }

	for _, stmt := range s.Body.List {
		clause, ok := stmt.(*ast.CaseClause)

		switch {
		case !ok:
		case clause.List != nil:
			if !slices.ContainsFunc(clause.List, isOther) {
				c.check(s.Tag, span{s.Tag.End(), clause.Pos(), clause.End(), false})
			}
		case leaves(clause.Body), slices.Contains(assigned(clause.Body), nameOf(s.Tag)):
			c.check(s.Tag, span{s.Tag.End(), s.End(), c.until, ends(clause.Body)})
		}
	}
}

func (c *checker) fields(lit *ast.CompositeLit) {
	t := c.pass.TypesInfo.TypeOf(lit)
	if p, ok := typeutil.Under[*types.Pointer](t); ok {
		t = p.Elem()
	}

	s, ok := typeutil.Under[*types.Struct](t)
	if !ok {
		return
	}

	for i, elt := range lit.Elts {
		if kv, isKeyed := elt.(*ast.KeyValueExpr); isKeyed {
			c.give(c.varOf(kv.Key), value{expr: kv.Value})
		} else {
			c.give(s.Field(i), value{expr: elt})
		}
	}
}

// isOurs reports a list with values written in the code. One that starts empty
// remembers what came by.
func (c *checker) isOurs(list ast.Expr) bool {
	written := func(val value) bool {
		lit, ok := ast.Unparen(val.expr).(*ast.CompositeLit)

		return ok && len(lit.Elts) > 0
	}

	if call, ok := ast.Unparen(list).(*ast.CallExpr); ok {
		return slices.ContainsFunc(c.callees(call), func(sig *types.Signature) bool {
			return slices.ContainsFunc(c.holds[sig.Results().At(0)], written)
		})
	}

	return written(value{expr: list}) || slices.ContainsFunc(c.holds[c.varOf(list)], written)
}

// callees returns the signatures of the functions in this package that call may run.
func (c *checker) callees(call *ast.CallExpr) []*types.Signature {
	if fn := typeutil.CalleeFunc(c.pass.TypesInfo, call); fn != nil {
		if recv := fn.Signature().Recv(); fn.Pkg() != c.pass.Pkg || recv != nil && types.IsInterface(recv.Type()) {
			return nil
		}

		return []*types.Signature{fn.Origin().Signature()}
	}

	if lit, ok := ast.Unparen(call.Fun).(*ast.FuncLit); ok {
		return []*types.Signature{c.signature(lit)}
	}

	return c.lits[c.varOf(call.Fun)]
}

// follow notes what a call gives to parameters and builders, what it checks,
// and the query that it runs.
func (c *checker) follow(call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)

	sigs := c.callees(call)
	for _, sig := range sigs {
		c.bind(sig, call)
	}

	if len(sigs) == 0 {
		c.fill(call, fn != nil && decodes.MatchString(fn.Name()))
	}

	if fn == nil {
		return
	}

	parts := c.parts(call)

	args := parts
	if fn.Signature().Recv() != nil {
		args = parts[1:] // also in (*sql.DB).Query(db, text)
	}

	switch name := fn.FullName(); {
	case strings.HasPrefix(name, "fmt.Fprint"), name == "io.WriteString":
		for _, a := range call.Args[1:] {
			c.give(c.varOf(call.Args[0]), value{expr: a, joined: true})
		}
	case fn.Name() == "WriteString", fn.Name() == "Write":
		if len(parts) == 2 {
			c.give(c.varOf(parts[0]), value{expr: parts[1], joined: true})
		}
	case name == "slices.Contains", name == "slices.Index":
		if len(call.Args) == 2 {
			c.lookups = append(c.lookups, lookup{c.since(call.End()), call.Args[0], call.Args[1]})
		}
	case isCheck(fn):
		for _, a := range parts {
			c.check(a, c.since(call.End()))
		}
	}

	if at := queryArg(fn); at >= 0 && at < len(args) {
		c.queries = append(c.queries, value{expr: args[at]})
		c.asks[c.around] = true
	}

	for _, p := range flowsOf(c.pass, fn).Runs {
		if p.At < len(args) {
			c.queries = append(c.queries, value{expr: args[p.At], joined: p.Joined})
			c.asks[c.around] = true
		}
	}
}

// parts returns the receiver of a call, if it has one, and its arguments.
func (c *checker) parts(call *ast.CallExpr) []ast.Expr {
	sel, _ := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if s, ok := c.pass.TypesInfo.Selections[sel]; ok && s.Kind() == types.MethodVal {
		return append([]ast.Expr{sel.X}, call.Args...)
	}

	return call.Args
}

func (c *checker) bind(sig *types.Signature, call *ast.CallExpr) {
	params, args := sig.Params(), c.parts(call)
	if sig.Recv() != nil {
		c.give(sig.Recv(), value{expr: args[0]}) // also in Store.run(store, text)
		args = args[1:]
	}

	if len(args) == 1 {
		if all, ok := c.pass.TypesInfo.TypeOf(args[0]).(*types.Tuple); ok {
			for i := range all.Len() {
				c.give(params.At(min(i, params.Len()-1)), value{expr: args[0], result: i})
			}

			return
		}
	}

	for i, a := range args {
		c.give(params.At(min(i, params.Len()-1)), value{expr: a})
	}
}

// fill notes what a call that we can't see into writes to: Scan(&name), Decode(&in).
func (c *checker) fill(call *ast.CallExpr, decodes bool) {
	for _, a := range call.Args {
		p, ok := typeutil.Under[*types.Pointer](c.pass.TypesInfo.TypeOf(a))
		if !ok || httpreq.IsBuilder(p) {
			continue
		}

		c.give(c.varOf(a), value{expr: call, filled: true})

		if s, isStruct := typeutil.Under[*types.Struct](p.Elem()); isStruct && decodes {
			for f := range s.Fields() {
				if f.Exported() {
					c.from[f.Origin()] = outside
					c.give(f, value{expr: call, filled: true})
				}
			}
		}
	}
}

// leaves reports code that doesn't go on after its last statement.
func leaves(body []ast.Stmt) bool {
	_, isBranch := last(body).(*ast.BranchStmt)

	return isBranch || ends(body)
}

var stops = regexp.MustCompile(`^(?:panic|(?:.*\.)?(?:Fatal|Panic|Exit|Goexit)\w*)$`)

// ends reports code that ends its function.
func ends(body []ast.Stmt) bool {
	switch end := last(body).(type) {
	case *ast.ReturnStmt:
		return true
	case *ast.ExprStmt:
		call, ok := end.X.(*ast.CallExpr)

		return ok && stops.MatchString(types.ExprString(call.Fun))
	}

	return false
}

func last(body []ast.Stmt) ast.Stmt {
	if len(body) == 0 {
		return nil
	}

	return body[len(body)-1]
}

// assigned returns what the statements of body set, as the code writes it.
func assigned(body []ast.Stmt) []string {
	var names []string

	for _, stmt := range body {
		if a, ok := stmt.(*ast.AssignStmt); ok && (a.Tok == token.ASSIGN || a.Tok == token.DEFINE) {
			for _, to := range a.Lhs {
				names = append(names, nameOf(to))
			}
		}
	}

	return names
}
