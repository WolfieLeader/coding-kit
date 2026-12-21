package d // want package:"noLocker"

// This package migrates the SQLite database package db sets goose up for.

import (
	"d/db"

	"github.com/pressly/goose/v3"
)

func migrate() {
	_ = goose.Up(db.Open(), "migrations")
}
