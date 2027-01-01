# select-columns

**Profiles:** `service`, `mobile`

`SELECT *` and `RETURNING *` transfer unused columns, defeat covering indexes, and automatically expose newly added sensitive columns such as `password_hash`. Name the required columns explicitly.

A `@Query` passes when its function returns a class (`List<User>`): Room checks the columns against it, and an entity needs each of them. One that returns `Any`, a `Cursor`, an `Array` or a `Map` is reported. So is every query in a migration but those in its `override fun migrate`, which reads the columns of one version.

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
