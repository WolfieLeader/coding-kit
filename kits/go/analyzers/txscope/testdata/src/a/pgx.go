package a

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"
)

type Queue struct{}

func (*Queue) Enqueue(context.Context, string) error { return nil }

// Conn is a WebSocket connection, not a database one.
type Conn struct{}

func (*Conn) Write(context.Context, []byte) error { return nil }

type Service struct {
	conn *pgx.Conn
	q    *Queue
	ws   *Conn
}

func (s *Service) BadBeginFunc(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		_, err := s.conn.Exec(ctx, "UPDATE users SET active = true") // want "uses outer s.conn instead of transaction parameter tx"

		return err
	})
}

func (s *Service) BadBeginTxFunc(ctx context.Context) error {
	return pgx.BeginTxFunc(ctx, s.conn, pgx.TxOptions{}, func(tx pgx.Tx) error {
		_, err := s.conn.Exec(ctx, "UPDATE users SET active = true") // want "uses outer s.conn instead of transaction parameter tx"

		return err
	})
}

// Work that is not a database call runs inside the callback.
func (s *Service) GoodOtherWork(ctx context.Context, r *http.Request) error {
	return pgx.BeginTxFunc(ctx, s.conn, pgx.TxOptions{}, func(tx pgx.Tx) error {
		if err := s.q.Enqueue(ctx, r.URL.Query().Get("job")); err != nil {
			return err
		}
		if err := s.ws.Write(ctx, nil); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "UPDATE users SET active = true")

		return err
	})
}

// A callback that takes the context first still runs on its transaction.
func InTx(ctx context.Context, conn *pgx.Conn, fn func(ctx context.Context, tx pgx.Tx) error) error {
	return nil
}

func (s *Service) BadCtxFirst(ctx context.Context) error {
	return InTx(ctx, s.conn, func(ctx context.Context, tx pgx.Tx) error {
		_, err := s.conn.Exec(ctx, "UPDATE users SET active = true") // want "uses outer s.conn instead of transaction parameter tx"

		return err
	})
}

func save(context.Context, any) error { return nil }

func (s *Service) BadPassed(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		if err := save(ctx, tx); err != nil {
			return err
		}

		return save(ctx, s.conn) // want "passes outer s.conn inside transaction callback instead of transaction parameter tx"
	})
}

// Neither is the handle that opened the transaction.
func (s *Service) GoodPassed(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		if err := save(ctx, s.q); err != nil {
			return err
		}

		return save(ctx, s.ws)
	})
}

func bind(*pgx.Conn, pgx.Tx) error { return nil }

// The helper gets the transaction as well.
func (s *Service) GoodBoth(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error { return bind(s.conn, tx) })
}

type Pair struct{ first, second *pgx.Conn }

func (p *Pair) BadOther(ctx context.Context) error {
	return pgx.BeginFunc(ctx, p.first, func(tx pgx.Tx) error {
		return save(ctx, p.second) // want "passes outer p.second inside transaction callback instead of transaction parameter tx"
	})
}

// One place gets one report, with two callbacks around it.
func (s *Service) BadNested(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		return pgx.BeginFunc(ctx, tx, func(inner pgx.Tx) error {
			return save(ctx, s.conn) // want "passes outer s.conn inside transaction callback instead of transaction parameter tx"
		})
	})
}

// Whatever the helper is called, its callback gets a transaction.
func (s *Service) withRetries(ctx context.Context, fn func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.conn, fn)
}

func (s *Service) BadHelper(ctx context.Context) error {
	return s.withRetries(ctx, func(tx pgx.Tx) error {
		_, err := s.conn.Exec(ctx, "UPDATE users SET active = true") // want "uses outer s.conn instead of transaction parameter tx"

		return err
	})
}

func (s *Service) GoodHelper(ctx context.Context) error {
	return s.withRetries(ctx, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "UPDATE users SET active = true")

		return err
	})
}

// A goroutine can't share the transaction's connection.
func (s *Service) GoodGoroutine(ctx context.Context) error {
	return s.withRetries(ctx, func(tx pgx.Tx) error {
		go func() { _, _ = s.conn.Exec(ctx, "SELECT pg_advisory_lock(1)") }()
		_, err := tx.Exec(ctx, "UPDATE users SET active = true")

		return err
	})
}
