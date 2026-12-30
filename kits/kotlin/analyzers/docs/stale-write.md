# stale-write

**Profiles:** `service`

Reading a numeric column (`balance`, `stock`, `quota`), computing the new value in Kotlin, and writing it back with `UPDATE ... SET balance = ?` drops concurrent updates under contention. Perform atomic SQL updates (`SET balance = balance - ?`), lock with `FOR UPDATE`, or guard with optimistic `AND version = ?`.

❌ Read-modify-write without row lock or compare-and-swap:

```kotlin
package demo
fun withdraw(conn: java.sql.Connection, amount: Long) {
    val rs = conn.prepareStatement("SELECT balance FROM accounts WHERE id = ?").executeQuery()
    val next = rs.getLong(1) - amount
    conn.prepareStatement("UPDATE accounts SET balance = ? WHERE id = ?").executeUpdate()
}
```

✅ Atomic SQL update:

```kotlin
package demo
fun withdraw(conn: java.sql.Connection) {
    conn.prepareStatement("UPDATE accounts SET balance = balance - ? WHERE id = ?").executeUpdate()
}
```
