// Package secretequal reports secrets compared with ==, !=, bytes.Equal,
// slices.Equal, reflect.DeepEqual or strings.EqualFold, with strings.Compare or
// bytes.Compare next to 0, in a switch, or looked for with slices.Contains or
// slices.Index. Each returns at the first byte that differs, so the time a
// comparison takes tells an attacker how much of a guess was right. crypto/subtle.ConstantTimeCompare and hmac.Equal take the
// same time for any input of a given length.
//
// A secret is text or bytes held in a name that says so. The name is cut into
// words at underscores and at case changes (apiToken, auth_token, HMACKey), and
// it must end in a secret: one that every rule knows (internal/sensitive), or
// one that proves who sent something (signature, accessKey). A number (token2),
// a form (tokenBytes) and a place (tokenFromHeader) after it change nothing, and
// any other word makes it a fact about the secret (secretName, tokenExpiry,
// apiKeyEnv). A name that ends in a code that signs someone in (otpCode,
// resetCode, pin) is a secret too, and a statusCode is not. So is the hash of
// a signature, a password or a PIN, and not that of a random token.
//
// A word that only contains a secret word does not count, so plurals
// (formatTokens, maxTokens) and other words (tokenizer) are not secrets; but in
// a file that a guess can reach, an item of a list with such a name is
// (tokens[0], slices.Contains(tokens, given)), unless strings.Split or
// strings.Fields cut the list from a text, other than an environment variable
// that holds secrets: strings.Split(os.Getenv("API_TOKENS"), ","). A token after
// a word such as page, next, cursor or sync says where a list goes on
// (nextPageToken, NextToken), and one after idempotency which request this is.
//
// The Sum of an HMAC from hmac.New is a secret whatever its name, also when a
// function of the package returns it (expected := signPayload(body)), and so is a
// variable set from one, also in steps, through encoding calls, conversions,
// fmt.Sprintf("sha256=%x", …) and a constant prefix
// ("sha256="+hex.EncodeToString(mac.Sum(nil))). A plain hash's Sum is a
// checksum anyone can compute, so it is not.
//
// A token is also a word of a text and a mark in a list, a signature the shape of
// a record, and a cookie a number in a packet.
// These words count only in a file that a guess can
// reach: one that imports a server's packages (net/http, gRPC, Connect, a
// router) or verifies something (crypto/hmac, crypto/subtle). A token that says
// what it grants (resetToken, refreshToken) counts everywhere.
//
// Nobody guesses in these, so they are not reported: a comparison with a
// constant or a text put together with one (issuer+"/oauth/token", but not
// "Bearer "+token); a digest that a Hash function returns for one value, since
// a second is a key; two fields of one value (r.Password != r.PasswordConfirm),
// since the caller sent both; one field, other than a password, of two values
// both named as stored (row.Token != current.Token); two fields or more of a
// value and its older copy, compared in one condition to see whether anything
// changed; and a token looked for among the words of a header with
// strings.EqualFold.
package secretequal

