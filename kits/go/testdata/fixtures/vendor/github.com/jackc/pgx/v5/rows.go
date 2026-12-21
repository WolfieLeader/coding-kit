package pgx

import "context"

// Rows has the methods of pgx's Rows that the fixtures call, and nothing
// behind them: the linters only need the type.
type Rows interface {
	Close()
	Err() error
	Next() bool
	Scan(dest ...any) error
}

// NamedArgs has the type of pgx's NamedArgs.
type NamedArgs map[string]any

// Tx stands in for the interface of the real package.
type Tx interface {
	Commit(ctx context.Context) error
	Rollback(ctx context.Context) error
}
