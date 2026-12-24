package a

import (
	"context"
	"database/sql"
)

type account struct {
	ID, Balance int64
	Version     int64
}

type UpdateAccountParams struct{ ID, Balance, OldBalance, Version int64 }

type queries struct{}

func (queries) GetAccount(context.Context, int64) (account, error)          { return account{}, nil }
func (queries) GetAccountForUpdate(context.Context, int64) (account, error) { return account{}, nil }
func (queries) UpdateAccount(context.Context, UpdateAccountParams) error    { return nil }

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id) // want `balance was read before this write`
	return err
}

func spendField(ctx context.Context, db *sql.DB, id, amount, fee int64) error {
	var a account
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&a.Balance); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "update accounts SET balance = $1 WHERE id = $2", a.Balance-amount-fee, id) // want `a\.Balance was read before this write`
	return err
}

func spendWithSqlc(ctx context.Context, q queries, id, amount int64) error {
	a, err := q.GetAccount(ctx, id)
	if err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: a.Balance - amount}) // want `a\.Balance was read before this write`
}

func counts(ctx context.Context, db *sql.DB, id, amount, fee int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil || balance < amount {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1", amount+fee, id)
	return err
}

func locks(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", id).Scan(&balance); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)
	return err
}

func locksWithSqlc(ctx context.Context, q queries, id, amount int64) error {
	a, err := q.GetAccountForUpdate(ctx, id)
	if err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Balance: a.Balance - amount})
}

func compares(ctx context.Context, db *sql.DB, q queries, a account, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", a.ID).Scan(&balance); err != nil {
		return err
	}

	if _, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2 AND balance = $3", balance-amount, a.ID, balance); err != nil {
		return err
	}

	return q.UpdateAccount(ctx, UpdateAccountParams{ID: a.ID, Version: a.Version + 1})
}

func isolated(ctx context.Context, db *sql.DB, id, amount int64) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return err
	}

	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	_, err = tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)
	return err
}

func addsInTheDatabase(ctx context.Context, db *sql.DB, from, to int64) error {
	var last int64
	if err := db.QueryRowContext(ctx, "SELECT MAX(place) FROM items WHERE list = $1", to).Scan(&last); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE items SET place = place + ? WHERE list = ?", last+1, from)
	return err
}
