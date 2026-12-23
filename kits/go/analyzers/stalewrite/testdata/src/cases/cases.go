// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jmoiron/sqlx"
	"gorm.io/gorm"
)

type acct struct {
	ID      int64
	Balance int64
	Locked  bool
	Version int64
	Path    string
}

type UpdateAccountParams struct {
	ID, Balance int64
	Locked      bool
	Path        string
}

type queries struct{}

func (queries) UpdateAccount(context.Context, UpdateAccountParams) error { return nil }
func (queries) GetAccount(context.Context, int64) (acct, error)          { return acct{}, nil }

func basic(ctx context.Context, db *pgxpool.Pool, id, amt int64) {
	var b int64
	db.QueryRow(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.Exec(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b-amt, id) // want `b was read before this write: two requests at `
}

func forupdateWithoutTx(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1 FOR UPDATE", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b-amt, id) // want `b was read before this write: two requests at `
}

func reassigned(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	b = b - amt
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b, id) // want `b was read before this write: two requests at `
}

func fieldReassigned(ctx context.Context, db *sql.DB, id, amt int64) {
	var a acct
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&a.Balance)
	a.Balance = a.Balance - amt
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", a.Balance, id) // want `a\.Balance was read before this write: two requ`
}

func fieldMinusAssign(ctx context.Context, db *sql.DB, id, amt int64) {
	var a acct
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&a.Balance)
	a.Balance -= amt
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", a.Balance, id) // want `a\.Balance was read before this write: two requ`
}

func sqlxGet(ctx context.Context, db *sqlx.DB, id, amt int64) {
	var a acct
	db.GetContext(ctx, &a, "SELECT * FROM a WHERE id=$1", id)
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", a.Balance-amt, id) // want `a\.Balance was read before this write: two requ`
}

func pgxCollect(ctx context.Context, db *pgxpool.Pool, id, amt int64) {
	rows, _ := db.Query(ctx, "SELECT * FROM a WHERE id=$1", id)
	a, _ := pgx.CollectOneRow(rows, pgx.RowToStructByName[acct])
	db.Exec(ctx, "UPDATE a SET balance=$1 WHERE id=$2", a.Balance-amt, id) // want `a\.Balance was read before this write: two requ`
}

func gormForm(db *gorm.DB, id, amt int64) {
	var a acct
	db.First(&a, id)
	a.Balance -= amt // want `a\.Balance was read before this write: two requ`
	db.Save(&a)
}

func sqlc(ctx context.Context, q queries, id, amt int64) {
	a, _ := q.GetAccount(ctx, id)
	q.UpdateAccount(ctx, UpdateAccountParams{ID: id, Balance: a.Balance - amt}) // want `a\.Balance was read before this write: two requ`
}

func sqlcWithLockedField(ctx context.Context, q queries, id, amt int64) {
	a, _ := q.GetAccount(ctx, id)
	q.UpdateAccount(ctx, UpdateAccountParams{ID: id, Balance: a.Balance - amt, Locked: a.Locked}) // want `a\.Balance was read before this write: two requ`
}

func auditOldValue(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1, previous_balance=$2 WHERE id=$3", b-amt, b, id) // want `b was read before this write: two requests at `
}

type withdrawal struct{ Amount int64 }

func (withdrawal) ValidateForUpdate() error { return nil }

func nameForUpdate(ctx context.Context, db *sql.DB, id int64, in withdrawal) {
	if in.ValidateForUpdate() != nil {
		return
	}
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b-in.Amount, id) // want `b was read before this write: two requests at `
}

func countsOtherColumn(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1, spent = spent + $2 WHERE id=$3", b-amt, amt, id) // want `b was read before this write: two requests at `
}

func leasedColumn(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM leases WHERE lease_id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE leases SET balance=$1 WHERE lease_id=$2", b-amt, id) // want `b was read before this write: two requests at `
}

func sqlcComment(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "-- take\nUPDATE a SET balance=$1 WHERE id=$2", b-amt, id) // want `b was read before this write: two requests at `
}

func updatedAtSet(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1, updated_at = now() WHERE id=$2", b-amt, id) // want `b was read before this write: two requests at `
}

func forupdateTx(ctx context.Context, tx *sql.Tx, id, amt int64) {
	var b int64
	tx.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1 FOR UPDATE", id).Scan(&b)
	tx.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b-amt, id)
}

func whereOnly(ctx context.Context, db *sql.DB, keep int64) {
	var last int64
	db.QueryRowContext(ctx, "SELECT max(id) FROM events").Scan(&last)
	db.ExecContext(ctx, "UPDATE events SET archived = true WHERE id < $1", last-keep)
}

type moveReq struct{ Balance int64 }

func fromRequest(ctx context.Context, q queries, id int64, req moveReq) {
	q.UpdateAccount(ctx, UpdateAccountParams{ID: id, Balance: req.Balance - 1})
}

func parentPath(ctx context.Context, q queries, id int64, parent acct, name string) {
	q.UpdateAccount(ctx, UpdateAccountParams{ID: id, Path: parent.Path + "/" + name})
}

func repeatableInErrorText(ctx context.Context, db *sql.DB, id, amt int64) error {
	var b int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b); err != nil {
		return fmt.Errorf("select account for update: %w", err)
	}
	_, err := db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", b-amt, id) // want `b was read before this write: two requests at `
	return err
}

func textOfOldText(ctx context.Context, tx *sql.Tx, id int) error {
	var key string
	if err := tx.QueryRowContext(ctx, "SELECT key FROM files WHERE id = $1", id).Scan(&key); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "UPDATE files SET path = $1 WHERE id = $2", "gone:"+key, id)
	return err
}
