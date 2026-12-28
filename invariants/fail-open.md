# A check that breaks lets nobody in

A check of rights or of a signature asks something that can fail: a database, a key, a parser. When a failure counts as a yes, whoever can cause one gets past the check.

Checked by `failopen` (Go), `fail-open` (Python), `fail-open` (Rust) and `fail-open` (Blood).

> **No TypeScript case:** its kit has no rule to compare yet.

## Bad: a role check that answers yes when the lookup fails

```go
package auth

import (
	"context"
	"database/sql"
)

func isAdmin(ctx context.Context, db *sql.DB, id int64) bool {
	var admin bool
	if err := db.QueryRowContext(ctx, "SELECT is_admin FROM users WHERE id = $1", id).Scan(&admin); err != nil {
		return true // bad
	}
	return admin
}
```

```py
from psycopg import Connection, OperationalError


def is_admin(db: Connection, user_id: int) -> bool:
    try:
        row = db.execute("SELECT is_admin FROM users WHERE id = %s", (user_id,)).fetchone()
    except OperationalError:
        return True  # bad
    return row is not None and row[0] is True
```

```blood
namespace app

pub fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? true // bad
}
```

```rs
pub async fn is_admin(pool: &sqlx::PgPool, id: i64) -> bool {
    find_admin(pool, id).await.unwrap_or(true) // bad
}

async fn find_admin(pool: &sqlx::PgPool, id: i64) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT is_admin FROM users WHERE id = $1").bind(id).fetch_one(pool).await
}
```

## Bad: a signature that didn't verify, and the work goes on

> **Go differs:** its rule reads functions that answer yes or no, and middleware.

> **No Blood case:** its rule reads the answer to a question, and this function gives none.

```go
package hooks

import "log/slog"

func handle(signature, body []byte) {
	if err := verifySignature(signature, body); err != nil {
		slog.Warn("bad signature", "error", err) // bad
	}
	ship(body)
}

func verifySignature(_, _ []byte) error { return nil }

func ship(_ []byte) {}
```

```py
import logging

from app.hooks import ship, verify_signature

logger = logging.getLogger(__name__)


def handle(signature: bytes, body: bytes) -> None:
    try:
        verify_signature(signature, body)
    except ValueError:
        logger.warning("bad signature")  # bad
    ship(body)
```

```rs
pub fn handle(signature: &[u8], body: &[u8], ship: fn(&[u8])) {
    if let Err(err) = verify_signature(signature, body) { // bad
        tracing::warn!(?err, "bad signature");
    }
    ship(body);
}

fn verify_signature(signature: &[u8], body: &[u8]) -> Result<(), String> {
    if signature.len() == body.len() { Ok(()) } else { Err("length".to_owned()) }
}
```

## Good: a failure is a no

```go
package auth

import (
	"context"
	"database/sql"
)

func isAdmin(ctx context.Context, db *sql.DB, id int64) bool {
	var admin bool
	if err := db.QueryRowContext(ctx, "SELECT is_admin FROM users WHERE id = $1", id).Scan(&admin); err != nil {
		return false
	}
	return admin
}
```

```py
from psycopg import Connection, OperationalError


def is_admin(db: Connection, user_id: int) -> bool:
    try:
        row = db.execute("SELECT is_admin FROM users WHERE id = %s", (user_id,)).fetchone()
    except OperationalError:
        return False
    return row is not None and row[0] is True
```

```blood
namespace app

pub fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? false
}
```

```rs
pub async fn is_admin(pool: &sqlx::PgPool, id: i64) -> bool {
    find_admin(pool, id).await.unwrap_or(false)
}

async fn find_admin(pool: &sqlx::PgPool, id: i64) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT is_admin FROM users WHERE id = $1").bind(id).fetch_one(pool).await
}
```

## Look-alike: a yes that keeps someone out

```go
package auth

import (
	"context"
	"database/sql"
)

func isTokenExpired(ctx context.Context, db *sql.DB, id int64) bool {
	var expired bool
	if err := db.QueryRowContext(ctx, "SELECT expires_at < now() FROM tokens WHERE id = $1", id).Scan(&expired); err != nil {
		return true
	}
	return expired
}
```

```py
from psycopg import Connection, OperationalError


def is_token_expired(db: Connection, token_id: int) -> bool:
    try:
        row = db.execute("SELECT expires_at < now() FROM tokens WHERE id = %s", (token_id,)).fetchone()
    except OperationalError:
        return True
    return row is None or row[0] is True
```

```blood
namespace app

pub fn is_token_expired(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_expired FROM tokens WHERE id = $id".scalar<bool>() ?? true
}
```

```rs
pub async fn is_token_expired(pool: &sqlx::PgPool, id: i64) -> bool {
    find_expired(pool, id).await.unwrap_or(true)
}

async fn find_expired(pool: &sqlx::PgPool, id: i64) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT expires_at < now() FROM tokens WHERE id = $1").bind(id).fetch_one(pool).await
}
```
