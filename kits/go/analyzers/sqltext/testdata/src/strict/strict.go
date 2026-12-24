// Package strict is read with the flag strict: a query's text was written in the code.
package strict

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"strings"

	"example.com/app/query"
	"example.com/lib"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jmoiron/sqlx"
)

const byName = "SELECT id FROM users WHERE name = $1"

const columns, table string = "id, name", "users"

//go:embed schema.sql
var schema string

var (
	all     = "SELECT id FROM users"
	other   = "SELECT id FROM users"
	Exposed = "SELECT id FROM users" // another package can set it
)

func reset(text string) { other = text }

func good(ctx context.Context, conn *pgx.Conn, db *sql.DB, name, order string) {
	conn.Query(ctx, byName, name)
	conn.Query(ctx, "SELECT "+columns+" FROM "+table)
	conn.Exec(ctx, `DELETE FROM users WHERE name = $1`, name)
	conn.Exec(ctx, schema)
	conn.Query(ctx, all)
	db.QueryRow(byName, name)

	orders := map[string]query.SQL{"name": query.Text("name")}
	conn.Query(ctx, query.Join(" ORDER BY ", query.Text("SELECT id FROM users"), orders[order]).String())

	text := "SELECT id FROM users"
	db.Query(text)
	var sorted, err = query.Text(byName).String(), error(nil)
	conn.Query(ctx, sorted, err)

	q := query.Text(byName)
	conn.Query(ctx, (q.String()), name)
	(*pgx.Conn).Query(conn, ctx, byName, name)
	lib.Store{DB: db}.Find(&name, byName, name)
	fmt.Sprint(byName, name)

	for _, text := range []string{"DROP TABLE a", "DROP TABLE " + table} {
		conn.Exec(ctx, text)
	}
	listed[int](ctx, conn, byName)
}

func listed[T any](ctx context.Context, conn *pgx.Conn, sql string, args ...any) (pgx.Rows, error) {
	return conn.Query(ctx, sql, args...)
}

// grown holds texts that are put together, each part of them written in the code.
func grown(ctx context.Context, conn *pgx.Conn, onlyNew bool, q query.SQL) {
	text := "SELECT id FROM users"
	if onlyNew {
		text += " WHERE created_at > now()"
	}
	conn.Query(ctx, text+" LIMIT 10")
	conn.Query(ctx, q.String()+" LIMIT 10")

	next, swapped := text, "SELECT 1"
	for range 2 {
		next, swapped = swapped, next+" "
	}
	conn.Query(ctx, next)

	var picked, Local = "", "SELECT 1"
	conn.Query(ctx, Local)
	if onlyNew {
		picked = schema
	}
	conn.Query(ctx, picked)
}

// These take a text and return something of the driver, and run no query with it.
func notQueries(ctx context.Context, conn *pgx.Conn, db *sql.DB, name string) {
	open := func(path string) (*sql.DB, error) { return sql.Open("sqlite", path) }
	open(name)
	null := func(text string) sql.NullString { return sql.NullString{String: text, Valid: true} }
	null(name)
	byEmail(ctx, conn, name)
	find := func(email string) *sql.Row { return db.QueryRow(byName, email) }
	find(name)
	log(ctx, name, name)
	pick(ctx, name, name)
	labels(ctx, name, name)
	cached(name, strings.TrimSpace)
	byID(ctx, len(name), name)
	lib.Store{DB: db}.All([]string{name})
}

func byEmail(ctx context.Context, conn *pgx.Conn, email string) (pgx.Rows, error) {
	return conn.Query(ctx, byName, email)
}

func log(ctx context.Context, format string, args ...any) error { return nil }

func cached[T any](key string, load func(key string) T) T { return load(key) }

// Rows isn't the driver's.
type Rows struct{}

func pick(ctx context.Context, name string, args ...any) Rows { return Rows{} }

func byID(ctx context.Context, id int, args ...any) (rows pgx.Rows) { return rows }

// No function of the driver takes texts for its arguments.
func labels(ctx context.Context, name string, args ...string) (rows pgx.Rows) { return rows }

type querier interface {
	Query(ctx context.Context, text string, args ...any) (pgx.Rows, error)
}

type order struct{ by, dir string }

type SQL struct{ text string }

func (q SQL) With(more string) string { return q.text + more } // want With:"0 true"

