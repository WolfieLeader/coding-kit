package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.PrintWriter
import java.io.StringWriter
import java.nio.file.Files
import java.nio.file.Path

/** Each case is a real bypass or false report: `flags` counts the findings, `silent` expects none. */
class GuardAndScopeRegressionTest {
    private fun flags(rule: String, count: Int, code: String) {
        val found = findings(rule, code)
        assertEquals(count, found.size, "$rule on:\n${code.trimIndent()}\nfound: $found")
    }

    private fun silent(rule: String, code: String) = flags(rule, 0, code)

    // --- Locked @Suppress ---

    private fun suppressed(id: String): Boolean {
        val source = KotlinSource.parse("src/main/kotlin/App.kt", "package demo\n@Suppress(\"$id\")\nfun a() = Unit\n")
        return Analyzer.analyze(source, emptyList()).any { it.rule == "suppress" }
    }

    @Test
    fun lockedSuppressReadsEveryPartInAnyCase() {
        val locked = listOf(
            "detekt:potential-bugs:UnsafeCallOnNullableType",
            "potential-bugs:UnsafeCallOnNullableType",
            "potential-bugs.UnsafeCallOnNullableType",
            "detekt.potential-bugs:UnsafeCallOnNullableType",
            "Detekt:UnsafeCallOnNullableType",
            "DETEKT.UnsafeCallOnNullableType",
            "detekt:potential-bugs",
            "Detekt:All",
            "ALL",
            "detekt",
            // detekt's UnsafeCast reads the compiler's own finding, so the compiler's names silence it too.
            "CAST_NEVER_SUCCEEDS",
            "cast_never_succeeds",
            "warnings",
        )
        assertEquals(emptyList<String>(), locked.filterNot(::suppressed), "these silence a locked rule")

        // `UNCHECKED_CAST` is a compiler warning with no other way out under -Werror, and
        // `style:MagicNumber` silences one open rule, not the locked rule set it is in.
        val open = listOf("UNCHECKED_CAST", "unchecked_cast", "UNUSED_PARAMETER", "detekt:style:MagicNumber", "MagicNumber")
        assertEquals(emptyList<String>(), open.filter(::suppressed), "these silence no locked rule")
    }

    // --- secret-compare ---

    @Test
    fun secretCompareReportsConstantsThatAreSecrets() {
        flags(
            "secret-compare",
            7,
            """
            fun a(apiKey: String) = apiKey == Config.API_KEY
            fun b(token: String) = token == BuildConfig.SECRET
            fun c(provided: String) = provided == Config.API_KEY
            fun d(token: String) = token.equals(BuildConfig.SECRET)
            fun e(apiKey: String) = when (apiKey) {
                Config.API_KEY -> true
                else -> false
            }
            fun f(token: String) = Config.ApiToken != token
            fun g(token: String) = token == ApiKey.SECRET
            """,
        )
        silent(
            "secret-compare",
            """
            fun a(token: Token) = token == Token.EOF
            fun b(grantType: GrantType) = grantType == GrantType.REFRESH_TOKEN
            fun c(field: Field) = field == Field.PASSWORD
            fun d(token: Token) = token == Token.PASSWORD
            fun e(tokenType: String) = tokenType == OAuth.ACCESS_TOKEN
            fun f(token: Token) = when (token) {
                Token.EOF, Token.PASSWORD -> true
                else -> false
            }
            """,
        )
    }

    @Test
    fun secretCompareIgnoresFailureReasons() {
        silentEach(
            "secret-compare",
            "sealed cause" to "fun a(causes: List<Any>) = causes.any { it == AuthenticationFailedCause.InvalidCredentials }",
            "error" to "fun a(error: Any) = error == AuthError.INVALID_TOKEN",
            "status" to "fun a(result: Any) = result == LoginStatus.WrongPassword",
            "when over a cause" to
                "fun a(cause: Any) = when (cause) { AuthenticationFailedCause.InvalidCredentials -> 1; else -> 2 }",
            "token of a parser" to "fun a(currentToken: Any) = currentToken == JsonToken.END_OBJECT",
            "settings label" to "fun a(mode: Any) = mode == Settings.DARK",
        )
    }