import (
	"go/ast"
	exact "go/constant"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/sensitive"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// proofs are what a name ends in when it proves who sent something, next to the
// names that every rule calls secret. A previous token can be an older secret
// that is still accepted, and a stop token is the link in a mail that ends the mails.
var proofs = []string{"signature", "hmac", "hmackey", "accesskey", "authheader", "previoustoken", "prevtoken", "stoptoken"}

// vagueWords have other meanings where no guess arrives.
var vagueWords = []string{"token", "signature", "cookie"}

// grantingWords before "token" say what whoever holds it may do. An access token
// is not one: far from a server, a client looks whether its own has changed.
var grantingWords = []string{"admin", "api", "auth", "bearer", "csrf", "invite", "refresh", "reset", "session", "verification"}

// opensNothing before "token" make it a mark of a place in a list or of a
// request, or a part of a text. A cancelToken is text here, so it is the link in
// a mail, and not a way to stop a task.
var opensNothing = []string{
	"page", "next", "continuation", "cursor", "sync", "scroll", "idempotency",
	"lex", "lexer", "syntax", "design", "color", "theme", "css", "prompt", "completion", "first", "last", "max", "per",
}

// labelWords after a secret word make the name a label of the secret.
var labelWords = []string{"name", "type", "kind", "id"}

// hashed are secrets that somebody finds from their hash, or whose hash is the proof itself.
var hashed = []string{"signature", "hmac"}

// storedWords mark a value the program holds, not one the caller sent.
var storedWords = []string{"row", "record", "stored", "existing", "current", "saved", "persisted", "previous", "prev", "prior"}

// olderWords mark a copy that was kept to see whether something changed.
var olderWords = []string{"last", "old", "previous", "prev", "prior"}

var passwordWords = []string{"password", "passwd", "passphrase"}

// untypedWords mark a value that nobody types into a form.
var untypedWords = []string{
	"db", "master", "real", "actual", "expected", "config", "configured",
	"hash", "hashed", "key", "apikey", "hmac", "mac", "signature", "token", "secret",
}

// againWords mark what a form asks for a second time.
var againWords = []string{"confirm", "confirmed", "confirmation", "repeat", "repeated", "again", "retyped"}

// requestWords mark one the caller did send, whatever else the name says: currentReq.
var requestWords = []string{"req", "request", "body", "query", "header", "params", "form"}

// sentWords mark one that a caller may have sent, beside another of the same type.
var sentWords = []string{
	"auth", "caller", "client", "creds", "credentials", "given", "got", "guess", "hello", "in", "incoming", "input", "login", "msg", "message",
	"payload", "presented", "provided", "received", "sent", "submitted", "supplied",
}

// scheme matches what stands before the secret of an Authorization header, also
// in the format of a Sprintf: "Bearer ", "Token %s".
var scheme = regexp.MustCompile(`^(?:[A-Za-z][\w-]* (?:%[sv])?|(?i:bearer))$`)

// Analyzer reports secrets compared in variable time.
var Analyzer = &analysis.Analyzer{
	Name:     "secretequal",
	Doc:      "report secrets compared with ==, bytes.Equal, strings.Compare and the like; use subtle.ConstantTimeCompare or hmac.Equal",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

// guessPaths are the packages through which a guess arrives, or which verify one.
var guessPaths = []string{
	"net/http", "crypto/hmac", "crypto/subtle", "google.golang.org/grpc", "connectrpc.com/connect",
	"github.com/coder/websocket", "github.com/danielgtaylor/huma", "github.com/gin-gonic/gin", "github.com/go-chi/chi",
	"github.com/gofiber/fiber", "github.com/gorilla/mux", "github.com/labstack/echo",
}

func takesGuesses(imp *ast.ImportSpec) bool {
	path := strings.Trim(imp.Path.Value, `"`)

	return slices.ContainsFunc(guessPaths, func(p string) bool { return path == p || strings.HasPrefix(path, p+"/") })
}

const message = "compare secrets in constant time with subtle.ConstantTimeCompare or hmac.Equal: " +
	"this comparison stops at the first byte that differs, and the time it takes tells an attacker how much of a guess was right"

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		vars := heldBy(pass, insp)
		kept := copies(pass.TypesInfo, insp)
		guessed := false // whether a guess can reach the file at hand
		nodes := []ast.Node{(*ast.File)(nil), (*ast.BinaryExpr)(nil), (*ast.CallExpr)(nil), (*ast.SwitchStmt)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				guessed = slices.ContainsFunc(n.Imports, takesGuesses)

				// A test compares what it made itself; nothing there is timed by an attacker.
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.BinaryExpr:
				if n.Op != token.EQL && n.Op != token.NEQ {
					return true
				}

				if x, y := sides(pass, n); comparesSecret(pass, vars.at(stack), guessed, x, y) && !asksChange(pass.TypesInfo, kept, condition(stack)) {
					pass.Reportf(n.OpPos, message)
				}
			case *ast.SwitchStmt:
				for _, e := range casesOf(n) {
					if comparesSecret(pass, vars.at(stack), guessed, n.Tag, e) {
						pass.Reportf(e.Pos(), message)
					}
				}
			case *ast.CallExpr:
				if callCompares(pass, vars.at(stack), guessed, stack, n) {
					pass.Reportf(n.Pos(), message)
				}
			}

			return true
		})
	})
}

// callCompares says whether call compares a secret, as bytes.Equal does, or
// looks for one in a list, as slices.Contains does.
func callCompares(pass *analysis.Pass, vars held, guessed bool, stack []ast.Node, call *ast.CallExpr) bool {
	if len(call.Args) != 2 {
		return false
	}

	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	if guessed && (typeutil.IsFunc(fn, "slices", "Contains") || typeutil.IsFunc(fn, "slices", "Index")) {
		return findsSecret(pass, vars, call.Args[0], call.Args[1])
	}

	isEqual := typeutil.IsFunc(fn, "bytes", "Equal") || typeutil.IsFunc(fn, "slices", "Equal") || typeutil.IsFunc(fn, "reflect", "DeepEqual") ||
		typeutil.IsFunc(fn, "strings", "EqualFold") && !headerWord(pass.TypesInfo, stack, call)

	return isEqual && comparesSecret(pass, vars, guessed, call.Args[0], call.Args[1])
}

// casesOf returns what a switch compares its value with: given in switch key { case given: }.
func casesOf(sw *ast.SwitchStmt) []ast.Expr {
	if sw.Tag == nil {
		return nil
	}

	var all []ast.Expr

	for _, stmt := range sw.Body.List {
		if clause, ok := stmt.(*ast.CaseClause); ok {
			all = append(all, clause.List...)
		}
	}

	return all
}

// sides returns what == or != compares: x and y, also in strings.Compare(x, y) == 0.
func sides(pass *analysis.Pass, bin *ast.BinaryExpr) (x, y ast.Expr) {
	for _, e := range []ast.Expr{bin.X, bin.Y} {
		call, ok := ast.Unparen(e).(*ast.CallExpr)
		if !ok || len(call.Args) != 2 {
			continue
		}

		if fn := typeutil.CalleeFunc(pass.TypesInfo, call); typeutil.IsFunc(fn, "strings", "Compare") || typeutil.IsFunc(fn, "bytes", "Compare") {
			return call.Args[0], call.Args[1]
		}
	}

	return bin.X, bin.Y
}

// held holds the variables set from hmac.New (macs), from an HMAC's Sum (sums) and from
// what a redacted.Secret holds (exposed), the functions that return a sum (signs), and the variables set from a text around a secret (texts), such as "Bearer "+cfg.Token, and those
// that go through the words of a header (words), which HTTP calls tokens. Those
// in cut hold a list of the words of a text, which is no secret itself.
type held struct {
	macs, sums, exposed, signs, words, cut map[types.Object]bool
	texts                                  map[types.Object]ast.Expr
	scopes                                 map[ast.Node]*httpreq.Scope // one of each declaration
	in                                     *httpreq.Scope              // that of the declaration at hand
}

