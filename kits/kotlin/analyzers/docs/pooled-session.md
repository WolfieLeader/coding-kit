# pooled-session

**Profiles:** `service`

Session-level `SET` (without `LOCAL`), `set_config(..., false)`, `pg_advisory_lock`, `LISTEN`, and temporary tables without `ON COMMIT DROP` outlive the request and leak across tenants on HikariCP/R2DBC pooled connections.

❌ Session-level `SET` on a pooled connection:

```kotlin
package demo
fun setTenant(conn: java.sql.Connection) {
    conn.execute("SET search_path TO tenant_a")
}
```

✅ Transaction-scoped `SET LOCAL`:

```kotlin
package demo
fun setTenant(conn: java.sql.Connection) {
    conn.execute("SET LOCAL search_path TO tenant_a")
}
```
