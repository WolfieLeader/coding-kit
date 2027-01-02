package sqltext

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strconv"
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
	open        byte // the quote around the place where the text lands, or 0
}

// opens are the quotes that a text can land between, and none.
var opens = []byte{0, '\'', '"', '`'}

// cutOff stands for the quote around a text that the code cuts to a length. It is the end of
// no text, so no escape helps there: half of a doubled quote closes the value.
const cutOff = byte(1)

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
		return c.back(visit{c.varOf(e), joined, since, e.Pos(), c.open}, ours)
	}

	switch e := e.(type) {
	case *ast.Ident, *ast.SelectorExpr:
		return c.variable(c.varOf(e), joined)
	case *ast.BinaryExpr:
		c.join(e.X, c.open)
		c.join(e.Y, c.openAfter(e.X, c.open))
	case *ast.CallExpr:
		return c.call(e, result, joined)
	case *ast.IndexExpr:
		return c.text(e.X, 0, joined)
	case *ast.SliceExpr:
		if c.cuts(e) {
			return c.within(cutOff, func() source { return c.text(e.X, 0, joined) })
		}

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
	src, text, before := unseen, byte(0), byte(0)

	for _, val := range c.holds[at.of] {
		// A builder's text goes on where the last piece ended.
		starts := []byte{at.open}
		if val.joined {
			if val.verb == 0 {
				before = text
			}

			starts = c.opensAtVerb(val.format, val.verb, before)
			text = c.openAfter(val.expr, text)
		} else {
			text = c.openAfter(val.expr, 0)
		}

		if at.since == token.NoPos || val.expr != nil && at.since <= val.expr.Pos() && val.expr.End() <= at.upTo {
			for _, start := range starts {
				src = max(src, c.within(start, func() source { return c.value(val, at.joined) }))
			}
		}
	}

	c.seen[at] = true

	if src > c.known[at] {
		c.known[at], c.changed = src, true
	}

	return c.known[at]
}

// within walks on with another quote open around the text.
func (c *checker) within(open byte, walk func() source) source {
	outer := c.open
	c.open = open
	src := walk()
	c.open = outer

	return src
}