// at returns what is known in the declaration that a stack of nodes goes through.
func (vars held) at(stack []ast.Node) held {
	vars.in = vars.scopes[stack[1]]

	return vars
}

// heldBy finds the variables that hold an HMAC or a text around a secret.
func heldBy(pass *analysis.Pass, insp *inspector.Inspector) held {
	info := pass.TypesInfo
	macs := map[types.Object]bool{} // variables set from hmac.New
	assignments(info, insp, func(id *ast.Ident, value ast.Expr) {
		if call, ok := ast.Unparen(value).(*ast.CallExpr); ok && typeutil.IsFunc(typeutil.CalleeFunc(info, call), "crypto/hmac", "New") {
			if obj := info.ObjectOf(id); obj != nil {
				macs[obj] = true
			}
		}
	})

	sums, signs := sumsOf(info, insp, macs)
	cut, texts := map[types.Object]bool{}, map[types.Object]ast.Expr{}
	envs := map[types.Object]bool{} // variables set from an environment variable that holds secrets
	assignments(info, insp, func(id *ast.Ident, value ast.Expr) {
		obj := info.ObjectOf(id)
		if obj == nil {
			return
		}

		// What a variable holds last counts, other than a default: if raw == "" { raw = "dev" }.
		if !constant(pass, value) {
			envs[obj] = isSecretEnv(pass, envs, value)
		}

		cut[obj] = isCutFromText(pass, envs, value)

		if inside := inText(pass, value); inside != nil {
			texts[obj] = inside
		}
	})

	scopes := map[ast.Node]*httpreq.Scope{}
	httpreq.Decls(pass, func(s *httpreq.Scope) { scopes[s.Decl] = s })

	return held{scopes: scopes, macs: macs, sums: sums, exposed: exposedIn(info, insp), signs: signs, words: headerWords(info, insp), cut: cut, texts: texts}
}

// exposedIn finds the variables that hold what a Secret exposes, also in steps: line := "Bearer " + given.
func exposedIn(info *types.Info, insp *inspector.Inspector) map[types.Object]bool {
	exposed := map[types.Object]bool{}

	for found := -1; found != len(exposed); {
		found = len(exposed)

		assignments(info, insp, func(id *ast.Ident, value ast.Expr) {
			isIt := func(e ast.Expr) bool {
				call, isCall := e.(*ast.CallExpr)

				return isCall && isExposed(info, call) || isIn(info, exposed, e)
			}

			if obj := info.ObjectOf(id); obj != nil && holds(info, value, isIt) {
				exposed[obj] = true
			}
		})
	}

	return exposed
}

// isIn reports a variable in vars.
func isIn(info *types.Info, vars map[types.Object]bool, e ast.Expr) bool {
	id, ok := e.(*ast.Ident)

	return ok && vars[info.Uses[id]]
}

// sumsOf finds the variables that hold an HMAC's Sum, and the functions of the
// package that return one. A function can hand on what another one returns, so it
// looks again until it finds no more. What a function such as hashToken or rowKey makes of one
// value finds a row, and opens nothing.
func sumsOf(info *types.Info, insp *inspector.Inspector, macs map[types.Object]bool) (sums, signs map[types.Object]bool) {
	sums, signs = map[types.Object]bool{}, map[types.Object]bool{}

	holdsSum := func(e ast.Expr) bool {
		return holds(info, e, func(e ast.Expr) bool { return isMACSum(info, macs, signs, e) || isIn(info, sums, e) })
	}

	for found := -1; found != len(signs)+len(sums); {
		found = len(signs) + len(sums)

		assignments(info, insp, func(id *ast.Ident, value ast.Expr) {
			if obj := info.ObjectOf(id); obj != nil && holdsSum(value) {
				sums[obj] = true
			}
		}, func(call ast.Expr) bool { return isMACSum(info, macs, signs, call) })

		insp.Preorder([]ast.Node{(*ast.FuncDecl)(nil)}, func(n ast.Node) {
			fn, _ := n.(*ast.FuncDecl)
			if fn.Body == nil || findsRow(typeutil.Words(fn.Name.Name)) {
				return
			}

			ast.Inspect(fn.Body, func(n ast.Node) bool {
				if ret, ok := n.(*ast.ReturnStmt); ok &&
					(len(ret.Results) > 0 && holdsSum(ret.Results[0]) || len(ret.Results) == 0 && sums[firstResult(info, fn)]) {
					signs[info.Defs[fn.Name]] = true
				}

				_, isFunc := n.(*ast.FuncLit)

				return !isFunc
			})
		})
	}

	return sums, signs
}

// firstResult returns the sig of func sign() (sig string), which a return alone hands on.
func firstResult(info *types.Info, fn *ast.FuncDecl) types.Object {
	if fn.Type.Results.NumFields() == 0 || len(fn.Type.Results.List[0].Names) == 0 {
		return nil
	}

	return info.Defs[fn.Type.Results.List[0].Names[0]]
}

// isCutFromText says whether list has a call of strings.Split or strings.Fields
// in it, or of one like them: the tokens of a text are its words. Those of an
// environment variable that holds secrets are secrets.
func isCutFromText(pass *analysis.Pass, envs map[types.Object]bool, list ast.Expr) bool {
	for n := range ast.Preorder(list) {
		if call, ok := n.(*ast.CallExpr); ok && cutsText(typeutil.CalleeFunc(pass.TypesInfo, call)) {
			return !isSecretEnv(pass, envs, call.Args[0])
		}
	}

	return false
}

