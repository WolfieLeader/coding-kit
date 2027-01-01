# write-needs-where

**Profiles:** none. It is off by default.

On eight public repositories, none of its 15 reports was a forgotten `WHERE`: each was a migration or a `deleteAll()`. The two look the same in one file, so turn the rule on where a write to a whole table is rare. `--rule` replaces the profile, so give it a run of its own beside the other:

```sh
java -jar tools/coding-kit-kotlin-*.jar --rule write-needs-where .
```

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
