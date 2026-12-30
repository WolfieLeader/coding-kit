# session-cookie

**Profiles:** `service`

Session and authentication cookies without `httpOnly = true` are readable by XSS scripts, without `secure = true` travel over cleartext HTTP, and with `SameSite=None` are sent on cross-site requests.

❌ Session cookie missing `httpOnly`, `secure`, and `SameSite`:

```kotlin
package demo
fun setSession(call: Any, id: String) {
    call.response.cookies.append(Cookie(name = "session_id", value = id))
}
```

✅ Session cookie with all three protections set:

```kotlin
package demo
fun setSession(call: Any, id: String) {
    call.response.cookies.append(
        Cookie(name = "session_id", value = id, httpOnly = true, secure = true, extensions = mapOf("SameSite" to "Lax")),
    )
}
```
