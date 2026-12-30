// Package places puts escaped text where the escape doesn't help.
package places

import (
	"database/sql"
	"fmt"
	"net/http"
	"strings"

	"github.com/lib/pq"
)

var (
	named   = strings.NewReplacer("'", "''", "%27", "'")
	both    = strings.NewReplacer("'", "''", "\x00", "")
	twice   = strings.NewReplacer("'", "''", `"`, `''`)
	ownText = strings.NewReplacer("'", "''", "{table}", "users")
)

// Another pair of the replacer brings a quote back.
func replacers(db *sql.DB, r *http.Request) {
	name := r.FormValue("name")

	filled := strings.NewReplacer("'", "''", "{name}", r.FormValue("name"))
	db.Query("SELECT id FROM users WHERE name = '" + filled.Replace("{name}") + "'") // want `becomes part`

	db.Query("SELECT id FROM users WHERE name = '" + named.Replace(name) + "'") // want `becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + twice.Replace(name) + "'") // want `becomes part`

	pairs := []string{"'", "''", "%27", "'"}
	db.Query("SELECT id FROM users WHERE name = '" + strings.NewReplacer(pairs...).Replace(name) + "'") // want `becomes part`

	db.Query("SELECT id FROM users WHERE name = '" + both.Replace(name) + "'")
	db.Query("SELECT id FROM users WHERE name = '" + ownText.Replace(name) + "'")
}

// A driver's function adds its own quotes, so it is of no use between others.
func quoted(db *sql.DB, r *http.Request) {
	x := r.FormValue("x")

	db.Query("SELECT id FROM users WHERE name = '" + pq.QuoteIdentifier(x) + "'") // want `becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + pq.QuoteLiteral(x) + "'")    // want `becomes part`
	db.Query(`SELECT id FROM users ORDER BY "` + pq.QuoteLiteral(x) + `"`)        // want `becomes part`

	db.Query("SELECT id FROM users WHERE name = " + pq.QuoteLiteral(x) + " ORDER BY " + pq.QuoteIdentifier(x))
}

// A cut can leave half of a doubled quote.
func cut(db *sql.DB, r *http.Request) {
	x := r.FormValue("x")
	safe := strings.ReplaceAll(x, "'", "''")

	db.Query("SELECT id FROM users WHERE name = '" + safe[:10] + "'")                            // want `safe\[:10\] becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + strings.ReplaceAll(x, "'", "''")[1:] + "'") // want `becomes part`
	db.Query("SELECT id FROM users ORDER BY " + pq.QuoteIdentifier(x)[:10])                      // want `becomes part`

	db.Query("SELECT id FROM users WHERE name = '" + strings.ReplaceAll(x[:10], "'", "''") + "'")

	columns := ""
	for _, name := range r.Form["column"] {
		columns += pq.QuoteIdentifier(name) + ", "
	}
	db.Query("SELECT " + columns[:len(columns)-2] + " FROM users")
}

// The same argument lands in two places.
func everywhere(db *sql.DB, r *http.Request) {
	safe := strings.ReplaceAll(r.FormValue("x"), "'", "''")

	db.Query(fmt.Sprintf("SELECT id FROM users WHERE name = '%[1]s' OR id = %[1]s", safe)) // want `safe becomes part`
	db.Query(fmt.Sprintf("SELECT id FROM users WHERE name = '%[1]s' OR nick = '%[1]s'", safe))
}

// The text grows by q = q + x, as by q += x.
func grows(db *sql.DB, r *http.Request) {
	x := r.FormValue("x")

	q := "SELECT id FROM users WHERE name = '"
	q = q + strings.ReplaceAll(x, "'", "''") + "'"
	q = q + " OR nick = '" + strings.ReplaceAll(x, "'", "''") + "'"
	q = q + " ORDER BY " + strings.ReplaceAll(x, "'", "''") // want `becomes part`
	db.Query(q)
}

// A part of a list has whole texts in it, and a part of a text doesn't.
func lists(db *sql.DB, r *http.Request, i, end int) {
	vals, cols := []string{}, []string{}
	for _, c := range r.Form["c"] {
		vals = append(vals, "('"+strings.ReplaceAll(c, "'", "''")+"')")
		cols = append(cols, pq.QuoteIdentifier(c))
	}

	db.Exec("INSERT INTO t (n) VALUES " + strings.Join(vals[i:end], ","))
	db.Query("SELECT " + strings.Join(cols[:2], ", ") + " FROM t")

	x := r.FormValue("x")
	safe := strings.ReplaceAll(x, "'", "''")

	four := [4]string{safe, safe, safe, safe}
	db.Query("SELECT id FROM t WHERE n IN ('" + strings.Join(four[:2], "', '") + "')")

	db.Query("SELECT id FROM t WHERE n = '" + string([]byte(safe)[:10]) + "'") // want `becomes part`
	db.Query("SELECT id FROM t WHERE n = '" + string([]rune(safe)[:10]) + "'") // want `becomes part`
}
