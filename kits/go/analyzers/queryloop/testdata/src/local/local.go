// want package:"opensSqlite"

// Package local keeps its data in SQLite, which runs in the program itself, and can sync with PostgreSQL.
package local

import (
	"context"
	"database/sql"

	_ "modernc.org/sqlite"
)

const byID = "SELECT name FROM users WHERE id = ?"

func names(ctx context.Context, db *sql.DB, ids []int64) {
	for _, id := range ids {
		_ = db.QueryRowContext(ctx, byID, id)
		_ = db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id) // want `QueryRowContext runs once for each round`
	}
}

// DB hands out the same database to other packages.
type DB struct{ db *sql.DB }

// Conn returns it.
func (d *DB) Conn() *sql.DB { return d.db }
