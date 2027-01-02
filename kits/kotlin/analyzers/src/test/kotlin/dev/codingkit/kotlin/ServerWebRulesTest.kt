package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ServerWebRulesTest {
    private fun runRule(ruleName: String, code: String): List<Finding> {
        val rule = RuleRegistry.byName.getValue(ruleName)
        val source = KotlinSource.parse("Routes.kt", code)
        return Analyzer.analyze(source, listOf(rule))
    }

    // 20. code-from-input
    @Test
    fun codeFromInputFlagsDynamicClassAndScriptEvalButAllowsAllowlistAndLiterals() {
        val bad = """
            package demo
            suspend fun load(call: Any, engine: javax.script.ScriptEngine) {
                val cls = call.parameters["plugin"] ?: return
                Class.forName(cls)
                val expr = call.request.queryParameters["expr"] ?: return
                engine.eval(expr)
            }
        """.trimIndent()
        assertEquals(2, runRule("code-from-input", bad).size)

        val good = """
            package demo
            val ALLOWED_PLUGINS = mapOf("csv" to "demo.CsvPlugin")
            suspend fun load(call: Any) {
                val key = call.parameters["plugin"] ?: return
                val cls = ALLOWED_PLUGINS[key] ?: return
                Class.forName(cls)
                Class.forName("demo.FixedPlugin")
            }
        """.trimIndent()
        assertTrue(runRule("code-from-input", good).isEmpty())
    }

    // 21. error-text
    @Test
    fun errorTextFlagsLeakedExceptionMessageButAllowsFixedResponseAndValidation() {
        val bad = """
            package demo
            suspend fun handle(call: Any) {
                try {
                    runQuery()
                } catch (e: java.sql.SQLException) {
                    call.respondText(e.message ?: "err")
                }
                try {
                    runOther()
                } catch (ex: RuntimeException) {
                    val detail = ex.stackTraceToString()
                    call.respond(detail)
                }
            }
        """.trimIndent()
        assertEquals(2, runRule("error-text", bad).size)

        val good = """
            package demo
            suspend fun handle(call: Any, logger: Any) {
                try {
                    runQuery()
                } catch (e: java.sql.SQLException) {
                    logger.error("query failed", e)
                    call.respondText("internal error")
                }
                try {
                    validateInput()
                } catch (e: ValidationException) {
                    call.respondText(e.message ?: "bad input")
                }
            }
        """.trimIndent()
        assertTrue(runRule("error-text", good).isEmpty())
    }

    // 22. known-origin
    @Test
    fun knownOriginFlagsWeakOriginChecksAndAnyHostWithCredentials() {
        val bad = """
            package demo
            fun check(origin: String): Boolean {
                val a = origin.endsWith("example.com")
                val b = origin.startsWith("https://example.com")
                val c = origin.contains("example.com")
                return a || b || c
            }
            fun configureCors() {
                allowCredentials = true
                anyHost()
            }
        """.trimIndent()
        assertEquals(4, runRule("known-origin", bad).size)

        val good = """
            package demo
            import java.net.URI
            val ALLOWED = setOf("https://app.example.com")
            fun check(origin: String): Boolean {
                if (origin in ALLOWED) return true
                val host = URI(origin).host
                return host == "example.com" || host.endsWith(".example.com")
            }
        """.trimIndent()
        assertTrue(runRule("known-origin", good).isEmpty())
    }

    // 23. own-address
    @Test
    fun ownAddressFlagsResetLinkFromHostHeaderButAllowsConfigAndAllowlist() {
        val bad = """
            package demo
            suspend fun sendReset(call: Any, token: String): String {
                val host = call.request.header("Host")
                return "https://${'$'}host/reset?t=${'$'}token"
            }
        """.trimIndent()
        assertEquals(1, runRule("own-address", bad).size)
        assertEquals(1, runRule("own-address", bad.replace("\"Host\"", "\"X-Forwarded-Server\"")).size)

        val good = """
            package demo
            val ALLOWED_HOSTS = setOf("app.example.com")
            fun sendReset(baseUrl: String, token: String): String = "${'$'}baseUrl/reset?t=${'$'}token"
            suspend fun sendAllowlisted(call: Any, token: String): String {
                val host = call.request.header("Host") ?: return ""
                if (host !in ALLOWED_HOSTS) return ""
                return "https://${'$'}host/reset?t=${'$'}token"
            }
        """.trimIndent()
        assertTrue(runRule("own-address", good).isEmpty())
    }

    // 24. redirect-target
    @Test
    fun redirectTargetFlagsUnvalidatedRedirectButAllowsAllowlistAndSafeRelativePath() {
        val bad = """
            package demo
            suspend fun login(call: Any) {
                val next = call.request.queryParameters["next"] ?: "/"
                call.respondRedirect(next)
            }
            fun springLogin(@RequestParam next: String, resp: Any) {
                if (next.startsWith("/")) {
                    resp.sendRedirect(next)
                }
            }
        """.trimIndent()
        assertEquals(2, runRule("redirect-target", bad).size)

        val good = """
            package demo
            val ALLOWED_REDIRECTS = mapOf("home" to "/home")
            suspend fun login(call: Any) {
                val key = call.request.queryParameters["next"] ?: "home"
                val dest = ALLOWED_REDIRECTS[key] ?: "/home"
                call.respondRedirect(dest)
            }
            suspend fun safeRelative(call: Any) {
                val next = call.request.queryParameters["next"] ?: "/"
                if (next.startsWith("/") && !next.startsWith("//") && next.none { it == '\\' || it.isISOControl() }) {
                    call.respondRedirect(next)
                }
            }
        """.trimIndent()
        assertTrue(runRule("redirect-target", good).isEmpty())
    }

    // 25. secret-answer
    @Test
    fun secretAnswerFlagsBareSecretsAndPasswordHashesButAllowsNamedTokens() {
        val bad = """
            package demo
            suspend fun leak(call: Any, apiKey: String, passwordHash: String) {
                call.respondText(apiKey)
                call.respond(mapOf("passwordHash" to passwordHash))
                ResponseEntity.ok(mapOf("password" to "p"))
            }
        """.trimIndent()
        assertEquals(3, runRule("secret-answer", bad).size)

        val good = """
            package demo
            suspend fun issue(call: Any, accessToken: String, csrfToken: String) {
                call.respond(mapOf("accessToken" to accessToken))
                call.respondText(csrfToken)
                call.respond(mapOf("userId" to 42))
            }
        """.trimIndent()
        assertTrue(runRule("secret-answer", good).isEmpty())
    }

    // 26. server-html
    @Test
    fun serverHtmlFlagsUnescapedHtmlAndUnsafeBlockButAllowsEscapedAndPlainText() {
        val bad = """
            package demo
            suspend fun greet(call: Any, name: String) {
                call.respondText("<h1>Hello ${'$'}name</h1>", ContentType.Text.Html)
            }
            fun render(raw: String) {
                unsafe { +raw }
            }
        """.trimIndent()
        assertEquals(2, runRule("server-html", bad).size)

        val good = """
            package demo
            suspend fun greet(call: Any, name: String) {
                call.respondText("<h1>Hello ${'$'}{escapeHTML(name)}</h1>", ContentType.Text.Html)
                call.respondText("Hello ${'$'}name", ContentType.Text.Plain)
            }
        """.trimIndent()
        assertTrue(runRule("server-html", good).isEmpty())
    }

    // 27. session-cookie
    @Test
    fun sessionCookieFlagsMissingFlagsAndSameSiteNoneButAllowsFullFlagsAndDelete() {
        val bad = """
            package demo
            fun setCookies(call: Any, id: String) {
                call.response.cookies.append(Cookie(name = "session_id", value = id))
                call.response.cookies.append(Cookie(name = "auth_token", value = id, httpOnly = true, secure = true, extensions = mapOf("SameSite" to "None")))
            }
        """.trimIndent()
        assertEquals(2, runRule("session-cookie", bad).size)

        val good = """
            package demo
            fun setCookies(call: Any, id: String) {
                call.response.cookies.append(
                    Cookie(name = "session_id", value = id, httpOnly = true, secure = true, extensions = mapOf("SameSite" to "Lax"))
                )
                call.response.cookies.append(Cookie(name = "session_id", value = "", maxAge = 0))
                call.response.cookies.append(Cookie(name = "theme", value = "dark"))
            }
        """.trimIndent()
        assertTrue(runRule("session-cookie", good).isEmpty())
    }

    // 28. shared-cache
    @Test
    fun sharedCacheFlagsPublicCacheOnAuthenticatedRoutesButAllowsPrivateAndStatic() {
        val bad = """
            package demo
            suspend fun profile(call: Any) {
                val user = call.sessions.get<UserSession>()
                call.response.header("Cache-Control", "public, max-age=300")
                call.respond(user)
            }
            suspend fun dashboard(call: Any) {
                val auth = call.request.header("Authorization")
                call.response.header("Cache-Control", "s-maxage=60")
                call.respond(auth)
            }
        """.trimIndent()
        assertEquals(2, runRule("shared-cache", bad).size)

        val good = """
            package demo
            suspend fun profile(call: Any) {
                val user = call.sessions.get<UserSession>()
                call.response.header("Cache-Control", "private, no-store")
                call.respond(user)
            }
            suspend fun publicAsset(call: Any) {
                call.response.header("Cache-Control", "public, max-age=3600")
                call.respondText("logo")
            }
        """.trimIndent()
        assertTrue(runRule("shared-cache", good).isEmpty())
    }

    @Test
    fun sharedCacheReadsProxiedHeadersCdnHeadersAndVary() {
        fun handler(body: String) = "package demo\nsuspend fun home(call: Any) {\n$body\n}"
        val scheme = """val scheme = call.request.header("X-Forwarded-Proto")"""
        val public = """call.response.header("Cache-Control", "public, max-age=60")"""
        val bad = listOf(
            "$scheme\n$public",
            "val scheme = call.request.headers[\"X-Forwarded-Scheme\"]\n$public",
            "val user = call.sessions.get<User>()\ncall.response.header(\"Surrogate-Control\", \"max-age=60\")",
            "$scheme\ncall.response.header(\"Vary\", \"Accept-Encoding\")\n$public",
        )
        for (body in bad) assertEquals(1, runRule("shared-cache", handler(body)).size, body)
        val good = listOf(
            "$scheme\ncall.response.header(\"Vary\", \"X-Forwarded-Proto\")\n$public",
            "val user = call.sessions.get<User>()\ncall.response.header(\"Vary\", \"Cookie\")\n$public",
            "if (call.request.header(\"X-Forwarded-Proto\") == \"http\") return\n$public",
            "val user = call.sessions.get<User>()\ncall.response.header(\"Surrogate-Control\", \"max-age=0\")",
        )
        for (body in good) assertTrue(runRule("shared-cache", handler(body)).isEmpty(), body)
    }

    // 29. stop-signal
    @Test
    fun stopSignalFlagsSigintOnlyWithoutSigterm() {
        val bad = """
            package demo
            import sun.misc.Signal
            fun install() {
                Signal.handle(Signal("INT")) { shutdown() }
            }
        """.trimIndent()
        assertEquals(1, runRule("stop-signal", bad).size)

        val good = """
            package demo
            import sun.misc.Signal
            fun install() {
                Signal.handle(Signal("INT")) { shutdown() }
                Signal.handle(Signal("TERM")) { shutdown() }
            }
        """.trimIndent()
        assertTrue(runRule("stop-signal", good).isEmpty())
    }

    // 30. websocket-origin
    @Test
    fun websocketOriginFlagsWildcardAndUncheckedKtorWsButAllowsAllowlist() {
        val bad = """
            package demo
            fun routes() {
                webSocket("/chat") {
                    for (frame in incoming) {}
                }
            }
            fun springWs(registry: Any) {
                registry.addHandler(handler, "/ws").setAllowedOrigins("*")
            }
        """.trimIndent()
        assertEquals(2, runRule("websocket-origin", bad).size)

        val good = """
            package demo
            val ALLOWED_ORIGINS = setOf("https://app.example.com")
            fun routes() {
                webSocket("/chat") {
                    val origin = call.request.headers["Origin"]
                    if (origin !in ALLOWED_ORIGINS) return@webSocket
                    for (frame in incoming) {}
                }
            }
            fun springWs(registry: Any) {
                registry.addHandler(handler, "/ws").setAllowedOrigins("https://app.example.com")
            }
        """.trimIndent()
        assertTrue(runRule("websocket-origin", good).isEmpty())
    }
}
