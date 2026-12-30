# known-origin

**Profiles:** `service`

Substring, prefix, or bare suffix checks on `Origin` headers allow attacker domains such as `https://evil-example.com` or `https://example.com.attacker.test` to pass. Compare exact origins against an allowlist or validate parsed hosts with a leading dot.

❌ Suffix check without leading dot:

```kotlin
package demo
fun isAllowed(origin: String): Boolean = origin.endsWith("example.com")
```

✅ Exact origin allowlist comparison:

```kotlin
package demo
val ALLOWED_ORIGINS = setOf("https://app.example.com")
fun isAllowed(origin: String): Boolean = origin in ALLOWED_ORIGINS
```
