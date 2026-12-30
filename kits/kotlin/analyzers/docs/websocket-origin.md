# websocket-origin

**Profiles:** `service`

Browser CORS policies do not block cross-site WebSocket handshakes, and cookies are sent automatically. Always check the `Origin` header against an explicit allowlist and reject `*`.

❌ Ktor `webSocket` route without `Origin` validation:

```kotlin
package demo
fun routes() {
    webSocket("/chat") {
        for (frame in incoming) {}
    }
}
```

✅ Validating `Origin` against an allowlist:

```kotlin
package demo
val ALLOWED_ORIGINS = setOf("https://app.example.com")
fun routes() {
    webSocket("/chat") {
        val origin = call.request.headers["Origin"]
        if (origin !in ALLOWED_ORIGINS) return@webSocket
        for (frame in incoming) {}
    }
}
```
