// Package litepg opens PostgreSQL, and only knows the name of SQLite.
package litepg

import (
	"context"
	"database/sql"
)

func open(d, url string) (*sql.DB, error) {
	if d == "sqlite" {
		return nil, sql.ErrConnDone
	}

	return sql.Open("postgres", url)
}

func pick(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, "CREATE TEMP TABLE picked (id bigint)") // want `this temporary table stays`

	return err
}

// keep is a query that only SQLite reads: PostgreSQL has no WITHOUT ROWID.
func keep(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, "CREATE TEMP TABLE kept (id TEXT PRIMARY KEY) WITHOUT ROWID")

	return err
}
