package sqltext

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// visit is a variable on the way back from a query, whole or as a part: what it
// is given anywhere, or between a check and its use.
type visit struct {
	of          *types.Var
	joined      bool
	since, upTo token.Pos
}

// farthest is how many variables a walk for a fact goes by before it gives up, so
// that a package with thousands of functions behind each other stays quick.
const farthest = 1000

// settle repeats a walk until the variables that hold each other agree.
func (c *checker) settle(walk func()) {
	for again := true; again; again = c.guessed && c.changed {
		c.seen, c.guessed, c.changed = map[visit]bool{}, false, false
		walk()
	}
}

// text says where the text of e comes from, and holds each part it is joined
// from to the rule.
func (c *checker) text(e ast.Expr, result int, joined bool) source {
	e = ast.Unparen(e)

	switch tv := c.pass.TypesInfo.Types[e]; {
	case tv.Value != nil:
		return ours
	case tv.Type == nil:
	case httpreq.IsRequest(tv.Type):
		return request
	case typeutil.IsError(tv.Type):
		if v := c.varOf(e); v != nil && v.Parent() == v.Pkg().Scope() {
			return ours // errors.New("no rows"), and no value
		}

		return unknown // it often repeats the value
	case !httpreq.IsText(tv.Type):
		return ours
	}

	if since, ok := c.lastCheck(e); ok {
		return c.back(visit{c.varOf(e), joined, since, e.Pos()}, ours)
	}

	switch e := e.(type) {
	case *ast.Ident, *ast.SelectorExpr:
		return c.variable(c.varOf(e), joined)
	case *ast.BinaryExpr:
		c.join(e.X, false)
		c.join(e.Y, c.quotesIn(e.X)%2 == 1)
	case *ast.CallExpr:
		return c.call(e, result, joined)
	case *ast.IndexExpr:
		return c.text(e.X, 0, joined)
	case *ast.SliceExpr:
		return c.text(e.X, 0, joined)
	case *ast.StarExpr:
		return c.text(e.X, 0, joined)
	case *ast.UnaryExpr:
		return c.text(e.X, 0, joined)
	case *ast.TypeAssertExpr:
		return c.text(e.X, 0, joined)
	case *ast.CompositeLit:
		return c.most(e.Elts, joined)
	case *ast.KeyValueExpr:
		return c.most([]ast.Expr{e.Key, e.Value}, joined)
	}

	return ours
}

// lastCheck returns the end of the last check of e that covers it, and false for
// a value that nothing here holds against our own list or pattern.
func (c *checker) lastCheck(e ast.Expr) (token.Pos, bool) {
	since := token.NoPos

	for _, k := range c.checked[c.varOf(e)] {
		if k.from <= e.Pos() && e.Pos() < k.until && k.name == nameOf(e) {
			since = max(since, k.since)
		}
	}

	return since, since != token.NoPos
}

// back walks on from a variable, once, and returns where its text comes from:
// the worst of its values, and at least what code that we can't see puts there.
func (c *checker) back(at visit, unseen source) source {
	if walked, ok := c.seen[at]; ok {
		c.guessed = c.guessed || !walked

		return c.known[at]
	}

	if c.quiet && len(c.seen) > farthest {
		return unknown
	}

	c.seen[at] = false
	src := unseen

	for _, val := range c.holds[at.of] {
		if at.since == token.NoPos || val.expr != nil && at.since <= val.expr.Pos() && val.expr.End() <= at.upTo {
			src = max(src, c.value(val, at.joined))
		}
	}

	c.seen[at] = true

	if src > c.known[at] {
		c.known[at], c.changed = src, true
	}

	return c.known[at]
}

func (c *checker) value(val value, joined bool) source {
	switch {
	case val.joined:
		c.join(val.expr, false)

		return ours
	case val.filled:
		call, _ := val.expr.(*ast.CallExpr)

		return c.given(call)
	case val.of != nil:
		return c.variable(val.of, joined)
	}

	return c.text(val.expr, val.result, joined)
}

func (c *checker) most(parts []ast.Expr, joined bool) source {
	src := ours
	for _, p := range parts {
		src = max(src, c.text(p, 0, joined))
	}

	return src
}

// join holds one part of a longer text to the rule. Between single quotes it is
// always a value, so there we must know that it is ours.
func (c *checker) join(e ast.Expr, quoted bool) {
	src := c.text(e, 0, true)
	c.worst = max(c.worst, src)

	if src >= outside || quoted && src == unknown {
		c.report(e)
	}
}

// quotesIn counts the single quotes in the constants that e is joined from. After
// an odd number, the text is inside a quoted value: "name = '".
func (c *checker) quotesIn(e ast.Expr) int {
	if b, ok := ast.Unparen(e).(*ast.BinaryExpr); ok {
		return c.quotesIn(b.X) + c.quotesIn(b.Y)
	}

	return strings.Count(c.constant(e), "'")
}

func (c *checker) constant(e ast.Expr) string {
	if val := c.pass.TypesInfo.Types[e].Value; val != nil && val.Kind() == constant.String {
		return constant.StringVal(val)
	}

	return ""
}

