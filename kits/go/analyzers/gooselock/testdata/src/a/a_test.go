package a

import (
	"database/sql"

	"github.com/pressly/goose/v3"
)

// A test migrates a database of its own, so it needs no lock.
func migrateForTest(db *sql.DB) error { return goose.Up(db, "migrations") }
