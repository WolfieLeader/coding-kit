# select-columns

**Severity:** 🟡 Medium  
**Profiles:** `service, mobile`  
**Runs:** Outside tests and migrations

`SELECT *` pulls unexpected or sensitive columns and breaks decoders when schemas evolve. `COUNT(*)` and `EXISTS (SELECT * ...)` remain allowed.

## Bad

```swift
let q = PostgresQuery("SELECT * FROM users WHERE id = \(id)")
```

## Good

```swift
let q = PostgresQuery("SELECT id, name FROM users WHERE id = \(id)")
```
