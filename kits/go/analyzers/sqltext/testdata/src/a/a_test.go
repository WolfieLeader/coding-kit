package a

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// A test writes its own values.
func reset(ctx context.Context, conn *pgx.Conn, name string) error {
	if err := dropTable(ctx, conn, name); err != nil {
		return err
	}

	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'")

	return err
}
