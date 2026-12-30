// Package migrations runs once.
package migrations

import (
	"context"
	"database/sql"
)

func rename(ctx context.Context, db *sql.DB, ids []int64) {
	for _, id := range ids {
		_, _ = db.ExecContext(ctx, "UPDATE users SET name = '' WHERE id = $1", id)
	}
}
