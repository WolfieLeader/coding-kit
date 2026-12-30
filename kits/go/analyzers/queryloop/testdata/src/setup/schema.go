// Package setup brings the tables up to date when the program starts.
package setup

import (
	"context"
	"database/sql"
)

func fill(ctx context.Context, db *sql.DB, ids []int64) {
	for _, id := range ids {
		_, _ = db.ExecContext(ctx, "UPDATE users SET name = '' WHERE id = $1", id)
	}
}
