// Package strict is behind a pooler that shares each connection between transactions.
package strict

import (
	"context"
	"database/sql"

	"github.com/jackc/pgx/v5"
)

func onConnection(ctx context.Context, conn *pgx.Conn, held *sql.Conn, db *sql.DB) {
	_, _ = conn.Exec(ctx, "SET search_path TO app")            // want `behind a transaction pooler, this SET stays on a connection that others get next: use SET LOCAL in a transaction, or connect past the pooler`
	_, _ = held.ExecContext(ctx, "SELECT pg_advisory_lock(1)") // want `behind a transaction pooler, this lock`
	_, _ = held.ExecContext(ctx, "LISTEN orders")              // want `behind a transaction pooler, LISTEN`
	_, _ = held.ExecContext(ctx, "SET LOCAL a.b = 'a'")
	_, _ = db.Exec("SET app.tenant = 'a'") // want `this SET stays on the connection when it goes back`
}
