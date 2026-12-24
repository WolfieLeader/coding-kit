// Package sqlx has the parts of the library that the tests use.
package sqlx

import (
	"context"
	"database/sql"
)

type DB struct{ *sql.DB }

type Rows struct{ *sql.Rows }

func (db *DB) Queryx(query string, args ...any) (*Rows, error) { return nil, nil }

func (db *DB) GetContext(ctx context.Context, to any, query string, args ...any) error { return nil }

func (db *DB) Select(to any, query string, args ...any) error {
	_, err := db.Queryx(query, args...)

	return err
}
