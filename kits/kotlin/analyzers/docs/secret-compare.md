# secret-compare

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Standard equality operators (`==`, `!=`, `equals`, `contentEquals`) short-circuit on the first differing byte, enabling timing side-channel attacks against API keys, HMAC signatures, and tokens. Use `MessageDigest.isEqual`.

A constant that holds a secret counts (`apiKey == Config.API_KEY`, `token == Secrets.GITHUB`). One that only names a kind of thing or an outcome doesn't (`token == Token.EOF`, `grantType == GrantType.REFRESH_TOKEN`, `cause == LoginFailure.InvalidCredentials`).

❌ Comparing an API key with `==`:

```kotlin
package demo
fun verifyKey(apiKey: String, expected: String): Boolean = apiKey == expected
```

✅ Comparing secret bytes in constant time:

```kotlin
package demo
import java.security.MessageDigest
fun verifyKey(apiKey: ByteArray, expected: ByteArray): Boolean = MessageDigest.isEqual(apiKey, expected)
```
