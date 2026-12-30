// Package sqltext reports a value from outside that becomes part of the text
// of a query, through pgx or database/sql.
//
// It keeps one table of what each variable, parameter, result and field of the
// package is given (index.go), and walks it back from every query to where the
// text comes from (walk.go). A function's facts carry the same question to its
// callers in other packages.
package sqltext

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports a value from outside that becomes part of a query's text. With its flag
// strict, it also reports every text that wasn't written in the code (strict.go).
var Analyzer = newAnalyzer()

func newAnalyzer() *analysis.Analyzer {
	a := &analysis.Analyzer{
		Name:      "sqltext",
		Doc:       "report a value from outside that becomes part of a query's text",
		FactTypes: []analysis.Fact{(*flows)(nil), (*origin)(nil)},
	}
	strict := a.Flags.Bool("strict", false, "also report every query whose text wasn't written in the code")
	a.Run = func(pass *analysis.Pass) (any, error) {
		files := slices.DeleteFunc(slices.Clone(pass.Files), func(f *ast.File) bool { return typeutil.IsTestFile(pass, f) })
		if *strict {
			reportUnwritten(pass, files)
		}

		reportOutside(pass, files)

		return nil, nil
	}

	return a
}

// flows says which parameters of a function end in a query that it runs, and
// which in the text that it returns.
type flows struct {
	Runs, Gives []param
	Safe        string // the quotes between which the result is safe, because the function doubles them
}

func (*flows) AFact() {}

// param is a parameter, and whether the function joins it to other text.
type param struct {
	At     int
	Joined bool
	Open   byte // the quote that the function puts before it
}

// origin says where the text of a function's result or of a field comes from,
// when another package would assume something else.
type origin struct{ From source }

func (*origin) AFact() {}

// source says where a text comes from, the most dangerous last.
type source int

const (
	ours    source = iota // constants, numbers, quoted names
	setting               // the argument of a constructor
	unknown               // code that this package doesn't show
	outside               // a caller, or a struct that someone else fills in
	request               // the request itself
)

type checker struct {
	pass *analysis.Pass

	// The table.
	holds    map[*types.Var][]value
	from     map[*types.Var]source // what else may fill the variable
	settings map[*types.Var]bool   // the fields that the program's owner fills in
	checked  map[*types.Var][]check
	elems    map[*types.Var]ast.Expr // the list that a loop variable goes over
	lits     map[*types.Var][]*types.Signature
	params   []*types.Var // those of the function literals
	lookups  []lookup
	queries  []value
	asks     map[ast.Node]bool // the functions that run a query
	around   ast.Node          // the declaration that is being indexed
	until    token.Pos         // where a check that is made now stops to count

	// The walk back.
	seen    map[visit]bool // false while the walk is still behind the variable
	known   map[visit]source
	guessed bool // the walk came by a variable that it was still behind
	changed bool
	done    map[token.Pos]bool
	quiet   bool
	left    map[*ast.Ident]byte // what leftOpen said about a use
	open    byte                // the quote around the text at hand, or 0
	worst   source              // the worst part of a joined text, in a quiet walk
}

func reportOutside(pass *analysis.Pass, files []*ast.File) {
	c := &checker{
		pass: pass, holds: map[*types.Var][]value{}, from: map[*types.Var]source{}, settings: map[*types.Var]bool{},
		checked: map[*types.Var][]check{}, elems: map[*types.Var]ast.Expr{}, lits: map[*types.Var][]*types.Signature{},
		asks: map[ast.Node]bool{}, known: map[visit]source{}, done: map[token.Pos]bool{}, left: map[*ast.Ident]byte{},
	}

	c.fillTable(files)
	c.settle(c.judge)
	c.exportFacts()
}

// judge holds every query to the rule.
func (c *checker) judge() {
	for _, q := range c.queries {
		if q.joined {
			c.join(q.expr, q.open)
		} else if c.text(q.expr, q.result, false) == request {
			c.report(q.expr)
		}
	}
}

