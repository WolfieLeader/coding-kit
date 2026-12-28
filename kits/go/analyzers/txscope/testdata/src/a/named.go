package a

import "context"

func addOne(tx Tx) error { return pool.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES") } // want "uses outer pool instead of transaction parameter tx"

var pool DB

func (s *Store) addTwo(tx Tx) error {
	return s.db.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES") // want "uses outer s.db instead of transaction parameter tx"
}

func (s *Store) addThree(tx Tx) error {
	return s.queries.WithTx(tx).CreateUser(context.Background(), "alice")
}

// Nobody runs this one in a transaction.
func (s *Store) copyTo(tx Tx) error {
	return s.db.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES")
}

func (s *Store) Named(ctx context.Context) error {
	addFour := func(tx Tx) error {
		return s.db.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // want "uses outer s.db instead of transaction parameter tx"
	}

	either := func(tx Tx) error { return s.db.Exec(ctx, "SELECT 1") }
	either = s.addThree

	for _, run := range []func(Tx) error{addOne} {
		_ = s.db.InTx(ctx, run)
	}

	_ = s.db.InTx(ctx, addOne)
	_ = s.db.InTx(ctx, s.addTwo)
	_ = s.db.InTx(ctx, s.addThree)
	_ = s.db.InTx(ctx, addFour)
	_ = s.db.InTx(ctx, either)

	return s.copyTo(nil)
}
