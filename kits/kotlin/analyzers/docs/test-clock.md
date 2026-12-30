# test-clock

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Fixed `Thread.sleep` or real-time `delay` calls in tests are too short on loaded CI runners and unnecessarily slow everywhere else. Use `kotlinx.coroutines.test.runTest` virtual time or an injected fake clock.

A short wait inside a loop that ends on a state is polling, and allowed: `while (!job.isCompleted) delay(10)`, or a `return` or `break` in the loop. A loop that only counts, reads the clock, or asks its own `isActive` is still a sleep. `delay { ... }` with only a lambda is configuration, not a wait.

❌ Sleeping real time in a unit test:

```kotlin
package demo
import org.junit.jupiter.api.Test
class RetryTest {
    @Test fun retriesAfterBackoff() {
        Thread.sleep(500)
    }
}
```

✅ Advancing virtual time inside `runTest`:

```kotlin
package demo
import org.junit.jupiter.api.Test
class RetryTest {
    @Test fun retriesAfterBackoff() = runTest {
        delay(500)
    }
}
```
