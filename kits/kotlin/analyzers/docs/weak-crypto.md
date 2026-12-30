# weak-crypto

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

MD5, SHA-1, DES, RC4, and ECB mode (including JCA's bare `"AES"` default) have practical attacks and lack authenticated encryption. Use SHA-256, HMAC-SHA-256, and AES-GCM or ChaCha20-Poly1305.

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
