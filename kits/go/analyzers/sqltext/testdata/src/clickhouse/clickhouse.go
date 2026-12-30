// Package clickhouse asks a database that reads a backslash as an escape.
package clickhouse

import (
	"database/sql"
	"net/http"
	"strings"
)

var (
	escaper = strings.NewReplacer(`\`, `\\`, `'`, `\'`)
	half    = strings.NewReplacer(`'`, `\'`)
)

func literal(text string) string { return "'" + escaper.Replace(text) + "'" }

func Find(db *sql.DB, r *http.Request) (*sql.Rows, error) {
	return db.Query("SELECT id FROM users WHERE name = " + literal(r.FormValue("name")))
}

func FindHalf(db *sql.DB, r *http.Request) (*sql.Rows, error) {
	return db.Query("SELECT id FROM users WHERE name = '" + half.Replace(r.FormValue("name")) + "'") // want `becomes part`
}