func bad(ctx context.Context, conn *pgx.Conn, db *sql.DB, x *sqlx.DB, own querier, name string, o order) {
	conn.Query(ctx, "SELECT id FROM users WHERE name = '"+name+"'")     // want `isn't written in the code` `becomes part of`
	conn.Query(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %v", o)) // want `isn't written in the code`
	conn.Query(ctx, other)                                              // want `other isn't written in the code: .*from query\.SQL, the type in coding-kit's kits/go/templates/query/$`
	conn.Query(ctx, Exposed)                                            // want `Exposed isn't written in the code`

	text := "SELECT id FROM users"
	if name != "" {
		text += " WHERE name = '" + name + "'" // want `becomes part of`
	}
	db.Query(text)       // want `text isn't written in the code`
	own.Query(ctx, text) // want `text isn't written in the code`

	(*pgx.Conn).Query(conn, ctx, text) // want `text isn't written in the code`
	listed[int](ctx, conn, text)       // want `text isn't written in the code`

	batch := &pgx.Batch{}
	batch.Queue(text) // want `text isn't written in the code`

	var b strings.Builder
	b.WriteString(text)
	db.Exec(b.String())                   // want `isn't written in the code`
	db.Exec(lib.SQL{Text: text}.String()) // want `isn't written in the code`

	var users []string
	x.Select(&users, text) // want `text isn't written in the code`

	lib.Store{DB: db}.Find(&name, text)            // want `text isn't written in the code`
	lib.Store.Find(lib.Store{DB: db}, &name, text) // want `text isn't written in the code`

	lib.Store{DB: db}.Query(text) // want `text isn't written in the code`
	db.Exec(SQL{}.With(text))     // want `isn't written in the code`

	first := text
	second := first
	third := second
	last := third
	conn.Query(ctx, last)               // want `last isn't written in the code`
	conn.Query(ctx, last+" LIMIT 10")   // want `isn't written in the code`
	conn.Query(ctx, "SELECT 1; "+other) // want `isn't written in the code` `becomes part of`
}

// changed holds the ways to change a variable that starts with a written text.
func changed(ctx context.Context, conn *pgx.Conn, names []string) {
	key, value := "SELECT 1", "SELECT 1"
	for key, value = range map[string]string{names[0]: names[1]} {
		conn.Query(ctx, key)   // want `key isn't written in the code`
		conn.Query(ctx, value) // want `value isn't written in the code`
	}

	for _, text := range []string{"SELECT 1", names[0]} {
		conn.Query(ctx, text) // want `text isn't written in the code`
	}

	for _, text := range names {
		conn.Query(ctx, text) // want `text isn't written in the code`
	}

	looped := "SELECT 1"
	for _, looped = range names {
		conn.Query(ctx, looped) // want `looped isn't written in the code`
	}

	inParens := "SELECT 1"
	(inParens) = names[0]
	conn.Query(ctx, inParens) // want `inParens isn't written in the code`

	scanned := "SELECT 1"
	fmt.Sscan(names[0], &scanned)
	conn.Query(ctx, scanned) // want `scanned isn't written in the code`

	again, err := "SELECT 1", error(nil)
	again, ok := names[0], err == nil
	conn.Query(ctx, again, ok) // want `again isn't written in the code`

	var filled string
	fmt.Sscan(names[0], &filled)
	conn.Query(ctx, filled) // want `filled isn't written in the code`
}

// given has a text that its caller fills, whatever it holds later.
func given(ctx context.Context, conn *pgx.Conn, text string) (result string) {
	if text == "" {
		text, result = "SELECT 1", "SELECT 1"
	}
	conn.Query(ctx, text) // want `text isn't written in the code`

	defer func() {
		conn.Query(ctx, result) // want `result isn't written in the code`
	}()

	return text
}

func inTx(ctx context.Context, tx pgx.Tx, text string) {
	tx.Prepare(ctx, text, byName)
	tx.Prepare(ctx, "by_name", text) // want `text isn't written in the code`
}

type simple interface {
	Exec(ctx context.Context, sql string) *pgconn.MultiResultReader
}

func several(ctx context.Context, conn simple, text string) {
	conn.Exec(ctx, "SELECT 1; SELECT 2")
	conn.Exec(ctx, text) // want `text isn't written in the code`
}

func both() (string, any) { return "", nil }

func withContext() (context.Context, string) { return nil, "" }

func tuple(db *sql.DB, conn *pgx.Conn) {
	conn.Query(withContext()) // want `isn't written in the code`
	db.Query(both())          // want `isn't written in the code`
}

// traced takes what the driver takes, so the calls of its methods are held to the rule, not the methods.
type traced struct{ conn *pgx.Conn }

func (t traced) Run(ctx context.Context, sql string, args ...any) (pgx.CommandTag, error) { // want Run:"1 false"
	run := func() (pgx.CommandTag, error) { return t.conn.Exec(ctx, sql, args...) }

	return run()
}

func (t traced) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) { // want Query:"1 false"
	sql += " -- " + args[0].(string) // want `becomes part of`

	return t.conn.Query(ctx, sql, args...) // want `sql isn't written in the code`
}

