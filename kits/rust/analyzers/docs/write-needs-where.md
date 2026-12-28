# write-needs-where

Give every `UPDATE` and `DELETE` a `WHERE` that is always there.

**Severity:** 🔴 Critical · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

Without one, the write changes every row of the table. It looks the same as one that somebody forgot to finish, and so does a filter that only one branch adds.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn remove(pool: &PgPool) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM sessions").execute(pool).await?;
    Ok(())
}
```

```rust
use diesel::prelude::*;

fn stop(conn: &mut PgConnection) -> QueryResult<usize> {
    diesel::update(users::table)
        .set(users::active.eq(false))
        .execute(conn)
}
```

```rust
use sea_orm::{Condition, DatabaseConnection, DbErr, EntityTrait, QueryFilter};

async fn remove(db: &DatabaseConnection, name: Option<String>) -> Result<(), DbErr> {
    let mut filter = Condition::all();
    if let Some(name) = name {
        filter = filter.add(user::Column::Name.eq(name));
    }
    User::delete_many().filter(filter).exec(db).await?;
    Ok(())
}
```

## ✅ Good

```rust
use sqlx::PgPool;

async fn remove(pool: &PgPool, user: i64) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM sessions WHERE user_id = $1", user)
        .execute(pool)
        .await?;
    Ok(())
}
```

```rust
use sqlx::PgPool;

async fn reset(pool: &PgPool) -> sqlx::Result<()> {
    sqlx::query("UPDATE users SET seen = false WHERE true")
        .execute(pool)
        .await?;
    Ok(())
}
```

```rust
use diesel::prelude::*;

fn stop(conn: &mut PgConnection, id: i64) -> QueryResult<usize> {
    diesel::update(users::table.find(id))
        .set(users::active.eq(false))
        .execute(conn)
}
```

## Details

Reports a `DELETE FROM` or an `UPDATE ... SET` with no `WHERE` of its own, also inside a CTE. The `WHERE` of a subquery, of a text or of a comment is none. When a write means every row, `WHERE true` says so.

One row can be all that a table holds, and then a `WHERE` adds nothing. So a table counts when its name is a plural, such as `users` or `order_items`, and `local_site`, `sync_state`, `site_settings` and a name that this file doesn't show pass. The same holds for Diesel's `update(local_site::table)`. SeaORM names an entity and no table, so `Site::update_many()` is reported. A filter that only one branch adds is reported on every table, because it shows that some rows were meant.

A function with `all` or `clear` in its name passes when it gets nothing but what runs the query: `delete_all(pool)`, and not `delete_all(pool, team)`.

In Diesel it reports `delete(users::table)` and `update(users::table)` that run without `.filter(...)` or `.find(...)`, and in SeaORM `User::delete_many()` and `User::update_many()` without `.filter(...)` or `.belongs_to(...)`. A filter that only one branch adds can be left out, and so can a `Condition::all()` that only one branch fills. It passes when every branch adds one, or when the function leaves first: `if name.is_none() { return Ok(()); }`.

A part that this file doesn't show, `format!("DELETE FROM users {filter}")`, passes, because it may hold the `WHERE`. So do `LIMIT`, `ON CONFLICT DO UPDATE`, `MERGE` and the body of a trigger.

Tests are left out, `#[test]`, `#[cfg(test)]` and files in `tests` and `benches`, and so are migrations and programs that set a database up: a folder or a file named `migration`, `migrations`, `setup`, `bootstrap` or `seed`.
