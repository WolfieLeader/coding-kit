# secret-answer

**Profiles:** `service`

Returning passwords, password hashes, or bare credentials directly in HTTP responses leaks secrets to logs, proxies, and callers. Return explicit DTOs without password fields, and wrap newly issued tokens in named fields. Text templates count too: `respondText("pw ${user.password}")`.

❌ Returning `passwordHash` in a response payload:

```kotlin
package demo
suspend fun profile(call: Any, passwordHash: String) {
    call.respond(mapOf("passwordHash" to passwordHash))
}
```

✅ Returning only non-sensitive profile fields:

```kotlin
package demo
suspend fun profile(call: Any, userId: Long) {
    call.respond(mapOf("userId" to userId))
}
```
