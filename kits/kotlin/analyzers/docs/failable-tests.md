# failable-tests

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

A `@Test` that asserts nothing or compares identical constants passes regardless of what production code does, wasting CI time and creating false confidence.

❌ Constant tautology assertion:

```kotlin
package demo
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
class MathTest {
    @Test fun passesAlways() {
        assertEquals(1, 1)
    }
}
```

✅ Asserting actual behavior:

```kotlin
package demo
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
class MathTest {
    @Test fun addsNumbers() {
        assertEquals(4, add(2, 2))
    }
}
```
