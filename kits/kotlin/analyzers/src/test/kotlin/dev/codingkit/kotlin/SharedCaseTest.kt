package dev.codingkit.kotlin

import org.junit.jupiter.api.Test

/** Cases of the contracts in `invariants/` that this kit once answered in another way than the other kits. */
class SharedCaseTest {
    @Test
    fun aLogLineShowsNoSecretUnderAnyName() {
        flagsEach(
            "safe-logs",
            "a header by its name" to """fun a(call: Call) = logger.info("${'$'}{call.request.header("Authorization")}")""",
            "a header by its index" to """fun a(call: Call) = logger.info("${'$'}{call.request.headers["Authorization"]}")""",
            "a cookie" to """fun a(call: Call) = logger.info("${'$'}{call.request.cookies["session"]}")""",
            "an entry" to """fun a(hashMap: Map<String, String>) = logger.info("${'$'}{hashMap["token"]}")""",
            "a key beside its value" to """fun a(value: String) = logger.atInfo().addKeyValue("auth_token", value).log("used")""",
            "another name" to "fun a(password: String) { val text = password\n logger.info(text) }",
            "the whole body" to "fun a(call: Call) = logger.info(call.receiveText())",
        )
        silentEach(
            "safe-logs",
            "a header that opens nothing" to """fun a(call: Call) = logger.info("${'$'}{call.request.headers["Content-Type"]}")""",
            "a cookie that opens nothing" to """fun a(call: Call) = logger.info("${'$'}{call.request.cookies["theme"]}")""",
            "a key that opens nothing" to """fun a(value: String) = logger.atInfo().addKeyValue("route", value).log("used")""",
            "one field of the body" to "fun a(call: Call) { val order = call.receive<Order>()\n logger.info(\"got \${order.itemId}\") }",
            "the name of a secret" to "fun a(secret: Secret) = logger.info(\"rotated \${secret.name}\")",
        )
        flagsEach("safe-logs", "the value of a secret" to "fun a(secret: Secret) = logger.info(\"rotated \${secret.value}\")")
    }

    @Test
    fun aGuessInAListOfSecrets() {
        flagsEach(
            "secret-compare",
            "in" to "fun a(apiTokens: List<String>, given: String) = given in apiTokens",
            "contains" to "fun a(apiTokens: List<String>, given: String) = apiTokens.contains(given)",
            "in one" to "fun a(token: String, given: String) = given in listOf(token)",
            "the first" to "fun a(secrets: List<String>, given: String) = secrets[0] == given",
            "a list of this class" to "class A(private val apiKeys: List<String>) { fun a(given: String) = given !in apiKeys }",
            "two functions with such a list" to "fun a(secrets: List<String>, given: String) = given in secrets\nfun b(secrets: List<String>) = secrets.size",
        )
        silentEach(
            "secret-compare",
            "a set" to "fun a(apiTokens: Set<String>, given: String) = given in apiTokens",
            "words of a text" to "fun a(text: String, word: String): Boolean { val tokens = text.split(\" \")\n return word in tokens || tokens[0] == word }",
            "the name of a secret" to "fun a(secrets: List<String>, secretName: String) = secretName in secrets",
            "the id of a secret" to "fun a(secrets: List<String>, secretId: String) = secretId in secrets",
        )
    }

    @Test
    fun aKeyOfTelemetryInEachOfItsForms() {
        flagsEach(
            "telemetry-keys",
            "a typed key" to """fun a(span: Span, v: String) = span.setAttribute(AttributeKey.stringKey("user.email"), v)""",
            "an address" to """fun a(v: String) = registry.counter("requests", "client_ip", v)""",
            "a tag" to """fun a(v: String) = registry.counter("requests", listOf(Tag.of("user_id", v)))""",
            "an OpenTelemetry metric" to """fun a(v: String) = requestCounter.add(1, Attributes.of(AttributeKey.stringKey("user_id"), v))""",
        )
        silentEach(
            "telemetry-keys",
            "the value of a route" to """fun a(status: String) = registry.counter("requests", "route", "/orders/{id}", "status", status)""",
            "an ID on an event of a span" to """fun a(v: String) = span.addEvent("paid", Attributes.of(AttributeKey.stringKey("user_id"), v))""",
        )
    }

