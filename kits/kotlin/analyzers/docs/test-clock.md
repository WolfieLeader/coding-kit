# test-clock

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Fixed `Thread.sleep` or real-time `delay` calls in tests are too short on loaded CI runners and unnecessarily slow everywhere else. Use `kotlinx.coroutines.test.runTest` virtual time or an injected fake clock.

A short wait inside a loop that ends on a state is polling, and allowed: `while (!job.isCompleted) delay(10)`, or a `return` or `break` in the loop. A loop that only counts, reads the clock, or asks its own `isActive` is still a sleep. `delay { ... }` with only a lambda is configuration, not a wait. A sampler, which reads something again and again until the test cancels it, is fine too.

Two more waits are allowed, because no signal can replace them:

- **A slow peer:** the sleep is in the answer of a mock, in an `override` of a fake, in a callback that a fake takes by name (`FakeDevice(onShell = { … })`), or in a `thread { }` that writes late. A body that checks something after its sleep is still the test.
- **Nothing changed,** and the test itself proves it: the next check is one that it made before the wait, or compares with a value that it read before. `assertFalse(model.isLoading)` alone may wait for a change, and is reported.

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
