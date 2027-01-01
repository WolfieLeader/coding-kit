# fail-open

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

When a permission lookup or signature check fails, returning `true` or continuing execution lets any caller who triggers an error bypass security controls. Always fail closed (`return false` or abort).

Telling somebody isn't enough: after `promise.reject(e)` or `response.sendError(401)`, the code below still runs without a `return`.

A name such as `requiresAdmin` or `shouldAskPermission` doesn't say which answer is the strict one, so `true` is reported there too. When `true` asks for one more check, say so in an exception with its reason.

❌ Returning `true` from `catch` inside an authorization check:

```kotlin
package demo
fun isAdmin(id: Long): Boolean = try {
    lookupAdmin(id)
} catch (e: Exception) {
    true
}
```

✅ Failing closed on error:

```kotlin
package demo
fun isAdmin(id: Long): Boolean = try {
    lookupAdmin(id)
} catch (e: Exception) {
    false
}
```
