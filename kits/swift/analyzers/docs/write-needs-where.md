# write-needs-where

**Severity:** 🔴 Critical  
**Profiles:** `service, mobile`  
**Runs:** Outside tests and migrations

An unguarded `DELETE FROM` or `UPDATE ... SET` modifies every row in the table. Use `WHERE ...` (or explicit `WHERE true` when intentional).

## Bad

```swift
try db.execute(sql: "DELETE FROM users")
```

## Good

```swift
try db.execute(sql: "DELETE FROM users WHERE id = ?", arguments: [id])
```

## Details

A `WHERE` in a subquery filters only the subquery.

Covers `User.deleteAll(db)` of GRDB, and `.delete()` and `.set(...).update()` on a query of Fluent that has no filter. A query on a relation (`user.$posts.query(on: db)`) passes, because it only reaches the rows of its owner. The `$0` of a closure is no relation, so `$0.query(on: db).delete()` is reported.
