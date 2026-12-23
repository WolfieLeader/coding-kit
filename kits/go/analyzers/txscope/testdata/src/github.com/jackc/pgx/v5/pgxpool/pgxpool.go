// Package pgxpool is a stub of github.com/jackc/pgx/v5/pgxpool.
package pgxpool

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type Pool struct{}

func (*Pool) Exec(ctx context.Context, query string, args ...any) (pgx.CommandTag, error) {
	return pgx.CommandTag{}, nil
}
func (*Pool) Query(ctx context.Context, query string, args ...any) (pgx.Rows, error) { return nil, nil }
func (*Pool) QueryRow(ctx context.Context, query string, args ...any) pgx.Row        { return nil }