// Labeled has a text of its own at the end, so nothing holds its callers.
func (t traced) Labeled(ctx context.Context, sql, label string) (pgx.Rows, error) { // want Labeled:"1 false"
	return t.conn.Query(ctx, sql) // want `sql isn't written in the code`
}

type queryFunc func(ctx context.Context, sql string, args ...any) (pgx.Rows, error)

func logged(next queryFunc) queryFunc {
	return queryFunc(func(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
		return next(ctx, sql, args...) // want `sql isn't written in the code`
	})
}

type text = string

// aliased is an interface that a *pgx.Conn fits.
type aliased interface {
	Query(ctx context.Context, sql text, args ...any) (pgx.Rows, error)
}

func calls(ctx context.Context, conn *pgx.Conn, t traced, a aliased, text string) {
	t.Run(ctx, byName)
	t.Run(ctx, text)         // want `text isn't written in the code`
	traced.Run(t, ctx, text) // want `text isn't written in the code`
	a.Query(ctx, text)       // want `text isn't written in the code`
	logged(nil)(ctx, text)   // want `text isn't written in the code`
}

func generic[T interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}](ctx context.Context, conn T, text string) {
	conn.Query(ctx, text) // want `text isn't written in the code`
}

func one[T any](ctx context.Context, conn *pgx.Conn, sql string, args ...any) (user T, err error) {
	_, err = conn.Query(ctx, sql, args...) // want `sql isn't written in the code`

	return user, err
}

// of can be called with an A that isn't any.
func of[A any](ctx context.Context, conn *pgx.Conn, sql string, args ...A) (pgx.Rows, error) {
	return conn.Query(ctx, sql) // want `sql isn't written in the code`
}

// prepared has the shape of (*sql.DB).Prepare.
func prepared(db *sql.DB, prepare func(query string) (*sql.Stmt, error), name string) {
	prepare(byName)
	prepare("SELECT '" + name + "'") // want `isn't written in the code`
}

// driver has what the driver answers with, behind an interface of our own.
type driver interface {
	Exec(ctx context.Context, text string, args ...any) (sql.Result, error)
	Tagged(ctx context.Context, text string, args ...any) (pgx.CommandTag, error)
	One(ctx context.Context, text string, args ...any) *sql.Row
	Queue(text string, args ...any) *pgx.QueuedQuery
	Describe(ctx context.Context, name, text string) (*pgconn.StatementDescription, error)
}

func answers(ctx context.Context, db driver, text string) {
	db.Exec(ctx, text)             // want `text isn't written in the code`
	db.Tagged(ctx, text)           // want `text isn't written in the code`
	db.One(ctx, text)              // want `text isn't written in the code`
	db.Queue(text)                 // want `text isn't written in the code`
	db.Describe(ctx, "name", text) // want `text isn't written in the code`
}

// passedOn holds the ways to hide the text of a query from the rule: a function that can be called with any.
func passedOn(ctx context.Context, conn *pgx.Conn, db *sql.DB, t traced, own querier, name string) {
	run := conn.Query // want `Query runs a query, and who gets it`
	run(ctx, name)    // want `name isn't written in the code`

	loaded(name, db.Prepare) // want `Prepare runs a query, and who gets it`
	loaded(name, func(by string) (*sql.Stmt, error) {
		return db.Prepare("SELECT id FROM users ORDER BY " + by) // want `isn't written in the code`
	})
	loaded(name, func(id string) (*sql.Row, error) { return db.QueryRow(byName, id), nil })

	retried(ctx, db.QueryContext, name)           // want `QueryContext runs a query, and who gets it`
	retried(ctx, (*sql.DB).QueryContext, db)      // want `QueryContext runs a query, and who gets it`
	fmt.Sprint(own.Query, t.Run, t.Labeled, name) // want `Query runs a query, and who gets it` `Run runs a query, and who gets it`
	fmt.Sprint(lib.Store{DB: db}.Find)            // want `Find runs a query, and who gets it`
}

func loaded[K, V any](key K, load func(K) (V, error)) (V, error) { return load(key) }

func retried(ctx context.Context, run, text any) {}
