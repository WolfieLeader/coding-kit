package a

import (
	"database/sql"
	"testing"
)

func each(t *testing.T, db *sql.DB, ids []int64) {
	for _, id := range ids {
		_ = db.QueryRowContext(t.Context(), byID, id)
	}
}
