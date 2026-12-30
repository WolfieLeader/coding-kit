package a

import (
	"context"
	"database/sql"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"gorm.io/gorm"
)

type Accounts struct {
	pool    *pgxpool.Pool
	db      *sql.DB
	queries *Queries
}

func (r *Accounts) debit(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, "UPDATE accounts SET balance = balance - 1")

	return err
}

func (r *Accounts) credit(ctx context.Context) error { return r.debit(ctx) }

func (r *Accounts) debitIn(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "UPDATE accounts SET balance = balance - 1")

	return err
}

func (r *Accounts) name() string { return "accounts" }

// The handle is what the context holds, which can be the transaction.
func (r *Accounts) debitFrom(ctx context.Context) error {
	return handleFrom(ctx).Exec(ctx, "UPDATE accounts SET balance = balance - 1")
}

func (r *Accounts) bound(tx pgx.Tx) *Accounts { return &Accounts{} }

func (r *Accounts) debitLater(ctx context.Context) {
	go func() { _ = r.debit(ctx) }()
}

var shared *pgxpool.Pool

func debitShared(ctx context.Context) error {
	handle := shared
	_, err := handle.Exec(ctx, "UPDATE accounts SET balance = balance - 1")

	return err
}

func recursive(ctx context.Context) error { return recursive(ctx) }

func (r *Accounts) BadHelperMethod(ctx context.Context) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		if err := r.debit(ctx); err != nil { // want "debit runs its query on r.pool, outside of the transaction tx: give it the transaction as an argument"
			return err
		}
		if err := r.credit(ctx); err != nil { // want "credit runs its query on r.pool, outside of the transaction tx"
			return err
		}

		return debitShared(ctx) // want "debitShared runs its query on handle, outside of the transaction tx"
	})
}

func (r *Accounts) GoodHelperMethod(ctx context.Context) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		if err := r.debitIn(ctx, tx); err != nil {
			return err
		}
		if err := r.bound(tx).debit(ctx); err != nil {
			return err
		}
		inTx := r.bound(tx)
		if err := inTx.debit(ctx); err != nil {
			return err
		}
		if err := recursive(ctx); err != nil {
			return errors.New(r.name())
		}
		r.debitLater(ctx)

		return r.debitFrom(context.WithValue(ctx, "tx", tx))
	})
}

func (r *Accounts) BadBegin(ctx context.Context) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := r.pool.Exec(ctx, "UPDATE accounts SET balance = 0"); err != nil { // want "call Exec between Begin and Commit uses outer r.pool instead of the transaction tx"
		return err
	}
	if err := r.debit(ctx); err != nil { // want "debit runs its query on r.pool, outside of the transaction tx"
		return err
	}
	if err := save(ctx, r.pool); err != nil { // want "passes outer r.pool between Begin and Commit instead of the transaction tx"
		return err
	}
	if err := r.queries.CreateUser(ctx, "alice"); err != nil { // want "call CreateUser between Begin and Commit uses outer r.queries instead"
		return err
	}

	return tx.Commit(ctx)
}

func (r *Accounts) BadBeginTx(ctx context.Context) error {
	db := r.db

	var (
		tx  *sql.Tx
		err error
	)
	tx, err = db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if _, err := db.ExecContext(ctx, "UPDATE accounts SET balance = 0"); err != nil { // want "call ExecContext between Begin and Commit uses outer db instead of the transaction tx"
		_ = tx.Rollback()

		return err
	}

	return tx.Commit()
}

func (r *Accounts) BadInIf(ctx context.Context) error {
	if tx, err := r.db.Begin(); err == nil {
		_, _ = r.db.Exec("UPDATE accounts SET balance = 0") // want "call Exec between Begin and Commit uses outer r.db"

		return tx.Commit()
	}

	return nil
}

