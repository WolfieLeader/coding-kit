// Package telemetrykeys reports telemetry keys that leak personal data or
// explode metric cardinality:
//
//  1. An OpenTelemetry span attribute whose key names personal data or a
//     secret (email, phone, password, ssn, iban, card number, cvv, birth date,
//     cookie, secret), passed to Span.SetAttributes or trace.WithAttributes.
//     Traces are kept and searched with fewer access controls than the
//     database; the user's ID or a hash identifies the user as well.
//  2. A metric attribute or label whose key holds an ID or personal data
//     (user_id, request_id, session_id, trace_id, order_id, email, client_ip
//     ...), passed to OpenTelemetry's metric.WithAttributes or named in a
//     Prometheus NewCounterVec, NewGaugeVec, NewHistogramVec or NewSummaryVec
//     (prometheus, promauto, or promauto.With(reg)).
//     "Every unique combination of key-value label pairs represents a new
//     time series"; Prometheus names user IDs and email addresses as labels
//     not to use (https://prometheus.io/docs/practices/naming/#labels).
//
// A key is cut into words at dots, underscores, dashes and case changes, so
// user.email, userEmail and user_email all end in the word email. A later word
// (email.verified, password.length, email_hash) makes it a fact about the
// data, not the data, and a Bool attribute holds none. Only keys written as
// constants are read, in place or in a variable of the same function or package.
package telemetrykeys

import (
	"go/ast"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports personal data in span attributes and IDs in metric labels.
var Analyzer = &analysis.Analyzer{
	Name: "telemetrykeys",
	Doc:  "report span attributes that name personal data and metric attributes or labels that hold IDs",
	Run:  run,
}

const (
	attribute  = "go.opentelemetry.io/otel/attribute"
	trace      = "go.opentelemetry.io/otel/trace"
	metric     = "go.opentelemetry.io/otel/metric"
	prometheus = "github.com/prometheus/client_golang/prometheus"
	promauto   = "github.com/prometheus/client_golang/prometheus/promauto"
)

// entityWords before "id" (or "ids") name a value with no bound: one per
// user, request or event.
var entityWords = []string{
	"user", "enduser", "request", "req", "session", "trace", "span", "order", "customer", "account", "device",
	"message", "msg", "event", "transaction", "payment", "correlation", "conversation", "visitor",
}

// sameID are last words that leave one value for each ID: user_id_hash.
var sameID = []string{"value", "raw", "hash"}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			checkCall(pass, s, call, fn)
		}
	})

	return nil, nil
}

func checkCall(pass *analysis.Pass, s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) {
	switch {
	case typeutil.IsFunc(fn, trace, "WithAttributes") || isSetAttributes(fn):
		for _, p := range parts(s, call.Args) {
			if key := attributeKey(s, p.value); sensitive.PersonalData(key) {
				pass.Reportf(p.at.Pos(), "span attribute %q names personal data: traces are kept and searched with "+
					"fewer access controls than the database; record the user's ID or a hash instead", key)
			}
		}
	case typeutil.IsFunc(fn, metric, "WithAttributes"):
		for _, p := range parts(s, call.Args) {
			checkLabel(pass, p.at, attributeKey(s, p.value))
		}
	case isPrometheusVec(fn):
		for _, p := range parts(s, call.Args[1:]) {
			checkLabel(pass, p.at, s.Text(p.value))
		}
	}
}

// part is a value that a call gets, and the place to report it.
type part struct{ at, value ast.Expr }

// parts returns the values that each argument brings.
func parts(s *httpreq.Scope, args []ast.Expr) []part {
	var all []part

	for _, arg := range args {
		for _, value := range values(s, arg, map[ast.Expr]bool{}) {
			at := arg
			if arg.Pos() <= value.Pos() && value.End() <= arg.End() {
				at = value
			}

			all = append(all, part{at, value})
		}
	}

	return all
}

