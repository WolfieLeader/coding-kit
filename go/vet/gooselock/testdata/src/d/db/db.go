// Package db opens a SQLite database for package d, which goose has no
// locker for.
package db

import (
	"database/sql"

	"github.com/pressly/goose/v3"
)

func Open() *sql.DB {
	_ = goose.SetDialect("sqlite3")

	return nil
}
