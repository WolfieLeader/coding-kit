# guessable-token

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

`kotlin.random.Random`, `java.util.Random`, and `ThreadLocalRandom` are predictable PRNGs, and `letters.random()` and `letters.shuffled()` use the first. The `random()` of a type, such as `Uuid.random()`, is its own. Anyone observing a few outputs can predict future reset tokens, session IDs, or one-time passcodes. Use `java.security.SecureRandom`.

❌ Reset token generated with `kotlin.random.Random`:

```kotlin
package demo
import kotlin.random.Random
fun issueResetToken(): String = Random.nextLong().toString(16)
```

✅ Reset token generated with `SecureRandom`:

```kotlin
package demo
import java.security.SecureRandom
fun issueResetToken(): ByteArray {
    val bytes = ByteArray(32)
    SecureRandom().nextBytes(bytes)
    return bytes
}
```
