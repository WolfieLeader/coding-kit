# select-columns

**Profiles:** `service`, `mobile`

`SELECT *` and `RETURNING *` transfer unused columns, defeat covering indexes, and automatically expose newly added sensitive columns such as `password_hash`. Name the required columns explicitly.

❌ Selecting every column in SQL or Room `@Query`:

```kotlin
package demo
interface UserDao {
    @Query("SELECT * FROM users WHERE id = :id")
    fun findById(id: Long): Any
}
```

✅ Naming the required columns explicitly:

```kotlin
package demo
interface UserDao {
    @Query("SELECT id, email FROM users WHERE id = :id")
    fun findById(id: Long): Any
}
```
