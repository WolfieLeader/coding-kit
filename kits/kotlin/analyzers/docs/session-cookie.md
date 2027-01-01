# session-cookie

**Profiles:** `service`

Session and authentication cookies without `httpOnly = true` are readable by XSS scripts, without `secure = true` travel over cleartext HTTP, and with `SameSite=None` are sent on cross-site requests. http4k's `SameSite.None` counts as that.

The rule reads the arguments of the cookie, the calls of its builder, what is assigned to it afterwards (`cookie.secure = true`), and a helper of the same file (`harden(cookie)`). A value that the program works out, such as `secure = !developmentMode`, is on. A cookie that is taken away is fine, and so is a CSRF token, which the page has to read.

The sessions of Ktor (`cookie<UserSession>("SESSION")`) send `HttpOnly` by themselves, and neither of the other two. A helper of another file, as in `{ cookie.harden() }`, may add them, so it passes. A `secure = false` or `httpOnly = false` beside it is always reported.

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

✅ A session of Ktor with the two that it leaves out:

```kotlin
package demo
fun Application.module() {
    install(Sessions) {
        cookie<UserSession>("SESSION") {
            cookie.secure = true
            cookie.extensions["SameSite"] = "lax"
        }
    }
}
```
