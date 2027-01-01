package litepg

import (
	"context"
	"database/sql"
)

// copyFrom opens a SQLite file, and its temporary table is one of PostgreSQL.
func copyFrom(ctx context.Context, file string, pg *sql.DB) error {
	src, err := sql.Open("sqlite3", file)
	if err != nil {
		return err
	}

	defer func() { _ = src.Close() }()

	_, err = pg.ExecContext(ctx, "CREATE TEMP TABLE incoming (id bigint)") // want `this temporary table stays`

	return err
}
