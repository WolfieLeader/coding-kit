# cipher-nonce

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Reusing a zeroed, hardcoded, or repeated nonce/IV under one AEAD key reveals plaintext XOR differences and compromises authentication tags. Generate a fresh nonce from `SecureRandom` for every encryption.

❌ Zero-filled nonce passed to `GCMParameterSpec`:

```kotlin
package demo
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
fun encrypt(cipher: Cipher, key: java.security.Key) {
    val nonce = ByteArray(12)
    cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
}
```

✅ Fresh `SecureRandom` nonce per message:

```kotlin
package demo
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
fun encrypt(cipher: Cipher, key: java.security.Key, rng: SecureRandom) {
    val nonce = ByteArray(12)
    rng.nextBytes(nonce)
    cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
}
```