    @Test
    fun secretCompareReportsAnyMemberOfASecretHolder() {
        flagsEach(
            "secret-compare",
            "Secrets" to "fun a(token: String) = token == Secrets.GITHUB",
            "Secrets first" to "fun a(token: String) = Secrets.GITHUB != token",
            "Config" to "fun a(apiKey: String) = apiKey == Config.GITHUB",
            "nested Secrets" to "fun a(token: String) = token.equals(App.Secrets.Github)",
            "secret-named owner" to "fun a(token: String) = token == ApiKey.GITHUB",
            "when" to "fun a(token: String) = when (token) { Secrets.GITHUB -> true; else -> false }",
            "secret in a variable named status" to "fun a(status: String) = status == Config.API_KEY",
        )
    }

    // --- secret-answer ---

    @Test
    fun emptyTextIsNoCrash() {
        silentEach(
            "secret-answer",
            "respondText" to "suspend fun a(call: Any) = call.respondText(\"\")",
            "respond" to "suspend fun a(call: Any) = call.respond(\"\")",
            "ResponseEntity.ok" to "fun a() = ResponseEntity.ok(\"\")",
            "raw string" to "suspend fun a(call: Any) = call.respondText(\"\"\"\"\"\")",
        )
    }

    @Test
    fun secretAnswerReadsTextTemplates() {
        flags(
            "secret-answer",
            6,
            """
            suspend fun a(call: Any, u: User) = call.respondText("pw ${'$'}{u.password}")
            suspend fun b(call: Any, u: User) = call.respondText("pw ${'$'}{u.password}", ContentType.Text.Plain)
            suspend fun c(call: Any, u: User) = call.respondText("pw " + u.password)
            suspend fun d(call: Any, apiKey: String) = call.respondText("${'$'}apiKey")
            suspend fun e(call: Any, u: User) = call.respondText(${"\"\"\""}{"password":"${'$'}{u.password}"}${"\"\"\""}.trimIndent())
            suspend fun f(call: Any, u: User) = call.respondText { "pw ${'$'}{u.password}" }
            """,
        )
        silent(
            "secret-answer",
            """
            suspend fun a(call: Any, u: User) = call.respondText("Reset the password for ${'$'}{u.email}")
            suspend fun b(call: Any, token: String) = call.respondText(${"\"\"\""}{"token":"${'$'}token"}${"\"\"\""})
            suspend fun c(call: Any, token: String) = call.respondText("<input name=token value=${'$'}token>", ContentType.Text.Html)
            suspend fun d(call: Any, csrfToken: String) = call.respondText("csrf ${'$'}csrfToken")
            suspend fun e(call: Any, s: Any, password: String) = call.respondText("hello ${'$'}{s.login(password)}")
            """,
        )
    }

    // --- Guards protect the value they check, and nothing else ---

    @Test
    fun unrelatedGuardsDoNotHideAnOpenRedirect() {
        flags(
            "redirect-target",
            8,
            """
            suspend fun range(call: Any, n: Int) {
                val next = call.parameters["next"] ?: "/"
                require(n in 1..5)
                call.respondRedirect(next)
            }
            suspend fun otherParam(call: Any) {
                val lang = call.parameters["lang"] ?: "en"
                val next = call.parameters["next"] ?: "/"
                if (lang !in ALLOWED_LANGS) return
                call.respondRedirect(next)
            }
            suspend fun otherMember(call: Any) {
                val form = call.receive<Form>()
                if (form.lang !in ALLOWED_LANGS) return
                call.respondRedirect(form.next)
            }
            suspend fun otherSlashes(call: Any, path: String) {
                val next = call.parameters["next"] ?: "/"
                if (!path.startsWith("/") || path.startsWith("//") || path.any { it == '\\' || it.isISOControl() }) return
                call.respondRedirect(next)
            }
            suspend fun late(call: Any) {
                val next = call.parameters["next"] ?: "/"
                call.respondRedirect(next)
                if (next !in ALLOWED) return
            }
            suspend fun inverted(call: Any) {
                val next = call.parameters["next"] ?: "/"
                if (next in ALLOWED) return
                call.respondRedirect(next)
            }
            suspend fun logOnly(call: Any) {
                val next = call.parameters["next"] ?: "/"
                var bad = false
                if (next !in ALLOWED) bad = true
                call.respondRedirect(next)
            }
            suspend fun otherHelper(call: Any, other: String) {
                val next = call.parameters["next"] ?: "/"
                log(safeRedirect(other))
                call.respondRedirect(next)
            }
            """,
        )
    }

