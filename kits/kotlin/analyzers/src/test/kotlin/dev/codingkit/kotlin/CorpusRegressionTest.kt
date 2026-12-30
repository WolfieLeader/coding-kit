package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.PrintWriter
import java.io.StringWriter
import java.nio.file.Files
import java.nio.file.Path

/** Shapes that public Kotlin projects use, each beside the nearest code that must stay reported. */
class CorpusRegressionTest {
    // --- test-clock ---

    private fun clockTest(body: String) = "class ClockTest {\n@Test fun waits() = runBlocking {\n$body\n}\n}"

    @Test
    fun aDelayThatTakesOnlyALambdaIsConfiguration() {
        silentEach(
            "test-clock",
            "collects" to clockTest("install(Retry) { delay { delays.add(it) } }"),
            "empty" to clockTest("install(Retry) { delay { } }"),
            "in parentheses" to clockTest("install(Retry) { delay({ delays.add(it) }) }"),
        )
        flagsEach(
            "test-clock",
            "number" to clockTest("delay(200)"),
            "duration" to clockTest("delay(200.milliseconds)"),
            "named duration" to clockTest("delay(duration = refreshRate * 10)"),
            "duration and lambda" to clockTest("delay(200) { }"),
            "sleep in the lambda" to clockTest("install(Retry) { delay { Thread.sleep(it) } }"),
        )
    }

    @Test
    fun aLoopThatWaitsForAStateIsPolling() {
        silentEach(
            "test-clock",
            "job" to clockTest("while (!job.isCompleted) delay(100.milliseconds)"),
            "job with sleep" to clockTest("while (!job.isCompleted) { Thread.sleep(100) }"),
            "call" to clockTest("while (client.isStreamActive(id)) delay(100.milliseconds)"),
            "do while" to clockTest("do { delay(10) } while (!server.isReady())"),
            "local flag" to clockTest("var done = false\n while (!done) { delay(10); done = check() }"),
            "size" to clockTest("while (events.size < 3) delay(10)"),
            "job of another scope" to clockTest("while (worker.coroutineContext.isActive) delay(10)"),
            "compared with true" to clockTest("while (job?.isActive == true) delay(10)"),
            "size against a constant" to clockTest("val wanted = 3\n while (events.size < wanted) delay(10)"),
            "another job" to clockTest("while (job.isActive) delay(10)"),
            "count that others raise" to clockTest("while (count.get() < 5) delay(10)"),
            "state or deadline" to clockTest("while (!job.isCompleted && System.nanoTime() < end) delay(10)"),
            "state or attempts" to clockTest("var i = 0\n while (i < 10 && !job.isCompleted) { delay(10); i++ }"),
        )
    }

