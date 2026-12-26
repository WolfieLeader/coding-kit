package a

import (
	"context"
	"database/sql"
	"encoding/json"

	"pgconn"
)

type Pool interface {
	Exec(ctx context.Context, query string, args ...any) (pgconn.CommandTag, error)
}

type Queries interface {
	UpdateUserEmail(ctx context.Context, id string) (pgconn.CommandTag, error)
	DeleteSession(ctx context.Context, id string) (sql.Result, error)
	RemoveMember(ctx context.Context, id string) (pgconn.CommandTag, error)
	RevokeToken(ctx context.Context, id string) (pgconn.CommandTag, error)
	ArchiveProject(ctx context.Context, id string) (sql.Result, error)
	InsertAuditLog(ctx context.Context, msg string) (pgconn.CommandTag, error)
}

func bad(ctx context.Context, p Pool, db *sql.DB, q Queries) error {
	_, err := p.Exec(ctx, "UPDATE users SET active = false WHERE id = $1", 1) // want "discarding pgconn.CommandTag from UPDATE; check RowsAffected"
	if err != nil {
		return err
	}

	_, err = db.ExecContext(ctx, "-- touch\nupdate users SET seen = now() where id = ?", 1) // want "discarding sql.Result from UPDATE; check RowsAffected"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE accounts SET balance = $1, version = version + 1 WHERE id = $2::uuid AND \"version\" = $3;", 1, 2, 3) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = q.UpdateUserEmail(ctx, "u1") // want "discarding pgconn.CommandTag from UPDATE; check RowsAffected"
	return err
}

// A delete that matches no row is the idempotent result the caller wants.
func goodDelete(ctx context.Context, p Pool, db *sql.DB, q Queries) error {
	_, err := db.ExecContext(ctx, "DELETE FROM sessions WHERE id = $1", 1)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "delete from tokens where expires_at < now()")
	if err != nil {
		return err
	}

	_, err = q.DeleteSession(ctx, "s1")
	if err != nil {
		return err
	}

	_, err = q.RemoveMember(ctx, "m1")
	if err != nil {
		return err
	}

	_, err = q.RevokeToken(ctx, "t1")
	if err != nil {
		return err
	}

	_, err = q.ArchiveProject(ctx, "p1")
	return err
}

func good(ctx context.Context, p Pool, db *sql.DB, q Queries) error {
	tag, err := p.Exec(ctx, "UPDATE users SET active = false WHERE id = $1", 1)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}

	res, err := db.ExecContext(ctx, "DELETE FROM sessions WHERE id = $1", 1)
	if err != nil {
		return err
	}

	_, _ = res.RowsAffected()

	// INSERT and DDL legitimately ignore CommandTag.
	_, err = p.Exec(ctx, "INSERT INTO audit (msg) VALUES ($1)", "ok")
	if err != nil {
		return err
	}

	_, err = q.InsertAuditLog(ctx, "ok")
	return err
}

// An update of many rows may match none, and that is fine.
func goodBulk(ctx context.Context, p Pool, db *sql.DB) error {
	_, err := db.ExecContext(ctx, "update users SET seen = now()", 1)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE jobs SET state = 'failed' WHERE heartbeat_at < $1", 1)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE users SET active = false WHERE id = ANY($1)", 1)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE sessions SET revoked = true WHERE user_id = $1 OR expires_at < now()", 1)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE jobs SET state = 'stale' WHERE status = 'pending' AND deleted_at IS NULL", 1)
	if err != nil {
		return err
	}

	// The key in the literal is text, not a term.
	_, err = p.Exec(ctx, "UPDATE notes SET body = $1 WHERE body = 'id = $1'", 1)

	return err
}

// A row picked by its key and guarded by its state still matches one row.
func badGuarded(ctx context.Context, p Pool) error {
	_, err := p.Exec(ctx, "UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'", 1) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE users SET name = $2 WHERE id = $1 AND deleted_at IS NULL", 1, "a") // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	// A comment marker inside a string literal is text, not a comment.
	_, err = p.Exec(ctx, "UPDATE notes SET body = '-- todo /* later' WHERE id = $1", 1) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE users SET name = @name WHERE id = @id", 1) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE users SET name = $2 WHERE id = $1 -- by key\n", 1, "a") // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

type Row interface{ Scan(dest ...any) error }

type Tx interface {
	Pool
	QueryRow(ctx context.Context, query string, args ...any) Row
}

// A column that is not the row's own key may match many rows, or none.
func goodNotUnique(ctx context.Context, p Pool) error {
	_, err := p.Exec(ctx, "UPDATE aliases SET person_id = $1 WHERE person_id = $2", 1, 2)
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE sessions SET revoked = true WHERE user_id = $1 AND revoked = false", 1)

	return err
}

