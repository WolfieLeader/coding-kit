# write-needs-where

**Profiles:** `service`, `mobile`

An `UPDATE` or `DELETE` with no `WHERE` or `LIMIT` modifies or erases every row in the table and frequently signals an unfinished query. Add a `WHERE` clause (or an explicit `// coding-kit: allow[write-needs-where] -- reason` comment when wiping a whole table intentionally).

❌ Unbounded `DELETE` without `WHERE`:

```kotlin
package demo
fun purge(conn: java.sql.Connection) {
    conn.prepareStatement("DELETE FROM sessions")
}
```

✅ Scoped `DELETE` with `WHERE`:

```kotlin
package demo
fun purge(conn: java.sql.Connection) {
    conn.prepareStatement("DELETE FROM sessions WHERE expires_at < NOW()")
}
```