func BadGormBegin(db *gorm.DB, row *Row) error {
	tx := db.Begin()
	if err := db.Create(row).Error; err != nil { // want "call Create between Begin and Commit uses outer db instead of the transaction tx"
		return tx.Rollback().Error
	}

	return tx.Commit().Error
}

func (r *Accounts) GoodBegin(ctx context.Context) error {
	if _, err := r.pool.Exec(ctx, "SELECT 1"); err != nil {
		return err
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		_ = r.debit(ctx) // there is no transaction

		return err
	}
	defer func() {
		_ = tx.Rollback(ctx)
		_, _ = r.pool.Exec(ctx, "SELECT pg_advisory_unlock(1)")
	}()
	defer r.pool.Exec(ctx, "SELECT 1")

	if _, err := tx.Exec(ctx, "UPDATE accounts SET balance = 0"); err != nil {
		_ = tx.Rollback(ctx)
		_, _ = r.pool.Exec(ctx, "INSERT INTO failures DEFAULT VALUES")

		return err
	}
	bound := r.queries.WithTx(nil)
	if err := bound.CreateUser(ctx, "alice"); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	return r.debit(ctx)
}

// Each round has ended its transaction before the next one starts.
func (r *Accounts) GoodRounds(ctx context.Context) error {
	for range 3 {
		if _, err := r.db.ExecContext(ctx, "SELECT 1"); err != nil {
			return err
		}
		tx, err := r.db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	_, err := r.db.ExecContext(ctx, "SELECT 1")

	return err
}

// Whoever calls it ends the transaction.
func (r *Accounts) GoodReturned(ctx context.Context) (pgx.Tx, error) { return r.pool.Begin(ctx) }

// Only one of the branches has a transaction.
func (r *Accounts) GoodMaybe(ctx context.Context, isBig bool) (err error) {
	var tx *sql.Tx
	if isBig {
		if tx, err = r.db.BeginTx(ctx, nil); err != nil {
			return err
		}
	}
	if tx == nil {
		_, err = r.db.ExecContext(ctx, "SELECT 1")
	}

	return err
}

// The second statement is made of the second transaction.
func (r *Accounts) GoodAgain(ctx context.Context) error {
	tx, err := r.db.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare("UPDATE accounts SET balance = 0")
	if err != nil {
		return err
	}
	_, _ = stmt.Exec()
	if err := tx.Commit(); err != nil {
		return err
	}

	tx, err = r.db.Begin()
	if err != nil {
		return err
	}
	stmt, err = tx.Prepare("UPDATE accounts SET balance = 0")
	if err != nil {
		return err
	}
	_, _ = stmt.Exec()

	return tx.Commit()
}

type Archive struct{ old, db *sql.DB }

func (a *Archive) read() error { return a.old.QueryRow("SELECT 1").Err() }

func (a *Archive) write() error { return a.db.QueryRow("SELECT 1").Err() }

// It reads from one database, and writes to another.
func (a *Archive) TwoDatabases() error {
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if err := a.old.QueryRow("SELECT 1").Err(); err != nil {
		return err
	}
	if err := save(context.Background(), a.old); err != nil {
		return err
	}
	if err := a.read(); err != nil {
		return err
	}
	if err := a.write(); err != nil { // want "write runs its query on a.db, outside of the transaction tx"
		return err
	}

	return tx.Commit()
}

func BadGormChain(ctx context.Context, db *gorm.DB, row *Row) error {
	tx := db.WithContext(ctx).Begin()
	db.WithContext(ctx).Create(row) // want "call Create between Begin and Commit uses outer db.WithContext"

	return tx.Commit().Error
}

func (s *Store) BadHandleMethod(ctx context.Context, open interface{ Begin() (*sql.Tx, error) }) error {
	tx, err := open.Begin()
	if err != nil {
		return err
	}
	if err := s.queries.CreateUser(ctx, "alice"); err != nil { // want "call CreateUser between Begin and Commit uses outer s.queries"
		return err
	}

	return tx.Commit()
}
