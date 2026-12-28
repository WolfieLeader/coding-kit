// Package duck uses DuckDB, where SET threads is a setting of the whole database, and also PostgreSQL.
package duck

import (
	"context"

	"example.com/duckdbutil"
	"github.com/jackc/pgx/v5/pgxpool"
)

func open(ctx context.Context, pool *pgxpool.Pool) error {
	db, err := duckdbutil.Open()
	if err != nil {
		return err
	}

	if _, err := db.ExecContext(ctx, "SET threads = 1"); err != nil {
		return err
	}

	_, err = pool.Exec(ctx, "SET statement_timeout = 0") // want `this SET stays`

	return err
}
