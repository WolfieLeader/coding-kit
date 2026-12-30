// Package a sends a query for each item of a list, and one for all of them.
package a

import (
	"context"
	"database/sql"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jmoiron/sqlx"
)

type order struct{ ID, OwnerID int64 }

const byID = "SELECT name FROM users WHERE id = $1"

func overAParameter(ctx context.Context, db *sql.DB, pool *pgxpool.Pool, orders []order) error {
	for _, o := range orders {
		var name string
		if err := db.QueryRowContext(ctx, byID, o.OwnerID).Scan(&name); err != nil { // want `QueryRowContext runs once for each round of this loop: send all the keys in one query, such as WHERE id = ANY\(\$1\), or queue the statements in a pgx.Batch`
			return err
		}
		if _, err := pool.Exec(ctx, "UPDATE orders SET paid = true WHERE id = $1", o.ID); err != nil { // want `Exec runs once for each round`
			return err
		}
	}
	for i := range orders {
		_, _ = db.Query(byID, orders[i].OwnerID) // want `Query runs once for each round`
	}
	for i := 0; i < len(orders); i++ {
		_ = db.QueryRow(byID, orders[i].OwnerID) // want `QueryRow runs once for each round`
	}
	for i := len(orders) - 1; i >= 0; i-- {
		_, _ = db.Exec("DELETE FROM orders WHERE id = $1", orders[i].ID) // want `Exec runs once for each round`
	}

	return nil
}

type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgx.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type store struct {
	db      querier
	x       *sqlx.DB
	queries *Queries
}

type Queries struct{}

func (*Queries) GetUser(ctx context.Context, id int64) (string, error)       { return "", nil }
func (*Queries) GetUsers(ctx context.Context, ids []int64) ([]string, error) { return nil, nil }
func (*Queries) WithTx(pgx.Tx) *Queries                                      { return nil }

func (s *store) eachHandle(ctx context.Context, tx pgx.Tx, byName map[string]int64) {
	for name, id := range byName {
		_ = s.db.QueryRow(ctx, byID, id)       // want `QueryRow runs once for each round`
		_, _ = tx.Query(ctx, byID, name)       // want `Query runs once for each round`
		_, _ = s.queries.GetUser(ctx, id)      // want `GetUser runs once for each round`
		_ = s.x.GetContext(ctx, &id, byID, id) // want `GetContext runs once for each round`
	}
	for id := range maps.Values(byName) {
		_ = s.db.QueryRow(ctx, byID, id) // want `QueryRow runs once for each round`
	}
}

func overRows(ctx context.Context, db *sql.DB, pool *pgxpool.Pool) error {
	rows, err := db.QueryContext(ctx, "SELECT id FROM orders")
	if err != nil {
		return err
	}
	defer rows.Close()

	var id int64
	for rows.Next() {
		if err := rows.Scan(&id); err != nil {
			return err
		}
		_ = db.QueryRowContext(ctx, byID, id) // want `QueryRowContext runs once for each round`
	}

	more, err := pool.Query(ctx, "SELECT id FROM orders")
	if err != nil {
		return err
	}
	for more.Next() {
		var o order
		if err := more.Scan(&o.ID); err != nil {
			return err
		}
		_ = pool.QueryRow(ctx, byID, o.ID) // want `QueryRow runs once for each round`
	}

	return rows.Err()
}

// A function that is called where it stands runs on each round: this is how a loop closes its rows.
func closedEachRound(ctx context.Context, db *sql.DB, ids []int64) error {
	for _, id := range ids {
		if err := func() error {
			rows, err := db.QueryContext(ctx, byID, id) // want `QueryContext runs once for each round`
			if err != nil {
				return err
			}
			defer rows.Close()

			return rows.Err()
		}(); err != nil {
			return err
		}
	}

	return nil
}

func longList(ctx context.Context, db *sql.DB) {
	for _, kind := range []string{"day", "week", "month", "year"} {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", kind) // want `ExecContext runs once for each round`
	}
}

// As many queries as the code says.
func shortLists(ctx context.Context, db *sql.DB) {
	for _, kind := range []string{"day", "week", "month"} {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", kind)
	}
	for _, kind := range [3]string{"day", "week", "month"} {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", kind)
	}
	kinds := [...]string{"day", "week"}
	for i := range kinds {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", kinds[i])
	}
	for i := 0; i < len(kinds); i++ {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", kinds[i])
	}
	for i := range 3 {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", i)
	}
	for i := 0; i < 3; i++ {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", i)
	}
	names := map[string]int{"day": 1, "week": 7}
	for name := range names {
		_, _ = db.ExecContext(ctx, "DELETE FROM reports WHERE kind = $1", name)
	}
}

