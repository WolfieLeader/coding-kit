// Package lite opens SQLite, which has no ON COMMIT DROP: the code drops or empties its temporary tables by hand.
package lite

import (
	"context"
	"database/sql"
)

func open(file string) (*sql.DB, error) {
	return sql.Open("sqlite3", file)
}

func pick(ctx context.Context, tx *sql.Tx) error {
	if _, err := tx.ExecContext(ctx, "CREATE TEMP TABLE picked (id INTEGER PRIMARY KEY)"); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "DROP TABLE picked")

	return err
}

// tenant runs on the PostgreSQL that the package knows too: SQLite has no SET.
func tenant(ctx context.Context, db *sql.DB, id string) error {
	_, err := db.ExecContext(ctx, "SELECT set_config('app.tenant', $1, false)", id) // want `this set_config\(…, false\) stays`

	return err
}