    @Test
    fun aLoopThatOnlyCountsOrReadsTheClockIsASleep() {
        flagsEach(
            "test-clock",
            "forever" to clockTest("while (true) delay(10)"),
            "own coroutine" to clockTest("while (isActive) delay(10)"),
            "own coroutine by this" to clockTest("while (this.isActive) delay(10)"),
            "own coroutine by label" to clockTest("while (this@runBlocking.isActive) delay(10)"),
            "own coroutine by context" to clockTest("while (coroutineContext.isActive) delay(10)"),
            "own coroutine by current context" to clockTest("while (currentCoroutineContext().isActive) delay(10)"),
            "for" to clockTest("for (i in 1..5) delay(10)"),
            "repeat" to clockTest("repeat(5) { delay(10) }"),
            "counter" to clockTest("var i = 0\n while (i < 5) { delay(10); i++ }"),
            "counter in the condition" to clockTest("var i = 0\n while (i++ < events.size) delay(10)"),
            "counter with +=" to clockTest("var waited = 0\n while (waited < limit) { delay(10); waited += 10 }"),
            "counter with a sum" to clockTest("var i = 0\n while (i < 5) { delay(10); i = i + 1 }"),
            "atomic counter" to clockTest("while (count.value < 5) { delay(10); count.value += 1 }"),
            "deadline" to clockTest("while (System.currentTimeMillis() < end) delay(10)"),
            "time mark" to clockTest("while (start.elapsedNow() < 2.seconds) delay(10)"),
            "clock" to clockTest("while (clock.millis() < end) delay(10)"),
            "date" to clockTest("while (Date().time < end) delay(10)"),
            "stopwatch" to clockTest("while (stopwatch.elapsed() < limit) delay(10)"),
            "stopwatch with a unit" to clockTest("while (stopwatch.elapsed(TimeUnit.SECONDS) < 2) delay(10)"),
            "counter behind the step" to clockTest("var i = 0\n while (i < 5) { delay(10); i = 1 + i }"),
            "counter with inc" to clockTest("var i = 0\n while (i < 5) { delay(10); i = i.inc() }"),
            "atomic increment" to clockTest("while (count.get() < 5) { delay(10); count.incrementAndGet() }"),
            "atomic increment in the condition" to clockTest("while (count.getAndIncrement() < 5) delay(10)"),
            "own coroutine's job" to clockTest("while (coroutineContext.job.isActive) delay(10)"),
            "own coroutine's context by this" to clockTest("while (this.coroutineContext.isActive) delay(10)"),
            "own coroutine's job by key" to clockTest("while (coroutineContext[Job]?.isActive == true) delay(10)"),
            "counter with plus" to clockTest("var i = 0\n while (i < 5) { delay(10); i = i.plus(1) }"),
            "calendar" to clockTest("while (Calendar.getInstance().timeInMillis < end) delay(10)"),
            "stopwatch in millis" to clockTest("while (watch.elapsedMillis() < 50) delay(10)"),
            "constant" to clockTest("val always = true\n while (always) delay(10)"),
            "constant of the file" to clockTest("while (!NEVER) delay(10)") + "\nprivate const val NEVER = false",
            "counter or state" to clockTest("var i = 0\n while (i < 5 || !job.isCompleted) { delay(10); i++ }"),
            "after the loop" to clockTest("while (!job.isCompleted) { yield() }\n delay(100)"),
        )
    }

    // --- suppress ---

    private fun suppresses(path: String, id: String = "CAST_NEVER_SUCCEEDS"): Boolean =
        Analyzer.analyze(KotlinSource.parse(path, "package demo\n@Suppress(\"$id\")\nfun a() = Unit\n"), emptyList())
            .none { it.rule == "suppress" }

    @Test
    fun interopSourceSetsMaySilenceTheCastWarning() {
        val open = listOf(
            "darwinMain", "appleMain", "iosMain", "iosArm64Main", "iosSimulatorArm64Main", "macosMain", "macosArm64Main",
            "nativeMain", "linuxX64Main", "mingwX64Main", "androidNativeArm64Main", "jsMain", "wasmJsMain", "webMain",
        ).map { "shared/src/$it/kotlin/demo/App.kt" } + listOf(
            "src/iosMain/kotlin/App.kt",
            "src/mobile/shared/src/iosMain/kotlin/App.kt",
            "io/darwin/src/io/demo/App.kt",
            "client/js/src/App.kt",
            "client/wasmJs/src/demo/App.kt",
        )
        assertEquals(emptyList<String>(), open.filterNot(::suppresses), "these need interop casts")
        assertTrue(!suppresses("src/iosMain/kotlin/App.kt", "UnsafeCast"), "every other locked rule stays locked")
        assertTrue(!suppresses("src/iosMain/kotlin/App.kt", "warnings"), "a blanket stays locked")
        assertTrue(!suppresses("src/iosMain/kotlin/App.kt", "detekt:potential-bugs"), "a rule set stays locked")
    }

    @Test
    fun jvmAndCommonCodeMayNotSilenceTheCastWarning() {
        val locked = listOf(
            "App.kt",
            "src/main/kotlin/App.kt",
            "src/commonMain/kotlin/App.kt",
            "src/jvmMain/kotlin/App.kt",
            "src/androidMain/kotlin/App.kt",
            "src/jsAndJvmMain/kotlin/App.kt",
            "src/main/kotlin/iosMain/App.kt",
            "src/main/kotlin/demo/js/src/App.kt",
            "src/main/kotlin/src/iosMain/kotlin/App.kt",
            "js/src/main/kotlin/App.kt",
            "ios/src/androidMain/kotlin/App.kt",
            "js/src/release/java/App.kt",
            "io/common/src/App.kt",
            "io/jvmAndPosix/src/App.kt",
        )
        assertEquals(emptyList<String>(), locked.filter(::suppresses), "JVM code compiles from these")
    }

