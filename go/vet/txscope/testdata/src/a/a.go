package a

import "context"

type DB interface {
	Exec(ctx context.Context, sql string) error
	Query(ctx context.Context, sql string) error
	InTx(ctx context.Context, fn func(tx Tx) error) error
}

type Tx interface {
	Exec(ctx context.Context, sql string) error
	Query(ctx context.Context, sql string) error
}

type Queries struct{}

func (*Queries) WithTx(Tx) *Queries { return &Queries{} }
func (*Queries) CreateUser(context.Context, string) error {
	return nil
}

type Logger struct{}

func (*Logger) Info(string) {}

type Store struct {
	db      DB
	queries *Queries
	logger  *Logger
}

func (s *Store) Bad(ctx context.Context) error {
	return s.db.InTx(ctx, func(tx Tx) error {
		_ = tx
		if err := s.db.Exec(ctx, "UPDATE users SET active = true"); err != nil { // want "uses outer s.db instead of transaction parameter tx"
			return err
		}

		return s.queries.CreateUser(ctx, "alice") // want "uses outer s.queries instead of transaction parameter tx"
	})
}

func (s *Store) Good(ctx context.Context) error {
	return s.db.InTx(ctx, func(tx Tx) error {
		s.logger.Info("running inside tx")

		if err := tx.Exec(ctx, "UPDATE users SET active = true"); err != nil {
			return err
		}

		return s.queries.WithTx(tx).CreateUser(ctx, "alice")
	})
}