// isSecretEnv says whether e is os.Getenv("API_TOKENS"), the name of a secret or
// of several, also through the strings package, cmp.Or and a variable in envs.
func isSecretEnv(pass *analysis.Pass, envs map[types.Object]bool, e ast.Expr) bool {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		return envs[pass.TypesInfo.Uses[e]]
	case *ast.CallExpr:
		if readsEnv(pass.TypesInfo, e) {
			return namesSecret(strings.TrimSuffix(withoutNumber(strings.ToLower(text(pass, e.Args[0]))), "s"), true)
		}

		fn := typeutil.CalleeFunc(pass.TypesInfo, e)

		return (typeutil.IsFunc(fn, "cmp", "Or") || fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "strings") &&
			slices.ContainsFunc(e.Args, func(arg ast.Expr) bool { return isSecretEnv(pass, envs, arg) })
	}

	return false
}

// readsEnv says whether e calls os.Getenv or os.LookupEnv.
func readsEnv(info *types.Info, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(info, call)

	return typeutil.IsFunc(fn, "os", "Getenv") || typeutil.IsFunc(fn, "os", "LookupEnv")
}

// cutsText says whether fn is strings.Split, strings.Fields or one like them.
func cutsText(fn *types.Func) bool {
	return fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "strings" &&
		(strings.HasPrefix(fn.Name(), "Split") || strings.HasPrefix(fn.Name(), "Fields"))
}

// headerWords finds token in for _, token := range strings.Split(r.Header.Get("Connection"), ",").
func headerWords(info *types.Info, insp *inspector.Inspector) map[types.Object]bool {
	words := map[types.Object]bool{}

	insp.Preorder([]ast.Node{(*ast.RangeStmt)(nil)}, func(n ast.Node) {
		loop, _ := n.(*ast.RangeStmt)

		isOfHeader := false

		for part := range ast.Preorder(loop.X) {
			e, ok := part.(ast.Expr)
			isOfHeader = isOfHeader || ok && typeutil.IsNamedType(info.TypeOf(e), "net/http", "Header")
		}

		for _, e := range []ast.Expr{loop.Key, loop.Value} {
			if id, ok := e.(*ast.Ident); ok && isOfHeader && info.Defs[id] != nil {
				words[info.Defs[id]] = true
			}
		}
	})

	return words
}

// assignments calls record with each identifier an assignment or a var
// declaration sets, and its value: raw in raw, ok := os.LookupEnv("API_TOKENS"),
// and in raw, err := f(), when one of firsts wants the first result of f.
func assignments(info *types.Info, insp *inspector.Inspector, record func(id *ast.Ident, value ast.Expr), firsts ...func(ast.Expr) bool) {
	hasFirst := func(value ast.Expr) bool {
		return readsEnv(info, value) || slices.ContainsFunc(firsts, func(wants func(ast.Expr) bool) bool { return wants(value) })
	}

	insp.Preorder([]ast.Node{(*ast.AssignStmt)(nil), (*ast.ValueSpec)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if len(n.Lhs) != len(n.Rhs) && !hasFirst(n.Rhs[0]) {
				return
			}
			for i, value := range n.Rhs {
				if id, ok := ast.Unparen(n.Lhs[i]).(*ast.Ident); ok {
					record(id, value)
				}
			}
		case *ast.ValueSpec:
			if len(n.Values) == 0 || len(n.Names) != len(n.Values) && !hasFirst(n.Values[0]) {
				return
			}
			for i, value := range n.Values {
				record(n.Names[i], value)
			}
		}
	})
}

// findsRow reports the name of a function whose keyed hash finds a row, and opens nothing: hashToken, rowKey, touchID.
func findsRow(words []string) bool {
	last := words[len(words)-1]

	return words[0] == "hash" || (last == "id" || last == "key") && !namesSecret(strings.Join(words, "_"), true)
}

// verb matches one verb of a format, or "%%". Its letter says how the text or the bytes come out.
var verb = regexp.MustCompile(`%(?:%|[-+# 0]*\d*(?:\.\d+)?([A-Za-z]))`)

// holds reports whether is says so of e, or of what e is made of: a constant prefix ("sha256="+x), an encoding, a
// conversion or other letters: hex.EncodeToString(x), base64.StdEncoding.EncodeToString(x), string(x), strings.ToUpper(x),
// and each text in fmt.Sprintf("%s=%x", name, x).
func holds(info *types.Info, e ast.Expr, is func(ast.Expr) bool) bool {
	e = ast.Unparen(e)

	switch x := e.(type) {
	case *ast.BinaryExpr:
		if x.Op == token.ADD && info.Types[x.X].Value != nil {
			return holds(info, x.Y, is)
		}
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(info, x)

		switch {
		case len(x.Args) == 1 && (info.Types[x.Fun].IsType() || typeutil.IsFunc(fn, "encoding/hex", "EncodeToString") ||
			typeutil.IsMethod(fn, "encoding/base64", "Encoding", "EncodeToString") ||
			typeutil.IsFunc(fn, "strings", "ToLower") || typeutil.IsFunc(fn, "strings", "ToUpper")):
			return holds(info, x.Args[0], is)
		case typeutil.IsFunc(fn, "fmt", "Sprintf"):
			return slices.ContainsFunc(written(info, x), func(e ast.Expr) bool { return holds(info, e, is) })
		}
	}

	return is(e)
}

