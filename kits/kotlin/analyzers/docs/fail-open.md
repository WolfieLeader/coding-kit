# fail-open

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

When a permission lookup or signature check fails, returning `true` or continuing execution lets any caller who triggers an error bypass security controls. Always fail closed (`return false` or abort).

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
