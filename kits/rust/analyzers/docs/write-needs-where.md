# write-needs-where

Give every `UPDATE` and `DELETE` a `WHERE` that is always there.

**Severity:** 🔴 Critical · **Stack:** Databases · **Runs:** Outside tests and migrations, when you turn it on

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

**Off by default:** on public code, none of 17 labeled reports was right. Half of them write to a table that holds one row, such as the settings of a server, and the others empty or rewrite a whole table on purpose. A file can't show either, and Diesel has no short way to say `WHERE true`. Turn it on where every write should say which rows it means: a forgotten `WHERE` looks the same, and costs every row.

```sh
cargo coding-kit --enable write-needs-where .
```

Reports a `DELETE FROM` or an `UPDATE ... SET` with no `WHERE` of its own, also inside a CTE. The `WHERE` of a subquery, of a text or of a comment is none. When a write means every row, `WHERE true` says so.

It reports every table, whatever its name is: `user`, `status` and `site_settings` as much as `users`. One file can't show that a table holds a single row. For the rare one that does, allow the report and give the reason: `// coding-kit: allow[write-needs-where] -- site_settings holds one row`.

A function with `all`, `truncate`, `purge`, `wipe` or `rebuild` in its name passes when it gets nothing but what runs the query: `delete_all(pool)`, and not `delete_all(pool, team)`. `clear_expired_sessions(pool)` is reported: a name with `clear` alone can mean some of the rows.

A `DELETE` passes when the same transaction then fills the table again, from a loop or with `push_values`. It is reported when it comes after the new rows or runs again for each one, and when the new rows carry a parameter such as `user_id`, also through a variable (`let user_id = user.id;`): that is what the `DELETE` should have asked for.

In Diesel it reports `delete(users::table)`, `delete(users)` of a `dsl::*`, and `update(users::table)` that run without `.filter(...)` or `.find(...)`, and in SeaORM `User::delete_many()` and `User::update_many()` without `.filter(...)` or `.belongs_to(...)`. A filter that only one branch adds can be left out, and so can a `Condition::all()` that only one branch fills. It passes when every branch adds one, or when the function leaves first: `if name.is_none() { return Ok(()); }`.

A part that this file doesn't show, `format!("DELETE FROM users {filter}")`, passes, because it may hold the `WHERE`. A bound value can't: `SET tags = ARRAY[$1]` is reported. So do `LIMIT`, `ON CONFLICT DO UPDATE`, `MERGE` and the body of a trigger.

Tests are left out, `#[test]`, `#[cfg(test)]` and files in `tests` and `benches`, and so are migrations and programs that set a database up: a folder or a file named `migration`, `migrations`, `setup`, `bootstrap` or `seed`, and a folder such as `db_migrations`.