// written returns the arguments of a Sprintf that come out as a text, and none for a format that isn't read here: "%[2]x", "%*d".
func written(info *types.Info, call *ast.CallExpr) []ast.Expr {
	format := constantText(info, call.Args[0])
	if strings.Contains(verb.ReplaceAllString(format, ""), "%") {
		return nil
	}

	verbs := slices.DeleteFunc(verb.FindAllStringSubmatch(format, -1), func(found []string) bool { return found[1] == "" })
	if len(verbs) != len(call.Args)-1 {
		return nil
	}

	var texts []ast.Expr

	for i, found := range verbs {
		if slices.Contains([]string{"s", "x", "X", "v"}, found[1]) {
			texts = append(texts, call.Args[i+1])
		}
	}

	return texts
}

// isMACSum says whether e calls Sum on an HMAC, hmac.New(...).Sum(nil) or
// mac.Sum(nil) with mac in macs, or one of the functions in signs.
func isMACSum(info *types.Info, macs, signs map[types.Object]bool, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	if fn := typeutil.CalleeFunc(info, call); fn != nil && signs[fn.Origin()] {
		return true
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Sum" {
		return false
	}

	switch x := ast.Unparen(sel.X).(type) {
	case *ast.Ident:
		return macs[info.Uses[x]]
	case *ast.CallExpr:
		return typeutil.IsFunc(typeutil.CalleeFunc(info, x), "crypto/hmac", "New")
	}

	return false
}

// comparesSecret says whether x and y are text or bytes, neither a constant
// nor both fields of one value, and one of them a secret.
func comparesSecret(pass *analysis.Pass, vars held, guessed bool, x, y ast.Expr) bool {
	if constant(pass, x) || constant(pass, y) || !textual(pass.TypesInfo.TypeOf(x)) || !textual(pass.TypesInfo.TypeOf(y)) ||
		sameValueFields(pass.TypesInfo, x, y) || asksWhoIsFirst(vars.in, x, y) || asksWhoIsFirst(vars.in, y, x) {
		return false
	}

	if holdsMAC(pass, vars, x) || holdsMAC(pass, vars, y) {
		return true
	}

	return !public(pass, x) && !public(pass, y) && !typedTwice(pass, x, y) && (secretName(pass, vars, guessed, x) || secretName(pass, vars, guessed, y)) &&
		!storedFields(pass.TypesInfo, vars.in, x, y)
}

// keepsFirst matches a call that answers with what a key already had, or else with what it just got.
var keepsFirst = regexp.MustCompile(`^(?i:set_?nx|load_?or_?store|get_?or_?set|put_?if_?absent)$`)

// asksWhoIsFirst says whether x is such a call with y, which the program has just made up:
// store.SetNX(key, token).(string) != token asks whether this call was the first. With a token
// that a caller sent, the same line compares a guess with the token of somebody else.
func asksWhoIsFirst(s *httpreq.Scope, x, y ast.Expr) bool {
	x = ast.Unparen(x)
	if as, ok := x.(*ast.TypeAssertExpr); ok {
		x = ast.Unparen(as.X)
	}

	call, ok := x.(*ast.CallExpr)
	if _, isName := ast.Unparen(y).(*ast.Ident); !ok || !isName {
		return false
	}

	if name := typeutil.UsedIdent(call.Fun); name == nil || !keepsFirst.MatchString(name.Name) {
		return false
	}

	return slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return types.ExprString(arg) == types.ExprString(ast.Unparen(y)) }) &&
		isMadeUp(s, y, map[*types.Var]bool{})
}

// makesUp are the first words of a function that makes up a value: uuid.NewString, generateToken.
var makesUp = []string{"create", "gen", "generate", "make", "mint", "new", "rand", "random"}

// isMadeUp says whether e holds nothing but what this function had the program make up: token := rand.Text().
func isMadeUp(s *httpreq.Scope, e ast.Expr, seen map[*types.Var]bool) bool {
	return holds(s.Info, e, func(e ast.Expr) bool {
		if v := s.Var(e); v != nil {
			if seen[v] {
				return true
			}

			seen[v] = true

			return s.StartsHere(v) && len(s.Given(v)) > 0 &&
				!slices.ContainsFunc(s.Given(v), func(given ast.Expr) bool { return !isMadeUp(s, given, seen) })
		}

		call, ok := e.(*ast.CallExpr)
		if !ok {
			return false
		}

		fn := typeutil.CalleeFunc(s.Info, call)
		// The text of a new ID, as in uuid.New().String().
		if sel, isSel := ast.Unparen(call.Fun).(*ast.SelectorExpr); isSel && len(call.Args) == 0 && fn != nil && fn.Name() == "String" {
			return isMadeUp(s, sel.X, seen)
		}

		// newToken(text) can hand on what it gets.
		return fn != nil && (slices.Contains(makesUp, typeutil.Words(fn.Name())[0]) || typeutil.IsFunc(fn, "crypto/rand", "Text")) &&
			!slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
				t := s.Info.TypeOf(arg)

				return s.Info.Types[arg].Value == nil && (textual(t) || httpreq.IsRequest(t))
			})
	})
}