func (c *checker) value(val value, joined bool) source {
	switch {
	case val.joined:
		c.join(val.expr, c.open)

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
func (c *checker) join(e ast.Expr, open byte) {
	src := c.within(open, func() source { return c.text(e, 0, true) })
	c.worst = max(c.worst, src)

	if src >= outside || open == '\'' && src == unknown {
		c.report(e)
	}
}

// openAfter returns the quote that is open after the constants that e is joined
// from: ' after "name = '", so what follows is inside a quoted value.
func (c *checker) openAfter(e ast.Expr, open byte) byte {
	switch e := ast.Unparen(e).(type) {
	case *ast.BinaryExpr:
		return c.openAfter(e.Y, c.openAfter(e.X, open))
	case *ast.Ident:
		if left, isKnown := c.leftOpen(e); isKnown && open == 0 {
			return left
		}
	}

	return openIn(c.constant(e), open)
}

// leftOpen returns the quote that is open at the end of what a local variable holds where it
// is used: the ' of q in q = q + name + "'", after q := "name = '".
func (c *checker) leftOpen(use *ast.Ident) (open byte, isKnown bool) {
	if left, ok := c.left[use]; ok {
		return left, true
	}

	v := c.varOf(use)
	if v == nil || v.IsField() || c.constant(use) != "" {
		return 0, false
	}

	var held []value // from the last text that took the place of the others

	for _, val := range slices.Backward(c.holds[v]) {
		if val.expr == nil || val.expr.Pos() < v.Pos() || use.Pos() < val.expr.End() {
			continue
		}

		held = append(held, val)

		if !val.joined {
			break
		}
	}

	for _, val := range slices.Backward(held) {
		open = c.openAfter(val.expr, open)
	}

	c.left[use] = open

	return open, len(held) > 0
}

// cuts reports a slice that can end or start in the middle of an escaped quote. Outside of quotes,
// columns[:len(columns)-2] only takes the last comma off a list, and where[5:] the first AND.
func (c *checker) cuts(e *ast.SliceExpr) bool {
	// A part of a list, vals[i:end], has whole texts in it. Bytes and runes are the letters of one.
	if list, ok := typeutil.Under[*types.Slice](c.pass.TypesInfo.TypeOf(e)); ok {
		if letter, isBasic := typeutil.Under[*types.Basic](list.Elem()); !isBasic || letter.Info()&types.IsInteger == 0 {
			return false
		}
	}

	if c.open != 0 || e.High == nil {
		return c.open != 0
	}

	end, ok := ast.Unparen(e.High).(*ast.BinaryExpr)
	if !ok || end.Op != token.SUB {
		return true
	}

	size, ok := ast.Unparen(end.X).(*ast.CallExpr)

	return !ok || len(size.Args) != 1 || types.ExprString(size.Fun) != "len" || nameOf(size.Args[0]) != nameOf(e.X)
}

func openIn(text string, open byte) byte {
	inComment := false

	for i := range len(text) {
		switch {
		case inComment:
			inComment = text[i] != '\n'
		case open == 0 && strings.HasPrefix(text[i:], "--"):
			inComment = true
		case open == text[i]:
			open = 0
		case open == 0 && slices.Contains(opens, text[i]):
			open = text[i]
		}
	}

	return open
}

func (c *checker) constant(e ast.Expr) string {
	if val := c.pass.TypesInfo.Types[e].Value; val != nil && val.Kind() == constant.String {
		return constant.StringVal(val)
	}

	return ""
}

func (c *checker) variable(v *types.Var, joined bool) source {
	if v == nil {
		return ours
	}

	// What we put in a field of another package counts when we know what else is there.
	if v.IsField() && v.Pkg() != c.pass.Pkg && (c.unseen(v) >= outside || v.Pkg().Path() == "database/sql") {
		return c.unseen(v)
	}

	src := c.back(visit{of: v, joined: joined, open: c.open}, c.unseen(v))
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
	case holdsSQL.MatchString(v.Name()), saysSafe(v.Name()):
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
	case holdsSQL.MatchString(field.Name()), saysSafe(field.Name()):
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
	if fn != nil && isSanitizer(fn) {
		if makesSafe(fn, c.open) {
			return ours
		}

		return c.most(c.parts(call), joined)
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
	case escapes.MatchString(name):
		return c.text(call.Args[0], 0, joined)
	case slices.Contains(httpreq.Packages, path), isMessage(recv):
		return request
	case strings.HasPrefix(name, "fmt.Sprint"):
		c.format(call.Args)

		return ours
	case strings.HasPrefix(name, "fmt.Append"):
		c.format(call.Args[1:])

		return c.text(call.Args[0], 0, joined)
	case name == "strings.Join":
		open := c.open
		if c.openAfter(call.Args[1], open) != open {
			open = 0
		}

		c.join(call.Args[0], open)

		return ours
	case strings.HasPrefix(name, "strings.Replace") && len(call.Args) > 2:
		if c.doublesOpen(call.Args) {
			return ours
		}

		c.join(call.Args[2], 0)

		return c.text(call.Args[0], 0, joined)
	case name == "(*strings.Replacer).Replace":
		if c.replacesOpen(c.parts(call)[0]) {
			return ours
		}

		c.join(c.parts(call)[0], 0)

		return c.most(call.Args, joined)
	case strings.HasPrefix(name, "(*regexp.Regexp).ReplaceAll") && c.leavesPlain(c.parts(call)[0], call.Args[1]):
		return ours
	case handsOn.MatchString(name):
		return c.most(c.parts(call), joined)
	case plain.MatchString(path):
		return ours
	}

	flow := flowsOf(c.pass, fn)
	if c.open != 0 && strings.IndexByte(flow.Safe, c.open) >= 0 {
		return ours
	}

	known := origin{c.given(call)}
	if result == 0 {
		c.pass.ImportObjectFact(fn.Origin(), &known)
	}

	src := known.From

	for _, p := range flow.Gives {
		switch {
		case p.At >= len(call.Args):
		case p.Joined:
			c.join(call.Args[p.At], p.Open)
		default:
			src = max(src, c.text(call.Args[p.At], 0, joined))
		}
	}

	// A folder of the settings, made by a method. What is known of the method counts first: the OrderBy() of
	// ListOptions can be the request's.
	if src == unknown && recv != nil && len(call.Args) == 0 && settings.MatchString(typeutil.TypeName(recv.Type())) {
		return ours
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

// verb finds what fmt writes an argument for, and the number that it can name: %[2]s.
var verb = regexp.MustCompile(`%[^a-zA-Z%\[]*(?:\[(\d+)\])?[a-zA-Z]`)

// format holds the arguments of fmt.Sprintf to the rule.
func (c *checker) format(args []ast.Expr) {
	if len(args) == 0 {
		return
	}

	for i, a := range args {
		for _, open := range c.opensAtVerb(args[0], i, c.open) {
			c.join(a, open)
		}
	}
}

// opensAtVerb returns the quotes that are open where a format writes its argument i, one for
// each place that is different: '%[1]s' OR id = %[1]s. The format itself is argument 0.
func (c *checker) opensAtVerb(format ast.Expr, i int, open byte) []byte {
	if i == 0 {
		return []byte{open}
	}

	text := strings.ReplaceAll(c.constant(format), "%%", "")

	var around []byte

	arg := 0
	for _, at := range verb.FindAllStringSubmatchIndex(text, -1) {
		arg++
		if at[2] >= 0 {
			arg, _ = strconv.Atoi(text[at[2]:at[3]])
		}

		if here := openIn(text[:at[0]], open); arg == i && !slices.Contains(around, here) {
			around = append(around, here)
		}
	}

	if len(around) == 0 {
		return []byte{0}
	}

	return around
}

// leavesPlain reports a pattern of ours that leaves nothing in a text that can change the query: between quotes all but
// a quote, and outside of them a number. There, what it puts back counts too: "1;;" with a dash for each sign is 1--.
func (c *checker) leavesPlain(pattern, with ast.Expr) bool {
	v := c.varOf(pattern)
	if v == nil || len(c.holds[v]) != 1 || v.Exported() {
		return false
	}

	leaves, puts := leavesNoQuote, c.constant(with)
	if c.open == 0 {
		leaves = leavesDigits
	}

	compiled, ok := ast.Unparen(c.holds[v][0].expr).(*ast.CallExpr)

	return ok && typeutil.IsFunc(typeutil.CalleeFunc(c.pass.TypesInfo, compiled), "regexp", "MustCompile") &&
		leaves.MatchString(c.constant(compiled.Args[0])) && c.pass.TypesInfo.Types[with].Value != nil &&
		(puts == "" || c.open != 0 && !strings.ContainsAny(puts, "'\"`$\\ ;()"))
}

// replacesOpen reports a strings.NewReplacer that escapes the quote around the text: '
// to double it, or for a database that is not Postgres \' with \\. We must have written each
// pair, and no other one may bring back what the escape is made of: "%27", "'".
func (c *checker) replacesOpen(replacer ast.Expr) bool {
	if v := c.varOf(replacer); v != nil && len(c.holds[v]) == 1 {
		replacer = c.holds[v][0].expr
	}

	call, ok := ast.Unparen(replacer).(*ast.CallExpr)
	if !ok || c.open == 0 || slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return c.pass.TypesInfo.Types[e].Value == nil }) {
		return false
	}

	open, to, brings := string(c.open), map[string]string{}, ""

	for i := 0; i+1 < len(call.Args); i += 2 {
		from, val := c.constant(call.Args[i]), c.constant(call.Args[i+1])
		to[from] = val

		if from != open && from != `\` {
			brings += val
		}
	}

	if strings.Contains(brings, open) {
		return false
	}

	if to[open] == open+open {
		return !strings.Contains(to[`\`], open)
	}

	return to[open] == `\`+open && to[`\`] == `\\` && !strings.Contains(brings, `\`) && !slices.ContainsFunc(c.pass.Pkg.Imports(), func(p *types.Package) bool {
		return postgres.MatchString(p.Path())
	})
}

// doublesOpen reports strings.ReplaceAll(x, "'", "”") between single quotes, the way SQL
// escapes one. Between other quotes, outside of them, or for the first one alone, it is no escape.
func (c *checker) doublesOpen(args []ast.Expr) bool {
	from, to := c.constant(args[1]), c.constant(args[2])
	if len(args) > 3 { // strings.Replace
		n := c.pass.TypesInfo.Types[args[3]].Value
		if n == nil || constant.Sign(n) >= 0 {
			return false
		}
	}

	return c.open != 0 && from == string(c.open) && to == from+from
}
