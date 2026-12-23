package sqltext

import (
	"go/types"
	"regexp"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	quotes = regexp.MustCompile(`(?i)quote|escape|sanitize`)
	quoted = regexp.MustCompile(`(?i)(?:quote|escape|sanitize)d`)
	undoes = regexp.MustCompile(`(?i)un(?:quote|escape|sanitize)`)

	// holdsSQL names a variable whose text is SQL: the code that fills it is held to the rule.
	holdsSQL = regexp.MustCompile(`(?i)sql|query|stmt|statement|clause|where|pred|condition|expr`)
	// settings names a type that the program's owner fills in.
	settings = regexp.MustCompile(`(?i)(?:config|options|opts|settings|policy)$`)

	// checks names a function that holds its argument against a list or a pattern.
	checks = regexp.MustCompile(`(?i)^(?:is|must)?(?:valid|allowed|known|parse|match)|^Atoi$`)
	// lenient names the packages whose checks take a text with a quote in it, such as url.Parse and json.Valid.
	lenient = regexp.MustCompile(`^(?:net/(?:http|mail|textproto|url)|encoding|flag|go|html|mime|path|text|unicode)(?:/|$)`)

	// decodes names a function that fills a struct from a text.
	decodes = regexp.MustCompile(`(?i)decode|unmarshal|bind`)
	// stored names a method that returns what the program itself put with the request.
	stored = regexp.MustCompile(`^(?:(?:Must)?Get(?:String)?|Value|Locals)$`)

	// handsOn names the functions of Go that return the text they get.
	handsOn = regexp.MustCompile(`^\(?\*?(?:bytes|io|maps|path|path/filepath|slices|strings)\.|^strconv\.\w*[qQ]uote|^\(?\*?encoding/\w+\.(?:Encoding\)\.)?Decode|^html\.Un|^regexp\.QuoteMeta$`)
	// plain names the packages whose functions return times, numbers, hashes, or the program's own files.
	plain = regexp.MustCompile(`^(?:time|strconv|math|crypto|hash|encoding/(?:hex|base64)|embed|os|runtime)(?:/|$)`)

	requestPackages = []string{"net/http", "net/url", "mime/multipart"}
)

// saysSafe reports a name such as quotedColumn.
func saysSafe(name string) bool { return quoted.MatchString(name) && !undoes.MatchString(name) }

// makesSafe reports a function that quotes a name, such as pgx.Identifier.Sanitize.
func makesSafe(fn *types.Func) bool {
	return quotes.MatchString(fn.Name()) && !undoes.MatchString(fn.Name()) && !handsOn.MatchString(fn.FullName())
}

// isCheck reports a function that holds its arguments against a list or a pattern.
func isCheck(fn *types.Func) bool {
	return checks.MatchString(fn.Name()) && fn.Pkg() != nil && !lenient.MatchString(fn.Pkg().Path())
}

func givesText(sig *types.Signature) bool {
	return sig.Results().Len() > 0 && isText(sig.Results().At(0).Type())
}

func under[T types.Type](t types.Type) (T, bool) {
	if t == nil {
		var none T

		return none, false
	}

	u, ok := t.Underlying().(T)

	return u, ok
}

// isSet reports a map that says yes or no.
func isSet(m *types.Map) bool {
	b, ok := under[*types.Basic](m.Elem())

	return ok && b.Kind() == types.Bool
}

func isBuilder(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "strings", "Builder") || typeutil.IsNamedOrPtr(t, "bytes", "Buffer")
}

// deepest is how far isText looks into a type, which may hold itself: type Tree map[string]Tree.
const deepest = 8

// isText reports a type that can hold a caller's text. A number, a time and an
// ID can't.
func isText(t types.Type) bool { return holdsText(t, 0) }

