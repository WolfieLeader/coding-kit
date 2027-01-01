# write-needs-where

**Profiles:** none. It is off by default.

On eight public repositories, none of its 15 reports was a forgotten `WHERE`: each was a migration or a `deleteAll()`. The two look the same in one file, so turn the rule on where a write to a whole table is rare. `--rule` replaces the rules of the profile, so give it a run of its own beside the other, with the same `--profile`, which also says what `@Suppress` may hide. Without one it is `service`, which reports `@Suppress("ExitOutsideMain")` in a `cli` project:

```sh
java -jar tools/coding-kit-kotlin-*.jar --profile cli --rule write-needs-where .
```

An `UPDATE` or `DELETE` with no `WHERE` or `LIMIT` modifies or erases every row in the table and frequently signals an unfinished query. Add a `WHERE` clause (or an explicit `// coding-kit: allow[write-needs-where] -- reason` comment when wiping a whole table intentionally).

`WHERE true` says it in the query itself. A name such as `deleteAll()` says nothing about the query. Only the overrides that run once for each version are left out: `migrate` of a `Migration` (Room) or a `BaseJavaMigration` or `JavaMigration` (Flyway), `onPostMigrate` of an `AutoMigrationSpec`, and `onUpgrade` and `onDowngrade` of a `SQLiteOpenHelper`. A class of your own with such a name doesn't count, and neither does a helper that they call.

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
