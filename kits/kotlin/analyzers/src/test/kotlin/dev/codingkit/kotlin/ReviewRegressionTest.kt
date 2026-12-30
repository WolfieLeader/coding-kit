package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.PrintWriter
import java.io.StringWriter
import java.nio.file.Files
import java.nio.file.Path

class ReviewRegressionTest {
    private fun runRule(ruleName: String, code: String, path: String = "src/main/kotlin/App.kt"): List<Finding> {
        val rule = RuleRegistry.byName.getValue(ruleName)
        return Analyzer.analyze(KotlinSource.parse(path, code), listOf(rule))
    }

    // --- Finding #3: Locked @Suppress bypasses ---
    @Test
    fun lockedSuppressCatchesBlanketGroupAndPrefixedSuppressions() {
        val code = """
            package demo
            @Suppress("all")
            fun a(x: String?) = x!!
            @Suppress("detekt:all")
            fun b(x: String?) = x!!
            @Suppress("potential-bugs")
            fun c(x: String?) = x!!
            @Suppress("detekt:UnsafeCallOnNullableType")
            fun d(x: String?) = x!!
            @Suppress("UnsafeCallOnNullableType")
            fun e(x: String?) = x!!
            @Suppress("ExitOutsideMain")
            fun f() = Unit
            @Suppress("UNUSED_PARAMETER")
            fun ok(unused: Int) = Unit
        """.trimIndent()
        val src = KotlinSource.parse("src/main/kotlin/App.kt", code)
        val serviceFindings = Analyzer.analyze(src, RuleRegistry.forProfile(Profile.SERVICE), profile = Profile.SERVICE)
        val suppressService = serviceFindings.filter { it.rule == "suppress" }
        assertEquals(6, suppressService.size, "Expected 6 locked suppressions in service: $suppressService")

        val cliFindings = Analyzer.analyze(src, RuleRegistry.forProfile(Profile.CLI), profile = Profile.CLI)
        val suppressCli = cliFindings.filter { it.rule == "suppress" }
        assertEquals(5, suppressCli.size, "ExitOutsideMain is not locked in cli profile: $suppressCli")
    }

    // --- Finding #6 & Nits #2, #3: File discovery, test paths, symlinks, syntax errors ---
    @Test
    fun scansPackagesNamedBuildAndTargetAndProductionTestNames(@TempDir tempDir: Path) {
        val proj = tempDir.resolve("test/myproj")
        val buildPkg = proj.resolve("src/main/kotlin/com/acme/build")
        val targetPkg = proj.resolve("src/main/kotlin/com/acme/target")
        val mainDir = proj.resolve("src/main/kotlin")
        val gradleBuildOut = proj.resolve("build/classes/kotlin/main")
        Files.createDirectories(buildPkg)
        Files.createDirectories(targetPkg)
        Files.createDirectories(gradleBuildOut)
        Files.writeString(proj.resolve("build.gradle.kts"), "// gradle root\n")

        val md5Code = """
            package com.acme
            import java.security.MessageDigest
            fun hash(x: ByteArray) = MessageDigest.getInstance("MD5").digest(x)
        """.trimIndent()
        Files.writeString(buildPkg.resolve("A.kt"), md5Code)
        Files.writeString(targetPkg.resolve("B.kt"), md5Code)
        Files.writeString(mainDir.resolve("SpeedTest.kt"), md5Code)
        Files.writeString(mainDir.resolve("CipherSpec.kt"), md5Code)
        Files.writeString(gradleBuildOut.resolve("Generated.kt"), md5Code)

        val outSw = StringWriter()
        val errSw = StringWriter()
        val exit = Cli.run(listOf("--profile", "library", proj.toString()), PrintWriter(outSw), PrintWriter(errSw), tempDir)
        assertEquals(1, exit, "Expected findings, stdout=$outSw, stderr=$errSw")
        val lines = outSw.toString().trim().lines().filter { it.isNotBlank() }
        assertEquals(4, lines.size, "Expected all 4 production files (build pkg, target pkg, SpeedTest, CipherSpec), got:\n$outSw")
    }

