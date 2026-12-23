// Package lib is a library in a module of its own, so nobody reads a report in it.
package lib

import "database/sql"

func Count(db *sql.DB, by string) *sql.Row {
	return db.QueryRow("SELECT count(*) FROM users WHERE " + by)
}