// In a transaction the function has seen the row, whoever names it.
func goodInTransaction(ctx context.Context, tx Tx, target int) error {
	_, err := tx.Exec(ctx, "UPDATE users SET role = 'member' WHERE id = $1 AND status = 'active'", target)

	return err
}

type Querier interface {
	Exec(ctx context.Context, query string, args ...any) (pgconn.CommandTag, error)
}

// So has the caller of a function that is handed something to run on.
func goodHanded(ctx context.Context, q Querier, id int) error {
	_, err := q.Exec(ctx, "UPDATE users SET role = 'member' WHERE id = $1", id)

	return err
}

type user struct{ ID int }

// The program found these rows itself.
func goodFound(ctx context.Context, db *sql.DB, u user, ids []int) error {
	if _, err := db.ExecContext(ctx, "UPDATE users SET name = ?, seen = now() WHERE id = ?", "?", u.ID); err != nil {
		return err
	}

	for _, id := range ids {
		if _, err := db.ExecContext(ctx, "UPDATE users SET seen = now() WHERE id = $1", id); err != nil {
			return err
		}
	}

	var id int
	if err := db.QueryRowContext(ctx, "SELECT id FROM users WHERE email = $1", "a").Scan(&id); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE users SET seen = now() WHERE id = $1", id)

	return err
}

// A row that is gone already is as the caller wants it.
func goodAlreadySo(ctx context.Context, p Pool, id int) error {
	_, err := p.Exec(ctx, "UPDATE users SET seen = now(), deleted_at = now() WHERE id = $1 AND deleted_at IS NULL", id)

	return err
}

