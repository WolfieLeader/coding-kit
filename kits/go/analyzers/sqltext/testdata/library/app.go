package app

import (
	"database/sql"
	"net/http"

	"example.com/lib"
)

func count(db *sql.DB, r *http.Request) {
	lib.Count(db, "deleted_at IS NULL")
	lib.Count(db, "name = '"+r.FormValue("name")+"'") // want `becomes part of the query's text`
}
