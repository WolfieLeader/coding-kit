// Package uselocal gets its database from the package that opens SQLite.
package uselocal

import (
	"context"

	"local"
)

func names(ctx context.Context, d *local.DB, ids []int64) {
	for _, id := range ids {
		_ = d.Conn().QueryRowContext(ctx, "SELECT name FROM users WHERE id = ?", id)
		_ = d.Conn().QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id) // want `QueryRowContext runs once for each round`
	}
}