    @Test
    fun aLoopInATest() {
        fun test(body: String) = "class A {\n@Test fun waits() = runBlocking {\n$body\n}\n}"
        flagsEach(
            "test-clock",
            "a time of day, and then zero" to test("while (System.nanoTime() - start < 50_000) { Thread.sleep(10) }\n assertEquals(0, cache.size)"),
            "each row of a table" to test("for (row in rows) { if (row.isLast) break\n save(row)\n Thread.sleep(50)\n assertEquals(1, cache.size) }"),
            "a loop that nobody stops" to test("val job = launch { while (true) { poll()\n delay(10) } }\n assertEquals(1, size)"),
        )
        silentEach(
            "test-clock",
            "a sample while the work runs" to test("val sampler = launch { while (true) { most = maxOf(most, load())\n delay(10) } }\n run()\n sampler.cancel()"),
            "one host after the other" to test("for (host in hosts) { if (answers(host)) break\n Thread.sleep(10) }"),
        )
        flagsEach("failable-tests", "a constant" to "const val PORT = 8080\nclass A { @Test fun port() { assertEquals(8080, PORT) } }")
        silentEach("failable-tests", "a value" to "class A { @Test fun port() { assertEquals(DEFAULT_PORT, server.port) } }")
    }

    @Test
    fun aServerCase() {
        silentEach(
            "error-text",
            "a mistake of the caller" to "fun a(call: Call) { try { id(call) } catch (e: NumberFormatException) { call.respond(BadRequest, e.message) } }",
        )
        flagsEach("error-text", "an error of ours" to "fun a(call: Call) { try { id(call) } catch (e: IOException) { call.respond(BadRequest, e.message) } }")
        fun cached(value: String) = "fun a(call: Call, ttl: Int) { val s = call.sessions.get<S>()\n call.response.header(\"Cache-Control\", \"$value\") }"
        flagsEach("shared-cache", "a computed time" to cached("s-maxage=\$ttl"))
        silentEach("shared-cache", "a computed time of a private answer" to cached("private, max-age=\$ttl"))
        fun back(check: String) = "fun a(call: Call) { val next = call.parameters[\"next\"] ?: \"/\"\n $check\n call.respondRedirect(next) }"
        // A browser drops the tab of `/<tab>/evil.example`.
        val slashes = """!next.startsWith("/") || next.startsWith("//")"""
        flagsEach(
            "redirect-target",
            "only slashes" to back("if ($slashes) return"),
            "and no backslash" to back("""if ($slashes || next.startsWith("/\\")) return"""),
            "and no backslash at all" to back("""if ($slashes || '\\' in next) return"""),
            "and no backslash, by a call" to back("""if ($slashes || next.contains("\\")) return"""),
            "and no tab, but a line break" to back("""if ($slashes || '\\' in next || '\t' in next) return"""),
        )
        silentEach(
            "redirect-target",
            "and no control character" to back("""if ($slashes || next.startsWith("/\\") || next.any { it.isISOControl() }) return"""),
            "and no blank" to back("""if ($slashes || next.contains("\\") || next.any(Char::isWhitespace)) return"""),
            "and none of the four, one by one" to
                back("""if ($slashes || '\\' in next || '\t' in next || next.contains('\n') || next.contains("\r")) return"""),
        )
    }

    @Test
    fun aQueryBesideItsTransaction() {
        fun insert(handle: String) = "$handle.execute(\"INSERT INTO users (name) VALUES ('a')\")"
        flagsEach(
            "transaction-handle",
            "a helper gets the pool" to "fun a() { pool.transaction { tx -> addUser(tx)\n addUser(pool) } }",
            "the store opens it" to "fun a() { inTx { tx -> addUser(tx)\n addUser(this.pool) } }",
            "our own helper opens it" to "fun a() { withRetries { tx -> ${insert("tx")}\n ${insert("pool")} } }",
            "another name" to "fun a() { val other = pool\n pool.transaction { tx -> ${insert("tx")}\n ${insert("other")} } }",
            "the handle that the helper got" to "fun a(store: Db) { withTx(store) { tx -> ${insert("tx")}\n ${insert("store")} } }",
            "a callback with a name" to "fun addUser(tx: Transaction) { ${insert("tx")}\n ${insert("pool")} }",
        )
        silentEach(
            "transaction-handle",
            "a helper that gets both" to "fun a() { pool.transaction { tx -> bind(pool, tx).add() } }",
            "after it" to "fun a() { pool.transaction { tx -> ${insert("tx")} }\n ${insert("pool")} }",
            "no query" to "fun a() { pool.transaction { tx -> logger.info(\"idle \${pool.idle()}\")\n ${insert("tx")} } }",
            "another tx" to "fun a(tx: BlockchainTx) { ${insert("db")} }",
        )
    }
}
