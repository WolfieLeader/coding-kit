# transaction-handle

**Profiles:** `service`

Running a query on the outer database or pool handle inside a transaction block executes outside the transaction (breaking rollback atomicity) and can deadlock when the pool is full. Always run queries on the transaction handle.

❌ Querying outer `db` inside `db.inTransaction`:

```kotlin
package demo
fun transfer(db: Any) {
    db.inTransaction { tx ->
        tx.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
        db.execute("UPDATE accounts SET balance = balance + 10 WHERE id = 2")
    }
}
```

✅ Running every query on the transaction handle `tx`:

```kotlin
package demo
fun transfer(db: Any) {
    db.inTransaction { tx ->
        tx.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
        tx.execute("UPDATE accounts SET balance = balance + 10 WHERE id = 2")
    }
}
```
