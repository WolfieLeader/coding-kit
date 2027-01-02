# shared-cache

**Profiles:** `service`

Setting `Cache-Control: public` or a positive `s-maxage` on an authenticated or cookie-setting response causes CDNs and reverse proxies to serve one visitor's response to another. Use `private, no-store`.

The typed forms count as well: `CacheControl.maxAge(60, SECONDS).cachePublic()` of Spring, and `visibility = CacheControl.Visibility.Public` of Ktor.

❌ `public` cache header on a session-backed route:

```kotlin
package demo
suspend fun profile(call: Any) {
    val user = call.sessions.get<UserSession>()
    call.response.header("Cache-Control", "public, max-age=300")
    call.respond(user)
}
```

✅ `private, no-store` on a session-backed route:

```kotlin
package demo
suspend fun profile(call: Any) {
    val user = call.sessions.get<UserSession>()
    call.response.header("Cache-Control", "private, no-store")
    call.respond(user)
}
```
