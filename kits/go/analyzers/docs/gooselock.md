# gooselock

Take a lock before you run migrations.

**Severity:** 🟡 Medium · **Stack:** Databases (goose) · **Runs:** Always

## Why

Two copies of a service that start together both run the same migration. goose locks only when you ask it to.

## ❌ Bad

```go
import (
	"database/sql"

	"github.com/pressly/goose/v3"
)

func migrate(db *sql.DB) error {
	return goose.Up(db, "migrations")
}
```

## ✅ Good

```go
import (
	"database/sql"
	"io/fs"

	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
)

func newProvider(db *sql.DB, migrations fs.FS) (*goose.Provider, error) {
	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return nil, err
	}

	return goose.NewProvider(goose.DialectPostgres, db, migrations, goose.WithSessionLocker(locker))
}
```

## Details

goose (the kit's migration runner) runs that take no lock, so two deploys that migrate at once both apply the same migration: the package-level `Up`, `Down`, `Redo`, `Reset` and `Run` functions (and their `To`, `ByOne` and `Context` forms), and `NewProvider` with no `WithSessionLocker` or `WithLocker` option ("If WithSessionLocker is not called, locking is disabled", goose v3.30.2). `Run` with a constant command that applies nothing (`status`, `version`, `create`, `fix`) passes, and so does a dialect goose has no locker for (only PostgreSQL and MySQL have one) or one set from a variable, in the package or one it imports. Options passed in a variable or a slice are trusted, and test files are skipped. Fix: `goose.WithSessionLocker(locker)`, with `locker` from `lock.NewPostgresSessionLocker`; on MySQL, `goose.WithLocker(locker)` with `lock.NewMySQLTableLocker`.
