# safe-logs

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Logs are aggregated and retained across broader access boundaries than primary databases. Never write secrets, password hashes, raw request headers, raw URL queries, or `System.getenv()` to logs.

❌ Logging a secret or raw headers:

```kotlin
package demo
fun login(logger: Any, apiKey: String) {
    logger.info("auth failed for key=$apiKey")
}
```

✅ Logging safe identifiers or masked values:

```kotlin
package demo
fun login(logger: Any, userId: String, apiKey: String) {
    logger.info("auth failed for user=$userId")
    logger.debug(mask(apiKey))
}
```