    @Test
    fun symlinkLoopAndEscapeDoNotDuplicateOrLeak(@TempDir tempDir: Path) {
        val outside = tempDir.resolve("outside")
        val root = tempDir.resolve("project")
        Files.createDirectories(outside)
        Files.createDirectories(root)
        val outsideFile = outside.resolve("Secret.kt")
        Files.writeString(outsideFile, "package o\nfun f() { java.security.MessageDigest.getInstance(\"MD5\") }\n")
        val insideFile = root.resolve("Inside.kt")
        Files.writeString(insideFile, "package p\nfun f() { java.security.MessageDigest.getInstance(\"MD5\") }\n")
        Files.createSymbolicLink(root.resolve("loop"), root)
        Files.createSymbolicLink(root.resolve("escape.kt"), outsideFile)

        val outSw = StringWriter()
        val errSw = StringWriter()
        val exit = Cli.run(listOf("--profile", "library", root.toString()), PrintWriter(outSw), PrintWriter(errSw), tempDir)
        assertEquals(1, exit)
        val lines = outSw.toString().trim().lines().filter { it.isNotBlank() }
        assertEquals(1, lines.size, "Should report Inside.kt exactly once without loop duplicates or escaping outside root:\n$outSw")
    }

    @Test
    fun unparseableKotlinFileExitsNonZeroWithError(@TempDir tempDir: Path) {
        val broken = tempDir.resolve("Broken.kt")
        Files.writeString(broken, "package demo\nfun broken( {{{{{\n")
        val outSw = StringWriter()
        val errSw = StringWriter()
        val exit = Cli.run(listOf("--profile", "library", broken.toString()), PrintWriter(outSw), PrintWriter(errSw), tempDir)
        assertEquals(2, exit, "Unparseable file must fail with exit 2, stdout=$outSw, stderr=$errSw")
        assertTrue(errSw.toString().contains("syntax"), "stderr should report syntax error: $errSw")
    }

    // --- Finding #7: Non-function scopes (init, constructors, accessors, lambdas) ---
    @Test
    fun scansInitConstructorsAccessorsAndTopLevelRouteLambdas() {
        val code = """
            package demo
            import java.io.InputStream
            import java.util.zip.GZIPInputStream
            class Holder(raw: InputStream, apiKey: String, expected: String) {
                init {
                    GZIPInputStream(raw).readBytes()
                }
                constructor(a: String, b: String) : this(InputStream.nullInputStream(), a, b) {
                    val ok = a == expected
                }
                val leaked: Boolean
                    get() = apiKey == expected
            }
            val module: Application.() -> Unit = {
                routing {
                    get("/go") {
                        val next = call.request.queryParameters["next"] ?: "/"
                        call.respondRedirect(next)
                    }
                    get("/hi") {
                        val name = call.parameters["name"] ?: ""
                        call.respondText("<p>${'$'}name</p>", ContentType.Text.Html)
                    }
                    get("/secret") {
                        call.respond(mapOf("passwordHash" to hash))
                    }
                    get("/load") {
                        val cls = call.parameters["plugin"] ?: return@get
                        Class.forName(cls)
                    }
                }
            }
        """.trimIndent()
        val src = KotlinSource.parse("src/main/kotlin/App.kt", code)
        val findings = Analyzer.analyze(src, RuleRegistry.forProfile(Profile.SERVICE))
        val hitRules = findings.map(Finding::rule).toSet()
        for (expectedRule in listOf("bounded-read", "secret-compare", "redirect-target", "server-html", "secret-answer", "code-from-input")) {
            assertTrue(expectedRule in hitRules, "Expected $expectedRule in $hitRules (all=$findings)")
        }
    }

