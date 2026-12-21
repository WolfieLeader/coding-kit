// Package c sets goose's dialect from a variable, which may name one goose
// has no locker for.
package c

import (
	"database/sql"

	"github.com/pressly/goose/v3"
)

func migrate(db *sql.DB, dialect string) {
	_ = goose.SetDialect(dialect)
	_ = goose.Up(db, "migrations")
}
