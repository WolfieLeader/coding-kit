// Package b runs goose on SQLite, which goose has no locker for.
package b

import (
	"database/sql"

	"github.com/pressly/goose/v3"
)

func migrate(db *sql.DB) {
	_ = goose.SetDialect("sqlite3")
	_ = goose.Up(db, "migrations")
}
