package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CoreRulesTest {
    private fun runRule(ruleName: String, code: String, path: String = "App.kt"): List<Finding> {
        val rule = RuleRegistry.byName.getValue(ruleName)
        val source = KotlinSource.parse(path, code)
        return Analyzer.analyze(source, listOf(rule))
    }

    // 1. invisible-characters
    @Test
    fun invisibleCharactersFlagsHiddenAndBidiButAllowsEmojiAndNoSpaceBreaks() {
        val bad = """
            package demo
            val a = "adm${'\u200B'}in"
            val b = "hello${'\u202E'}world"
            val c = "foo${'\u200D'}bar"
            val d = "star${'\uFE0F'}${'\uFE0F'}"
            val e = "hid${'\u200C'}${'\u200D'}${'\u200C'}${'\u200D'}"
        """.trimIndent()
        val hits = runRule("invisible-characters", bad)
        assertEquals(5, hits.size, "Expected 5 invisible-character hits: $hits")

        val good = """
            package demo
            val escaped = "adm\u200Bin"
            val family = "👨${'\u200D'}👩${'\u200D'}👧"
            val scotland = "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC73\uDB40\uDC63\uDB40\uDC74\uDB40\uDC7F"
            val thai = "ก${'\u200B'}ข"
            val oneVs = "☀${'\uFE0F'}"
            val plain = "hello world"
        """.trimIndent()
        assertTrue(runRule("invisible-characters", good).isEmpty())
    }

    // 2. bounded-read
    @Test
    fun boundedReadFlagsUnboundedDecompressAndBodyRead() {
        val bad = """
            package demo
            import java.io.InputStream
            import java.util.zip.GZIPInputStream
            fun unpack(raw: InputStream): ByteArray {
                val gz = GZIPInputStream(raw)
                return gz.readBytes()
            }
            suspend fun handle(call: Any): String = call.receiveText()
        """.trimIndent()
        assertEquals(2, runRule("bounded-read", bad).size)

        val good = """
            package demo
            import java.io.InputStream
            import java.util.zip.GZIPInputStream
            fun unpack(raw: InputStream, maxBytes: Int): ByteArray {
                val gz = GZIPInputStream(raw)
                return gz.readNBytes(maxBytes)
            }
        """.trimIndent()
        assertTrue(runRule("bounded-read", good).isEmpty())
    }

    // 3. cipher-nonce
    @Test
    fun cipherNonceFlagsFixedAndReusedNonceButAllowsFreshAndDecrypt() {
        val bad = """
            package demo
            import javax.crypto.Cipher
            import javax.crypto.spec.GCMParameterSpec
            fun encryptBad(cipher: Cipher, key: java.security.Key, data: ByteArray) {
                val zeroNonce = ByteArray(12)
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, zeroNonce))
                val fixed = byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, fixed))
            }
            fun encryptReuse(cipher: Cipher, key: java.security.Key, rng: java.security.SecureRandom) {
                val nonce = ByteArray(12)
                rng.nextBytes(nonce)
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
            }
        """.trimIndent()
        assertEquals(3, runRule("cipher-nonce", bad).size)

        val good = """
            package demo
            import java.security.SecureRandom
            import javax.crypto.Cipher
            import javax.crypto.spec.GCMParameterSpec
            fun encryptGood(cipher: Cipher, key: java.security.Key, rng: SecureRandom) {
                val nonce = ByteArray(12)
                rng.nextBytes(nonce)
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
            }
            fun decryptGood(cipher: Cipher, key: java.security.Key, iv: ByteArray) {
                cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            }
        """.trimIndent()
        assertTrue(runRule("cipher-nonce", good).isEmpty())
    }

    // 4. fail-open
    @Test
    fun failOpenFlagsTrueOnFailureAndSwallowedVerifyButAllowsDenyGuards() {
        val bad = """
            package demo
            fun isAdmin(id: Long): Boolean {
                return try {
                    lookupAdmin(id)
                } catch (e: Exception) {
                    return true
                }
            }
            fun hasPermission(id: Long): Boolean = runCatching { lookupAdmin(id) }.getOrDefault(true)
            fun canAccess(id: Long): Boolean = lookupNullable(id) ?: true
            fun handleWebhook(sig: ByteArray, body: ByteArray) {
                try {
                    verifySignature(sig, body)
                } catch (e: IllegalArgumentException) {
                    logger.warn("bad signature")
                }
                shipOrder(body)
            }
        """.trimIndent()
        assertEquals(4, runRule("fail-open", bad).size)

        val good = """
            package demo
            fun isAdmin(id: Long): Boolean {
                return try {
                    lookupAdmin(id)
                } catch (e: Exception) {
                    return false
                }
            }
            fun isTokenExpired(id: Long): Boolean {
                return try {
                    lookupExpired(id)
                } catch (e: Exception) {
                    return true
                }
            }
            fun handleWebhook(sig: ByteArray, body: ByteArray) {
                try {
                    verifySignature(sig, body)
                } catch (e: IllegalArgumentException) {
                    return
                }
                shipOrder(body)
            }
        """.trimIndent()
        assertTrue(runRule("fail-open", good).isEmpty())
    }

    // 5. failable-tests
    @Test
    fun failableTestsFlagsEmptyAndTautologicalTestsButAllowsRealChecksAndHelpers() {
        val bad = """
            package demo
            import org.junit.jupiter.api.Test
            import org.junit.jupiter.api.Assertions.assertEquals
            import org.junit.jupiter.api.Assertions.assertTrue
            class SampleTest {
                @Test fun emptyTest() {}
                @Test fun constantTest() { assertEquals(1, 1) }
                @Test fun alwaysTrue() { assertTrue(true) }
                @Test fun onlyPrint() { println("ran") }
            }
        """.trimIndent()
        assertEquals(4, runRule("failable-tests", bad, "SampleTest.kt").size)

        val good = """
            package demo
            import org.junit.jupiter.api.Test
            import org.junit.jupiter.api.Disabled
            import org.junit.jupiter.api.Assertions.assertEquals
            class SampleTest {
                private fun verifySum(actual: Int) { assertEquals(4, actual) }
                @Test fun checksValue() { assertEquals(4, add(2, 2)) }
                @Test fun delegatesToHelper() { verifySum(add(2, 2)) }
                @Disabled @Test fun skipped() {}
            }
        """.trimIndent()
        assertTrue(runRule("failable-tests", good, "SampleTest.kt").isEmpty())
    }

    // 6. guessable-token
    @Test
    fun guessableTokenFlagsNonCryptoRandomForSecretsButAllowsSecureRandomAndJitter() {
        val bad = """
            package demo
            import kotlin.random.Random
            fun issueResetToken(): String {
                val rng = Random(42)
                val resetToken = rng.nextLong().toString(16)
                return resetToken
            }
            fun makeOtp(): String = Random.nextInt(100000, 999999).toString()
        """.trimIndent()
        assertTrue(runRule("guessable-token", bad).size >= 2)

        val good = """
            package demo
            import java.security.SecureRandom
            import kotlin.random.Random
            fun issueResetToken(): ByteArray {
                val bytes = ByteArray(32)
                SecureRandom().nextBytes(bytes)
                return bytes
            }
            fun backoffJitterMs(): Long = Random.nextLong(50, 250)
        """.trimIndent()
        assertTrue(runRule("guessable-token", good).isEmpty())
    }

    // 7. password-hash
    @Test
    fun passwordHashFlagsFastDigestOnPasswordsButAllowsPbkdf2AndTokens() {
        val bad = """
            package demo
            import java.security.MessageDigest
            fun hashPassword(password: String): ByteArray {
                val md = MessageDigest.getInstance("SHA-256")
                return md.digest(password.toByteArray())
            }
            fun hashPassphrase(passphrase: String): String = sha256Hex(passphrase)
        """.trimIndent()
        assertEquals(2, runRule("password-hash", bad).size)

        val good = """
            package demo
            import java.security.MessageDigest
            import javax.crypto.SecretKeyFactory
            import javax.crypto.spec.PBEKeySpec
            fun hashPassword(password: CharArray, salt: ByteArray): ByteArray {
                val spec = PBEKeySpec(password, salt, 600_000, 256)
                return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
            }
            fun hashApiToken(token: String): ByteArray =
                MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
        """.trimIndent()
        assertTrue(runRule("password-hash", good).isEmpty())
    }

    // 8. plain-http
    @Test
    fun plainHttpFlagsExternalCleartextButAllowsLocalhostPrivateAndCluster() {
        val bad = """
            package demo
            import java.net.URL
            suspend fun charge(httpClient: Any) {
                httpClient.post("http://payments.example.com/v1/charge")
                httpClient.webSocket("ws://stream.example.com/live")
                URL("http://api.partner.org/items")
            }
        """.trimIndent()
        assertEquals(3, runRule("plain-http", bad).size)

        val good = """
            package demo
            suspend fun fetch(httpClient: Any) {
                httpClient.get("https://payments.example.com/v1/status")
                httpClient.get("http://127.0.0.1:8080/health")
                httpClient.get("http://localhost:9000/metrics")
                httpClient.get("http://10.0.0.5:8080/internal")
                httpClient.get("http://billing.svc.cluster.local/check")
                httpClient.get("http://redis:6379")
                httpClient.webSocket("wss://stream.example.com/live")
            }
        """.trimIndent()
        assertTrue(runRule("plain-http", good).isEmpty())
    }

    // 9. safe-logs
    @Test
    fun safeLogsFlagsSecretsHeadersEnvAndQueryButAllowsRedactedAndSafeFields() {
        val bad = """
            package demo
            fun login(logger: Any, password: String, apiKey: String, request: Any) {
                logger.info("login with ${'$'}password")
                logger.debug("key=${'$'}apiKey")
                logger.info(request.headers)
                logger.warn(System.getenv())
                logger.info(request.queryString)
            }
        """.trimIndent()
        assertEquals(5, runRule("safe-logs", bad).size)

        val good = """
            package demo
            fun login(logger: Any, userId: String, pageToken: String, apiKey: String, secretName: String) {
                logger.info("login user=${'$'}userId page=${'$'}pageToken secret=${'$'}secretName")
                logger.debug(mask(apiKey))
            }
        """.trimIndent()
        assertTrue(runRule("safe-logs", good).isEmpty())
    }

    // 10. secret-compare
    @Test
    fun secretCompareFlagsPlainEqualityAndWhenButAllowsConstantTimeAndNullChecks() {
        val bad = """
            package demo
            fun verifyApiKey(apiKey: String, expected: String): Boolean = apiKey == expected
            fun verifySignature(signature: ByteArray, expected: ByteArray): Boolean = signature.contentEquals(expected)
            fun verifyOtp(otp: String, code: String): Boolean = otp.equals(code)
            fun matchSecret(apiKey: String): Boolean = when (apiKey) {
                "prod-key" -> true
                else -> false
            }
        """.trimIndent()
        assertEquals(4, runRule("secret-compare", bad).size)

        val good = """
            package demo
            import java.security.MessageDigest
            fun verifyApiKey(apiKey: ByteArray, expected: ByteArray): Boolean = MessageDigest.isEqual(apiKey, expected)
            fun hasToken(token: String?): Boolean = token != null && token != ""
            fun signup(password: String, confirmPassword: String): Boolean = password == confirmPassword
            fun nextPage(pageToken: String, other: String): Boolean = pageToken == other
        """.trimIndent()
        assertTrue(runRule("secret-compare", good).isEmpty())
    }

    // 11. telemetry-keys
    @Test
    fun telemetryKeysFlagsPiiOnSpansAndHighCardinalityMetrics() {
        val bad = """
            package demo
            fun record(span: Any, meter: Any, userId: String, email: String) {
                span.setAttribute("user.email", email)
                meter.counter("orders_${'$'}userId")
                meter.counter("http_requests", "user_id", userId)
                Tags.of("request_id", "req-1")
            }
        """.trimIndent()
        assertEquals(4, runRule("telemetry-keys", bad).size)

        val good = """
            package demo
            fun record(span: Any, meter: Any) {
                span.setAttribute("http.method", "POST")
                meter.counter("http_requests", "status", "200")
                Tags.of("region", "us-east-1")
            }
        """.trimIndent()
        assertTrue(runRule("telemetry-keys", good).isEmpty())
    }

    // 12. test-clock
    @Test
    fun testClockFlagsRealSleepsInTestsButAllowsRunTestAndPollingLoops() {
        val bad = """
            package demo
            import org.junit.jupiter.api.Test
            import java.util.concurrent.TimeUnit
            class ClockTest {
                @Test fun sleeps() {
                    Thread.sleep(500)
                    TimeUnit.MILLISECONDS.sleep(100)
                }
                @Test fun rawDelay() {
                    delay(200)
                }
            }
        """.trimIndent()
        assertEquals(3, runRule("test-clock", bad, "ClockTest.kt").size)

        val good = """
            package demo
            import org.junit.jupiter.api.Test
            class ClockTest {
                @Test fun virtualClock() = runTest {
                    delay(5_000)
                }
                @Test fun pollUntilReady() {
                    repeat(5) {
                        if (isDone()) return
                        Thread.sleep(10)
                    }
                }
            }
        """.trimIndent()
        assertTrue(runRule("test-clock", good, "ClockTest.kt").isEmpty())
    }

    // 13. token-check
    @Test
    fun tokenCheckFlagsUnverifiedDecodeAndNoExpSigning() {
        val bad = """
            package demo
            fun userOf(token: String): String = JWT.decode(token).subject
            fun issue(userId: String, alg: Any): String = JWT.create().withSubject(userId).sign(alg)
            fun issueJjwt(userId: String, key: Any): String = Jwts.builder().subject(userId).signWith(key).compact()
        """.trimIndent()
        assertEquals(3, runRule("token-check", bad).size)

        val good = """
            package demo
            import java.time.Instant
            fun userOf(token: String, keys: Map<String, Any>): String {
                val kid = JWT.decode(token).keyId
                val verifier = JWT.require(keys.getValue(kid)).build()
                return verifier.verify(token).subject
            }
            fun issue(userId: String, alg: Any, exp: Instant): String =
                JWT.create().withSubject(userId).withExpiresAt(exp).sign(alg)
        """.trimIndent()
        assertTrue(runRule("token-check", good).isEmpty())
    }

    // 14. weak-crypto
    @Test
    fun weakCryptoFlagsMd5Sha1DesRc4EcbAndBareAes() {
        val bad = """
            package demo
            import java.security.MessageDigest
            import javax.crypto.Cipher
            import javax.crypto.Mac
            fun broken() {
                MessageDigest.getInstance("MD5")
                MessageDigest.getInstance("SHA-1")
                Mac.getInstance("HmacSHA1")
                Cipher.getInstance("AES/ECB/PKCS5Padding")
                Cipher.getInstance("AES")
                Cipher.getInstance("DES/CBC/PKCS5Padding")
                DigestUtils.md5Hex("otp")
            }
        """.trimIndent()
        assertEquals(7, runRule("weak-crypto", bad).size)

        val good = """
            package demo
            import java.security.MessageDigest
            import javax.crypto.Cipher
            import javax.crypto.Mac
            fun strong() {
                MessageDigest.getInstance("SHA-256")
                Mac.getInstance("HmacSHA256")
                Cipher.getInstance("AES/GCM/NoPadding")
                Cipher.getInstance("ChaCha20-Poly1305")
            }
        """.trimIndent()
        assertTrue(runRule("weak-crypto", good).isEmpty())
    }
}
