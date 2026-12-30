// Package litetest gets its database from the caller. Only its tests open SQLite.
package litetest

import (
	"context"
	"database/sql"
)

func pick(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, "CREATE TEMP TABLE picked (id bigint)") // want `this temporary table stays`

	return err
}