    @Test
    fun realGuardsKeepRedirectsSilent() {
        silent(
            "redirect-target",
            """
            suspend fun hostOfSource(call: Any) {
                val raw = call.parameters["next"] ?: return
                val uri = URI(raw)
                if (uri.host !in ALLOWED_HOSTS) return
                call.respondRedirect(raw)
            }
            suspend fun member(call: Any) {
                val form = call.receive<Form>()
                if (form.next !in ALLOWED) return
                call.respondRedirect(form.next)
            }
            suspend fun required(call: Any) {
                val next = call.parameters["next"] ?: "/"
                require(next in setOf("/home", "/settings"))
                val target = next.trim()
                call.respondRedirect(target)
            }
            suspend fun negated(call: Any) {
                val next = call.parameters["next"] ?: "/"
                if (!(next in config.allowedRedirects)) return
                call.respondRedirect(next)
            }
            suspend fun branch(call: Any) {
                val next = call.parameters["next"] ?: "/"
                if (next in ALLOWED) call.respondRedirect(next) else call.respondRedirect("/")
            }
            suspend fun chosen(call: Any) {
                val next = call.parameters["next"] ?: "/"
                val target = if (next.startsWith("/") && !next.startsWith("//") && next.none { it == '\\' || it.isISOControl() }) next else "/"
                call.respondRedirect(target)
            }
            suspend fun taken(call: Any) {
                val next = call.parameters["next"]?.takeIf { it.startsWith("/") && !it.startsWith("//") && it.none { c -> c == '\\' || c.isISOControl() } } ?: "/"
                call.respondRedirect(next)
            }
            suspend fun named(call: Any) {
                val next = call.parameters["next"] ?: "/"
                val local = next.startsWith("/") && !next.startsWith("//") && next.none { it == '\\' || it.isISOControl() }
                call.respondRedirect(if (local) next else "/")
            }
            suspend fun reset(call: Any) {
                var next = call.parameters["next"] ?: "/"
                if (!next.startsWith("/") || next.startsWith("//") || next.any { it == '\\' || it.isISOControl() }) next = "/"
                call.respondRedirect(next)
            }
            suspend fun whenBranch(call: Any) {
                val next = call.parameters["next"] ?: "/"
                when {
                    !next.startsWith("/") || next.startsWith("//") || next.any { it == '\\' || it.isISOControl() } -> call.respond(400)
                    else -> call.respondRedirect(next)
                }
            }
            suspend fun fixedBranches(call: Any) {
                val n = call.parameters["n"]?.toIntOrNull() ?: 0
                call.respondRedirect(if (n <= 1) "/get" else "/redirect/${'$'}{n - 1}")
            }
            suspend fun helper(call: Any) {
                val next = call.parameters["next"] ?: "/"
                if (!isSafeRedirect(next)) return
                call.respondRedirect(next)
            }
            suspend fun wrapped(call: Any) {
                val next = safeRedirect(call.parameters["next"] ?: "/")
                call.respondRedirect(next)
            }
            suspend fun inline(call: Any) {
                if (call.parameters["next"] !in ALLOWED) return
                call.respondRedirect(call.parameters["next"] ?: "/")
            }
            """,
        )
    }

    @Test
    fun guardInOneRouteDoesNotCoverAnother() {
        val routes = """
            {
                routing {
                    get("/a") {
                        val next = call.request.queryParameters["next"] ?: "/"
                        if (next !in ALLOWED) return@get
                        call.respondRedirect(next)
                    }
                    get("/b") {
                        val next = call.request.queryParameters["next"] ?: "/"
                        call.respondRedirect(next)
                    }
                }
            }
        """.trimIndent()
        flags("redirect-target", 1, "fun Application.module() $routes")
        flags("redirect-target", 1, "val module: Application.() -> Unit = $routes")

        // A personal route does not make its public neighbour personal.
        silent(
            "shared-cache",
            """
            fun Application.module() {
                get("/me") { call.respond(call.sessions.get<User>()) }
                get("/logo") { call.response.header("Cache-Control", "public, max-age=600") }
            }
            """,
        )
        // A client call with a receiver is not a route: its values stay with the function.
        silent(
            "redirect-target",
            """
            suspend fun go(call: Any, client: Any) {
                val next = call.parameters["next"] ?: "/"
                require(next in ALLOWED)
                client.get("https://api.example.com") { call.respondRedirect(next) }
            }
            """,
        )
    }

