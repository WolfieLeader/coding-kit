package a

import (
	"context"
	"database/sql"
	"io/fs"

	"github.com/pressly/goose/v3"
)

func args() (context.Context, string, *sql.DB, string) { return nil, "up", nil, "" }

func dialectAndFiles() (goose.Dialect, *sql.DB, fs.FS) { return goose.DialectPostgres, nil, nil }

// One call fills every argument, so nothing says which command it is.
func filledByOne() {
	_ = goose.RunContext(args()) // want `goose\.RunContext takes no lock`
	_, _ = goose.NewProvider(dialectAndFiles())
}

func inParens(db *sql.DB, fsys fs.FS) {
	_ = (goose.Up)(db, "migrations") // want `goose\.Up takes no lock`
	_ = (goose.Run)("status", db, "migrations")
	_, _ = ((goose.NewProvider))(goose.DialectPostgres, db, fsys) // want `without WithSessionLocker or WithLocker`
}
