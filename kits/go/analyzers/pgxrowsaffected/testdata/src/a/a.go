package a

import (
	"context"
	"database/sql"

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
