package a

import (
	"database/sql"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"

	"store"
)

// Each of these makes a text safe for something else than the place in the query where it lands.
func wrongEscapes(db *sql.DB, r *http.Request) {
	name, col := r.FormValue("name"), r.FormValue("sort")

	db.Query("SELECT id FROM users WHERE name = '" + strings.Replace(name, "'", "''", 1) + "'")    // want `strings.Replace\(name, "'", "''", 1\) becomes part`
	db.Query("SELECT id FROM users ORDER BY " + strings.ReplaceAll(col, "'", "''"))                // want `strings.ReplaceAll\(col, "'", "''"\) becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + strings.ReplaceAll(name, `"`, `""`) + "'")    // want `becomes part`
	db.Query(`SELECT id FROM users ORDER BY "` + strings.ReplaceAll(col, "'", "''") + `"`)         // want `becomes part`
	db.Query("SELECT id FROM users ORDER BY " + html.EscapeString(col))                            // want `html.EscapeString\(col\) becomes part`
	db.Query("SELECT id FROM users ORDER BY " + url.QueryEscape(col))                              // want `url.QueryEscape\(col\) becomes part`
	db.Query("SELECT id FROM users ORDER BY " + url.PathEscape(col))                               // want `url.PathEscape\(col\) becomes part`
	db.Query(fmt.Sprintf("SELECT id FROM users ORDER BY %s", strings.ReplaceAll(col, "'", "''")))  // want `becomes part`
	db.Query("SELECT id FROM users WHERE name = 'a' ORDER BY " + strings.ReplaceAll(col, "'", "")) // want `becomes part`

	quotedColumn := r.URL.Query().Get("column")
	db.Query("SELECT " + quotedColumn + " FROM users") // want `quotedColumn becomes part`

	escaped := escapeNothing(r.FormValue("column"))
	db.Query("SELECT " + escaped + " FROM users") // want `escaped becomes part`

	db.Query("SELECT id FROM users ORDER BY " + store.EscapeText(col)) // want `becomes part`
}

func escapeNothing(name string) string { return strings.TrimSpace(name) }

func quoteName(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` }

func quoteText(text string) string { return "'" + strings.Replace(text, "'", "''", -1) + "'" }

// The quotes that are doubled are the ones around the value.
func rightEscapes(db *sql.DB, r *http.Request) {
	name, col := r.FormValue("name"), r.FormValue("sort")
	safe := strings.ReplaceAll(name, "'", "''")

	db.Query("SELECT id FROM users WHERE name = '" + safe + "'")
	db.Query("SELECT id FROM users WHERE name = '" + strings.Replace(name, "'", "''", -1) + "' ORDER BY " + quoteName(col))
	db.Query(`SELECT "it's" FROM users WHERE name = '` + strings.ReplaceAll(name, "'", "''") + "'")
	db.Query("SELECT id FROM users ORDER BY `" + strings.ReplaceAll(col, "`", "``") + "`")
	db.Query(fmt.Sprintf(`SELECT id FROM users WHERE name = '%s' ORDER BY "%s"`, strings.ReplaceAll(name, "'", "''"), strings.ReplaceAll(col, `"`, `""`)))
	db.Query("SELECT id FROM users WHERE name = " + quoteText(name))
	db.Query("SELECT id FROM users WHERE name = '" + store.EscapeText(name) + "' ORDER BY " + store.QuoteName(col))
	db.Query("SELECT id FROM users ORDER BY " + url.QueryEscape("name"))
}
