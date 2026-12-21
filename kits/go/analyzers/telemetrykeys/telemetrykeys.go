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
// user.email, userEmail and user_email all hold the word email. A qualifier
// after the word (email.verified, password.length, email_type) names a
// property, not the data, and a Bool attribute holds none. Only keys written
// as constants are read.
package telemetrykeys

import (
	"go/ast"
	"go/constant"
	"go/types"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports personal data in span attributes and IDs in metric labels.
var Analyzer = &analysis.Analyzer{
	Name:     "telemetrykeys",
	Doc:      "report span attributes that name personal data and metric attributes or labels that hold IDs",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const (
	attribute  = "go.opentelemetry.io/otel/attribute"
	trace      = "go.opentelemetry.io/otel/trace"
	metric     = "go.opentelemetry.io/otel/metric"
	prometheus = "github.com/prometheus/client_golang/prometheus"
	promauto   = "github.com/prometheus/client_golang/prometheus/promauto"
)

// personalWords name personal data or a secret; personalPairs do so as two
// words in a row.
var (
	personalWords = []string{"email", "phone", "password", "passwd", "ssn", "iban", "cookie", "secret", "cvv", "dob", "birthdate"}
	personalPairs = [][2]string{{"card", "number"}, {"birth", "date"}}
)

// entityWords before "id" (or "ids", "uuid") name a value with no bound:
// one per user, request or event.
var entityWords = []string{
	"user", "request", "req", "session", "trace", "span", "order", "customer", "account", "device",
	"message", "msg", "event", "transaction", "payment", "correlation", "conversation", "visitor",
}

// unboundedWords hold an unbounded value on their own.
var unboundedWords = []string{"email", "uuid", "phone"}

// qualifierWords after a matched word make the key a property of the value,
// not the value: email.verified, password.length, email_type.
var qualifierWords = []string{"type", "template", "kind", "verified", "valid", "enabled", "status", "length", "len", "count"}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			if call, isCall := n.(*ast.CallExpr); isCall {
				checkCall(pass, call)
			}

			return true
		})
	})
}

func checkCall(pass *analysis.Pass, call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)

	switch {
	case typeutil.IsFunc(fn, trace, "WithAttributes") || isSetAttributes(fn):
		for _, arg := range call.Args {
			if key, ok := attributeKey(pass.TypesInfo, arg); ok && personal(words(key)) {
				pass.Reportf(arg.Pos(), "span attribute %q names personal data: traces are kept and searched with "+
					"fewer access controls than the database; record the user's ID or a hash instead", key)
			}
		}
	case typeutil.IsFunc(fn, metric, "WithAttributes"):
		for _, arg := range call.Args {
			if key, ok := attributeKey(pass.TypesInfo, arg); ok && unbounded(words(key)) {
				reportMetric(pass, arg, key)
			}
		}
	case isPrometheusVec(fn) && len(call.Args) == 2:
		checkLabels(pass, call.Args[1])
	}
}

// checkLabels reports each unbounded label in a Prometheus label list.
func checkLabels(pass *analysis.Pass, list ast.Expr) {
	labels, ok := ast.Unparen(list).(*ast.CompositeLit)
	if !ok {
		return
	}

	for _, elt := range labels.Elts {
		if key, ok := constString(pass.TypesInfo, elt); ok && unbounded(words(key)) {
			reportMetric(pass, elt, key)
		}
	}
}

func reportMetric(pass *analysis.Pass, at ast.Node, key string) {
	pass.Reportf(at.Pos(), "metric label %q takes a new value per user or request, and every value is a new time series: "+
		"drop the label and put the ID on the span or the log line", key)
}

// isSetAttributes says whether fn is a SetAttributes method that takes
// attribute.KeyValue values, such as trace.Span's.
func isSetAttributes(fn *types.Func) bool {
	if fn == nil || fn.Name() != "SetAttributes" {
		return false
	}

	sig, ok := fn.Type().(*types.Signature)
	if !ok || sig.Recv() == nil || !sig.Variadic() || sig.Params().Len() != 1 {
		return false
	}

	slice, ok := sig.Params().At(0).Type().(*types.Slice)

	return ok && typeutil.IsNamedType(slice.Elem(), attribute, "KeyValue")
}

func isPrometheusVec(fn *types.Func) bool {
	return slices.ContainsFunc([]string{"NewCounterVec", "NewGaugeVec", "NewHistogramVec", "NewSummaryVec"}, func(name string) bool {
		return typeutil.IsFunc(fn, prometheus, name) || typeutil.IsFunc(fn, promauto, name) ||
			typeutil.IsMethod(fn, promauto, "Factory", name)
	})
}

// attributeKey returns the constant key of attribute.String("k", v) (or Int,
// Int64 ...), or of attribute.Key("k").String(v). A Bool or BoolSlice
// attribute holds no data, so it has no key to read.
func attributeKey(info *types.Info, e ast.Expr) (string, bool) {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return "", false
	}

	fn := typeutil.CalleeFunc(info, call)
	if fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != attribute || fn.Name() == "Bool" || fn.Name() == "BoolSlice" {
		return "", false
	}

	if fn.Signature().Recv() != nil {
		sel, isSel := ast.Unparen(call.Fun).(*ast.SelectorExpr)
		if !isSel {
			return "", false
		}

		return constString(info, sel.X)
	}

	if len(call.Args) == 0 {
		return "", false
	}

	return constString(info, call.Args[0])
}

func constString(info *types.Info, e ast.Expr) (string, bool) {
	tv, ok := info.Types[e]
	if !ok || tv.Value == nil || tv.Value.Kind() != constant.String {
		return "", false
	}

	return constant.StringVal(tv.Value), true
}

func personal(ws []string) bool {
	for i, w := range ws {
		if slices.Contains(personalWords, w) && !qualified(ws[i+1:]) {
			return true
		}

		if i+1 < len(ws) && slices.Contains(personalPairs, [2]string{w, ws[i+1]}) && !qualified(ws[i+2:]) {
			return true
		}
	}

	return false
}

func unbounded(ws []string) bool {
	for i, w := range ws {
		if qualified(ws[i+1:]) {
			continue
		}

		if slices.Contains(unboundedWords, w) {
			return true
		}

		if (w == "id" || w == "ids" || w == "uuid") && i > 0 && slices.Contains(entityWords, ws[i-1]) {
			return true
		}

		if w == "ip" && i > 0 && (ws[i-1] == "client" || ws[i-1] == "remote" || ws[i-1] == "user") {
			return true
		}
	}

	return false
}

// qualified says whether rest, the words after a match, hold a qualifier.
func qualified(rest []string) bool {
	return slices.ContainsFunc(rest, func(w string) bool { return slices.Contains(qualifierWords, w) })
}

// words cuts a key into lower-case words at '.', '_', '-', ' ' and case
// changes: user.email, userEmail and user_email are all user, email.
func words(key string) []string {
	var (
		ws    []string
		start int
	)

	runes := []rune(key)
	flush := func(end int) {
		if end > start {
			ws = append(ws, strings.ToLower(string(runes[start:end])))
		}
	}

	for i, r := range runes {
		switch {
		case r == '.' || r == '_' || r == '-' || r == ' ':
			flush(i)
			start = i + 1
		case i > start && unicode.IsUpper(r) &&
			(!unicode.IsUpper(runes[i-1]) || i+1 < len(runes) && unicode.IsLower(runes[i+1])):
			flush(i)
			start = i
		}
	}

	flush(len(runes))

	return ws
}