    // --- Finding #8: Comments & unrelated code cannot silence checks ---
    @Test
    fun commentsAndUnrelatedCallsDoNotSilenceChecks() {
        val bounded = """
            package demo
            import java.io.InputStream
            import java.util.zip.GZIPInputStream
            fun unpack(raw: InputStream): ByteArray {
                /* no limit here */
                return GZIPInputStream(raw).readBytes()
            }
        """.trimIndent()
        assertEquals(1, runRule("bounded-read", bounded).size)

        val redirect = """
            package demo
            suspend fun go(call: Any) {
                /* ALLOWED_HOSTS check TODO */
                val next = call.request.queryParameters["next"] ?: "/"
                call.respondRedirect(next)
            }
        """.trimIndent()
        assertEquals(1, runRule("redirect-target", redirect).size)

        val token = """
            package demo
            fun readSub(token: String, sig: java.security.Signature, b: ByteArray): String {
                sig.verify(b)
                return JWT.decode(token).subject
            }
        """.trimIndent()
        assertEquals(1, runRule("token-check", token).size)

        val ws = """
            package demo
            fun routes() {
                webSocket("/chat") {
                    // origin in == allowlist someday
                    for (frame in incoming) {}
                }
            }
        """.trimIndent()
        assertEquals(1, runRule("websocket-origin", ws).size)

        val mobile = """
            package demo
            // TODO: migrate to Tink later
            val TOKEN_KEY = stringPreferencesKey("auth_token")
        """.trimIndent()
        assertEquals(1, runRule("mobile-insecure-storage", mobile).size)

        val corsNoSpaces = """
            package demo
            fun configureCors() {
                allowCredentials=true
                anyHost()
            }
        """.trimIndent()
        assertEquals(1, runRule("known-origin", corsNoSpaces).size)
    }

    // --- Finding #9: False positives on idiomatic Kotlin + root-node descendants ---
    @Test
    fun idiomaticKotlinHasNoFalsePositivesAndSingleExprRootWorks() {
        val nonceAlsoAndDecrypt = """
            package demo
            import java.security.SecureRandom
            import javax.crypto.Cipher
            import javax.crypto.spec.GCMParameterSpec
            fun encryptGood(cipher: Cipher, key: java.security.Key) {
                val nonce = ByteArray(12).also { SecureRandom().nextBytes(it) }
                cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
            }
            fun codec(key: java.security.Key, iv: ByteArray) {
                val dec: () -> Unit = {
                    val c = Cipher.getInstance("AES/GCM/NoPadding")
                    c.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
                }
            }
        """.trimIndent()
        assertTrue(runRule("cipher-nonce", nonceAlsoAndDecrypt).isEmpty(), "Expected clean cipher-nonce")

        val singleExprTest = """
            package demo
            import org.junit.jupiter.api.Test
            import org.junit.jupiter.api.Assertions.assertEquals
            class VmTest {
                @Test fun topicMatches() = assertEquals(expected, vm.topicId)
            }
        """.trimIndent()
        assertTrue(runRule("failable-tests", singleExprTest, "src/test/kotlin/VmTest.kt").isEmpty())

        val exprBodyBridge = """
            package demo
            class MyBridge : HybridStoreSpec() {
                override fun load(): String = runBlocking { fetch() }
            }
        """.trimIndent()
        assertEquals(1, runRule("native-bridge-sync-blocking", exprBodyBridge).size)

        val nonSecurityPredicates = """
            package demo
            fun isDarkTheme(c: Config?): Boolean = c?.dark ?: true
            fun isClosed(): Boolean = try { checkState() } catch (e: Exception) { true }
        """.trimIndent()
        assertTrue(runRule("fail-open", nonSecurityPredicates).isEmpty())

        val roomWithTx = """
            package demo
            import androidx.room.withTransaction
            suspend fun save(db: AppDatabase) {
                db.withTransaction {
                    db.query("SELECT id FROM users")
                }
            }
        """.trimIndent()
        assertTrue(runRule("transaction-handle", roomWithTx).isEmpty())

        val loginResult = """
            package demo
            suspend fun signIn(call: Any, service: Any, name: String, password: String) {
                call.respond(service.login(name, password))
            }
        """.trimIndent()
        assertTrue(runRule("secret-answer", loginResult).isEmpty())

        val safeTemplateRedirect = """
            package demo
            suspend fun order(call: Any) {
                val id = call.parameters["id"] ?: return
                call.respondRedirect("/orders/${'$'}id")
            }
        """.trimIndent()
        assertTrue(runRule("redirect-target", safeTemplateRedirect).isEmpty())

        val lexerTokenCompare = """
            package demo
            fun isEnd(token: Token): Boolean = token == Token.EOF
        """.trimIndent()
        assertTrue(runRule("secret-compare", lexerTokenCompare).isEmpty())
    }