// findsSecret says whether looking for sought in list compares it with secrets:
// tokens, or []string{cfg.Token}. The name of a secret opens nothing, and
// nobody guesses with a value that the program holds (existingToken.Value).
func findsSecret(pass *analysis.Pass, vars held, list, sought ast.Expr) bool {
	if lit, ok := ast.Unparen(list).(*ast.CompositeLit); ok {
		return slices.ContainsFunc(lit.Elts, func(item ast.Expr) bool { return comparesSecret(pass, vars, true, item, sought) })
	}

	words := pathWords(sought)
	isLabel := len(words) > 0 && slices.Contains(labelWords, words[len(words)-1])

	return listsSecrets(pass, vars, list) && !isLabel && !stored(sought) && !constant(pass, sought) && textual(pass.TypesInfo.TypeOf(sought)) && !public(pass, sought)
}

// listsSecrets says whether list ends in the plural of a secret, cfg.APIKeys,
// and holds no words of a text.
func listsSecrets(pass *analysis.Pass, vars held, list ast.Expr) bool {
	words := pathWords(list)
	if len(words) == 0 {
		return false
	}

	if id, ok := ast.Unparen(list).(*ast.Ident); ok && vars.cut[pass.TypesInfo.Uses[id]] {
		return false
	}

	one, isPlural := strings.CutSuffix(strings.Join(words[max(0, len(words)-2):], "_"), "s")

	return isPlural && namesSecret(one, true)
}

// headerWord says whether strings.EqualFold looks for a word in a header, such
// as Connection: HTTP calls it a token, and its case does not matter. The word
// comes from a loop over the parts of a text: strings.SplitSeq(value, ",").
func headerWord(info *types.Info, stack []ast.Node, call *ast.CallExpr) bool {
	named := slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
		id, ok := ast.Unparen(arg).(*ast.Ident)

		return ok && id.Name == "token"
	})

	return named && slices.ContainsFunc(stack, func(n ast.Node) bool {
		loop, ok := n.(*ast.RangeStmt)
		if !ok {
			return false
		}

		parts, ok := ast.Unparen(loop.X).(*ast.CallExpr)
		if !ok {
			return false
		}

		return cutsText(typeutil.CalleeFunc(info, parts)) &&
			slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return mentions(info, arg, loop.Key) || mentions(info, arg, loop.Value) })
	})
}

// mentions says whether e holds the variable that loop declares as name.
func mentions(info *types.Info, e, name ast.Expr) bool {
	declared, ok := name.(*ast.Ident)
	if !ok || declared.Name == "_" {
		return false
	}

	found := false

	ast.Inspect(e, func(n ast.Node) bool {
		id, ok := n.(*ast.Ident)
		found = found || ok && info.Uses[id] != nil && info.Uses[id] == info.Defs[declared]

		return !found
	})

	return found
}

// copies finds the variables that hold a copy of the program's own field:
// lastAccessToken in lastAccessToken = tok.AccessToken. What a caller sent, and
// what a parameter holds, is no copy.
func copies(info *types.Info, insp *inspector.Inspector) map[types.Object]bool {
	kept := map[types.Object]bool{}
	assignments(info, insp, func(id *ast.Ident, value ast.Expr) {
		field, ok := ast.Unparen(value).(*ast.SelectorExpr)
		if !ok || info.Selections[field] == nil || containsAny(pathWords(field), requestWords) {
			return
		}
		if obj := info.ObjectOf(id); obj != nil {
			kept[obj] = true
		}
	})

	return kept
}

// asksChange says whether cond compares two fields or more of a value and its
// older copy: tok.Access != lastAccess || tok.Refresh != lastRefresh. One alone
// can be a guess at an older secret that is still accepted, and so can any with
// a value that a caller passes.
func asksChange(info *types.Info, kept map[types.Object]bool, cond ast.Expr) bool {
	pairs := 0

	ast.Inspect(cond, func(n ast.Node) bool {
		bin, ok := n.(*ast.BinaryExpr)
		if ok && (bin.Op == token.EQL || bin.Op == token.NEQ) &&
			(olderCopy(info, kept, bin.Op, bin.X, bin.Y) || olderCopy(info, kept, bin.Op, bin.Y, bin.X)) {
			pairs++
		}

		return true
	})

	return pairs > 1
}

// olderCopy says whether was and is hold one field, and was the older one:
// lastAccessToken and tok.AccessToken, or prior.Token and saved.Token. Under ==
// two values can be a stored one and a guess, so there was must be a copy that
// this package made itself.
func olderCopy(info *types.Info, kept map[types.Object]bool, op token.Token, was, is ast.Expr) bool {
	field, ok := ast.Unparen(is).(*ast.SelectorExpr)
	if !ok || containsAny(pathWords(is), requestWords) || containsAny(pathWords(was), requestWords) {
		return false
	}

	if sel, ok := ast.Unparen(was).(*ast.SelectorExpr); ok {
		owner, isVar := ast.Unparen(sel.X).(*ast.Ident)

		return sel.Sel.Name == field.Sel.Name && containsAny(pathWords(sel.X), olderWords) &&
			(op == token.NEQ || isVar && kept[info.Uses[owner]])
	}

	id, ok := ast.Unparen(was).(*ast.Ident)
	if !ok || !kept[info.Uses[id]] {
		return false
	}

	words := pathWords(was)

	return len(words) > 1 && slices.Contains(olderWords, words[0]) && slices.Equal(words[1:], typeutil.Words(field.Sel.Name))
}

// condition returns the whole && and || expression that the last node of stack is part of.
func condition(stack []ast.Node) ast.Expr {
	var cond ast.Expr

	for i := len(stack) - 1; ; i-- { // the file stands first
		switch n := stack[i].(type) {
		case *ast.ParenExpr:
			cond = n
		case *ast.BinaryExpr:
			if cond != nil && n.Op != token.LAND && n.Op != token.LOR {
				return cond
			}
			cond = n
		default:
			return cond
		}
	}
}

