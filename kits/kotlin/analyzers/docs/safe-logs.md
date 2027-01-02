# safe-logs

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Logs are aggregated and retained across broader access boundaries than primary databases. Never write secrets, password hashes, raw request headers, raw URL queries, or `System.getenv()` to logs.

What only tells something about a secret is fine: `password.isNullOrBlank()`, `token.length`, `token != null`. So are what it says beside the secret (`jwt.subject`, `card.last4`), the name or id of a secret, and one field of a request body. `mask(token)` hides what it wraps, and nothing else in the line. A header or a cookie by its name, the whole body (`call.receiveText()`), a field that `addKeyValue` names, and a secret under another name (`val text = password`) are not. A `sessionId` is a secret, because the code at hand doesn't show what it opens.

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
