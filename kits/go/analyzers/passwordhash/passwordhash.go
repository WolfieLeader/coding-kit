// Package passwordhash reports a password that goes into a fast hash of the
// SHA-2, SHA-3 or BLAKE2 family. They are made to be fast: with a leaked table,
// one graphics card tries billions of passwords a second. gosec reports MD5 and
// SHA-1 wherever they stand (G401).
//
// A password is a name that ends in the word: password, userPassword, passwd, or
// a field of the request with such a name. The program's own, such as dbPassword,
// is not one, and neither is hashedPassword or encryptedPassword. Two uses are right and pass: a sum that goes into bcrypt, Argon2,
// scrypt or PBKDF2, because bcrypt reads only so many bytes, and two sums that
// subtle.ConstantTimeCompare compares, so that both have one length. A sum that
// is compared with a stored hash is no such pair.
package passwordhash

import (
	"go/ast"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	sums   = regexp.MustCompile(`^(?:crypto/sha(?:256|512|3)|golang\.org/x/crypto/(?:blake2[bs]|sha3))\.Sum\w+$`)
	hashes = regexp.MustCompile(`^(?:crypto/(?:hmac|sha(?:256|512|3))|golang\.org/x/crypto/(?:blake2[bs]|sha3))\.New\w*$`)
	slow   = regexp.MustCompile(`^(?:golang\.org/x/crypto/(?:argon2|bcrypt|pbkdf2|scrypt)|crypto/pbkdf2)\.`)

	passwordWords = []string{"pass", "passphrase", "passwd", "password", "pw", "pwd"}
	// formWords may follow: passwordBytes, passwordInput.
	formWords = []string{"bytes", "input", "plain", "raw", "str", "string", "text", "value"}
	// programWords make it the program's own: dbPassword, redisPassword.
	programWords = []string{"database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp"}
	// doneWords say that something was made of the password already.
	doneWords = []string{"encrypted", "hashed"}
	// keeps names the functions that give back the text they get, or a reader of it.
	keeps = []string{
		"append", "Concat", "Join", "NewBuffer", "NewBufferString", "NewReader", "string", "Sprint", "Sprintf", "ToLower", "TrimSpace",
	}
)

// found is a password that goes into a fast hash, and what the hash comes from:
// the call sha256.Sum256(…), or the sha256.New() that it is written to.
type found struct{ password, sum ast.Expr }

// Analyzer reports a password that goes into a fast hash.
var Analyzer = &analysis.Analyzer{
	Name: "passwordhash",
	Doc:  "report a password that goes into a fast hash such as SHA-256; use argon2.IDKey or bcrypt",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		var all []found

		for call, fn := range s.Calls {
			var sum ast.Expr = call
			if !sums.MatchString(fn.FullName()) {
				sum = writtenTo(s, call, fn)
			}

			if sum == nil {
				continue
			}

			if i := slices.IndexFunc(call.Args, func(e ast.Expr) bool { return holdsPassword(s, e, map[ast.Expr]bool{}) }); i >= 0 {
				all = append(all, found{call.Args[i], sum})
			}
		}

		for _, f := range all {
			if isRight(s, all, f) {
				continue
			}

			pass.Reportf(f.password.Pos(), "this hash is made to be fast: with a leaked table, one graphics card tries billions of passwords "+
				"a second. Use a slow one for passwords: argon2.IDKey or bcrypt.GenerateFromPassword")
		}
	})

	return nil, nil
}

// isRight reports whether the sum goes into a slow hash, or is compared with another sum.
func isRight(s *httpreq.Scope, all []found, f found) bool {
	for call, fn := range s.Calls {
		isIn := slices.IndexFunc(call.Args, func(e ast.Expr) bool { return s.IsMadeOf(e, f.sum) })
		if isIn < 0 {
			continue
		}

		if slow.MatchString(fn.FullName()) {
			return true
		}

		if fn.FullName() == "crypto/subtle.ConstantTimeCompare" && !isStoredHash(s, all, call.Args[1-isIn]) {
			return true
		}
	}

	return false
}

// isStoredHash reports user.PasswordHash, and not the sum of what the config holds.
func isStoredHash(s *httpreq.Scope, all []found, e ast.Expr) bool {
	if slices.ContainsFunc(all, func(f found) bool { return s.IsMadeOf(e, f.sum) }) {
		return false
	}

	for n := range ast.Preorder(e) {
		if id, ok := n.(*ast.Ident); ok && slices.ContainsFunc(typeutil.Words(id.Name), func(word string) bool {
			return word == "hash" || word == "hashed" || word == "digest" || slices.Contains(passwordWords, word)
		}) {
			return true
		}
	}

	return false
}

// writtenTo returns sha256.New() for h.Write(b), io.WriteString(h, text) and io.Copy(h, r) where h comes from it, or nil.
func writtenTo(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) ast.Expr {
	var into ast.Expr

	switch sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); {
	case ok && fn.Signature().Recv() != nil && (fn.Name() == "Write" || fn.Name() == "Sum"):
		into = sel.X
	case slices.Contains([]string{"fmt.Fprint", "fmt.Fprintf", "io.Copy", "io.WriteString"}, fn.FullName()):
		into = call.Args[0]
	default:
		return nil
	}

	for _, e := range s.Held(into) {
		if made, ok := ast.Unparen(e).(*ast.CallExpr); ok {
			if fn := typeutil.CalleeFunc(s.Info, made); fn != nil && hashes.MatchString(fn.FullName()) {
				return made
			}
		}
	}

	return nil
}

// holdsPassword looks for the name of a password in e, also through a variable,
// and not in what a call makes of one: len(password).
func holdsPassword(s *httpreq.Scope, e ast.Expr, seen map[ast.Expr]bool) bool {
	e = ast.Unparen(e)
	if seen[e] {
		return false
	}

	seen[e] = true
	inside := func(e ast.Expr) bool { return holdsPassword(s, e, seen) }

	switch e := e.(type) {
	case *ast.Ident:
		return isPassword(e.Name) || slices.ContainsFunc(s.Held(e), inside)
	case *ast.SelectorExpr:
		return isPassword(e.Sel.Name)
	case *ast.BinaryExpr:
		return inside(e.X) || inside(e.Y)
	case *ast.StarExpr:
		return inside(e.X)
	case *ast.SliceExpr:
		return inside(e.X)
	case *ast.CompositeLit: // the parts that Join gets
		_, isList := typeutil.Under[*types.Slice](s.Info.TypeOf(e))

		return isList && slices.ContainsFunc(e.Elts, inside)
	case *ast.CallExpr:
		name := typeutil.UsedIdent(e.Fun)
		if name != nil && len(e.Args) == 0 { // the GetPassword method of a user
			return isPassword(name.Name)
		}

		if len(e.Args) == 1 && isPassword(s.Text(e.Args[0])) && s.Read(e) != nil { // the password field of a form
			return true
		}

		_, isBytes := ast.Unparen(e.Fun).(*ast.ArrayType)

		return (isBytes || name != nil && slices.Contains(keeps, name.Name)) && slices.ContainsFunc(e.Args, inside)
	}

	return false
}

func isPassword(name string) bool {
	words := typeutil.Words(name)
	for len(words) > 1 && slices.Contains(formWords, words[len(words)-1]) {
		words = words[:len(words)-1]
	}

	return slices.Contains(passwordWords, words[len(words)-1]) &&
		!slices.ContainsFunc(words, func(word string) bool { return slices.Contains(programWords, word) || slices.Contains(doneWords, word) })
}
