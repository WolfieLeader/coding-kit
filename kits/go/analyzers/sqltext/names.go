package sqltext

import (
	"go/ast"
	"go/types"
	"regexp"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// quotes names a function that makes another text of a name. What it makes is read in its body.
	quotes = regexp.MustCompile(`(?i)quote|escape|sanitize`)
	// quoters are the functions of the drivers that put quotes around a name or a text, and double those in it. Between
	// other quotes that is no help. Another function that is named so has to show what it does: html.EscapeString is
	// safe in a page, and not in a query.
	quoters = regexp.MustCompile(`^(?:\(github\.com/jackc/pgx/v\d+\.Identifier\)\.Sanitize|github\.com/lib/pq\.Quote(?:Identifier|Literal)|` +
		`\(\*gorm\.io/gorm\.Statement\)\.Quote|vitess\.io/vitess/go/sqlescape\.EscapeIDs?)$`)
	// escapers double the single quotes in a text, and leave it to the code to put it between two.
	escapers = regexp.MustCompile(`^\(\*github\.com/jackc/pgx/v\d+/pgconn\.PgConn\)\.EscapeString$`)
	postgres = regexp.MustCompile(`^github\.com/(?:jackc/pgx|lib/pq)(?:/|$)`)
	// escapes names the functions of Go that escape a text for something else than SQL.
	escapes = regexp.MustCompile(`^(?:html\.EscapeString|net/url\.(?:Path|Query)Escape)$`)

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

	// handsOn names the functions of Go that return the text they get.
	handsOn = regexp.MustCompile(`^\(?\*?(?:bytes|io|maps|path|path/filepath|slices|strings)\.|^strconv\.\w*[qQ]uote|^\(?\*?encoding/\w+\.(?:Encoding\)\.)?Decode|^html\.Un|^regexp\.QuoteMeta$`)
	// plain names the packages whose functions return times, numbers, hashes, or the program's own files.
	plain = regexp.MustCompile(`^(?:time|strconv|math|crypto|hash|encoding/(?:hex|base64)|embed|os|runtime)(?:/|$)`)
)

// saysSafe reports a name such as quotedColumn, which asks the code that fills it for a quoted name.
func saysSafe(name string) bool { return quoted.MatchString(name) && !undoes.MatchString(name) }

// makesSafe reports a driver's function whose answer is safe with this quote open around it.
func makesSafe(fn *types.Func, open byte) bool {
	return open == 0 && quoters.MatchString(fn.FullName()) || open == '\'' && escapers.MatchString(fn.FullName())
}

// isSanitizer reports a function that makesSafe knows, in any place.
func isSanitizer(fn *types.Func) bool {
	return quoters.MatchString(fn.FullName()) || escapers.MatchString(fn.FullName())
}

// isCheck reports a function that holds its arguments against a list or a pattern.
func isCheck(fn *types.Func) bool {
	return checks.MatchString(fn.Name()) && fn.Pkg() != nil && !lenient.MatchString(fn.Pkg().Path())
}

// What a text can still hold after x.ReplaceAllString(text, ""), for a pattern of all but some signs.
var (
	// leavesDigits matches one that leaves digits only. Outside quotes a letter is enough: WHERE id = id is each row.
	leavesDigits = regexp.MustCompile(`^(?:\[\^(?:\\d|0-9)\]|\\D)[+*]?$`)
	// leavesNoQuote matches one that leaves a name, and the signs of a comment, -- and #, or of a quote, $$: [^\w.-]+.
	leavesNoQuote = regexp.MustCompile(`^\[\^-?(?:\\[wd._*@\-#$]|[a-z]-[a-z]|[A-Z]-[A-Z]|[0-9]-[0-9]|[\w.*@#$])+-?\][+*]?$`)
)

func givesText(sig *types.Signature) bool {
	return sig.Results().Len() > 0 && httpreq.IsText(sig.Results().At(0).Type())
}

// isSet reports a map that says yes or no.
func isSet(m *types.Map) bool {
	b, ok := typeutil.Under[*types.Basic](m.Elem())

	return ok && b.Kind() == types.Bool
}

// isMessage reports a Protocol Buffers message, which the caller of an RPC fills in.
func isMessage(recv *types.Var) bool {
	if recv == nil {
		return false
	}

	obj, _, _ := types.LookupFieldOrMethod(recv.Type(), true, nil, "ProtoReflect")

	return obj != nil
}

var sqlxQueries = []string{"NamedExec", "NamedExecContext", "NamedQuery", "NamedQueryContext", "PrepareNamed", "PrepareNamedContext", "Get", "GetContext", "Select", "SelectContext", "Preparex", "PreparexContext", "MustExec", "MustExecContext"}

var queryMethods = []string{
	"Exec", "Query", "QueryRow", "Prepare", "ExecContext", "QueryContext", "QueryRowContext", "PrepareContext", "Queue",
	"Queryx", "QueryRowx", "QueryxContext", "QueryRowxContext", // sqlx builds Select and Get on them
}

var drivers = regexp.MustCompile(`^(?:database/sql|github\.com/uptrace/bun|github\.com/jmoiron/sqlx|github\.com/jackc/pgx/.+)$`)

// queryArg returns which argument of fn is the text of a query, or -1. An
// interface of our own counts when its method returns a type of the driver.
func queryArg(fn *types.Func) int {
	sig := fn.Signature()
	if at := builderQueryArg(fn, sig); at >= 0 {
		return at
	}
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

func builderQueryArg(fn *types.Func, sig *types.Signature) int {
	if fn.Pkg() == nil {
		return -1
	}
	switch fn.Pkg().Path() {
	case "gorm.io/gorm":
		switch fn.Name() {
		case "Where", "Or", "Not", "Select", "Order", "Having", "Group", "Joins", "Table", "Raw", "Exec":
			if sig.Recv() != nil && typeutil.IsNamedOrPtr(sig.Recv().Type(), "gorm.io/gorm", "DB") {
				return 0
			}
		}
	case "github.com/uptrace/bun":
		switch fn.Name() {
		case "NewRaw", "Where", "WhereOr", "ColumnExpr", "OrderExpr", "GroupExpr", "TableExpr", "Join", "Having", "Set":
			return 0
		}
	case "github.com/jmoiron/sqlx":
		if slices.Contains(sqlxQueries, fn.Name()) {
			for i := range sig.Params().Len() {
				if isString(sig.Params().At(i).Type()) {
					return i
				}
			}
		}
	}
	return -1
}

// GORM accepts structured filters and SQL through the same argument.
func isQueryText(info *types.Info, fn *types.Func, e ast.Expr) bool {
	return fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != "gorm.io/gorm" || isString(info.TypeOf(e))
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
