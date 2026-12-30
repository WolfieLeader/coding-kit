# transaction-handle

**Severity:** 🟠 High  
**Profiles:** `service, mobile`  
**Runs:** Outside tests

Calling the outer `db` or `pool` inside `withTransaction { tx in ... }` executes outside the transaction and can deadlock the pool.

## Bad

```swift
try await db.withTransaction { tx in
  try await db.execute("INSERT INTO logs VALUES (1)")
}
```

## Good

```swift
try await db.withTransaction { tx in
  try await tx.execute("INSERT INTO logs VALUES (1)")
}
```

## Details

`db.inTransaction { }` of GRDB passes when the closure takes no parameter, because `db` itself runs the transaction.
