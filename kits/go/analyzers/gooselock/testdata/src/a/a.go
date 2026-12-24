package a

import (
	"context"
	"database/sql"
	"io/fs"

	"github.com/pressly/goose/v3"
)

func packageLevel(ctx context.Context, db *sql.DB, command string) {
	_ = goose.SetDialect("postgres")
	_ = goose.Up(db, "migrations")                       // want `goose\.Up takes no lock`
	_ = goose.UpContext(ctx, db, "migrations")           // want `goose\.UpContext takes no lock`
	_ = goose.Down(db, "migrations")                     // want `goose\.Down takes no lock`
	_ = goose.Run("up", db, "migrations")                // want `goose\.Run takes no lock`
	_ = goose.RunContext(ctx, command, db, "migrations") // want `goose\.RunContext takes no lock`
	_ = goose.Run("status", db, "migrations")
	_ = goose.RunContext(ctx, "version", db, "migrations")
	_ = goose.Status(db, "migrations")

	up := goose.Up // want `goose\.Up takes no lock`
	_ = up(db, "migrations")
}

func providers(db *sql.DB, fsys fs.FS, dialect goose.Dialect, locker goose.SessionLocker, opt goose.ProviderOption, opts []goose.ProviderOption) {
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys)                          // want `without WithSessionLocker or WithLocker`
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithVerbose(true)) // want `without WithSessionLocker or WithLocker`
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithVerbose(true), goose.WithLocker(nil))
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, opt)
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, opts...)
	_, _ = goose.NewProvider(goose.DialectMySQL, db, fsys) // want `pass goose\.WithLocker\(locker\), with locker from lock\.NewMySQLTableLocker`
	_, _ = goose.NewProvider("postgres", db, fsys)         // want `without WithSessionLocker or WithLocker`

	// goose has no locker for SQLite, and a dialect from a variable may be one.
	_, _ = goose.NewProvider(goose.DialectSQLite3, db, fsys)
	_, _ = goose.NewProvider(dialect, db, fsys)
}

func handedOn(db *sql.DB, run func(func(*sql.DB, string) error) error) {
	_ = run(goose.Up) // want `goose\.Up takes no lock`
}
