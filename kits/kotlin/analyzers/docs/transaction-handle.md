# transaction-handle

**Profiles:** `service`

Running a query on the outer database or pool handle inside a transaction block executes outside the transaction (breaking rollback atomicity) and can deadlock when the pool is full. Always run queries on the transaction handle.

The block can be one of the library (`db.transaction { }`) or a helper of yours, when its parameter is named `tx`, `trx` or `transaction`. Handing the outer handle to another function counts too: `addUser(pool)`. Only the handle that opened the transaction counts, and not a customer named `client`.

**Known limit:** a transaction that the code opens by itself, with `begin()` and `commit()`, isn't read.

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