    @Test
    fun routesStillSeeWhatTheirFunctionDeclares() {
        flags(
            "guessable-token",
            1,
            """
            fun Application.module() {
                val rng = java.util.Random()
                get("/t") {
                    val sessionToken = rng.nextLong().toString()
                    call.respond(sessionToken)
                }
            }
            """,
        )
        flags(
            "select-columns",
            1,
            """
            fun Application.module(db: Any) {
                val sql = "SELECT * FROM users"
                get("/t") { db.executeQuery(sql) }
            }
            """,
        )
    }

    @Test
    fun codeAndAddressGuardsAreTiedToTheirValue() {
        flags(
            "code-from-input",
            1,
            """
            suspend fun load(call: Any, n: Int) {
                val cls = call.parameters["plugin"] ?: return
                require(n in 1..5)
                Class.forName(cls)
            }
            """,
        )
        silent(
            "code-from-input",
            """
            suspend fun load(call: Any) {
                val cls = call.parameters["plugin"] ?: return
                require(cls in ALLOWED_PLUGINS)
                Class.forName(cls)
            }
            """,
        )
        flags(
            "own-address",
            1,
            """
            suspend fun link(call: Any, n: Int): String {
                val host = call.request.header("Host")
                require(n in 1..5)
                return "https://${'$'}host/reset"
            }
            """,
        )
    }

    @Test
    fun boundedReadTiesTheLimitToTheStream() {
        flags(
            "bounded-read",
            3,
            """
            fun a(raw: InputStream, names: List<String>): ByteArray {
                log(names.take(3))
                return GZIPInputStream(raw).readBytes()
            }
            fun b(raw: InputStream, limit: Int): ByteArray {
                if (limit > 100) throw IllegalArgumentException()
                return GZIPInputStream(raw).readBytes()
            }
            suspend fun c(call: Any, page: Int, maxSize: Int): String {
                require(page < maxSize)
                return call.receiveText()
            }
            """,
        )
        silent(
            "bounded-read",
            """
            suspend fun a(call: Any): String {
                val length = call.request.contentLength() ?: return ""
                if (length > MAX_BYTES) return ""
                return call.receiveText()
            }
            suspend fun b(call: Any): String {
                require(call.request.contentLength() < MAX_BYTES)
                return call.receiveText()
            }
            fun c(raw: InputStream, maxBytes: Long): ByteArray {
                val gz = GZIPInputStream(BoundedInputStream(raw, maxBytes))
                return gz.readBytes()
            }
            fun d(zip: ZipInputStream, maxSize: Long): ByteArray {
                val input = ZipInputStream(zip)
                val entry = input.nextEntry
                if (entry.size > maxSize) throw IllegalStateException()
                return input.readBytes()
            }
            fun e(raw: InputStream, out: OutputStream, maxBytes: Long) =
                GZIPInputStream(raw).copyTo(limitedInputStream(out, maxBytes))
            """,
        )
    }

    // --- Code outside named functions ---

    @Test
    fun moduleLambdaIsScannedOutsideItsRoutes() {
        val module = """
            val module: Application.() -> Unit = {
                install(CORS) {
                    anyHost()
                    allowCredentials = true
                }
                intercept(ApplicationCallPipeline.Plugins) {
                    call.respondRedirect(call.request.queryParameters["next"] ?: "/")
                }
                logger.info("key ${'$'}apiKey")
                get("/health") { call.respondText("ok") }
            }
        """.trimIndent()
        flags("known-origin", 1, module)
        flags("redirect-target", 1, module)
        flags("safe-logs", 1, module)
    }

