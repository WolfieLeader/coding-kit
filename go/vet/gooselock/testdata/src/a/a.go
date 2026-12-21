package a

import (
	"context"
	"database/sql"
	"io/fs"

	"github.com/pressly/goose/v3"
)

func packageLevel(ctx context.Context, db *sql.DB) {
	_ = goose.SetDialect("postgres")
	_ = goose.Up(db, "migrations")              // want `goose\.Up takes no lock`
	_ = goose.UpContext(ctx, db, "migrations")  // want `goose\.UpContext takes no lock`
	_ = goose.Down(db, "migrations")            // want `goose\.Down takes no lock`
	_ = goose.Run("up", db, "migrations")       // want `goose\.Run takes no lock`
	_ = goose.Status(db, "migrations")
}

func providers(db *sql.DB, fsys fs.FS, locker goose.SessionLocker, opt goose.ProviderOption, opts []goose.ProviderOption) {
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys)                         // want `without WithSessionLocker or WithLocker`
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithVerbose(true)) // want `without WithSessionLocker or WithLocker`
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithVerbose(true), goose.WithLocker(nil))
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, opt)
	_, _ = goose.NewProvider(goose.DialectPostgres, db, fsys, opts...)
}
