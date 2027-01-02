# secret-compare

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Standard equality operators (`==`, `!=`, `equals`, `contentEquals`) short-circuit on the first differing byte, enabling timing side-channel attacks against API keys, HMAC signatures, and tokens. Use `MessageDigest.isEqual`.

Looking a value up in a list of secrets (`given in apiKeys`, `tokens.contains(given)`) compares them one by one in the same way. A `Set` or a `Map` finds it by its hash, and is fine. A list named only `tokens` can hold the words of a text, and isn't reported.

A constant that holds a secret counts (`apiKey == Config.API_KEY`, `token == Secrets.GITHUB`). One that only names a kind of thing or an outcome doesn't (`token == Token.EOF`, `grantType == GrantType.REFRESH_TOKEN`, `cause == LoginFailure.InvalidCredentials`). A `when` that only asks for types and a sign of a parser (`token == ".."`) pass, and so does a password beside its repetition.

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