    // --- token-check ---

    @Test
    fun aLaterVerifyOfTheTokenCounts() {
        silentEach(
            "token-check",
            "decoded value" to "fun a(token: String) { val jwt = JWT.decode(token)\n verifyJwtToken(jwt) }",
            "decoded in try" to """
                fun a(token: String) {
                    val jwt = try { JWT.decode(token) } catch (e: JWTDecodeException) { reject(e) }
                    val verified = verifyJwtToken(token = raw, jwt = jwt, audience = null)
                }
            """,
            "raw token" to "fun a(token: String) { val kid = JWT.decode(token).keyId\n keys.verifySignature(token, kid) }",
            "elvis" to "fun a(raw: Any) { val jwt = (JWT.decode(raw.text) ?: return)\n verifyToken(jwt) }",
            "receiver" to "fun a(token: String) { val jwt = SignedJWT.parse(token)\n check(jwt.verify(key)) }",
            "extension" to "fun a(token: String) { val jwt = JWT.decode(token)\n check(jwt.verifySignature(key)) }",
        )
        flagsEach(
            "token-check",
            "no verify" to "fun a(token: String) = JWT.decode(token).subject",
            "verify of something else" to "fun a(token: String, b: String) { val jwt = JWT.decode(token)\n verifyToken(b) }",
            "another signature" to "fun a(token: String) { sig.verify(b)\n use(JWT.decode(token).subject) }",
            "another function" to "fun a(token: String) = JWT.decode(token).subject\n fun b(token: String) = verifyToken(token)",
            "a claim of the token" to "fun a(token: String) { val sub = JWT.decode(token).subject\n verifyUser(sub) }",
            "a part of the token" to "fun a(token: String) { val jwt = JWT.decode(token)\n verifyEmail(jwt.email) }",
            "claims only" to "fun a(token: String) { val jwt = JWT.decode(token)\n verifyAudience(jwt) }",
            "expiry only" to "fun a(token: String) { val jwt = JWT.decode(token)\n jwt.verifyExpiration(now) }",
            "earlier verify" to "fun a(token: String) { verifyToken(token)\n token = next()\n use(JWT.decode(token).subject) }",
            "ignored result" to "fun a(token: String) { val jwt = SignedJWT.parse(token)\n jwt.verify(key)\n use(jwt.subject) }",
            "mock" to "fun a(token: String) { val jwt = JWT.decode(token)\n verify { load(jwt) } }",
        )
    }

    @Test
    fun multiplatformTestFoldersHoldTestCode() {
        val tests = listOf("jvm/test/demo/Keys.kt", "common/test/Keys.kt", "posix/test/Keys.kt")
        assertEquals(emptyList<String>(), tests.filterNot(::isTestPath), "these are test folders")
        val production = listOf(
            "src/main/kotlin/demo/common/test/Keys.kt",
            "src/commonMain/kotlin/demo/common/test/Keys.kt",
            "common/src/demo/jvm/test/Keys.kt",
            "app/kotlin/demo/common/test/Keys.kt",
            "server/test/Keys.kt",
            "com/acme/web/test/A.kt",
            "com/acme/common/test/A.kt",
            "jvm/src/demo/Keys.kt",
        )
        assertEquals(emptyList<String>(), production.filter(::isTestPath), "these are production folders")
    }

    // --- secret-compare ---

    @Test
    fun aNullBranchReadsNoSecret() {
        silentEach(
            "secret-compare",
            "null or not" to "fun a(credentials: Any?) = when (credentials) { null -> 1; else -> 2 }",
            "null and a label" to "fun a(token: Token?) = when (token) { null -> 1; Token.EOF -> 2; else -> 3 }",
        )
        flagsEach(
            "secret-compare",
            "literal" to """fun a(token: String?) = when (token) { null -> 1; "s3cret" -> 2; else -> 3 }""",
            "literal beside null" to """fun a(token: String?) = when (token) { null, "s3cret" -> 1; else -> 3 }""",
            "variable" to "fun a(token: String?, stored: String) = when (token) { null -> 1; stored -> 2; else -> 3 }",
            "guard" to "fun a(token: String?, stored: String) = when (token) { null -> 1; else if token == stored -> 2; else -> 3 }",
        )
    }

