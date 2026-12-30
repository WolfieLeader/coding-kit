package a

import (
	"context"
	"database/sql"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func (r *Accounts) closeOrder(ctx context.Context, tx pgx.Tx) error { return nil }

func (r *Accounts) rollback(ctx context.Context, tx pgx.Tx) {}

func finishTx(tx pgx.Tx, err error) error { return err }

// Neither ends the transaction, whatever its name says.
func (r *Accounts) BadNamesOfAnEnd(ctx context.Context, batch *pgx.Batch) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	if err := r.closeOrder(ctx, tx); err != nil {
		return err
	}
	if err := r.debit(ctx); err != nil { // want "debit runs its query on r.pool, outside of the transaction tx"
		return err
	}

	return tx.Commit(ctx)
}

// Without dryRun it goes on in the transaction.
func (r *Accounts) BadEndOnOneWay(ctx context.Context, dryRun bool) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if dryRun {
		_ = tx.Rollback(ctx)
	}
	switch {
	case dryRun:
		_ = tx.Rollback(ctx)
	}
	defer func() { _ = tx.Commit(ctx) }()

	return r.debit(ctx) // want "debit runs its query on r.pool, outside of the transaction tx"
}

func (r *Accounts) GoodEndOnEachWay(ctx context.Context, isDry bool, kind int) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if isDry {
		_ = tx.Rollback(ctx)
	} else if err := tx.Commit(ctx); err != nil {
		return err
	}
	if err := r.debit(ctx); err != nil {
		return err
	}

	tx, err = r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	switch kind {
	case 0:
		r.rollback(ctx, tx)
	case 1:
		return errors.New("one")
	default:
		{
			_ = finishTx(tx, nil)
		}
	}
	if err := r.debit(ctx); err != nil {
		return err
	}

	tx, err = r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return r.debit(ctx)
	}

	tx, err = r.pool.Begin(ctx)
	if err != nil {
		return err
	}

	return errors.Join(tx.Rollback(ctx), r.debit(ctx))
}

// The last batch is saved, and one without rows holds nothing.
func (r *Accounts) GoodLastBatch(ctx context.Context, rows []int) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if len(rows) > 0 {
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}

	return r.debit(ctx)
}

func (r *Accounts) BadCommitInDefer(ctx context.Context) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Commit(ctx)

	return r.debit(ctx) // want "debit runs its query on r.pool, outside of the transaction tx"
}

func (r *Accounts) BadBreak(ctx context.Context, kind int) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	switch kind {
	case 0:
		break
	default:
		_ = tx.Rollback(ctx)
	}

	return r.debit(ctx) // want "debit runs its query on r.pool, outside of the transaction tx"
}

func (r *Accounts) BadVar(ctx context.Context) error {
	var pool = r.pool
	if err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		var inner = r.pool
		_, err := inner.Exec(ctx, "UPDATE accounts SET balance = 0") // want "call Exec inside transaction callback uses outer inner"

		return err
	}); err != nil {
		return err
	}

	var tx, err = r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, "UPDATE accounts SET balance = 0"); err != nil { // want "call Exec between Begin and Commit uses outer pool instead of the transaction tx"
		return err
	}

	return tx.Commit(ctx)
}

type GenStore[T any] struct {
	pool *pgxpool.Pool
	db   *sql.DB
}

func (g *GenStore[T]) debit(ctx context.Context) error {
	_, err := g.pool.Exec(ctx, "UPDATE accounts SET balance = balance - 1")

	return err
}

func (g *GenStore[T]) credit(ctx context.Context, tx pgx.Tx) error {
	_, err := g.pool.Exec(ctx, "UPDATE accounts SET balance = balance + 1") // want "call Exec inside transaction callback uses outer g.pool"

	return err
}

func (g *GenStore[T]) Bad(ctx context.Context) error {
	return pgx.BeginFunc(ctx, g.pool, func(tx pgx.Tx) error {
		return g.debit(ctx) // want "debit runs its query on g.pool, outside of the transaction tx"
	})
}

type Shop struct{ accounts *GenStore[int] }

func (s *Shop) Bad(ctx context.Context, accounts *GenStore[int]) error {
	if err := pgx.BeginFunc(ctx, s.accounts.pool, func(tx pgx.Tx) error {
		return s.accounts.debit(ctx) // want "debit runs its query on g.pool, outside of the transaction tx"
	}); err != nil {
		return err
	}
	tx, err := s.accounts.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if err := s.accounts.debit(ctx); err != nil { // want "debit runs its query on g.pool, outside of the transaction tx"
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	return pgx.BeginTxFunc(ctx, s.accounts.pool, pgx.TxOptions{}, func(tx pgx.Tx) error { return accounts.credit(ctx, tx) })
}

func (s *Shop) ByName(ctx context.Context, conn *pgx.Conn) error {
	return InTx(ctx, conn, s.accounts.credit)
}
