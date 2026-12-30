// Package pgx is a stand-in for github.com/jackc/pgx/v5.
package pgx

import "context"

type CommandTag struct{}

type Rows interface {
	Close()
	Err() error
	Next() bool
	Scan(dest ...any) error
}

type Row interface{ Scan(dest ...any) error }

type RowToFunc[T any] func(Rows) (T, error)

func CollectOneRow[T any](rows Rows, to RowToFunc[T]) (T, error) { return to(rows) }

func RowToStructByName[T any](Rows) (T, error) {
	var row T

	return row, nil
}

type TxOptions struct{}

type Batch struct{}

type QueuedQuery struct{}

type BatchResults interface{ Close() error }

func (*Batch) Queue(query string, args ...any) *QueuedQuery { return nil }

type Identifier []string

func (Identifier) Sanitize() string { return "" }

type Tx interface {
	Begin(ctx context.Context) (Tx, error)
	Commit(ctx context.Context) error
	Rollback(ctx context.Context) error
	Exec(ctx context.Context, sql string, args ...any) (CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) Row
	SendBatch(ctx context.Context, b *Batch) BatchResults
	Prepare(ctx context.Context, name, sql string) (any, error)
}

type Conn struct{}

func (*Conn) Exec(ctx context.Context, sql string, args ...any) (CommandTag, error) {
	return CommandTag{}, nil
}
func (*Conn) Query(ctx context.Context, sql string, args ...any) (Rows, error) { return nil, nil }
func (*Conn) QueryRow(ctx context.Context, sql string, args ...any) Row        { return nil }
func (*Conn) SendBatch(context.Context, *Batch) BatchResults                   { return nil }
func (*Conn) Begin(context.Context) (Tx, error)                                { return nil, nil }
func (*Conn) BeginTx(context.Context, TxOptions) (Tx, error)                   { return nil, nil }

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
