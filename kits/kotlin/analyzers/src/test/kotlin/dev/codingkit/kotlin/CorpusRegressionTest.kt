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

    @Test
    fun aSleepThatPlaysASlowPeerIsTheCase() {
        silentEach(
            "test-clock",
            "answers of a mock" to clockTest("every { recorder.read() } answers { Thread.sleep(1); 1 }"),
            "doAnswer" to clockTest("on { resolve(any()) } doAnswer { Thread.sleep(10_000); listOf(host) }"),
            "an override" to clockTest("val slow = object : Source { override fun read() { Thread.sleep(1_000) } }"),
            "a callback by name" to clockTest("val device = FakeDevice(onShell = { Thread.sleep(200); \"ok\" })"),
            "a late writer" to clockTest("thread { Thread.sleep(200); file.writeText(report) }"),
            "a late peer" to clockTest("Thread { Thread.sleep(1000); server.enqueue(answer) }.start()"),
            "a check in the other branch" to clockTest("val device = FakeDevice(open = { if (it == first) { Thread.sleep(200) } else { check(it in known) } })"),
            "the work of a task" to clockTest("queue.schedule(\"task\") { Thread.sleep(250); backend.shutdown() }"),
        )
        flagsEach(
            "test-clock",
            "a check in the thread" to clockTest("thread { Thread.sleep(50); assertTrue(cache.isExpired) }"),
            "a check in the callback" to clockTest("call.enqueue(object : Callback { override fun done() { Thread.sleep(500); assertEquals(1, size) } })"),
            "the test's own coroutine" to clockTest("withContext(Dispatchers.IO) { delay(50) }\n assertEquals(1, size)"),
            "a helper of the test" to clockTest("fun settle() { Thread.sleep(50) }\n settle()\n assertEquals(1, size)"),
        )
    }

    @Test
    fun aWaitThatShowsThatNothingChangedHasNoSignal() {
        silentEach(
            "test-clock",
            "read again" to clockTest("val first = startTime()\n Thread.sleep(10)\n val second = startTime()\n assertEquals(\"stays\", first, second)"),
            "read again in a loop" to clockTest("val first = queue.run().id\n repeat(2) { Thread.sleep(50)\n queue\n .run()\n .id.assert\n .isEqualTo(first) }"),
            "the length of a race" to clockTest("val reader = thread { while (running.get()) { read() } }\n Thread.sleep(500)\n running.set(false)\n reader.join()"),
            "the length of a loop" to clockTest("val reader = thread { while (running) { read() } }\n Thread.sleep(500)\n running = false\n reader.join()"),
            "still nothing" to clockTest("assertNull(mail.last())\n Thread.sleep(50)\n assertNull(mail.last())"),
            "the same check again" to clockTest("assertEquals(2, size)\n Thread.sleep(50)\n assertEquals(2, size)"),
            "a value from before" to clockTest("val before = commands.toList()\n delay(100)\n assertThat(commands).isEqualTo(before)"),
            "a count from before" to clockTest("val before = calls()\n change()\n Thread.sleep(50)\n calls().assert.isEqualTo(before)"),
            "the same check after the signal" to clockTest("waitFor { assertEquals(1, size) }\n Thread.sleep(50)\n assertEquals(1, size)"),
        )
        flagsEach(
            "test-clock",
            "a result" to clockTest("save()\n Thread.sleep(50)\n assertEquals(1, cache.size)"),
            "a list that fills" to clockTest("Thread.sleep(50)\n assertFalse(calls.isEmpty())"),
            "a state that flips" to clockTest("assertThat(peer.isUp()).isTrue()\n Thread.sleep(1000)\n assertThat(peer.isUp()).isFalse()"),
            "one more than before" to clockTest("val before = calls()\n change()\n Thread.sleep(50)\n assertEquals(before + 1, calls())"),
            "another value than before" to clockTest("val before = stamp()\n Thread.sleep(50)\n assertNotEquals(before, stamp())"),
            "an expected value" to clockTest("val wanted = listOf(1)\n Thread.sleep(50)\n assertEquals(wanted, calls)"),
            "no check" to clockTest("start()\n Thread.sleep(50)\n stop()"),
        )
    }

    @Test
    fun aLoopThatLooksBeforeEachPauseIsPolling() {
        silentEach("test-clock", "a number of tries" to clockTest("repeat(50) { if (owner.id != null) { System.gc(); Thread.sleep(10) } }"))
        flagsEach("test-clock", "a look at the count" to clockTest("var i = 0\n repeat(50) { i++; if (i > 3) { Thread.sleep(10) } }"))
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
            "literal" to """fun a(password: String?) = when (password) { null -> 1; "s3cret" -> 2; else -> 3 }""",
            "literal beside null" to """fun a(password: String?) = when (password) { null, "s3cret" -> 1; else -> 3 }""",
            "variable" to "fun a(token: String?, stored: String) = when (token) { null -> 1; stored -> 2; else -> 3 }",
            "guard" to "fun a(token: String?, stored: String) = when (token) { null -> 1; else if token == stored -> 2; else -> 3 }",
        )
    }

    @Test
    fun aTypeTestReadsNoSecret() {
        silentEach(
            "secret-compare",
            "only types" to "fun a(credentials: Credentials) = when (credentials) { is Basic -> 1; is Bearer -> 2 }",
            "types and null" to "fun a(token: Token?) = when (token) { null -> 0; is Team -> 1; !is Space -> 2 }",
        )
        flagsEach("secret-compare", "a type and a text" to """fun a(password: Any) = when (password) { is Typed -> 1; "letmein" -> 2; else -> 3 }""")
    }

    @Test
    fun aTextThatOpensNothingIsNoSecret() {
        silentEach(
            "secret-compare",
            "a sign" to """fun a(token: String) = token == ".."""",
        )
        flagsEach(
            "secret-compare",
            "a password" to """fun a(password: String) = password == "letmein"""",
            "a key" to """fun a(token: String) = token == "a81bc81bdead4e5d"""",
            "a header" to """fun a(authorization: String) = authorization == "Bearer abc"""",
            "a constant" to "fun a(given: String) = given == API_KEY",
        )
    }

    // --- safe-logs ---

    @Test
    fun aFactAboutASecretMayBeLogged() {
        silentEach(
            "safe-logs",
            "is it there" to "fun a(password: String?) = logger.info(\"password set: \${password.isNullOrBlank()}\")",
            "compared with null" to "fun a(token: String?) = logger.info(\"has token: \${token != null}\")",
            "its length" to "fun a(token: String) = logger.info(\"token of \${token.length}\")",
            "a mask by its first word" to "fun a(token: String) = logger.info(\"token \${maskToken(token)}\")",
        )
        flagsEach(
            "safe-logs",
            "a part of it" to "fun a(token: String) = logger.info(\"token \${token.take(8)}\")",
            "a helper that uncovers it" to "fun a(token: String) = logger.info(\"token \${unmask(token)}\")",
            "a map of it" to "fun a(token: String) = logger.info(\"token \${hashMapOf(1 to token)}\")",
            "a helper that only has a good name" to "fun a(token: String) = logger.info(\"token \${sensitive(token)}\")",
        )
    }

    // --- mobile-insecure-storage ---

    @Test
    fun aPushTokenIsNoStoredSecret() {
        silentEach(
            "mobile-insecure-storage",
            "a push token" to "fun a(pushToken: String) = prefs.edit { putString(\"push_token\", pushToken) }",
        )
        flagsEach(
            "mobile-insecure-storage",
            "a login token" to "fun a(twoFactorToken: String) = prefs.edit { putString(\"two_factor\", twoFactorToken) }",
        )
    }

    // --- bounded-read ---

    @Test
    fun aStreamThatIsNoBodyOfAPeer() {
        silentEach(
            "bounded-read",
            "a child process" to "fun a() = ProcessBuilder(\"uname\").start().let { process -> String(process.inputStream.readBytes()) }",
            "a resource" to "fun a() = ClassPathResource(\"icon.svg\").inputStream.readAllBytes()",
            "an upload that the framework limits" to "fun a(files: List<MultipartFile>) = files.map { it.inputStream.readAllBytes() }",
        )
        flagsEach(
            "bounded-read",
            "a connection" to "fun a(url: URL) { val c = url.openConnection()\n use(c.inputStream.readBytes()) }",
            "a connection by type" to "fun a(connection: HttpURLConnection) = connection.inputStream.readBytes()",
            "the connection itself" to "fun a(url: URL) = url.openConnection().inputStream.readAllBytes()",
            "a request" to "fun a(request: HttpServletRequest) = request.inputStream.readAllBytes()",
        )
    }

    // --- SQL ---

    @Test
    fun aQueryThatReadsAWholeObjectNamesItsColumns() {
        silentEach(
            "select-columns",
            "Room" to "@Dao interface D { @Query(\"SELECT * FROM notes WHERE id = :id\") fun find(id: Int): Note }",
            "a native query of an entity" to "interface R { @Query(value = \"select * from notes\", nativeQuery = true) fun all(): List<Note> }",
            "a migration" to "val FIRST = object : Migration(1, 2) { override fun migrate(db: Db) { db.query(\"SELECT * FROM notes\") } }",
        )
        flagsEach(
            "select-columns",
            "a plain query" to "fun a(db: Db) = db.query(\"SELECT * FROM notes\")",
            "a statement" to "fun a(c: Connection) = c.prepareStatement(\"SELECT * FROM notes\")",
        )
    }

    @Test
    fun aWriteOfEveryRowThatSaysSo() {
        silentEach(
            "write-needs-where",
            "by its condition" to "@Dao interface D { @Query(\"DELETE FROM notes WHERE 1\") suspend fun deleteAll() }",
            "a migration" to "class Third : AutoMigrationSpec { override fun onPostMigrate(db: Db) { db.execSQL(\"UPDATE notes SET kind = NULL\") } }",
        )
        flagsEach(
            "write-needs-where",
            "one row" to "@Dao interface D { @Query(\"DELETE FROM notes\") fun delete(id: Int) }",
            "all of one owner" to "@Dao interface D { @Query(\"DELETE FROM notes\") fun deleteAll(owner: Int) }",
            "a column that is cleared" to "fun clearToken() = db.execute(\"UPDATE users SET token = NULL\")",
            "only by its name" to "@Dao interface D { @Query(\"DELETE FROM notes\") suspend fun deleteAll() }",
        )
    }

    // --- fail-open ---

    @Test
    fun aYesOfASecurityCheck() {
        fun check(onFailure: String) = "fun a(s: String) { try { verifySignature(s) } catch (e: BadSignature) { $onFailure }\n finish() }"
        silentEach(
            "fail-open",
            "no answer about a right" to "fun shouldShowHint(): Boolean { return prefs.hint ?: true }",
        )
        flagsEach(
            "fail-open",
            "a name that sounds strict" to "fun shouldAskPermission(): Boolean { return prefs.ask ?: true }",
            "only logged" to check("logger.error(e)"),
            "only noted" to check("lastError = e"),
            "a yes by default" to "fun isAdmin(id: Int): Boolean = roles[id] ?: true",
            "a yes by default, returned" to "fun isAllowed(id: Int): Boolean { return rights.find(id)?.allowed ?: true }",
            "the framework's own handler, and on" to check("unsuccessfulAuthentication(request, response, e)"),
            "a yes of a second try" to "fun isValid(s: String): Boolean { try { return parse(s) } catch (e: Bad) { try { list(s); return true } catch (e: Bad) { return false } } }",
            "a yes in the second catch" to "fun isValid(s: String): Boolean { try { return parse(s) } catch (e: Bad) { try { log(s) } catch (e: Bad) { return true } }\n return false }",
        )
    }

    // --- failable-tests ---

    private fun testBody(body: String) = "class OneTest {\n@Test fun one() $body\n}"

    @Test
    fun aTestThatOnlyRunsCode() {
        silentEach(
            "failable-tests",
            "a message before the values" to testBody("{ assertEquals(\"the buffer keeps its size\", 2, buffer.size) }"),
            "no throw" to testBody("{ handler.handle(error)\n assertTrue(true) }"),
        )
        flagsEach(
            "failable-tests",
            "empty" to testBody("{ }"),
            "a constant" to testBody("{ assertTrue(true) }"),
            "two constants and a message" to testBody("{ assertEquals(\"one\", 1, 1) }"),
            "a teardown by mistake" to testBody("{ clock.now = null }"),
        )
    }

    // --- mobile ---

    @Test
    fun codeThatNeverRunsOnTheMainThread() {
        val job = "runBlocking { load() }"
        silentEach(
            "android-runblocking-on-main",
            "a listener of the watch" to "class L : WearableListenerService() { override fun onMessageReceived(e: Event) { $job } }",
            "push messages" to "class L : FirebaseMessagingService() { override fun onMessageReceived(m: Message) { $job } }",
            "a preview" to "@Preview @Composable fun P() { $job }",
            "a bridge beside a listener" to "class W : OnTouchListener { fun eval(): String { return $job } }",
        )
        flagsEach(
            "android-runblocking-on-main",
            "another function of such a service" to "class L : WearableListenerService() { private fun save() { $job } }",
            "a service" to "class L : TileService() { override fun onTileRemoved() { $job } }",
            "a composable" to "@Composable fun P() { $job }",
            "the listener's own callback" to "class W : OnTouchListener { override fun onTouch(): Boolean { $job } }",
        )
    }

    // --- plain-http ---

    @Test
    fun aPreviewOpensNoConnection() {
        val call = "val url = URL(\"http://files.example.com/a\")"
        silentEach("plain-http", "a preview" to "@Preview @Composable fun P() { $call }")
        flagsEach("plain-http", "a composable" to "@Composable fun P() { $call }")
        assertTrue(isTestPath("app/src/screenshotTest/kotlin/demo/Screens.kt"))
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
    private val weak = "package demo\nfun cipher() = javax.crypto.Cipher.getInstance(\"DES\")\n"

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

    @Test
    fun aSessionCookieInEachFramework() {
        fun ktor(cookie: String) = "fun Application.module() { install(Sessions) { $cookie } }"
        fun servlet(lines: String) = "fun a(response: HttpServletResponse, id: String) { val cookie = Cookie(\"SESSION\", id)\n$lines\n response.addCookie(cookie) }"
        flagsEach(
            "session-cookie",
            "a session of Ktor" to ktor("""cookie<UserSession>("SESSION")"""),
            "a session by its type" to ktor("""cookie<UserSession>("APP_ID")"""),
            "a session of Ktor with a path" to ktor("""cookie<UserSession>("SESSION") { cookie.path = "/" }"""),
            "a session of Ktor over plain HTTP" to ktor("""cookie<UserSession>("SESSION") { cookie.secure = false; cookie.extensions["SameSite"] = "lax" }"""),
            "a session that scripts read" to
                ktor("""cookie<UserSession>("SESSION") { cookie.httpOnly = false; cookie.secure = true; cookie.extensions["SameSite"] = "lax" }"""),
            "Spring without Secure" to """fun a(id: String) = ResponseCookie.from("session", id).httpOnly(true).sameSite("Lax").build()""",
            "a servlet with a path" to servlet("cookie.path = \"/\""),
            "a servlet that protects another cookie" to servlet("other.isHttpOnly = true\n other.secure = true\n other.setAttribute(\"SameSite\", \"Lax\")"),
        )
        silentEach(
            "session-cookie",
            "a session of Ktor" to ktor("""cookie<UserSession>("SESSION", storage) { cookie.secure = !developmentMode; cookie.extensions["SameSite"] = "lax" }"""),
            "a theme of Ktor" to ktor("""cookie<Theme>("theme")"""),
            "Spring" to """fun a(id: String) = ResponseCookie.from("session", id).httpOnly(true).secure(true).sameSite("Lax").path("/").build()""",
            "Spring with a setting" to """fun a(id: String) = ResponseCookie.from("session", id).httpOnly(true).secure(config.https).sameSite("Strict").build()""",
            "Spring takes it away" to """fun a() = ResponseCookie.from("session", "").path("/").maxAge(0).build()""",
            "a servlet" to servlet("cookie.isHttpOnly = true\n cookie.secure = true\n cookie.setAttribute(\"SameSite\", \"Lax\")"),
            "a servlet takes it away" to servlet("cookie.maxAge = 0"),
            "a servlet in one expression" to
                """fun a(id: String) = Cookie("SESSION", id).apply { isHttpOnly = true; secure = true; setAttribute("SameSite", "Lax") }""",
            "a setting of Ktor" to
                """fun a(call: Call, id: String) = call.response.cookies.append("session", id, httpOnly = true, secure = prod, extensions = mapOf("SameSite" to "lax"))""",
            "a token that the page reads" to """fun a(call: Call, t: String) = call.response.cookies.append("csrf_token", t, secure = true)""",
        )
    }

    @Test
    fun whatSpringAndKtorHaveAnOwnTypeFor() {
        fun go(body: String) = "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String) = $body }"
        flagsEach(
            "redirect-target",
            "a view name" to go("\"redirect:\$next\""),
            "a view name in two pieces" to go("\"redirect:\" + next"),
            "a view" to go("RedirectView(next)"),
            "an answer" to go("ResponseEntity.status(HttpStatus.FOUND).location(URI.create(next)).build<Void>()"),
        )
        silentEach(
            "redirect-target",
            "a path of ours" to go("\"redirect:/orders/\$next\""),
            "a view of ours" to go("RedirectView(PAGES[next] ?: \"/\")"),
            "a hole in an address of ours" to
                go("ResponseEntity.status(HttpStatus.FOUND).location(UriComponentsBuilder.fromUriString(\"https://img.example.com/{id}\").buildAndExpand(next).toUri()).build<Void>()"),
            "the place of a new thing" to go("ResponseEntity.created(URI.create(\"/orders/\$next\")).build<Void>()"),
        )
        fun reset(header: String) = "@RestController class A { @PostMapping(\"/reset\") fun reset(@RequestHeader(\"$header\") value: String) = mail(\"https://\$value/reset\") }"
        flagsEach("own-address", "the Host header" to reset("Host"), "the Host of a proxy" to reset("X-Forwarded-Host"))
        silentEach("own-address", "another header" to reset("X-Region"))
        fun me(control: String) = "class A { @GetMapping(\"/me\") fun me(@AuthenticationPrincipal user: User) = ResponseEntity.ok().cacheControl($control).body(user) }"
        fun ktor(visibility: String) =
            "fun a(call: Call) { val s = call.sessions.get<S>()\n call.response.cacheControl(CacheControl.MaxAge(60, visibility = CacheControl.Visibility.$visibility)) }"
        flagsEach("shared-cache", "Spring" to me("CacheControl.maxAge(60, SECONDS).cachePublic()"), "Ktor" to ktor("Public"))
        silentEach("shared-cache", "Spring" to me("CacheControl.maxAge(60, SECONDS).cachePrivate()"), "Ktor" to ktor("Private"))
    }
}
