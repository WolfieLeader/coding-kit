package a

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
)

func spendLater(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	next := balance - amount // want `balance was read before this write`
	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", next, id)
	return err
}

func spendInPlace(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	balance -= amount
	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance, id) // want `balance was read before this write`
	return err
}

func countFailure(ctx context.Context, db *sql.DB, id int64) error {
	var a account
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&a.Balance); err != nil {
		return err
	}

	a.Balance++
	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", a.Balance, id) // want `a\.Balance was read before this write`
	return err
}

func spendToZero(ctx context.Context, q queries, id, amount int64) error {
	a, err := q.GetAccount(ctx, id)
	if err != nil {
		return err
	}

	left := max(0, a.Balance-amount) // want `a\.Balance was read before this write`

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: left})
}

func spendInParams(ctx context.Context, q queries, id, amount int64) error {
	a, err := q.GetAccount(ctx, id)
	if err != nil {
		return err
	}

	a.Balance -= amount

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: a.Balance}) // want `a\.Balance was read before this write`
}

// One worker at a time holds a claimed row.
func afterClaim(ctx context.Context, db *sql.DB, id int64) error {
	var tries int64
	if err := db.QueryRowContext(ctx, "SELECT tries FROM jobs WHERE id = $1 AND claimed_by = $2", id, 7).Scan(&tries); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE jobs SET tries = $1 WHERE id = $2 AND claimed_by = $3", tries+1, id, 7)
	return err
}

// The reward was claimed, and not the account.
func payReward(ctx context.Context, db *sql.DB, id, amount int64, claimed bool) error {
	if claimed {
		return errors.New("already claimed")
	}

	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return fmt.Errorf("too late for update: %w", err)
	}

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance+amount, id) // want `balance was read before this write`
	return err
}

func readAndReplace(ctx context.Context, db *sql.DB, q queries, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	page := 1
	page++

	next := balance - amount
	if _, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2 AND balance = $3", next, id, balance); err != nil {
		return err
	}

	if _, err := db.ExecContext(ctx, "UPDATE accounts SET page = $1 WHERE id = $2", page, id); err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: id, Balance: balance})
}

func withLease(ctx context.Context, tx *sql.Tx, id int64, token string) error {
	var tries int64
	if err := tx.QueryRowContext(ctx, "SELECT tries FROM jobs WHERE id = $1", id).Scan(&tries); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "UPDATE jobs SET tries = $1 WHERE id = $2 AND lease_token = $3", tries+1, id, token)
	return err
}

// The WHERE refuses a row that someone else changed since.
func spendVersion(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance, version int64
	if err := db.QueryRowContext(ctx, "SELECT balance, version FROM accounts WHERE id = $1", id).Scan(&balance, &version); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1, version = version + 1 WHERE id = $2 AND version = $3", balance-amount, id, version)
	return err
}

func spendVersionParams(ctx context.Context, q queries, id, amount int64) error {
	a, err := q.GetAccount(ctx, id)
	if err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: a.Balance - amount, Version: a.Version})
}

func spendOtherVersion(ctx context.Context, q queries, id, amount int64, other account) error {
	a, err := q.GetAccount(ctx, id)
	if err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: a.Balance - amount, Version: other.Version}) // want `a\.Balance was read before this write`
}

type order struct{ ID, Subtotal, Shipping, Total int64 }

type limits struct{}

func (limits) Get(context.Context, *order) (int64, error) { return 0, nil }

// The order comes from the caller, and Get reads something for it.
func total(ctx context.Context, db *sql.DB, all limits, o *order) error {
	if _, err := all.Get(ctx, o); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE orders SET total = $1 WHERE id = $2", o.Subtotal+o.Shipping, o.ID)

	return err
}

type pages struct{}

func (pages) Get(context.Context, ...any) error { return nil }

// A query reads into &size, and only gets -size and !isLast.
func nextPage(ctx context.Context, db *sql.DB, all pages, size, limit int64, isLast bool, id int64) error {
	if err := all.Get(ctx, -size, !isLast); err != nil {
		return err
	}

	if err := all.Get(ctx, "SELECT name FROM items LIMIT $1", -limit); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE lists SET size = $1, most = $2 WHERE id = $3", size+1, limit+1, id)

	return err
}

func readByGet(ctx context.Context, db *sql.DB, all pages, id int64) error {
	var size int64
	if err := all.Get(ctx, &size); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE lists SET size = $1 WHERE id = $2", size+1, id) // want `size was read before this write`

	return err
}

// Words about a lock are no lock.
func logsLock(ctx context.Context, db *sql.DB, id, amount int64, log *slog.Logger) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}
	slog.Info("TODO: consider SELECT * FROM x FOR UPDATE")
	log.Info("SELECT * FROM x FOR UPDATE")

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id) // want `balance was read before this write`

	return err
}

func commentsLock(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	const why = "SELECT * FROM x FOR UPDATE"

	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts -- not FOR UPDATE\nWHERE id = $1 /* FOR UPDATE */", id).Scan(&balance); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id) // want `balance was read before this write`

	return err
}

func locksTooLate(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id); err != nil { // want `balance was read before this write`
		return err
	}
	_, err := tx.ExecContext(ctx, "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", id)

	return err
}

const lockAccount = "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE"

func locksByName(ctx context.Context, tx *sql.Tx, table string, id, amount int64) error {
	var balance int64
	query := fmt.Sprintf("SELECT balance FROM %s WHERE id = $1 FOR UPDATE", table)
	if err := tx.QueryRowContext(ctx, query, id).Scan(&balance); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id); err != nil {
		return err
	}

	return nil
}

func locksByConstant(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	var balance int64
	if err := tx.QueryRowContext(ctx, lockAccount, id).Scan(&balance); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)

	return err
}
