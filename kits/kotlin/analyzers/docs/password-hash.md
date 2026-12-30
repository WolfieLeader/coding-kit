# password-hash

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Fast hashes like SHA-256 and SHA-512 allow billions of offline guesses per second on commodity GPUs. Hash user passwords with Argon2id, scrypt, bcrypt, or PBKDF2.

❌ Hashing a user password with SHA-256:

```kotlin
package demo
import java.security.MessageDigest
fun hashPassword(password: String): ByteArray =
    MessageDigest.getInstance("SHA-256").digest(password.toByteArray())
```

✅ Hashing a user password with PBKDF2WithHmacSHA256:

```kotlin
package demo
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
fun hashPassword(password: CharArray, salt: ByteArray): ByteArray {
    val spec = PBEKeySpec(password, salt, 600_000, 256)
    return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
}
```
