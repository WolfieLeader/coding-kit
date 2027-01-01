# weak-crypto

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

MD5, SHA-1, DES, RC4, and ECB mode (including JCA's bare `"AES"` default) have practical attacks and lack authenticated encryption. Use SHA-256, HMAC-SHA-256, and AES-GCM or ChaCha20-Poly1305.

MD5 and SHA-1 are reported wherever they run, because the code around a digest doesn't show who trusts it. For a checksum or a protocol that prescribes one, say so: `// coding-kit: allow[weak-crypto] -- reason`. The `ECB` in the name of RSA means nothing, but its padding does: only OAEP passes.

❌ Broken hash and ECB cipher mode:

```kotlin
package demo
import java.security.MessageDigest
import javax.crypto.Cipher
fun broken() {
    MessageDigest.getInstance("MD5")
    Cipher.getInstance("AES/ECB/PKCS5Padding")
}
```

✅ Modern digest and AEAD cipher:

```kotlin
package demo
import java.security.MessageDigest
import javax.crypto.Cipher
fun strong() {
    MessageDigest.getInstance("SHA-256")
    Cipher.getInstance("AES/GCM/NoPadding")
}
```
