# select-columns

**Profiles:** `service`, `mobile`

`SELECT *` and `RETURNING *` transfer unused columns, defeat covering indexes, and automatically expose newly added sensitive columns such as `password_hash`. Name the required columns explicitly.

A `@Query` passes when its function returns a class (`List<User>`): Room checks the columns against it, and an entity needs each of them. One that returns rows without a type of their own is reported: `Any`, a `Cursor`, a `Map`, `Flux<Row>` or `List<Record>`.

A migration reads the columns of one version, so these overrides pass: `migrate` of a `Migration` (Room) or a `BaseJavaMigration` or `JavaMigration` (Flyway), `onPostMigrate` of an `AutoMigrationSpec`, and `onUpgrade` and `onDowngrade` of a `SQLiteOpenHelper`. A class of your own with such a name doesn't count, and neither does a helper that they call.

❌ Selecting every column:

```kotlin
package demo
fun find(conn: java.sql.Connection) = conn.prepareStatement("SELECT * FROM users WHERE id = ?")
```

✅ Naming the required columns explicitly:

```kotlin
package demo
fun find(conn: java.sql.Connection) = conn.prepareStatement("SELECT id, email FROM users WHERE id = ?")
```