// public says whether e is a digest that a Hash function returns, whose timing
// tells nothing of the secret, or a text put together with a constant.
func public(pass *analysis.Pass, e ast.Expr) bool {
	switch e := ast.Unparen(e).(type) {
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(pass.TypesInfo, e)

		return fn != nil && len(e.Args) == 1 && typeutil.Words(fn.Name())[0] == "hash"
	case *ast.BinaryExpr:
		return (constant(pass, e.X) || constant(pass, e.Y)) && !scheme.MatchString(text(pass, e.X))
	}

	return false
}

// text returns the constant text of e, or "".
func text(pass *analysis.Pass, e ast.Expr) string { return constantText(pass.TypesInfo, e) }

func constantText(info *types.Info, e ast.Expr) string {
	if value := info.Types[e].Value; value != nil && value.Kind() == exact.String {
		return exact.StringVal(value)
	}

	return ""
}

// inText returns what a text is made around: cfg.Token in "Bearer "+cfg.Token,
// fmt.Sprintf("Bearer %s", cfg.Token), []byte(cfg.Token) and
// strings.ToLower(cfg.Token), and the name in os.Getenv("ADMIN_TOKEN").
func inText(pass *analysis.Pass, e ast.Expr) ast.Expr {
	switch e := ast.Unparen(e).(type) {
	case *ast.BinaryExpr:
		if scheme.MatchString(text(pass, e.X)) {
			return e.Y
		}
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(pass.TypesInfo, e)

		switch {
		case typeutil.IsFunc(fn, "fmt", "Sprintf") && len(e.Args) == 2 && scheme.MatchString(text(pass, e.Args[0])):
			return e.Args[1]
		case len(e.Args) != 1:
			return nil
		case pass.TypesInfo.Types[e.Fun].IsType(), readsEnv(pass.TypesInfo, e),
			typeutil.IsFunc(fn, "strings", "ToLower"), typeutil.IsFunc(fn, "strings", "ToUpper"),
			typeutil.IsFunc(fn, "strings", "TrimSpace"):
			return e.Args[0]
		}
	}

	return nil
}

// sameValueFields says whether x and y are fields of the same value, such as
// r.Password and r.PasswordConfirm.
func sameValueFields(info *types.Info, x, y ast.Expr) bool {
	sx, okX := ast.Unparen(x).(*ast.SelectorExpr)
	sy, okY := ast.Unparen(y).(*ast.SelectorExpr)
	if !okX || !okY {
		return false
	}

	selX, selY := info.Selections[sx], info.Selections[sy]

	return selX != nil && selY != nil && selX.Kind() == types.FieldVal && selY.Kind() == types.FieldVal &&
		types.ExprString(sx.X) == types.ExprString(sy.X)
}

// typedTwice says whether x and y are the variables of a password and of its
// confirmation, or password1 and password2, both from one form, and not dbPassword, a hash or a variable of
// the package.
func typedTwice(pass *analysis.Pass, x, y ast.Expr) bool {
	first, okX := ast.Unparen(x).(*ast.Ident)
	second, okY := ast.Unparen(y).(*ast.Ident)
	if !okX || !okY || ofPackage(pass, first) || ofPackage(pass, second) {
		return false
	}

	names := append(typeutil.Words(first.Name), typeutil.Words(second.Name)...)
	isNumbered := withoutNumber(first.Name) == withoutNumber(second.Name) && containsAny(typeutil.Words(withoutNumber(first.Name)), passwordWords)

	return (isNumbered || containsAny(names, againWords)) && !containsAny(names, storedWords) && !containsAny(names, untypedWords)
}

func ofPackage(pass *analysis.Pass, id *ast.Ident) bool {
	return pass.Pkg.Scope().Lookup(id.Name) == pass.TypesInfo.Uses[id]
}

// storedFields says whether x and y are the same field, no password, of two
// values both named as stored: row.Token and current.Token. Two of one type,
// such as cluster.Token and updated.Token, count too, when no name says that a
// caller sent one of them, and neither comes from a request (data.Token after
// Decode(&data)): that asks whether something changed.
func storedFields(info *types.Info, in *httpreq.Scope, x, y ast.Expr) bool {
	sx, okX := ast.Unparen(x).(*ast.SelectorExpr)
	sy, okY := ast.Unparen(y).(*ast.SelectorExpr)

	return okX && okY && sx.Sel.Name == sy.Sel.Name && info.Selections[sx] != nil && info.Selections[sy] != nil &&
		!containsAny(typeutil.Words(sx.Sel.Name), passwordWords) &&
		(stored(sx.X) && stored(sy.X) || sameStruct(info, sx.X, sy.X) && !sent(info, sx.X) && !sent(info, sy.X) && !in.IsSent(sx) && !in.IsSent(sy))
}

func sameStruct(info *types.Info, x, y ast.Expr) bool {
	_, isStruct := typeutil.Under[*types.Struct](pointed(info.TypeOf(x)))

	return isStruct && types.Identical(pointed(info.TypeOf(x)), pointed(info.TypeOf(y)))
}

func pointed(t types.Type) types.Type {
	if p, ok := types.Unalias(t).(*types.Pointer); ok {
		return p.Elem()
	}

	return t
}