func (c *checker) variable(v *types.Var, joined bool) source {
	if v == nil || saysSafe(v.Name()) {
		return ours
	}

	// What we put in a field of another package counts when we know what else is there.
	if v.IsField() && v.Pkg() != c.pass.Pkg && (c.unseen(v) >= outside || v.Pkg().Path() == "database/sql") {
		return c.unseen(v)
	}

	src := c.back(visit{of: v, joined: joined}, c.unseen(v))
	if c.settings[v] && src < request {
		return ours
	}

	return src
}

// unseen says what code outside this package may put in v.
func (c *checker) unseen(v *types.Var) source {
	switch {
	case c.settings[v]:
		return setting
	case v.IsField() && v.Pkg() != c.pass.Pkg:
		return c.imported(v)
	case holdsSQL.MatchString(v.Name()):
		return ours
	case v.IsField() && v.Exported() && len(c.holds[v]) == 0:
		return outside
	case v.IsField() && v.Exported():
		return max(c.from[v], unknown)
	}

	return c.from[v]
}

// imported says where the text in a field of another package's struct comes from.
func (c *checker) imported(field *types.Var) source {
	switch path := field.Pkg().Path(); {
	case slices.Contains(httpreq.Packages, path):
		return request
	case holdsSQL.MatchString(field.Name()):
		return ours
	case path == "database/sql":
		return unknown // NullString
	}

	known := origin{outside}
	c.pass.ImportObjectFact(field, &known)

	return known.From
}

func (c *checker) call(call *ast.CallExpr, result int, joined bool) source {
	if c.pass.TypesInfo.Types[call.Fun].IsType() {
		return c.text(call.Args[0], 0, joined)
	}

	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	if fn != nil && makesSafe(fn) {
		return ours
	}

	if sigs := c.callees(call); len(sigs) > 0 {
		src := ours
		for _, sig := range sigs {
			src = max(src, c.variable(sig.Results().At(result), joined))
		}

		return src
	}

	if fn == nil {
		if id, ok := ast.Unparen(call.Fun).(*ast.Ident); ok && id.Name == "append" {
			return c.most(call.Args, joined)
		}

		return unknown
	}

	if fn.Pkg() == nil { // error.Error
		return c.text(c.parts(call)[0], 0, joined)
	}

	recv := fn.Signature().Recv()

	switch name, path := fn.FullName(), fn.Pkg().Path(); {
	case slices.Contains(httpreq.Packages, path), isMessage(recv):
		return request
	case strings.HasPrefix(name, "fmt.Sprint"):
		c.format(call.Args)

		return ours
	case strings.HasPrefix(name, "fmt.Append"):
		c.format(call.Args[1:])

		return c.text(call.Args[0], 0, joined)
	case name == "strings.Join":
		c.join(call.Args[0], false)

		return ours
	case strings.HasPrefix(name, "strings.Replace") && len(call.Args) > 2:
		if c.doublesQuotes(call.Args) {
			return ours
		}

		c.join(call.Args[2], false)

		return c.text(call.Args[0], 0, joined)
	case name == "(*strings.Replacer).Replace":
		c.join(c.parts(call)[0], false)

		return c.most(call.Args, joined)
	case handsOn.MatchString(name):
		return c.most(c.parts(call), joined)
	case plain.MatchString(path):
		return ours
	}

	known := origin{c.given(call)}
	if result == 0 {
		c.pass.ImportObjectFact(fn.Origin(), &known)
	}

	src := known.From

	for _, p := range flowsOf(c.pass, fn).Gives {
		if p.At >= len(call.Args) {
			continue
		}

		if p.Joined {
			c.join(call.Args[p.At], false)
		} else {
			src = max(src, c.text(call.Args[p.At], 0, joined))
		}
	}

	return src
}

// given says what a function that we can't see into returns or fills in: the
// request, when it gets the request or something that reads from it.
func (c *checker) given(call *ast.CallExpr) source {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	if fn != nil && httpreq.IsStored(fn) {
		return unknown
	}

	for _, a := range c.parts(call) {
		if t := c.pass.TypesInfo.TypeOf(a); (httpreq.IsRequest(t) || httpreq.IsReader(t) || fn != nil && decodes.MatchString(fn.Name())) && c.text(a, 0, false) == request {
			return request
		}
	}

	return unknown
}

var verb = regexp.MustCompile(`%[^a-zA-Z%]*[a-zA-Z]`)

// format holds the arguments of fmt.Sprintf to the rule.
func (c *checker) format(args []ast.Expr) {
	if len(args) == 0 {
		return
	}

	text := strings.ReplaceAll(c.constant(args[0]), "%%", "")
	verbs := verb.FindAllStringIndex(text, -1)

	for i, a := range args {
		c.join(a, i > 0 && i <= len(verbs) && strings.Count(text[:verbs[i-1][0]], "'")%2 == 1)
	}
}

// doublesQuotes reports strings.ReplaceAll(x, "'", "”"), the way SQL escapes a quote.
func (c *checker) doublesQuotes(args []ast.Expr) bool {
	from, to := c.constant(args[1]), c.constant(args[2])

	return (from == "'" || from == `"` || from == "`") && to == from+from
}
