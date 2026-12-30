# stale-write

**Severity:** 🟠 High  
**Profiles:** `service, mobile`  
**Runs:** Outside tests

Reading a balance into Swift, subtracting in memory, and writing back without `FOR UPDATE` or optimistic `WHERE` loses concurrent updates.

## Bad

```swift
let bal = try await db.query("SELECT balance FROM accounts WHERE id = $1")
try await db.query("UPDATE accounts SET balance = $1 WHERE id = $2")
```

## Good

```swift
try await db.query("UPDATE accounts SET balance = balance - $1 WHERE id = $2")
```
