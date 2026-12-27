package a

import (
	"context"
	"github.com/jmoiron/sqlx"
)

func execTx(func(Tx))     {}
func unit(func(*sqlx.Tx)) {}
func useDB(*sqlx.DB)      {}

func (s *Store) aliases(ctx context.Context, db *sqlx.DB) {
	execTx(func(tx Tx) {
		outer := s.db
		alias := outer
		_ = alias.Exec(ctx, "SELECT 1") // want "uses outer alias"
		safe := tx
		_ = safe.Exec(ctx, "SELECT 1")
	})
	unit(func(work *sqlx.Tx) {
		copy := db
		useDB(copy)                   // want "passes outer copy"
		db.Select(nil, "SELECT 1")    // want "uses outer db"
		db.Get(nil, "SELECT 1")       // want "uses outer db"
		db.Queryx("SELECT 1")         // want "uses outer db"
		db.NamedExec("SELECT 1", nil) // want "uses outer db"
		work.Exec("SELECT 1")
	})
}

func sqlxHandle(context.Context) *sqlx.Tx { return nil }

// A function of the package runs on the handle that it gets.
func packageFunctions(ctx context.Context, db *sqlx.DB) {
	unit(func(work *sqlx.Tx) {
		var n int
		q := work
		sqlx.Get(q, &n, "SELECT 1")
		sqlx.Get(work, &n, "SELECT 1")
		sqlx.Get(sqlxHandle(ctx), &n, "SELECT 1")
		sqlx.SelectContext(ctx, q, &n, "SELECT 1")
		sqlx.Get(db, &n, "SELECT 1")                // want "call Get inside transaction callback uses outer db instead of transaction parameter work"
		sqlx.SelectContext(ctx, db, &n, "SELECT 1") // want "call SelectContext inside transaction callback uses outer db"
	})
}
