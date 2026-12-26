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

type Tx struct{ *sql.Tx }

func (db *DB) NamedExec(query string, arg any) (sql.Result, error) { return nil, nil }
func (db *DB) Get(dest any, query string, args ...any) error       { return nil }

type NamedStmt struct{}

func (db *DB) PrepareNamed(query string) (*NamedStmt, error) { return nil, nil }

type Queryer interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

type QueryerContext interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

func Get(q Queryer, dest any, query string, args ...any) error { return nil }

func SelectContext(ctx context.Context, q QueryerContext, dest any, query string, args ...any) error {
	return nil
}
