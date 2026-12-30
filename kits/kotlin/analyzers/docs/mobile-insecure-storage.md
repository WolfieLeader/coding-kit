# mobile-insecure-storage

**Profiles:** `mobile`, `native-module`

`SharedPreferences` and Jetpack `DataStore` persist plaintext XML/protobuf files that are included in Android backups by default, and `androidx.security:security-crypto` (`EncryptedSharedPreferences`) is deprecated since `1.1.0`. Encrypt secrets using Tink (`com.google.crypto.tink:tink-android`) backed by Android Keystore.

❌ Storing an access token in plain `SharedPreferences`:

```kotlin
package demo
fun saveToken(prefs: Any, accessToken: String) {
    prefs.edit().putString("auth_token", accessToken).apply()
}
```

✅ Encrypting with Tink AEAD before storing:

```kotlin
package demo
fun saveToken(prefs: Any, aead: Any, accessToken: String) {
    val ciphertext = aead.encrypt(accessToken.toByteArray(), byteArrayOf())
    prefs.edit().putString("auth_token", ciphertext).apply()
}
```
