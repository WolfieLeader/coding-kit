package litetest

import (
	"database/sql"
	"testing"
)

func TestPick(t *testing.T) {
	db, err := sql.Open("sqlite3", ":memory:")
	if err != nil {
		t.Fatal(err)
	}

	if err := pick(t.Context(), db); err != nil {
		t.Fatal(err)
	}
}