func holdsText(t types.Type, depth int) bool {
	if t == nil || depth > deepest {
		return false
	}

	if isBuilder(t) || isReader(t) || typeutil.IsNamedOrPtr(t, "strings", "Replacer") {
		return true
	}

	holds := func(t types.Type) bool { return holdsText(t, depth+1) }

	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&types.IsString != 0
	case *types.Slice:
		b, ok := under[*types.Basic](u.Elem())

		return ok && (b.Kind() == types.Byte || b.Kind() == types.Rune) || holds(u.Elem())
	case *types.Array:
		return holds(u.Elem())
	case *types.Chan:
		return holds(u.Elem())
	case *types.Map:
		return holds(u.Elem()) || holds(u.Key())
	case *types.Pointer:
		return holds(u.Elem())
	case *types.Union:
		return slices.ContainsFunc(slices.Collect(u.Terms()), func(term *types.Term) bool { return holds(term.Type()) })
	case *types.Interface: // any, or what a type parameter may be
		return u.NumExplicitMethods() == 0 &&
			!slices.ContainsFunc(slices.Collect(u.EmbeddedTypes()), func(t types.Type) bool { return !holds(t) })
	case *types.Signature: // iter.Seq: a function that gets a function for each text
		if u.Params().Len() == 1 && u.Results().Len() == 0 {
			yield, ok := under[*types.Signature](u.Params().At(0).Type())

			return ok && holds(yield.Params())
		}
	case *types.Tuple:
		return slices.ContainsFunc(slices.Collect(u.Variables()), func(v *types.Var) bool { return holds(v.Type()) })
	}

	return false
}

func isError(t types.Type) bool {
	errorType, ok := under[*types.Interface](types.Universe.Lookup("error").Type())

	return ok && types.Implements(t, errorType)
}

// isRequest reports a request, a part of one that isn't text itself, or what a
// router makes of it: a type with a field or a method Request.
func isRequest(t types.Type) bool {
	if t == nil {
		return false
	}

	for _, name := range []string{"Request", "URL", "Values", "Header", "Form", "FileHeader"} {
		for _, path := range requestPackages {
			if typeutil.IsNamedOrPtr(t, path, name) {
				return true
			}
		}
	}

	switch obj, _, _ := types.LookupFieldOrMethod(t, true, nil, "Request"); obj := obj.(type) {
	case *types.Var:
		return isHTTPRequest(obj.Type())
	case *types.Func:
		return obj.Signature().Results().Len() == 1 && isHTTPRequest(obj.Signature().Results().At(0).Type())
	}

	return false
}

func isHTTPRequest(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "net/http", "Request") || typeutil.IsNamedOrPtr(t, "github.com/valyala/fasthttp", "Request")
}

var reads = regexp.MustCompile(`(?:Decoder|Reader|Scanner)$`)

// isReader reports a type that hands on the text it reads.
func isReader(t types.Type) bool {
	if t == nil {
		return false
	}

	obj, _, _ := types.LookupFieldOrMethod(t, true, nil, "Read")
	_, isMethod := obj.(*types.Func)

	return isMethod || reads.MatchString(typeName(t))
}

func typeName(t types.Type) string {
	if p, ok := types.Unalias(t).(*types.Pointer); ok {
		t = p.Elem()
	}

	if n, ok := types.Unalias(t).(*types.Named); ok {
		return n.Obj().Name()
	}

	return ""
}

// isMessage reports a Protocol Buffers message, which the caller of an RPC fills in.
func isMessage(recv *types.Var) bool {
	if recv == nil {
		return false
	}

	obj, _, _ := types.LookupFieldOrMethod(recv.Type(), true, nil, "ProtoReflect")

	return obj != nil
}

var queryMethods = []string{
	"Exec", "Query", "QueryRow", "Prepare", "ExecContext", "QueryContext", "QueryRowContext", "PrepareContext", "Queue",
	"Queryx", "QueryRowx", "QueryxContext", "QueryRowxContext", // sqlx builds Select and Get on them
}

var drivers = regexp.MustCompile(`^(?:database/sql|github\.com/jmoiron/sqlx|github\.com/jackc/pgx/.+)$`)

// queryArg returns which argument of fn is the text of a query, or -1. An
// interface of our own counts when its method returns a type of the driver.
func queryArg(fn *types.Func) int {
	sig := fn.Signature()
	if sig.Recv() == nil || !slices.Contains(queryMethods, fn.Name()) ||
		!isDriver(sig.Recv()) && !slices.ContainsFunc(slices.Collect(sig.Results().Variables()), isDriver) {
		return -1
	}

	at := -1

	for i := range sig.Params().Len() {
		if isString(sig.Params().At(i).Type()) {
			at = i // the last one: pgx has Prepare(ctx, name, sql)
		}
	}

	return at
}

func isString(t types.Type) bool {
	b, ok := types.Unalias(t).(*types.Basic)

	return ok && b.Kind() == types.String
}

func isDriver(v *types.Var) bool {
	t := v.Type()
	if p, ok := types.Unalias(t).(*types.Pointer); ok {
		t = p.Elem()
	}

	n, ok := types.Unalias(t).(*types.Named)

	return ok && n.Obj().Pkg() != nil && drivers.MatchString(n.Obj().Pkg().Path())
}
