package b

import (
	"context"
	"database/sql"

	_ "modernc.org/sqlite"
)

const (
	read  = "SELECT tries FROM jobs WHERE id = ?"
	write = "UPDATE jobs SET tries = ? WHERE id = ?"
)

// SQLite refuses the second of two transactions that read and then write.
func inTransaction(ctx context.Context, tx *sql.Tx, id int64) error {
	var tries int64
	if err := tx.QueryRowContext(ctx, read, id).Scan(&tries); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, write, tries+1, id)
	return err
}

func onItsOwn(ctx context.Context, db *sql.DB, id int64) error {
	var tries int64
	if err := db.QueryRowContext(ctx, read, id).Scan(&tries); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, write, tries+1, id) // want `tries was read before this write`
	return err
}