// The caller names these rows.
func badCallers(ctx context.Context, p Pool, req user, id int) error {
	if _, err := p.Exec(ctx, "UPDATE users SET name = 'a' WHERE id = $1", req.ID); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	_, err := p.Exec(ctx, "UPDATE users SET name = 'a' WHERE id = $1", id) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// The caller sent this row, whatever its name.
func badDecoded(ctx context.Context, p Pool, body []byte) error {
	var todo user
	if err := json.Unmarshal(body, &todo); err != nil {
		return err
	}

	_, err := p.Exec(ctx, "UPDATE users SET name = 'a' WHERE id = $1", todo.ID) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// Two requests can both read the invitation as pending; one gets to accept it.
func badMovesOn(ctx context.Context, p Pool, invite user) error {
	_, err := p.Exec(ctx, "UPDATE invites SET status = 'accepted' WHERE id = $1 AND status = 'pending'", invite.ID) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// One of two requests that accept an invitation finds it taken.
func badSpent(ctx context.Context, tx Tx, invite user) error {
	_, err := tx.Exec(ctx, "UPDATE invites SET accepted_at = now() WHERE id = $1 AND accepted_at IS NULL", invite.ID) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// The caller's version may be stale even when the row is locked.
func badLockedVersion(ctx context.Context, tx Tx, id, version int) error {
	var size int
	if err := tx.QueryRow(ctx, "SELECT size FROM files WHERE id = $1 FOR UPDATE", id).Scan(&size); err != nil {
		return err
	}

	_, err := tx.Exec(ctx, "UPDATE files SET size = 0 WHERE id = $1 AND version = $2", id, version) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// Two requests that redeem one token, and a lost version race, both match no row.
func badRaces(ctx context.Context, p Pool, token string, account, version int) error {
	_, err := p.Exec(ctx, "UPDATE resets SET used_at = now() WHERE token = $1 AND used_at IS NULL", token) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE invites SET accepted = true WHERE code = $1 AND accepted = false", token) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE payments SET status = 'captured' WHERE payment_id = $1 AND status = 'authorized'", account) // want "discarding pgconn.CommandTag from UPDATE"
	if err != nil {
		return err
	}

	_, err = p.Exec(ctx, "UPDATE accounts SET version = version + 1 WHERE account_id = $1 AND version = $2", account, version) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// A version read without a lock may be stale by the UPDATE: this is the race the check is for.
func badStale(ctx context.Context, tx Tx) error {
	var version int
	if err := tx.QueryRow(ctx, "SELECT version FROM files WHERE id = $1", 1).Scan(&version); err != nil {
		return err
	}

	_, err := tx.Exec(ctx, "UPDATE files SET size = $2 WHERE id = $1 AND version = $3", 1, 2, version) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

type bound struct {
	ctx context.Context
	q   Pool
}

func (b bound) Exec(query string, args ...any) (pgconn.CommandTag, error) {
	return b.q.Exec(b.ctx, query, args...)
}

func bind(q Pool, _ *sql.TxOptions) bound { return bound{q: q} }

func inTx(run func(tx Tx) error) error { return run(nil) }

// A value made of the transaction runs on it.
func goodBound(ctx context.Context, id int) error {
	return inTx(func(tx Tx) error {
		q := bound{ctx: ctx, q: tx}
		_, err := q.Exec("UPDATE users SET name = 'a' WHERE id = $1", id)
		if err != nil {
			return err
		}

		_, err = q.Exec("UPDATE users SET name = 'a' WHERE id = $1 AND version = $2", id, 1) // want "discarding pgconn.CommandTag from UPDATE"

		return err
	})
}

func badBound(ctx context.Context, p Pool, tx Tx, id int) error {
	q := bound{ctx: ctx, q: p}
	if _, err := q.Exec("UPDATE users SET name = 'a' WHERE id = $1", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	options := bind(p, &sql.TxOptions{})
	if _, err := options.Exec("UPDATE users SET name = 'a' WHERE id = $1", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	either := bound{ctx: ctx, q: p}
	if id > 1 {
		either = bound{ctx: ctx, q: tx}
	}

	_, err := either.Exec("UPDATE users SET name = 'a' WHERE id = $1", id) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

// Like a delete: a row that is gone holds none of it.
func goodCleared(ctx context.Context, p Pool, id int) error {
	if _, err := p.Exec(ctx, "UPDATE jobs SET claimed_at = NULL WHERE id = $1", id); err != nil {
		return err
	}

	_, err := p.Exec(ctx, "UPDATE jobs SET note = '', claimed_at = null WHERE id = $1", id)

	return err
}

func badCleared(ctx context.Context, p Pool, id int) error {
	if _, err := p.Exec(ctx, "UPDATE jobs SET claimed_at = NULL, owner = $2 WHERE id = $1", id, 2); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	if _, err := p.Exec(ctx, "UPDATE jobs SET note = 'claimed_at = NULL' WHERE id = $1", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	if _, err := p.Exec(ctx, "UPDATE jobs SET status = '' WHERE id = $1 AND status = 'held'", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	if _, err := p.Exec(ctx, "UPDATE jobs SET deleted_at = NULL WHERE id = $1", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	_, err := p.Exec(ctx, "UPDATE jobs SET claimed_at = NULL WHERE id = $1 AND version = $2", id, 3) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

func badReplaced(ctx context.Context, p Pool, tx Tx, id int) error {
	var declared = bound{ctx: ctx, q: p}
	if id > 1 {
		declared = bound{ctx: ctx, q: tx}
	}

	if _, err := declared.Exec("UPDATE users SET name = 'a' WHERE id = $1", id); err != nil { // want "discarding pgconn.CommandTag from UPDATE"
		return err
	}

	q := bound{ctx: ctx, q: tx}
	q.q = p
	_, err := q.Exec("UPDATE users SET name = 'a' WHERE id = $1", id) // want "discarding pgconn.CommandTag from UPDATE"

	return err
}

func goodDeclared(ctx context.Context, tx Tx, id int) error {
	var q = &bound{ctx: ctx, q: tx}
	_, err := q.Exec("UPDATE users SET name = 'a' WHERE id = $1", id)

	return err
}

type run func(ctx context.Context, query string, args ...any) (pgconn.CommandTag, error)

type txQuerier struct {
	ctx context.Context
	q   *sql.Tx
}

func (*txQuerier) Exec(query string, args ...any) (sql.Result, error) { return nil, nil }

func forms(ctx context.Context, db *sql.DB, exec run, active map[string]bool, args []any) {
	_, ok := active["user"]
	if !ok {
		return
	}

	_, _ = exec(ctx, "UPDATE users SET active = false WHERE id = $1", args[0]) // want "discarding pgconn.CommandTag from UPDATE"
	_, _ = db.Exec("UPDATE users SET active = false WHERE id = $2", args...)   // want "discarding sql.Result from UPDATE"
	_, _ = db.Exec("UPDATE users SET active = false WHERE id = $1", rows()[0].ID)

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return
	}

	bound := &txQuerier{ctx: ctx, q: tx}
	_, _ = bound.Exec("UPDATE users SET active = false WHERE id = $1", 1)
}

type row struct{ ID string }

func rows() []row { return nil }

// A version alone names every row of that version, and none is a fine answer.
func goodVersionAlone(ctx context.Context, p Pool) error {
	_, err := p.Exec(ctx, "UPDATE reports SET stale = true WHERE version = $1", 3)

	return err
}