// sent says whether the name of e, or that of its type, tells that a caller sent it, or whether e has no name.
func sent(info *types.Info, e ast.Expr) bool {
	names := pathWords(e)

	return len(names) == 0 || containsAny(names, requestWords) || containsAny(senders(e), sentWords) ||
		containsAny(typeutil.Words(typeutil.TypeName(info.TypeOf(e))), requestWords)
}

// senders returns the words of every name in a.b.c, without those of a last field that is a secret itself: the auth of
// c.AuthToken sent nothing. A variable named authToken came from whoever wants in.
func senders(e ast.Expr) []string {
	if sel, ok := ast.Unparen(e).(*ast.SelectorExpr); ok && namesSecret(sel.Sel.Name, true) {
		return pathWords(sel.X)
	}

	return pathWords(e)
}

func stored(e ast.Expr) bool {
	names := pathWords(e)

	return containsAny(names, storedWords) && !containsAny(names, requestWords)
}

// pathWords returns the words of every name in a.b.c.
func pathWords(e ast.Expr) []string {
	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		return typeutil.Words(e.Name)
	case *ast.SelectorExpr:
		return append(pathWords(e.X), typeutil.Words(e.Sel.Name)...)
	}

	return nil
}

func containsAny(names, set []string) bool {
	return slices.ContainsFunc(names, func(name string) bool { return slices.Contains(set, name) })
}

// holdsMAC says whether e is an HMAC's Sum, or a variable set from one.
func holdsMAC(pass *analysis.Pass, vars held, e ast.Expr) bool {
	return holds(pass.TypesInfo, e, func(e ast.Expr) bool {
		return isIn(pass.TypesInfo, vars.sums, e) || isMACSum(pass.TypesInfo, vars.macs, vars.signs, e)
	})
}

func constant(pass *analysis.Pass, e ast.Expr) bool {
	tv, ok := pass.TypesInfo.Types[e]

	return ok && (tv.Value != nil || tv.IsNil())
}

// textual says whether t is a string or a byte slice, named or not.
func textual(t types.Type) bool {
	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&types.IsString != 0
	case *types.Slice:
		elem, ok := u.Elem().Underlying().(*types.Basic)

		return ok && elem.Kind() == types.Byte
	}

	return false
}

// secretName says whether e is held in a name that marks a secret: a
// variable, a field, a method's result, or a text around one of those, also when
// a variable of another name holds it: want := "Bearer " + cfg.Token.
func secretName(pass *analysis.Pass, vars held, guessed bool, e ast.Expr) bool {
	if inside := inText(pass, e); inside != nil {
		return secretName(pass, vars, guessed, inside)
	}

	var name string

	switch e := ast.Unparen(e).(type) {
	case *ast.BasicLit:
		name = text(pass, e)
	case *ast.Ident:
		if vars.words[pass.TypesInfo.Uses[e]] {
			return false
		}

		if vars.exposed[pass.TypesInfo.Uses[e]] {
			return true
		}

		// Without the texts, as want = "Bearer " + want leads back to itself.
		if inside := vars.texts[pass.TypesInfo.Uses[e]]; inside != nil && secretName(pass, held{words: vars.words, cut: vars.cut}, guessed, inside) {
			return true
		}

		name = e.Name
	case *ast.SelectorExpr:
		name = e.Sel.Name
	case *ast.IndexExpr:
		return guessed && listsSecrets(pass, vars, e.X)
	case *ast.CallExpr:
		return isExposed(pass.TypesInfo, e) || secretName(pass, vars, guessed, e.Fun)
	}

	return namesSecret(name, guessed)
}

// isExposed reports key.Expose(), with key a Secret of the kit's template templates/redacted.
func isExposed(info *types.Info, call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(info, call)

	return fn != nil && fn.Name() == "Expose" && fn.Signature().Recv() != nil && typeutil.TypeName(fn.Signature().Recv().Type()) == "Secret"
}

// withoutNumber returns token for token2 and api_key for api_key_2.
func withoutNumber(name string) string {
	return strings.TrimRight(strings.TrimRight(name, "0123456789"), "_")
}

// namesSecret says whether a name is that of a secret, in a file that a guess
// can reach or not.
func namesSecret(name string, guessed bool) bool {
	isSecret := func(name string) bool { return isSecret(name, guessed) }
	if endsInJoin.MatchString(name) {
		name += "_it"
	}

	name = sensitive.Core(oneOfTwo.ReplaceAllString(name, "$1"), isSecret)

	return isSecret(name)
}

// oneOfTwo matches the last letter of tokenA and token_b.
var oneOfTwo = regexp.MustCompile(`([a-z])(?:[A-Z]|_[a-z])$`)

// endsInJoin matches tokenIn, the token that came in, and the hashTokenWith of hashTokenWith(token, key).
var endsInJoin = regexp.MustCompile(`[a-z](?:In|From|For|To|Of|By|With|_(?:in|from|for|to|of|by|with))$`)

func isSecret(name string, guessed bool) bool {
	words := typeutil.Words(name)
	last, before := words[len(words)-1], ""

	if len(words) > 1 {
		before = words[len(words)-2]
	}

	isGranted := last == "token" && slices.Contains(grantingWords, before)

	switch {
	case sensitive.PickedHash(name), sensitive.HashOf(name, hashed):
		return true
	case last == "token" && slices.Contains(opensNothing, before), slices.Contains(vagueWords, last) && !guessed && !isGranted:
		return false
	}

	return slices.Contains(proofs, last) || slices.Contains(proofs, before+last) || sensitive.Secret(name) || sensitive.LoginCode(name)
}
