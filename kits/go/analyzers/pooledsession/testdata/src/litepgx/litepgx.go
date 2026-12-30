// Package litepgx keeps a cache in SQLite and its rows in PostgreSQL. A *pgxpool.Pool is never SQLite.
package litepgx

import (
	"context"
	"database/sql"

	"github.com/jackc/pgx/v5/pgxpool"
)

func cache(f string) (*sql.DB, error) {
	return sql.Open("sqlite3", f)
}

func pick(ctx context.Context, p *pgxpool.Pool) error {
	_, err := p.Exec(ctx, "CREATE TEMP TABLE picked (id bigint)") // want `this temporary table stays`

	return err
}
