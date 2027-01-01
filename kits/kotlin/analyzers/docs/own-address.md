# own-address

**Profiles:** `service`

Building password-reset, magic-link, or OAuth callback URLs from the request `Host` header lets an attacker poison the host and steal reset tokens. Read the site's canonical base URL from configuration. `@RequestHeader("Host")` and `X-Forwarded-Host` are the same header in Spring and behind a proxy.

❌ Reset link constructed from the request `Host` header:

```kotlin
package demo
suspend fun resetLink(call: Any, token: String): String {
    val host = call.request.header("Host")
    return "https://$host/reset?token=$token"
}
```

✅ Reset link constructed from configured base URL:

```kotlin
package demo
fun resetLink(baseUrl: String, token: String): String = "$baseUrl/reset?token=$token"
```
