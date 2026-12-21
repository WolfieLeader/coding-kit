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

	_, err = db.ExecContext(ctx, "-- touch\nupdate users SET seen = now()", 1) // want "discarding sql.Result from UPDATE; check RowsAffected"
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
