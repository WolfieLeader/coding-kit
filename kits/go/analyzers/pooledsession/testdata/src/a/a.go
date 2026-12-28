// Package a sets what belongs to a connection, on a pool, in a transaction and on a connection of its own.
package a

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jmoiron/sqlx"
	"gorm.io/gorm"
)

const setTenant = "SET app.tenant = '42'"

func onPool(ctx context.Context, db *sql.DB, pool *pgxpool.Pool, x *sqlx.DB, g *gorm.DB, id, name string) {
	_, _ = db.ExecContext(ctx, "SET app.tenant = 'a'")                                // want `this SET stays on the connection when it goes back to the pool, and the next one to use it gets it: use SET LOCAL in a transaction, or hold one connection for all of it`
	_, _ = db.Exec(setTenant)                                                         // want `this SET stays`
	_, _ = pool.Exec(ctx, "set session search_path to "+name)                         // want `this SET stays`
	_, _ = pool.Exec(ctx, fmt.Sprintf("SET ROLE %s", name))                           // want `this SET stays`
	_, _ = pool.Exec(ctx, "SELECT set_config('app.tenant', $1, false)", id)           // want `this set_config\(…, false\) stays`
	_ = pool.QueryRow(ctx, "SELECT pg_advisory_lock(hashtext($1))", id)               // want `this lock stays on the connection when it goes back to the pool, and the next one to use it gets it: use pg_advisory_xact_lock`
	_, _ = db.Query("SELECT pg_try_advisory_lock(1)")                                 // want `this lock stays`
	_, _ = db.Exec("SELECT pg_advisory_unlock_all()")                                 // want `this lock stays`
	_, _ = pool.Exec(ctx, "LISTEN orders")                                            // want `LISTEN hears only on the connection that ran it, and this one goes back to the pool: use a connection of its own`
	_, _ = pool.Exec(ctx, "UNLISTEN *")                                               // want `LISTEN hears only`
	_, _ = x.NamedExec("SET app.tenant = 'a'", nil)                                   // want `this SET stays`
	_ = g.Exec("SET app.tenant = ?", id)                                              // want `this SET stays`
	_, _ = db.Exec("/* who */ SET -- the tenant\n app.tenant = 'a'; SELECT 1")        // want `this SET stays`
	_, _ = db.Exec("CREATE TABLE a (id int); SET statement_timeout = 0; SELECT 'a;'") // want `this SET stays`
	_, _ = db.Exec("SET TIME ZONE 'UTC'")                                             // want `this SET stays`

	text := "SET app.tenant = "
	text += "'a'"
	_, _ = db.Exec(text) // want `this SET stays`
}

func inTransaction(ctx context.Context, tx *sql.Tx, ptx pgx.Tx, id string) {
	_, _ = tx.Exec("SET app.tenant = 'a'")                                  // want `this SET stays`
	_, _ = ptx.Exec(ctx, "SELECT set_config('app.tenant', $1, false)", id)  // want `this set_config`
	_, _ = tx.Exec("SELECT pg_advisory_lock(1)")                            // want `this lock stays`
	_, _ = tx.Exec("SET LOCAL app.tenant = 'a'")                            // ends with the transaction
	_, _ = ptx.Exec(ctx, "SELECT set_config('app.tenant', $1, true)", id)   // the same
	_, _ = tx.Exec("SELECT pg_advisory_xact_lock(1)")                       // the same
	_, _ = tx.Exec("SELECT pg_try_advisory_xact_lock_shared(1)")            // the same
	_, _ = tx.Exec("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE")          // the same
	_, _ = tx.Exec("SET CONSTRAINTS ALL DEFERRED")                          // the same
	_, _ = tx.Exec("NOTIFY orders")                                         // it needs no listener here
	_, _ = tx.Exec("SELECT set_config('app.tenant', $1, $2)", id, true)     // the caller says
	_, _ = tx.Exec("UPDATE a SET b = 'SET app.tenant = 1' WHERE c = false") // no statement of its own
	_, _ = tx.Exec("SELECT 'pg_advisory_lock(1)', $1", id)                  // a text
	_, _ = tx.Exec("SET GLOBAL max_connections = 100")                      // the whole server's
	_, _ = tx.Exec("RESET ALL")                                             // it takes a setting back
	_, _ = tx.Exec("SELECT set_config(name, 'false', true) FROM settings")
	_, _ = tx.Exec(id)
}

func bindArgs(ctx context.Context, db *sql.DB, pool *pgxpool.Pool) {
	_, _ = db.ExecContext(ctx, "INSERT INTO docs (body) VALUES ($1)", "SET app.tenant = 'a'")
	_, _ = pool.Exec(ctx, "UPDATE notes SET body = $1", "SELECT pg_advisory_lock(1)")
}

// A connection that the code holds keeps its settings until it is given back.
func onConnection(ctx context.Context, conn *pgx.Conn, held *sql.Conn) {
	_, _ = conn.Exec(ctx, "SET search_path TO app")
	_, _ = held.ExecContext(ctx, "SELECT pg_advisory_lock(1)")
	_, _ = held.ExecContext(ctx, "LISTEN orders")
}

type runner interface {
	Exec(query string, args ...any) (sql.Result, error)
}

func unknown(r runner) { _, _ = r.Exec("SET app.tenant = 'a'") }

type settings struct{}

func (settings) Exec(text string) {}

func other(s settings) { s.Exec("SET app.tenant = 'a'") }
