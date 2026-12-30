# pooled-session

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests and migrations

Connection pools reuse PostgreSQL sessions across requests, so session-scoped `SET`, `pg_advisory_lock`, `LISTEN`, or `TEMP TABLE` leaks into unrelated callers.

## Bad

```swift
try await db.query("SET statement_timeout = 5000")
```

## Good

```swift
try await tx.query("SET LOCAL statement_timeout = 5000")
```