func oneQuery(ctx context.Context, db *sql.DB, pool *pgxpool.Pool, q *Queries, ids []int64) error {
	_, _ = pool.Query(ctx, "SELECT name FROM users WHERE id = ANY($1)", ids)
	for part := range slices.Chunk(ids, 500) {
		_, _ = pool.Query(ctx, "SELECT name FROM users WHERE id = ANY($1)", part)
		_, _ = q.GetUsers(ctx, part)
	}
	for i := 0; i < len(ids); i += 500 {
		_, _ = pool.Exec(ctx, "DELETE FROM users WHERE id >= $1 AND id < $2", ids[i], ids[min(i+500, len(ids)-1)])
		_, _ = pool.Exec(ctx, "DELETE FROM users WHERE id = ANY($1)", ids[i:min(i+500, len(ids))])
	}

	batch := &pgx.Batch{}
	for _, id := range ids {
		batch.Queue(byID, id)
	}

	return pool.SendBatch(ctx, batch).Close()
}

// The query is the same each round: it asks again until the answer changes.
func again(ctx context.Context, db *sql.DB, delays []time.Duration, names []string) error {
	for _, delay := range delays {
		if _, err := db.ExecContext(ctx, "SELECT 1"); err == nil {
			return nil
		}
		time.Sleep(delay)
	}
	for {
		if _, err := db.ExecContext(ctx, "DELETE FROM jobs WHERE id IN (SELECT id FROM jobs LIMIT 100)"); err != nil {
			return err
		}
	}
}

// No one query can do it: another table, another database, a transaction of its own.
func oneEach(ctx context.Context, db *sql.DB, tables []string, shards []*sql.DB, orders []order, stream <-chan int64) {
	for _, table := range tables {
		_, _ = db.ExecContext(ctx, "ANALYZE "+table)
	}
	for _, shard := range shards {
		_, _ = shard.ExecContext(ctx, "DELETE FROM sessions WHERE expires < $1", len(shards))
	}
	for i := range shards {
		_, _ = shards[i].ExecContext(ctx, "DELETE FROM sessions WHERE shard = $1", i)
	}
	for _, o := range orders {
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return
		}
		_, _ = tx.ExecContext(ctx, "UPDATE orders SET paid = true WHERE id = $1", o.ID)
		_ = tx.Commit()
	}
	for id := range stream {
		_ = db.QueryRowContext(ctx, byID, id)
	}
}

// Another function runs it, and this one doesn't show how often.
func handedOn(ctx context.Context, db *sql.DB, ids []int64, onOpen func(func())) {
	for _, id := range ids {
		onOpen(func() { _ = db.QueryRowContext(ctx, byID, id) })
		go func() { _ = db.QueryRowContext(ctx, byID, id) }()
		defer func() { _ = db.QueryRowContext(ctx, byID, id) }()
	}
}

func onceOnly(ctx context.Context, db *sql.DB, ids []int64) (string, error) {
	var first *sql.Row
	for _, id := range ids {
		if first == nil {
			first = db.QueryRowContext(ctx, byID, id)
		}
		if id > 100 {
			var name string

			return name, db.QueryRowContext(ctx, byID, id).Scan(&name)
		}
	}

	return "", nil
}

type sandbox struct{}

// A sandbox runs commands, and a page's address has a Query too.
func (*sandbox) Exec(ctx context.Context, command string) error { return nil }

type search struct{}

func (*search) Query(ctx context.Context, text string) error { return nil }

func noDatabase(ctx context.Context, box *sandbox, index *search, words []string) {
	for _, word := range words {
		_ = box.Exec(ctx, strings.ToUpper(word))
		_ = index.Query(ctx, word)
	}
}

// Locks are taken one by one, in order, and the code lists the tables that it asks the catalog about.
func aboutTheDatabase(ctx context.Context, db *sql.DB, tx pgx.Tx, ids []int64, tables []string) {
	for _, id := range ids {
		_, _ = tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", id)
	}
	for _, table := range tables {
		_ = tx.QueryRow(ctx, "SELECT to_regclass($1) IS NOT NULL", table)
		_ = tx.QueryRow(ctx, "SELECT 1 FROM information_schema.columns WHERE table_name = $1", table)
	}
	const label = "INSERT OR IGNORE INTO labels (name) VALUES (?)"
	for _, table := range tables {
		_, _ = db.ExecContext(ctx, label, table) // SQLite's own words
		_, _ = db.ExecContext(ctx, "INSERT INTO labels (name) VALUES (?) ON CONFLICT (name) DO NOTHING", table)
		_, _ = db.ExecContext(ctx, "INSERT IGNORE INTO labels (name) VALUES (?)", table) // want `ExecContext runs once for each round`
	}
}