    @Test
    fun propertiesAreScopesThemselves() {
        flags(
            "guessable-token",
            4,
            """
            val sessionToken = Random.nextLong().toString()
            class Issuer {
                val resetToken = Random.nextLong().toString()
                val accessToken by lazy { Random.nextLong().toString() }
                val csrfToken by lazy {
                    val rng = java.util.Random()
                    rng.nextLong().toString()
                }
            }
            """,
        )
        silent(
            "guessable-token",
            """
            val sessionToken = SecureRandom().nextLong().toString()
            val shuffleSeed = Random.nextLong()
            """,
        )
        // An accessor is its own scope, so its finding shows up once.
        flags(
            "secret-compare",
            1,
            """
            class Gate(private val apiKey: String, private val expected: String) {
                val open: Boolean
                    get() = apiKey == expected
            }
            """,
        )
    }

    @Test
    fun weakTokensInDefaultsAndGettersAreFound() {
        flagsEach(
            "guessable-token",
            "constructor property" to "class Session(val sessionToken: String = Random.nextLong().toString())",
            "constructor parameter" to "class Session(resetToken: String = Random.nextLong().toString())",
            "secondary constructor" to
                "class Session { constructor(id: Int, resetToken: String = Random.nextLong().toString()) }",
            "function parameter" to "fun issue(resetToken: String = Random.nextLong().toString()) = send(resetToken)",
            "getter expression" to "class Issuer { val sessionToken: String get() = Random.nextLong().toString() }",
            "getter block" to """
                class Issuer {
                    val sessionToken: String
                        get() {
                            val rng = java.util.Random()
                            return rng.nextLong().toString()
                        }
                }
            """,
        )
        silentEach(
            "guessable-token",
            "secure default" to "class Session(val sessionToken: String = SecureRandom().nextLong().toString())",
            "other default" to "class Shuffle(val seed: Long = Random.nextLong())",
            "secure getter" to "class Issuer { val sessionToken: String get() = SecureRandom().nextLong().toString() }",
            "other getter" to "class Shuffle { val seed: Long get() = Random.nextLong() }",
        )
    }

    // --- mobile-insecure-storage ---

    @Test
    fun aBundleExtensionStillWritesToPreferences() {
        flagsEach(
            "mobile-insecure-storage",
            "edit lambda" to
                """fun Bundle.save(prefs: SharedPreferences, t: String) { prefs.edit { putString("auth_token", t) } }""",
            "edit lambda with it" to
                """fun Bundle.save(prefs: SharedPreferences, t: String) { prefs.edit().let { it.putString("auth_token", t) } }""",
            "unknown lambda with it" to
                """fun Bundle.save(prefs: SharedPreferences, t: String) { prefs.write { it.putString("auth_token", t) } }""",
        )
        silentEach(
            "mobile-insecure-storage",
            "implicit receiver" to """fun Bundle.save(t: String) { putString("auth_token", t) }""",
            "this" to """fun Bundle.save(t: String) { this.putString("auth_token", t) }""",
            "labeled this" to
                """fun Bundle.save(prefs: SharedPreferences, t: String) { prefs.edit { this@save.putString("auth_token", t) } }""",
            "inside forEach" to """fun Bundle.save(ts: List<String>) { ts.forEach { putString("auth_token", it) } }""",
        )
    }

    @Test
    fun bundlesAreNotPreferences() {
        silent(
            "mobile-insecure-storage",
            """
            fun a(t: String) = Bundle().apply { putString("auth_token", t) }
            fun b(t: String) = Bundle().also { it.putString("auth_token", t) }
            fun c(t: String) = Bundle().also { extras -> extras.putString("auth_token", t) }
            fun d(outState: Bundle, t: String) = outState.putString("auth_token", t)
            override fun onSaveInstanceState(outState: Any) { outState.putString("auth_token", t) }
            fun e(savedInstanceState: Any, t: String) = savedInstanceState.putString("auth_token", t)
            fun f(t: String) {
                val b = Bundle()
                b.putString("auth_token", t)
            }
            fun g(t: String) = with(Bundle()) { putString("auth_token", t) }
            fun Bundle.h(t: String) = putString("auth_token", t)
            fun i(t: String) = Fragment().apply { arguments = Bundle().apply { this.putString("auth_token", t) } }
            """,
        )
        flags(
            "mobile-insecure-storage",
            4,
            """
            fun a(prefs: Any, t: String) = prefs.edit().apply { putString("auth_token", t) }.commit()
            fun b(prefs: Any, t: String) = prefs.edit().also { it.putString("auth_token", t) }.commit()
            fun c(prefs: Any, t: String) = prefs.edit { putString("auth_token", t) }
            fun d(prefs: Any, t: String) = Bundle().apply { prefs.edit { putString("auth_token", t) } }
            """,
        )
    }