    // --- Finding #10: All 4 mobile/native rules bypasses & FPs ---
    @Test
    fun mobileInsecureStorageBypassesAndFalsePositives() {
        val bad = """
            package demo
            const val AUTH_KEY = "auth_token"
            fun saveConst(prefs: SharedPreferences, v: String) {
                prefs.edit().putString(AUTH_KEY, v).apply()
            }
            suspend fun saveUpdateData(dataStore: Any, secret: String) {
                dataStore.updateData { prefs ->
                    prefs.toMutablePreferences().apply {
                        set(AUTH_KEY, secret)
                    }
                }
            }
        """.trimIndent()
        assertEquals(2, runRule("mobile-insecure-storage", bad).size)

        val good = """
            package demo
            fun bundleAndClear(bundle: Bundle, prefs: SharedPreferences) {
                bundle.putString("auth_token", "x")
                prefs.edit().putString("auth_token", null).apply()
            }
        """.trimIndent()
        assertTrue(runRule("mobile-insecure-storage", good).isEmpty())
    }

    @Test
    fun androidRunBlockingBypassesAndFalsePositives() {
        val bad = """
            package demo
            class DetailFragment : BaseFragment() {
                fun load() { runBlocking { fetch() } }
            }
            class Helper {
                val click = object : View.OnClickListener {
                    override fun onClick(v: View) { runBlocking { fetch() } }
                }
                fun postMain() {
                    Handler(Looper.getMainLooper()).post { runBlocking { fetch() } }
                }
            }
        """.trimIndent()
        assertEquals(3, runRule("android-runblocking-on-main", bad).size)

        val good = """
            package demo
            class DetailActivity : AppCompatActivity() {
                fun load(scope: CoroutineScope, executor: java.util.concurrent.Executor) {
                    scope.launch(Dispatchers.IO) { runBlocking { fetch() } }
                    thread { runBlocking { fetch() } }
                    executor.execute { runBlocking { fetch() } }
                }
            }
        """.trimIndent()
        assertTrue(runRule("android-runblocking-on-main", good).isEmpty())
    }

    @Test
    fun nativeBridgeSyncBlockingBypassesAndFalsePositives() {
        val bad = """
            package demo
            class TurboMod : NativeStorageSpec() {
                @ReactMethod(true)
                fun syncPositional(): String = File("/tmp/a").readLines().joinToString()
                override fun readDirect(): String = readHelper()
                private fun readHelper(): String = File("/tmp/b").readText()
            }
            class ExpoMod : Module() {
                override fun definition() = ModuleDefinition {
                    Property("cfg") {
                        File("/tmp/c").readText()
                    }
                    Function("viaHelper") {
                        syncHelper()
                    }
                }
                private fun syncHelper(): String = File("/tmp/d").readText()
            }
        """.trimIndent()
        assertEquals(4, runRule("native-bridge-sync-blocking", bad).size)

        val good = """
            package demo
            class BridgeMod : HybridStoreSpec() {
                override fun fetch() = Promise.async { File("/tmp/a").readText() }
                override fun trigger(scope: CoroutineScope): Unit {
                    scope.launch(Dispatchers.IO) { File("/tmp/b").readText() }
                }
            }
        """.trimIndent()
        assertTrue(runRule("native-bridge-sync-blocking", good).isEmpty())
    }

    @Test
    fun nativeBridgeActivityLeakBypassesAndFalsePositives() {
        val bad = """
            package demo
            object Holder {
                var main: MainActivity? = null
                var root: View? = null
                val activities: MutableList<Activity> = mutableListOf()
            }
        """.trimIndent()
        assertEquals(3, runRule("native-bridge-activity-leak", bad).size)

        val good = """
            package demo
            object Constants {
                const val KEY = "currentActivity"
            }
            fun makeListener(act: Activity): Runnable = object : Runnable {
                val target: Activity = act
                override fun run() = Unit
            }
        """.trimIndent()
        assertTrue(runRule("native-bridge-activity-leak", good).isEmpty())
    }
}
