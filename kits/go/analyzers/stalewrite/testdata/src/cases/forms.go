package cases

import (
	"context"
	"database/sql"

	"gorm.io/gorm"
)

func converted(ctx context.Context, db *sql.DB, id int64, amt int32) {
	var b int32
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=$1 WHERE id=$2", int64(b)-int64(amt), id) // want `b was read before this write: two requ`
}

func gormPointer(db *gorm.DB, id, amt int64) {
	a := &acct{}
	db.First(a, id)
	a.Balance -= amt // want `a\.Balance was read before this write: two requ`
	db.Save(a)
}

func gormInto(db *gorm.DB, a *acct, id, amt int64) {
	db.First(a, id)
	a.Balance = a.Balance - amt // want `a\.Balance was read before this write: two requ`
	db.WithContext(context.Background()).Save(a)
}

func gormPath(db *gorm.DB, id int64, path string, given acct) {
	var a acct
	db.First(&a, id)
	db.Save(&a)
	a.Balance++

	a.Path = path
	db.Save(a)

	given.Balance++
	db.Save(&given)
}

func gormVersion(db *gorm.DB, id int64) {
	var a acct
	db.First(&a, id)
	a.Version++
	db.Save(&a)
}

// A price times a rate is no count, and a value on its own isn't either.
func times(ctx context.Context, db *sql.DB, id, rate int64) {
	var price int64
	db.QueryRowContext(ctx, "SELECT price FROM items WHERE id=$1", id).Scan(&price)
	db.ExecContext(ctx, "UPDATE orders SET total=$1 WHERE id=$2", price*rate, id)

	again := price
	price = again
	db.ExecContext(ctx, "UPDATE orders SET price=$1 WHERE id=$2", again, id)
}

func ordered(ctx context.Context, q queries, a acct, id, amt int64) {
	type UpdateOrderedParams struct{ ID, Balance int64 }
	send := func(UpdateOrderedParams) {}

	send(UpdateOrderedParams{id, a.Balance - amt})
}

func noPlaces(ctx context.Context, db *sql.DB, id, amt int64) {
	var b int64
	db.QueryRowContext(ctx, "SELECT balance FROM a WHERE id=$1", id).Scan(&b)
	db.ExecContext(ctx, "UPDATE a SET balance=:balance WHERE id=:id", b-amt, id) // want `b was read before this write: two requ`
}
