package a

import (
	"context"

	"store"
)

func withTx(func(tx Tx) error) error { return nil }

func eachTx(func(*Tx) error) error { return nil }

func transact(...any) error { return nil }

func handleFrom(context.Context) DB { return nil }

func (s *Store) handle() DB { return s.db }

// The handle can be the program's own, or come from a function.
func (s *Store) BadHandles(ctx context.Context) error {
	return withTx(func(tx Tx) error {
		_ = store.Pool.Exec(ctx, "SELECT 1")     // want "uses outer store.Pool instead of transaction parameter tx"
		_ = store.Shared().Exec(ctx, "SELECT 1") // want `uses outer store.Shared\(\) instead of transaction parameter tx`
		_ = s.handle().Exec(ctx, "SELECT 1")     // want `uses outer s.handle\(\) instead of transaction parameter tx`
		_ = (s.db).Exec(ctx, "SELECT 1")         // want `uses outer \(s.db\) instead of transaction parameter tx`
		_ = save(ctx, store.Pool)                // want "passes outer store.Pool inside transaction callback"
		_ = save(ctx, s.handle())                // want `passes outer s.handle\(\) inside transaction callback`

		return tx.Exec(ctx, "SELECT 1")
	})
}

// The transaction goes along: in the call, or in the context.
func (s *Store) GoodHandles(ctx context.Context) error {
	return withTx(func(tx Tx) error {
		inner := context.WithValue(ctx, "tx", tx)
		_ = store.From(inner).Exec(inner, "SELECT 1")
		_ = handleFrom(inner).Exec(inner, "SELECT 1")
		_ = store.New().CreateUser(ctx, tx, "alice")

		queries := store.New()

		return queries.CreateUser(ctx, tx, "alice")
	})
}

func (s *Store) GoodQueriesPerCall(ctx context.Context, queries *store.Queries) error {
	return withTx(func(tx Tx) error { return queries.CreateUser(ctx, tx, "alice") })
}

func (s *Store) BadQueriesPerCall(ctx context.Context, queries *store.Queries) error {
	return withTx(func(tx Tx) error {
		_ = tx

		return queries.CreateUser(ctx, s.db, "alice") // want "uses outer queries instead" "passes outer s.db inside"
	})
}

func (s *Store) BadUnused(ctx context.Context) error {
	return withTx(func(_ Tx) error {
		return s.db.Exec(ctx, "SELECT 1") // want "uses outer s.db instead of transaction parameter _"
	})
}

// Nothing here says that the callback runs in a transaction.
func (s *Store) NoTransaction(ctx context.Context) error {
	_ = transact(func() error { return s.db.Exec(ctx, "SELECT 1") })
	_ = transact(func(n int) error { return s.db.Exec(ctx, "SELECT 1") })

	return func(run func(tx Tx) error) error { return run(nil) }(func(tx Tx) error {
		return s.db.Exec(ctx, "SELECT 1")
	})
}

func (s *Store) BadPointer(ctx context.Context) error {
	return transact(func(work *Tx) error {
		return s.db.Exec(ctx, "SELECT 1") // want "uses outer s.db instead of transaction parameter work"
	})
}

type byTx struct{ tx Tx }

func (q byTx) Exec(ctx context.Context, query string) error { return q.tx.Exec(ctx, query) }

type Querier interface {
	Pay(ctx context.Context) error
}

// What the callback makes itself is its own.
func (s *Store) GoodInner(ctx context.Context, queries Querier) error {
	return withTx(func(tx Tx) error {
		inner := byTx{tx}
		_ = inner.Exec(ctx, "SELECT 1")
		_ = byTx{tx}.Exec(ctx, "SELECT 1")
		_ = inner.tx.Exec(ctx, "SELECT 1")
		all := []byTx{inner}
		_ = all[0].tx.Exec(ctx, "SELECT 1")
		_, _ = new(store.Queries), new(Queries)

		return queries.Pay(ctx) // want "uses outer queries instead of transaction parameter tx"
	})
}

func WithTx[T any](ctx context.Context, db DB, run func(q DB, tx Tx) (T, error)) (T, error) {
	return run(nil, nil)
}

// A helper with a type argument is the same helper.
func (s *Store) BadGeneric(ctx context.Context) (int, error) {
	return WithTx[int](ctx, s.db, func(_ DB, tx Tx) (int, error) {
		_ = tx

		return 1, s.db.Exec(ctx, "SELECT 1") // want "uses outer s.db instead of transaction parameter tx"
	})
}

func (s *Store) BadVarHandle(ctx context.Context) error {
	return withTx(func(tx Tx) error {
		var pool = s.db

		return pool.Exec(ctx, "SELECT 1") // want "uses outer pool instead of transaction parameter tx"
	})
}
