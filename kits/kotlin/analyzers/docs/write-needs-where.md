# write-needs-where

**Profiles:** `service`, `mobile`

An `UPDATE` or `DELETE` with no `WHERE` or `LIMIT` modifies or erases every row in the table and frequently signals an unfinished query. Add a `WHERE` clause (or an explicit `// coding-kit: allow[write-needs-where] -- reason` comment when wiping a whole table intentionally).

`WHERE true` says it in the query itself. A name such as `deleteAll()` says nothing about the query. Only the `override fun migrate` of a migration is left out, and a helper that it calls isn't.

❌ Unbounded `DELETE` without `WHERE`:

```kotlin
package demo
fun signOut(conn: java.sql.Connection, userId: Long) {
    conn.prepareStatement("DELETE FROM sessions")
}
```

✅ Scoped `DELETE` with `WHERE`:

```kotlin
package demo
fun signOut(conn: java.sql.Connection, userId: Long) {
    conn.prepareStatement("DELETE FROM sessions WHERE user_id = ?")
}
```