    // --- File discovery ---

    private fun scan(workingDir: Path, vararg args: String): Pair<Int, String> {
        val out = StringWriter()
        val code = Cli.run(args.toList(), PrintWriter(out), PrintWriter(StringWriter()), workingDir)
        return code to out.toString()
    }

    private fun Path.write(file: String, text: String) {
        val path = resolve(file)
        Files.createDirectories(path.parent)
        Files.writeString(path, text)
    }

    private val template = "package demo\nclass \${name} {{{\n"
    private val weak = "package demo\nfun digest() = java.security.MessageDigest.getInstance(\"MD5\")\n"

    @Test
    fun templatesInResourcesAreNotSource(@TempDir dir: Path) {
        dir.write("build.gradle.kts", "")
        dir.write("src/main/kotlin/App.kt", "package demo\n")
        dir.write("resources/Root.kt", template)
        dir.write("src/main/resources/template/Main.kt", template)
        dir.write("src/test/resources/template/Cities.kt", template)
        dir.write("src/commonMain/resources/Common.kt", template)
        dir.write("src/debug/kotlin/Debug.kt", "package demo\n")
        dir.write("src/debug/resources/Debug.kt", template)
        assertEquals(0 to "", scan(dir, "."))
        assertEquals(0, scan(dir, "src/main").first, "the same holds for a target inside the project")
        assertEquals(2, scan(dir, "src/test/resources/template/Cities.kt").first, "a named file is read")
    }

    @Test
    fun aPackageOrModuleNamedResourcesIsSource(@TempDir dir: Path) {
        dir.write("settings.gradle.kts", "")
        dir.write("resources/build.gradle.kts", "")
        dir.write("nested/build.gradle.kts", "")
        dir.write("nested/resources/resources.gradle.kts", "")
        val files = listOf(
            "resources/src/main/kotlin/Module.kt",
            "nested/resources/src/main/kotlin/OwnBuildFileName.kt",
            "app/src/main/kotlin/demo/resources/Package.kt",
            "app/src/demo/resources/Flat.kt",
            "lib/common/src/demo/resources/Common.kt",
        )
        files.forEach { dir.write(it, weak) }
        val (code, out) = scan(dir, "--rule", "weak-crypto", ".")
        assertEquals(1, code)
        assertEquals(emptyList<String>(), files.filterNot { it in out }, "these files were skipped")
        assertEquals(1, scan(dir, "app/src/main/kotlin/demo").first, "a target above the package")
    }

    @Test
    fun aPlatformFolderMeansTheSameWhateverTheTarget(@TempDir dir: Path) {
        val cast = "package demo\n@Suppress(\"CAST_NEVER_SUCCEEDS\")\nfun a() = Unit\n"
        dir.write("io/build.gradle.kts", "")
        dir.write("io/jvm/test/demo/Keys.kt", weak)
        dir.write("io/darwin/src/demo/Cast.kt", cast)
        dir.write("server/plugins/auth/build.gradle.kts", "")
        dir.write("server/plugins/auth/common/test/demo/Keys.kt", weak)
        assertEquals(0 to "", scan(dir, "."), "modules at any depth")
        for (target in listOf("io", "io/jvm", "io/jvm/test", "io/jvm/test/demo/Keys.kt", "io/darwin", "io/darwin/src/demo/Cast.kt")) {
            assertEquals(0 to "", scan(dir, target), target)
        }
        dir.write("com/acme/web/test/Keys.kt", weak)
        assertEquals(1, scan(dir, "com").first, "a package is no module")
        dir.write("app/build.gradle.kts", "")
        dir.write("app/src/main/kotlin/common/test/Keys.kt", weak)
        for (target in listOf("app", "app/src/main/kotlin/common/test")) {
            assertEquals(1, scan(dir, target).first, "$target holds production code")
        }
    }
}