    // --- android-runblocking-on-main ---

    @Test
    fun runBlockingInViewCallbacksIsOnTheMainThread() {
        flags(
            "android-runblocking-on-main",
            6,
            """
            class Binder(private val button: Any, private val binding: Any) {
                fun a() = button.setOnClickListener { runBlocking { load() } }
                fun b() = button.setOnLongClickListener { runBlocking { load() } }
                fun c(view: View) = view.post { runBlocking { load() } }
                fun d() = binding.titleView.postDelayed({ runBlocking { load() } }, 100)
                fun e(target: TextView) = target.post { runBlocking { load() } }
                fun f(view: View) = thread { view.post { runBlocking { load() } } }
            }
            """,
        )
        silent(
            "android-runblocking-on-main",
            """
            class Worker(private val client: Any, private val background: Any) {
                fun a() = client.post("https://api.example.com") { runBlocking { load() } }
                fun b() = background.post { runBlocking { load() } }
                fun c(button: View) = button.setOnClickListener { thread { runBlocking { load() } } }
            }
            """,
        )
    }

    // --- Command line ---

    private fun run(workingDir: Path, vararg args: String): Triple<Int, String, String> {
        val out = StringWriter()
        val err = StringWriter()
        val code = Cli.run(args.toList(), PrintWriter(out), PrintWriter(err), workingDir)
        return Triple(code, out.toString(), err.toString())
    }

    @Test
    fun testFoldersStayTestCodeWhenTheyAreTheTarget(@TempDir dir: Path) {
        val helper = "package demo\nfun digest() = java.security.MessageDigest.getInstance(\"MD5\")\n"
        val test = dir.resolve("app/src/test/kotlin")
        val main = dir.resolve("app/src/main/kotlin/test")
        val checkout = dir.resolve("src/test/project")
        for (folder in listOf(test, main, checkout)) {
            Files.createDirectories(folder)
            Files.writeString(folder.resolve("Helper.kt"), helper)
        }
        Files.writeString(checkout.resolve("build.gradle.kts"), "")

        for (target in listOf("app/src/test", "app/src/test/kotlin", "app/src/test/kotlin/Helper.kt", test.toString())) {
            assertEquals(0, run(dir, target).first, "$target holds test code")
        }
        assertEquals(0, run(test, ".").first, "the working folder holds test code")
        for (target in listOf("app/src/main", "app/src/main/kotlin", "app/src/main/kotlin/test/Helper.kt")) {
            assertEquals(1, run(dir, target).first, "$target holds production code")
        }
        assertEquals(1, run(dir, checkout.toString()).first, "a project below src/test is not test code")
    }

    @Test
    fun parseErrorIsAFindingInJson(@TempDir dir: Path) {
        Files.writeString(dir.resolve("Broken.kt"), "package demo\nfun broken( {{{{{\n")
        val (code, out, err) = run(dir, "--json", ".")
        assertEquals(2, code)
        assertTrue("\"path\":\"Broken.kt\"" in out && "\"rule\":\"parse-error\"" in out, out)
        assertTrue("Broken.kt" in err, err)
        Files.writeString(dir.resolve("script.kts"), "val x = {{{\n")
        assertTrue("script.kts" !in run(dir, "--json", ".").second, "a folder scan reads .kt files only")
        assertTrue("\"rule\":\"parse-error\"" in run(dir, "--json", "script.kts").second, "a named script is read")
        val (textCode, text, _) = run(dir, ".")
        assertEquals(2, textCode)
        assertTrue(": parse-error: " in text, text)
    }
}
