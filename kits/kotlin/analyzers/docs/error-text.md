# error-text

**Profiles:** `service`

Internal exceptions carry SQL schema names, hostnames, and stack traces. Log exceptions internally and return a fixed user-safe message to HTTP callers.

The text of a `NumberFormatException` is fine: it repeats what the caller sent.

❌ Sending `e.message` in an HTTP response:

```kotlin
package demo
suspend fun handle(call: Any) {
    try {
        runQuery()
    } catch (e: java.sql.SQLException) {
        call.respondText(e.message ?: "error")
    }
}
```

✅ Logging internally and sending a fixed error message:

```kotlin
package demo
suspend fun handle(call: Any, logger: Any) {
    try {
        runQuery()
    } catch (e: java.sql.SQLException) {
        logger.error("query failed", e)
        call.respondText("internal error")
    }
}
```
