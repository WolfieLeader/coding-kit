// Package pgx is a stand-in for github.com/jackc/pgx/v5.
package pgx

import "context"

type CommandTag struct{}

type Rows interface{ Scan(dest ...any) error }

type TxOptions struct{}

type Batch struct{}

func (*Batch) Queue(query string, args ...any) {}

type Identifier []string

func (Identifier) Sanitize() string { return "" }

type Tx interface {
	Begin(ctx context.Context) (Tx, error)
	Exec(ctx context.Context, sql string, args ...any) (CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (Rows, error)
	Prepare(ctx context.Context, name, sql string) (any, error)
}

type Conn struct{}

func (*Conn) Exec(context.Context, string, ...any) (CommandTag, error) { return CommandTag{}, nil }
func (*Conn) Query(context.Context, string, ...any) (Rows, error)      { return nil, nil }
func (*Conn) Begin(context.Context) (Tx, error)                        { return nil, nil }
func (*Conn) BeginTx(context.Context, TxOptions) (Tx, error)           { return nil, nil }

func BeginFunc(ctx context.Context, db interface {
	Begin(ctx context.Context) (Tx, error)
}, fn func(Tx) error) error {
	return nil
}

func BeginTxFunc(ctx context.Context, db interface {
	BeginTx(ctx context.Context, txOptions TxOptions) (Tx, error)
}, txOptions TxOptions, fn func(Tx) error) error {
	return nil
}