// executor names the text of its query as it likes.
type executor interface {
	ExecContext(ctx context.Context, statement string, args ...any) (sql.Result, error)
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type step struct{ text string }

func otherTextInAnInterface(ctx context.Context, db executor, steps []step, ids []int64) {
	for _, s := range steps {
		_, _ = db.ExecContext(ctx, s.text)
		_, _ = db.QueryContext(ctx, s.text, len(steps))
	}
	for _, id := range ids {
		_, _ = db.QueryContext(ctx, "SELECT name FROM users WHERE id = $1", id) // want `QueryContext runs once for each round`
	}
}

type owned struct {
	ID    int64
	Owner *string
}

// Each key asks once, so it still is a query for each of them.
func lazyEach(ctx context.Context, db *sql.DB, ids []int64, orders []owned) {
	cache := map[int64]*sql.Row{}
	for _, id := range ids {
		if cache[id] == nil {
			cache[id] = db.QueryRowContext(ctx, byID, id) // want `QueryRowContext runs once for each round`
		}
	}
	for i := range orders {
		if orders[i].Owner == nil {
			var name string
			_ = db.QueryRowContext(ctx, byID, orders[i].ID).Scan(&name) // want `QueryRowContext runs once for each round`
			orders[i].Owner = &name
		}
	}
}

func listsOfLists(ctx context.Context, db *sql.DB, a, b []int64) {
	for _, chunk := range [][]int64{a, b} {
		for _, id := range chunk {
			_, _ = db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", id) // want `ExecContext runs once for each round`
		}
	}
	for _, chunk := range [][]int64{{1, 2}, {3}} {
		for _, id := range chunk {
			_, _ = db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", id)
		}
	}
}

func countedBefore(ctx context.Context, db *sql.DB, ids []int64, size int) {
	n := len(ids)
	for i := 0; i < n; i++ {
		_, _ = db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", ids[i]) // want `ExecContext runs once for each round`
	}
	for i := range n {
		_, _ = db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", ids[i]) // want `ExecContext runs once for each round`
	}
	for i := 0; i < size; i++ {
		_, _ = db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", i)
	}
}

func functionsOfSqlx(ctx context.Context, db *sqlx.DB, shards []*sqlx.DB, ids []int64) {
	for i, id := range ids {
		var name string
		_ = sqlx.Get(db, &name, byID, id)                       // want `Get runs once for each round`
		_ = sqlx.SelectContext(ctx, db, &name, byID, id)        // want `SelectContext runs once for each round`
		_ = sqlx.SelectContext(ctx, shards[i], &name, byID, id) // another database
		_ = sqlx.SelectContext(ctx, db, &name, "SELECT 1")
	}
}

// A column can start with pg_ too.
func namedLikeTheCatalog(ctx context.Context, db *sql.DB, ids []int64, tables []string) {
	for _, id := range ids {
		_, _ = db.ExecContext(ctx, "UPDATE orders SET paid = true WHERE pg_customer_id = $1", id) // want `ExecContext runs once for each round`
		_, _ = db.ExecContext(ctx, "INSERT INTO pg_payments (order_id) VALUES ($1)", id)          // want `ExecContext runs once for each round`
		_, _ = db.ExecContext(ctx, "SELECT pg_try_advisory_lock($1)", id)
		_, _ = db.ExecContext(ctx, "SELECT pg_notify('orders', $1)", id)
	}
	for _, table := range tables {
		_, _ = db.ExecContext(ctx, "SELECT 1 FROM pg_class WHERE relname = $1", table)
		_, _ = db.ExecContext(ctx, "SELECT 1 FROM pg_catalog.pg_tables WHERE tablename = $1", table)
		_, _ = db.ExecContext(ctx, "SELECT pg_total_relation_size($1)", table)
	}
}

// One round is enough when it works.
func retries(ctx context.Context, db *sql.DB, delays []time.Duration, id int64) error {
	for attempt, delay := range delays {
		if _, err := db.ExecContext(ctx, "UPDATE jobs SET attempt = $1 WHERE id = $2", attempt, id); err == nil {
			return nil
		}
		time.Sleep(delay)
	}
	for attempt := range delays {
		_, err := db.ExecContext(ctx, "UPDATE jobs SET attempt = $1 WHERE id = $2", attempt, id)
		if err == nil {
			break
		}
	}
	for attempt := range delays {
		if _, err := db.ExecContext(ctx, "UPDATE jobs SET attempt = $1 WHERE id = $2", attempt, id); err != nil {
			continue
		}

		return nil
	}

	return errors.New("no attempt worked")
}

func noRetries(ctx context.Context, db *sql.DB, ids []int64) (count int) {
	for _, id := range ids {
		if _, err := db.ExecContext(ctx, "DELETE FROM orders WHERE id = $1", id); err == nil { // want `ExecContext runs once for each round`
			count++
		}
	}
	for _, id := range ids {
		var name string
		if err := db.QueryRowContext(ctx, byID, id).Scan(&name); err == nil { // want `QueryRowContext runs once for each round`
			return count
		}
	}

	return count
}