func (c *checker) report(e ast.Expr) {
	if c.quiet || c.done[e.Pos()] {
		return
	}

	c.done[e.Pos()] = true

	for _, f := range c.pass.Files {
		if f.FileStart <= e.Pos() && e.Pos() < f.FileEnd && !typeutil.IsGenerated(f) {
			c.pass.Reportf(e.Pos(), "%s becomes part of the query's text: send it as a parameter, or pick one of your own constants with it", types.ExprString(e))
		}
	}
}

func (c *checker) exportFacts() {
	asked := c.seen
	c.quiet = true
	scope := c.pass.Pkg.Scope()

	for _, name := range scope.Names() {
		switch obj := scope.Lookup(name).(type) {
		case *types.Func:
			c.exportFlows(obj, asked)
		case *types.TypeName:
			if named, ok := obj.Type().(*types.Named); ok {
				for m := range named.Methods() {
					c.exportFlows(m, asked)
				}
			}

			if s, ok := typeutil.Under[*types.Struct](obj.Type()); ok {
				for f := range s.Fields() {
					// Not so in type Range net.IPNet. The walk is slow, and most fields need none.
					if f.Pkg() == c.pass.Pkg && f.Exported() && httpreq.IsText(f.Type()) && len(c.holds[f]) > 0 {
						c.exportOrigin(f, f, unknown)
					}
				}
			}
		}
	}
}

func (c *checker) exportFlows(fn *types.Func, asked map[visit]bool) {
	if !fn.Exported() {
		return
	}

	sig := fn.Signature()
	library := c.pass.Module != nil && c.pass.Module.Version != "" // nobody sees a report in it

	fact := flows{Runs: slices.DeleteFunc(reached(sig, asked), func(p param) bool {
		v := sig.Params().At(p.At)

		return c.from[v] == unknown || c.unseen(v) == outside && p.Joined && !library // in Gives, or reported here
	})}

	if givesText(sig) {
		c.exportOrigin(fn, sig.Results().At(0), ours)
		fact.Gives = reached(sig, c.seen)
		if len(fact.Gives) > 0 {
			fact.Safe = c.safeIn(sig.Results().At(0))
		}
	}

	if len(fact.Runs)+len(fact.Gives) > 0 {
		c.pass.ExportObjectFact(fn, &fact)
	}
}

// exportOrigin walks back from v, without a report, and says where its text comes
// from: up to safest, or the request. Another package assumes what is in between.
func (c *checker) exportOrigin(of types.Object, v *types.Var, safest source) {
	var from source

	c.settle(func() {
		c.worst = ours
		from = max(c.variable(v, false), c.worst)
	})

	if (from <= safest || from == request) && of.Exported() && httpreq.IsText(v.Type()) && len(c.holds[v]) > 0 {
		c.pass.ExportObjectFact(of, &origin{from})
	}
}

// safeIn returns the quotes between which v holds nothing from outside, as it doubles them.
func (c *checker) safeIn(v *types.Var) string {
	var safe strings.Builder

	for _, open := range opens[1:] {
		var from source

		c.settle(func() {
			c.worst = ours
			from = max(c.within(open, func() source { return c.variable(v, false) }), c.worst)
		})

		if from == ours {
			safe.WriteString(string(open))
		}
	}

	return safe.String()
}

// reached returns the parameters that the walks behind seen came by.
func reached(sig *types.Signature, seen map[visit]bool) []param {
	var params []param

	for i := range sig.Params().Len() {
		for _, joined := range []bool{false, true} {
			for _, open := range opens {
				if _, ok := seen[visit{of: sig.Params().At(i), joined: joined, open: open}]; ok {
					params = append(params, param{At: i, Joined: joined, Open: open})
				}
			}
		}
	}

	return params
}

func flowsOf(pass *analysis.Pass, fn *types.Func) flows {
	var fact flows

	pass.ImportObjectFact(fn.Origin(), &fact)

	return fact
}