// values returns what e brings: itself, what its variable holds, the items of a list,
// and those of what append adds to and gets.
func values(s *httpreq.Scope, e ast.Expr, seen map[ast.Expr]bool) []ast.Expr {
	var all []ast.Expr

	for _, held := range s.Held(e) {
		if seen[held] {
			continue
		}

		seen[held] = true

		var items []ast.Expr

		switch held := held.(type) {
		case *ast.Ident:
			if s.Var(held) != nil {
				items = []ast.Expr{held}
			}
		case *ast.CompositeLit:
			items = held.Elts
		case *ast.CallExpr:
			if b, ok := s.Info.Uses[typeutil.UsedIdent(held.Fun)].(*types.Builtin); ok && b.Name() == "append" {
				items = held.Args
			}
		}

		if items == nil {
			all = append(all, held)
		}

		for _, item := range items {
			all = append(all, values(s, item, seen)...)
		}
	}

	return all
}

func checkLabel(pass *analysis.Pass, at ast.Node, key string) {
	switch {
	case unbounded(key):
		pass.Reportf(at.Pos(), "metric label %q takes a new value per user or request, and every value is a new time series: "+
			"drop the label and put the ID on the span or the log line", key)
	case sensitive.PersonalData(key):
		pass.Reportf(at.Pos(), "metric label %q names personal data or a secret, and more people read metrics than the database: "+
			"drop the label", key)
	}
}

// isSetAttributes says whether fn is a SetAttributes that takes only
// attribute.KeyValue values, such as trace.Span's.
func isSetAttributes(fn *types.Func) bool {
	if fn == nil || fn.Name() != "SetAttributes" || fn.Signature().Params().Len() != 1 {
		return false
	}

	slice, ok := fn.Signature().Params().At(0).Type().(*types.Slice)

	return ok && typeutil.IsNamedType(slice.Elem(), attribute, "KeyValue")
}

func isPrometheusVec(fn *types.Func) bool {
	return slices.ContainsFunc([]string{"NewCounterVec", "NewGaugeVec", "NewHistogramVec", "NewSummaryVec"}, func(name string) bool {
		return typeutil.IsFunc(fn, prometheus, name) || typeutil.IsFunc(fn, promauto, name) ||
			typeutil.IsMethod(fn, promauto, "Factory", name)
	})
}

// attributeKey returns the constant key of attribute.String("k", v) (or Int,
// Int64 ...), or of attribute.Key("k").String(v), and "" for anything else. A Bool or
// BoolSlice attribute holds no data, and a number under a token's name counts tokens,
// so neither has a key to read.
func attributeKey(s *httpreq.Scope, e ast.Expr) string {
	call, _ := ast.Unparen(e).(*ast.CallExpr)

	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != attribute || fn.Name() == "Bool" || fn.Name() == "BoolSlice" {
		return ""
	}

	var name ast.Expr = call
	if sel, isSel := ast.Unparen(call.Fun).(*ast.SelectorExpr); isSel && fn.Signature().Recv() != nil {
		name = sel.X
	} else if len(call.Args) > 0 {
		name = call.Args[0]
	}

	if held := s.Held(name); len(held) == 1 {
		name = held[0]
	}

	key := s.Text(name)

	isNumber := strings.HasPrefix(fn.Name(), "Int") || strings.HasPrefix(fn.Name(), "Float")
	if isNumber && strings.HasSuffix(strings.ToLower(key), "token") {
		return ""
	}

	return key
}

// unbounded says whether a metric label with this name takes a new value for
// each user, request or event.
func unbounded(key string) bool {
	ws := typeutil.Words(key)
	for len(ws) > 1 && slices.Contains(sameID, ws[len(ws)-1]) {
		ws = ws[:len(ws)-1]
	}

	last := ws[len(ws)-1]
	entity, isID := strings.CutSuffix(last, "id")

	return last == "uuid" || isID && slices.Contains(entityWords, entity) ||
		(last == "id" || last == "ids") && len(ws) > 1 && slices.Contains(entityWords, ws[len(ws)-2])
}
