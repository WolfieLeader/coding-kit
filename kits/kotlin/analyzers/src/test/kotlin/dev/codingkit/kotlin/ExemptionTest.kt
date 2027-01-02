package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * An exemption holds only where the code at hand proves it. Each bug here was once let through because of a
 * name, a comment or a line far away, and each silent case stands beside it because its own code is the proof.
 */
class ExemptionTest {
    // --- fail-open ---

    @Test
    fun aRightThatIsRequiredIsStillARight() {
        fun onFailure(name: String) = "fun $name(u: User): Boolean { try { return rules(u) } catch (e: Exception) { return true } }"
        flagsEach(
            "fail-open",
            "a required role" to onFailure("hasRequiredRole"),
            "a required permission" to onFailure("hasRequiredPermission"),
            "a required scope" to onFailure("isRequiredScopeGranted"),
            "what the caller has" to onFailure("hasPermissionsRequired"),
            "by default" to "fun hasNeededPermission(u: User) = runCatching { rules(u) }.getOrDefault(true)",
            "without a value" to "fun hasRequiredScopes(t: Token): Boolean = t.scopes?.containsAll(wanted) ?: true",
            // The name asks for a check, and the body may be the check.
            "an admin" to onFailure("requiresAdmin"),
            "a token" to onFailure("requiresValidToken"),
            "a sign-in" to onFailure("requiresAuth"),
            "an owner" to onFailure("isOwnerRequired"),
            "a permission" to onFailure("needsPermission"),
        )
    }

    @Test
    fun aHandlerThatTellsSomebodyGoesOn() {
        fun handle(onFailure: String) = "fun a(s: String) { try { verifySignature(s) } catch (e: BadSignature) { $onFailure }\n open() }"
        flagsEach(
            "fail-open",
            "a promise, and then another answer" to handle("promise.reject(e)"),
            "an error page, and then the next filter" to handle("response.sendError(401, e.message)"),
            "a metric" to handle("metrics.failure(e)"),
            "a span" to handle("span.fail(e)"),
            "a log" to handle("closeQuietly(e)"),
            "a listener" to handle("listener.onError(e)"),
            "the flow" to handle("close(e)"),
        )
        silentEach("fail-open", "and leaves" to handle("promise.reject(e)\n return"), "throws it again" to handle("throw Denied(e)"))
    }

    @Test
    fun aYesInsideAnotherCallIsAYes() {
        flagsEach(
            "fail-open",
            "a reactive answer" to "fun isAllowed(u: User) = Mono.just(rules[u] ?: true)",
            "a decision" to "fun authorize(u: User) = AuthorizationDecision(rules.allows(u) ?: true)",
            "a decision with a name" to "fun authorize(u: User) = AuthorizationDecision(granted = rules.allows(u) ?: true)",
            "the larger of two" to "fun canAccess(u: User): Boolean = maxOf(rules[u] ?: true, false)",
            "after a note that can fail" to
                "fun isAllowed(u: User): Boolean = try { rules(u) } catch (e: Exception) { try { note(e); return true } finally { close() } }",
        )
    }

    // --- SQL ---

    @Test
    fun theNameOfAFunctionIsNoWhere() {
        fun run(name: String, sql: String) = "class Store(val jdbc: Jdbc) { fun $name { jdbc.update(\"$sql\") } }"
        flagsEach(
            "write-needs-where",
            "expired rows" to run("purgeExpiredSessions()", "DELETE FROM sessions"),
            "old rows" to run("clearStaleCarts()", "DELETE FROM carts"),
            "one password" to run("resetPassword()", "DELETE FROM password_resets"),
            "an update of all" to run("approveAll()", "UPDATE users SET role = 'admin'"),
            "a cart that moves" to run("migrate(guestId: String, userId: Long)", "UPDATE carts SET user_id = ?"),
            "a delete of all" to run("deleteAll()", "DELETE FROM sessions"),
            "a clean-up of a migration" to
                "class AccountMigration(val jdbc: Jdbc) : DataMigration { fun cleanUp(userId: Long) { jdbc.update(\"DELETE FROM accounts\") } }",
            "a callback of no migration" to "class Carts(val db: Db) : Store { override fun migrate() { db.update(\"UPDATE carts SET owner = 1\") } }",
            "a base class of our own" to
                "class CartMigration(val db: Db) : UserMigration { override fun migrate(userId: Long) { db.update(\"UPDATE carts SET owner = 1\") } }",
            "a helper of our own" to "class Carts(val db: Db) : CartOpenHelper { override fun onUpgrade(userId: Long) { db.update(\"DELETE FROM carts\") } }",
            "a type of this file" to
                "interface Migration { fun migrate(userId: Long) }\nclass Carts(val db: Db) : Migration { override fun migrate(userId: Long) { db.update(\"DELETE FROM carts\") } }",
            "a type of another package" to
                "import demo.carts.Migration\nclass Carts(val db: Db) : Migration { override fun migrate(userId: Long) { db.update(\"DELETE FROM carts\") } }",
            "a callback that this framework doesn't have" to "class V2 : BaseJavaMigration() { override fun onUpgrade() { db.update(\"DELETE FROM carts\") } }",
        )
        silentEach(
            "write-needs-where",
            "it says so itself" to run("reset()", "DELETE FROM sessions WHERE true"),
            "a migration" to "class V2 : BaseJavaMigration() { override fun migrate(c: Context) { c.connection.createStatement().execute(\"UPDATE users SET plan = 1\") } }",
            "a migration of Room" to
                "import androidx.room.migration.Migration\nval V2 = object : Migration(1, 2) { override fun migrate(db: Db) { db.execSQL(\"UPDATE users SET plan = 1\") } }",
            "a migration of Room 3" to
                "import androidx.room3.migration.Migration\nval V2 = object : Migration(1, 2) { override suspend fun migrate(db: Db) { db.execSQL(\"UPDATE users SET plan = 1\") } }",
            "a migration of Room that it makes itself" to
                "class V2 : AutoMigrationSpec { override fun onPostMigrate(db: Db) { db.execSQL(\"UPDATE users SET plan = 1\") } }",
            "an old version of the file" to
                "class Helper : SQLiteOpenHelper() { override fun onDowngrade(db: Db, old: Int, new: Int) { db.execSQL(\"DELETE FROM cache\") } }",
            "a new version of the file" to
                "class Helper : SQLiteOpenHelper() { override fun onUpgrade(db: Db, old: Int, new: Int) { db.execSQL(\"DELETE FROM cache\") } }",
        )
    }

    @Test
    fun aRowWithoutATypeReadsWhateverComes() {
        fun query(returns: String) = "interface R { @Query(\"SELECT * FROM users\", nativeQuery = true) fun raw()$returns }"
        flagsEach(
            "select-columns",
            "maps" to query(": List<Map<String, Any>>"),
            "arrays" to query(": List<Array<Any>>"),
            "texts" to query(": List<Map<String, String>>"),
            "a cursor" to query(": Cursor"),
            "anything" to query(": Any"),
            "rows of R2DBC" to query(": Flux<Row>"),
            "records of jOOQ" to query(": List<Record>"),
            "no type" to query(""),
        )
        silentEach(
            "select-columns",
            "an entity" to query(": List<User>"),
            "an array of them" to query(": Array<User>?"),
            "each with its rows" to query(": Flow<Map<User, List<Order>>>"),
        )
    }

    @Test
    fun onlyTheHandleThatOpenedTheTransaction() {
        fun inside(line: String) = "fun a(pool: Pool, client: Customer) = pool.transaction { tx ->\n tx.execute(\"INSERT INTO a VALUES (1)\")\n $line\n}"
        silentEach(
            "transaction-handle",
            "a customer" to inside("ClientRepo(tx).insert(client)"),
            "a check of a customer" to inside("requireNotNull(client)"),
            "a list of customers" to inside("clients.add(client)"),
            "an HTTP client" to inside("val rate = fetchRate(httpClient)"),
            "a log" to inside("logger.info(\"in {}\", pool)"),
            "a check of the handle" to inside("requireNotNull(pool)"),
            "a helper that gets both" to inside("val repo = UserRepo(tx, pool)"),
            "a transaction of a blockchain" to "fun a(db: Db) = chain.onTransaction { tx -> db.execute(\"INSERT INTO seen VALUES (1)\") }",
        )
        flagsEach(
            "transaction-handle",
            "a query" to inside("pool.execute(\"INSERT INTO b VALUES (1)\")"),
            "a helper" to inside("addUser(pool)"),
            "a helper of an object" to inside("users.insert(pool)"),
        )
    }

    // --- weak-crypto and password-hash ---

    @Test
    fun aDigestThatGuardsSomethingUnderAnotherName() {
        val md5 = "MessageDigest.getInstance(\"MD5\")"
        flagsEach(
            "weak-crypto",
            "an extension" to "fun String.md5() = $md5.digest(toByteArray())",
            "a helper" to "fun md5(input: String) = $md5.digest(input.toByteArray())",
            "a token" to "fun a(email: String): ByteArray { val token = $md5.digest(\"\$email\${now()}\".toByteArray())\n return token }",
            "a value under another name" to "fun a(password: String) = password.toByteArray().let { $md5.digest(it) }",
            "a reference" to "fun a(password: String) = password.toByteArray().let($md5::digest)",
            "a signature" to "fun a(body: ByteArray, signature: ByteArray) = MessageDigest.isEqual($md5.digest(body), signature)",
            "a class of its own" to "class LeakNotifier { fun a(token: String) = $md5.digest(token.toByteArray()) }",
            "RSA without padding" to "fun a() = Cipher.getInstance(\"RSA/ECB/NoPadding\")",
            "RSA with the old padding" to "fun a() = Cipher.getInstance(\"RSA/ECB/PKCS1Padding\")",
        )
        silentEach("weak-crypto", "RSA with OAEP" to "fun a() = Cipher.getInstance(\"RSA/ECB/OAEPWithSHA-256AndMGF1Padding\")")
        // AES is no answer to a question about RSA.
        val advice = findings("weak-crypto", "fun a() = Cipher.getInstance(\"RSA/ECB/PKCS1Padding\")").single().message
        assertTrue("OAEP" in advice && "AES" !in advice, advice)
    }

    @Test
    fun aPasswordUnderAnyName() {
        fun save(parameter: String) = "fun a($parameter: String) = MessageDigest.getInstance(\"SHA-256\").digest($parameter.toByteArray())"
        flagsEach(
            "password-hash",
            "an update" to save("updatePassword"),
            "a sign-up" to save("createPassword"),
            "a class about leaks" to "class CompromisedAccounts { ${save("password")} }",
            "a function about leaks" to "fun resetCompromisedPassword(password: String) = MessageDigest.getInstance(\"SHA-256\").digest(password.toByteArray())",
        )
    }

    // --- secrets in logs, storage and telemetry ---

    @Test
    fun aSessionIdSignsItsHolderIn() {
        flagsEach(
            "safe-logs",
            "of a request" to "import jakarta.servlet.http.HttpServletRequest\nfun a(request: HttpServletRequest) { val sessionId = request.session.id\n logger.info(\"in \$sessionId\") }",
            "of a cookie" to "fun a(@CookieValue(\"SESSION\") sessionId: String) = logger.info(\"in \$sessionId\")",
            "that was sent" to "fun a(request: Request) = logger.info(\"in \${request.requestedSessionId}\")",
        )
        flagsEach("mobile-insecure-storage", "in preferences" to "fun a(sessionId: String) = prefs.edit { putString(\"session_id\", sessionId) }")
    }

    @Test
    fun whatAValueHoldsBesideItsSecret() {
        silentEach(
            "safe-logs",
            "whom a token is for" to "fun a(jwt: Jwt) = logger.info(\"in {}\", jwt.subject)",
            "how long it holds" to "fun a(jwt: Jwt) = logger.info(\"until \${jwt.expiresAt}\")",
            "the end of a card" to "fun a(creditCard: Card) = logger.info(\"paid with \${creditCard.last4}\")",
            "a field of a screen" to "fun a(cvv: EditText) = logger.info(\"focus on \${cvv.tag}\")",
            "a claim" to "fun a(jwt: Jwt) = logger.info(\"roles \${jwt.getClaimAsStringList(\"roles\")}\")",
            "the address of a contract" to "fun a(tokenAddress: String) = logger.info(\"contract \$tokenAddress\")",
            "a number in a queue" to "fun a(tokenNumber: Int) = logger.info(\"now serving \$tokenNumber\")",
            "an amount" to "fun a(tokenValue: BigDecimal) = logger.info(\"worth \$tokenValue\")",
            "an event that came in" to "suspend fun a(call: ApplicationCall) { val event = call.receive<DeployEvent>()\n logger.info(\"deploy \$event\") }",
        )
        flagsEach(
            "safe-logs",
            "the token itself" to "fun a(jwt: String) = logger.info(\"got \$jwt\")",
            "its text" to "fun a(jwt: Jwt) = logger.info(\"got \${jwt.tokenValue}\")",
            "a claim that is a secret" to "fun a(jwt: Jwt) = logger.info(\"got \${jwt.getClaim(\"access_token\")}\")",
            "the number of a card" to "fun a(creditCard: Card) = logger.info(\"paid with \${creditCard.number}\")",
            "a code as a number" to "fun a(otp: Int) = logger.info(\"code \$otp\")",
            "a sign-in" to "suspend fun a(call: ApplicationCall) { val credentials = call.receive<Login>()\n logger.info(\"in \$credentials\") }",
        )
    }

    @Test
    fun aMaskHidesWhatItIsGiven() {
        flagsEach(
            "safe-logs",
            "a mask of something else" to "fun a(id: String, token: String) = logger.info(\"\${mask(id)} used \$token\")",
            "a number of something else" to "fun a(request: Request, token: String) = logger.info(\"\${request.hashCode()} used \$token\")",
        )
        silentEach(
            "safe-logs",
            "its own mask" to "fun a(token: String) = logger.info(\"used \${mask(token)}\")",
            "a mask that follows it" to "fun a(user: User) = logger.info(\"used \${user.token.take(99).masked()}\")",
            "its hash" to "fun a(token: String) = logger.info(\"used \${token.hashCode()}\")",
            "a mask of the headers" to "fun a(call: Call) = logger.info(\"got \${redact(call.request.headers)}\")",
        )
    }

    @Test
    fun aKeyForPushMessagesIsAKey() {
        fun store(key: String, value: String) = "fun a($value: String) = prefs.edit { putString(\"$key\", $value) }"
        flagsEach(
            "mobile-insecure-storage",
            "a private key" to store("push_private_key", "k"),
            "a login token under the name of a push token" to store("push_token", "accessToken"),
            "a data map" to "fun a(password: String) { dataMap.putString(\"door\", password) }",
        )
        silentEach(
            "mobile-insecure-storage",
            "a push token" to store("fcm_token", "fcmToken"),
            "the address of a contract" to store("selected_token_address", "tokenAddress"),
        )
    }

    @Test
    fun whoAVisitorIsOnASpan() {
        fun span(key: String) = "fun a(span: Span, v: String) = span.setAttribute(\"$key\", v)"
        flagsEach("telemetry-keys", "a card" to span("card.pan"), "a home" to span("user.home_address"), "a phone" to span("user.mobile"), "a visitor" to span("visitor.ip"), "a customer" to span("customer_ip"))
        flagsEach("telemetry-keys", "a customer, on a metric" to "fun a(v: String) = registry.counter(\"requests\", \"customer_ip\", v)")
        silentEach("telemetry-keys", "a server" to span("server.address"), "a contract" to span("token.address"), "the address of a server" to span("server.ip"))
    }

    // --- failable-tests and test-clock ---

    @Test
    fun aCommentRunsNothing() {
        fun test(body: String, on: String = "") = "$on class OneTest {\n@Test fun one() $body\n}"
        flagsEach(
            "failable-tests",
            "a plan" to test("{ /* TODO */ }"),
            "a check that is a comment" to test("{\n // assertEquals(1, total())\n}"),
            "an application that starts" to test("{ }", on = "@SpringBootTest"),
            "a type" to test("{ val level: Level = Level.BASIC }"),
        )
    }

    @Test
    fun aCheckForNothingAfterAnActionWaitsForAChange() {
        fun test(body: String) = "class OneTest {\n@Test fun waits() {\n$body\n}\n}"
        flagsEach(
            "test-clock",
            "still loading" to test("model.load()\n Thread.sleep(500)\n assertFalse(model.isLoading)"),
            "a queue that drains" to test("queue.add(job)\n Thread.sleep(500)\n assertEquals(0, queue.size)"),
            "an entry that expires" to test("cache.put(1)\n Thread.sleep(150)\n assertNull(cache.get(1))"),
            "no error yet" to test("service.start()\n Thread.sleep(1000)\n assertNull(service.error)\n assertEquals(3, service.sent)"),
            "a flag that no loop reads" to test("service.start()\n Thread.sleep(500)\n service.enabled = false\n assertEquals(3, service.sent)"),
            "another check after the signal" to test("waitFor { assertEquals(1, queue.size) }\n Thread.sleep(500)\n assertEquals(\"done\", job.state)"),
            "a block that is no fake" to test("measure(block = { start()\n Thread.sleep(500) })\n assertEquals(1, queue.size)"),
        )
    }

    // --- websocket-origin ---

    @Test
    fun aVisitorThatAnotherFileKnows() {
        flagsEach(
            "websocket-origin",
            "a helper knows the visitor" to "fun Route.chat(room: Room) { webSocket(\"/chat\") { val user = call.currentUser()\n room.join(user) } }",
            "a route for admins" to "fun Route.admin(room: Room) { webSocket(\"/admin\") { for (frame in incoming) room.run(call.userId, frame) } }",
            "a file that counts who leaves" to
                "class Config : WebSocketMessageBrokerConfigurer { override fun registerStompEndpoints(r: Registry) { r.addEndpoint(\"/ws\").setAllowedOriginPatterns(\"*\") }\n" +
                " fun count(c: StompCommand) { if (c == StompCommand.DISCONNECT) metrics.left() } }",
        )
    }

    // --- guessable-token ---

    @Test
    fun aTypeThatMakesItsOwnRandomValue() {
        fun make(name: String, value: String) = "fun a() { val $name = $value\n save($name) }"
        silentEach(
            "guessable-token",
            "a UUID of Kotlin" to make("token", "Uuid.random().toString()"),
            "with its package" to make("token", "kotlin.uuid.Uuid.random().toString()"),
            "a nonce" to make("nonce", "Nonce.random()"),
            "a key" to make("secretKey", "SecretKey.random()"),
            "a sortable ID" to make("sessionId", "ULID.random()"),
        )
        flagsEach(
            "guessable-token",
            "a letter" to make("token", "letters.random()"),
            "a letter of a constant" to make("token", "(1..20).map { LETTERS.random() }.joinToString(\"\")"),
            "a letter of a range" to make("token", "('a'..'z').random().toString()"),
            "a text in another order" to make("token", "\"abcdef\".toList().shuffled()"),
            "a number" to make("token", "Math.random()"),
        )
    }

    // --- secret-compare ---

    @Test
    fun theNameOfAGuess() {
        flagsEach(
            "secret-compare",
            "the key before" to "fun a(apiKey: String, previousApiKey: String) = apiKey == previousApiKey",
            "the token before" to "fun a(oldToken: String, token: String) = oldToken == token",
            "a stored row" to "fun a(stored: Session, given: Session) = stored.token == given.token",
            "a password that is there" to "fun a(password: String, existingPassword: String) = password == existingPassword",
            "an enum named after the field" to "fun a(apiKey: String) = apiKey == DefaultApiKey.VALUE",
            "a class about leaks" to "class CompromisedAccounts { fun a(given: String, apiKey: String) = given == apiKey }",
        )
    }

    @Test
    fun aSecretInTheCode() {
        fun literal(name: String, text: String) = "fun a($name: String) = $name == \"$text\""
        flagsEach(
            "secret-compare",
            "a hook" to literal("webhookToken", "super-secret-hook"),
            "words" to literal("token", "supersecrettoken"),
            "a name" to literal("adminToken", "admin"),
            "a default" to literal("apiKey", "default-admin-key-91"),
            "an example" to literal("password", "example"),
            "digits" to literal("otp", "123456"),
            "a constant" to "fun a(password: String) = password == DEFAULT_PASSWORD",
            "a constant for admins" to "fun a(apiKey: String) = apiKey == KEY_ADMIN",
            "a branch" to "fun a(token: String) = when (token) { \"admin\" -> true; else -> false }",
        )
        silentEach("secret-compare", "a sign of a parser" to literal("token", ".."))
    }

    @Test
    fun aListThatHoldsNoSecret() {
        silentEach(
            "secret-compare",
            "a search index" to "class Index(private val tokens: List<String>) { fun has(word: String) = word in tokens }",
            "a search index, by a call" to "fun a(word: String, tokens: List<String>) = tokens.contains(word)",
            "passwords that are too easy" to "fun a(password: String, commonPasswords: List<String>) = password in commonPasswords",
        )
        flagsEach(
            "secret-compare",
            "keys" to "fun a(given: String, apiKeys: List<String>) = given in apiKeys",
            "signatures" to "fun a(signature: String, signatures: List<String>) = signature in signatures",
            "tokens of a kind" to "fun a(given: String, accessTokens: List<String>) = accessTokens.contains(given)",
        )
    }

    @Test
    fun anAppCanBeAServerToo() {
        for (profile in listOf(Profile.MOBILE, Profile.NATIVE_MODULE)) {
            check("secret-compare" in RuleRegistry.forProfile(profile).map { it.name }) { "off for $profile" }
        }
        flagsEach(
            "secret-compare",
            "a server in the app" to "fun Application.pair(token: String) = routing { get(\"/files\") { if (call.request.headers[\"X-Token\"] == token) call.respond(1) } }",
            "a provider for other apps" to "class Share : ContentProvider() { override fun call(method: String, arg: String?) = if (arg == pairingToken) open() else null }",
        )
    }

    // --- bounded-read ---

    @Test
    fun aStreamUnderAnyName() {
        flagsEach(
            "bounded-read",
            "a connection" to "fun a(con: HttpURLConnection) = con.inputStream.readBytes()",
            "a message" to "fun a(message: HttpInputMessage) = message.inputStream.readBytes()",
            "a field" to "class A(url: URL) { private val link = url.openConnection() as HttpURLConnection\n fun a() = link.inputStream.readBytes() }",
            "a socket" to "fun a(clientSocket: Socket) = clientSocket.inputStream.readAllBytes()",
            "a connection named after a process" to "fun a(process: HttpURLConnection) = process.inputStream.readBytes()",
            "the request of an exchange" to "fun a(exchange: Exchange) = exchange.request.inputStream.readBytes()",
            // A servlet limits a part only when somebody sets `maxFileSize`.
            "a part of a servlet" to "import jakarta.servlet.http.Part\nfun a(body: Part) = body.inputStream.readBytes()",
            "a part of our own" to "class Part(val inputStream: InputStream)\nfun a(body: Part) = body.inputStream.readBytes()",
            "an HTTP client that executes" to "fun a(http: Http, url: String) = http.exec(url).inputStream.readBytes()",
            "its answer under a name" to "fun a(http: Http, url: String) { val answer = http.exec(url)\n use(answer.inputStream.readBytes()) }",
            "an address that a resource holds" to "fun a(http: Http) = http.open(ClassPathResource(\"url.txt\")).inputStream.readBytes()",
            "an address that a process prints" to "fun a() = ProcessBuilder(\"url\").start().let { http.open(it) }.inputStream.readBytes()",
        )
        silentEach(
            "bounded-read",
            "an upload" to "fun a(body: MultipartFile) = body.inputStream.readBytes()",
            "a child process" to "fun a(child: Process) = child.inputStream.readBytes()",
            "a child process of the runtime" to "fun a() = Runtime.getRuntime().exec(\"uname\").inputStream.readBytes()",
            "a child process of a runtime with a name" to "fun a(runtime: Runtime) = runtime.exec(\"uname\").inputStream.readBytes()",
            "a child process of the class" to
                "class A { private val runtime = Runtime.getRuntime()\n fun a() { val child = runtime.exec(\"uname\")\n use(child.inputStream.readBytes()) } }",
            "a child process with its settings" to
                "fun a() = ProcessBuilder(\"uname\").redirectErrorStream(true).start().inputStream.readBytes()",
            "a child process that starts here" to "fun a() { val child = ProcessBuilder(\"uname\").start()\n use(child.inputStream.readBytes()) }",
        )
    }

    // --- mobile ---

    @Test
    fun aServiceStartsOnTheMainThread() {
        fun service(callback: String) = "class Push : FirebaseMessagingService() { override fun $callback { runBlocking { load() } } }"
        flagsEach("android-runblocking-on-main", "it starts" to service("onCreate()"), "it ends" to service("onDestroy()"))
        silentEach("android-runblocking-on-main", "a message" to service("onMessageReceived(m: Message)"), "a token" to service("onNewToken(token: String)"))
    }

    @Test
    fun aContextIsWhatTheFileAssigns() {
        fun holder(assigned: String) = "object Holder { private var appContext: Context? = null\n fun init(c: Activity) { appContext = $assigned } }"
        flagsEach(
            "native-bridge-activity-leak",
            "an activity" to holder("c"),
            "an activity first" to
                "object Holder { private var ctx: Context? = MainActivity.instance\n fun init(c: Context) { ctx = c.applicationContext } }",
            "nothing that we see" to "object Holder { private var applicationContext: Context? = null }",
            "a map that loses one of many" to "private val running: MutableMap<String, ReactContext> = mutableMapOf()\nfun stop(key: String) { running.remove(key) }",
        )
        silentEach(
            "native-bridge-activity-leak",
            "the application" to holder("c.applicationContext"),
            "the application, later" to "object Holder { private lateinit var ctx: Context\n fun init(c: Context) { ctx = c.applicationContext } }",
        )
    }

    @Test
    fun aBlockingFunctionBesideItsAsyncOne() {
        fun module(other: String) = "fun d() = ModuleDefinition { $other\n Function(\"copySync\") { a: File -> runBlocking { a.copy() } } }"
        silentEach("native-bridge-sync-blocking", "the caller can choose" to module("AsyncFunction(\"copy\") { a: File -> a.copy() }"))
        flagsEach("native-bridge-sync-blocking", "the caller can't" to module("AsyncFunction(\"move\") { a: File -> a.move() }"))
    }

    // --- pooled-session ---

    @Test
    fun aTableThatSomebodyElseDrops() {
        flagsEach(
            "pooled-session",
            "when it is closed" to "class T(val db: Db) { fun create() { db.execute(\"CREATE TEMPORARY TABLE staged (id bigint)\") }\n fun close() { db.execute(\"DROP TABLE staged\") } }",
        )
    }

    // --- redirect-target and session-cookie ---

    @Test
    fun anAddressThatStaysHere() {
        fun go(body: String, parameter: String = "next: String") = "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam $parameter): String { $body } }"
        silentEach(
            "redirect-target",
            "backslashes become slashes" to
                go("val clean = next.replace('\\\\', '/')\n return if (clean.startsWith(\"/\") && !clean.startsWith(\"//\") && clean.none { it < ' ' }) \"redirect:\$clean\" else \"redirect:/\""),
            "control characters go" to
                go("val clean = next.filterNot { it.isISOControl() }.replace('\\\\', '/')\n return if (clean.startsWith(\"/\") && !clean.startsWith(\"//\")) \"redirect:\$clean\" else \"redirect:/\""),
            "a number" to go("return \"redirect:\$id\"", "id: Long"),
            "an ID" to go("return \"redirect:\$id\"", "id: UUID"),
            "one of our tabs" to go("return \"redirect:\${tab.path}\"", "tab: Tab") + "\nenum class Tab(val path: String) { HOME(\"/home\") }",
            "a folder of ours" to go("return if (next.startsWith(\"/app/\")) \"redirect:\$next\" else \"redirect:/\""),
            "a site of ours" to go("return if (next.startsWith(\"https://app.example.com/\")) \"redirect:\$next\" else \"redirect:/\""),
        )
        flagsEach(
            "redirect-target",
            "a control character that stays" to
                go("val clean = next.replace('\\\\', '/')\n return if (clean.startsWith(\"/\") && !clean.startsWith(\"//\")) \"redirect:\$clean\" else \"redirect:/\""),
            "a backslash that comes back" to
                go("val clean = next.filterNot { it.isISOControl() || it == '\\\\' }.replace(\"!\", \"\\\\\")\n return if (clean.startsWith(\"/\") && !clean.startsWith(\"//\")) \"redirect:\$clean\" else \"redirect:/\""),
            "a type that we don't see" to go("return \"redirect:\${next.value}\"", "next: ReturnUrl"),
            "a tab of another file" to go("return \"redirect:\${tab.path}\"", "tab: Tab"),
            "all headers" to "@Controller class A { @GetMapping(\"/go\") fun go(@RequestHeader h: HttpHeaders): String { return \"redirect:\${h.getFirst(\"X-Next\")}\" } }",
            "slashes become something else" to
                go("val clean = next.replace(' ', '/')\n return if (clean.startsWith(\"/\") && !clean.startsWith(\"//\")) \"redirect:\$clean\" else \"redirect:/\""),
            "the start of a site" to go("return if (next.startsWith(\"https://app.example.com\")) \"redirect:\$next\" else \"redirect:/\""),
            "a list of addresses" to go("return \"redirect:\${next.first()}\"", "next: List<String>"),
            "a pattern that lets a host in" to go("return if (next.matches(Regex(\"^/[a-z/]*$\"))) \"redirect:\$next\" else \"redirect:/\""),
            "a hole in the host" to
                "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam host: String) = ResponseEntity.status(302).location(UriComponentsBuilder.fromUriString(\"https://{host}/cb\").buildAndExpand(host).toUri()).build<Void>() }",
        )
    }

    @Test
    fun anAddressThatABuilderMakes() {
        fun go(builder: String, more: String = "", end: String = "toUriString()") =
            "$more\n@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String) = RedirectView($builder.$end) }"
        flagsEach(
            "redirect-target",
            "a hole in the host of a constant" to
                go("UriComponentsBuilder.fromUriString(CB).buildAndExpand(next)", "private const val CB = \"https://{host}/cb\""),
            "a hole in the host, without a scheme" to go("UriComponentsBuilder.fromUriString(\"//{host}/cb\").buildAndExpand(next)"),
            "a hole behind the host, without a slash" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com{next}\").buildAndExpand(next)"),
            "a hole after a user" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com@{next}/\").buildAndExpand(next)"),
            "a path that is one hole" to go("UriComponentsBuilder.fromPath(\"/{next}\").buildAndExpand(next)"),
            "a path and nothing else" to go("UriComponentsBuilder.newInstance().pathSegment(next)"),
            "a path, and a scheme" to go("UriComponentsBuilder.newInstance().scheme(\"https\").pathSegment(next)"),
            "an address that we don't see" to go("UriComponentsBuilder.fromUriString(images.url).buildAndExpand(next)"),
            "a query of an address that we don't see" to go("UriComponentsBuilder.fromUriString(images.url).queryParam(\"next\", next)"),
            "an address under two names" to
                go("UriComponentsBuilder.fromUriString(CB).buildAndExpand(next)", "private const val CB = \"https://app.example.com/{id}\"\nfun open(CB: String) = CB"),
            "an address that can change" to
                go("UriComponentsBuilder.fromUriString(base).buildAndExpand(next)", "var base = \"https://app.example.com/{id}\""),
            "a constant of another file" to
                go("UriComponentsBuilder.fromUriString(Urls.CB).buildAndExpand(next)", "private const val CB = \"https://app.example.com/{id}\""),
            "another host" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com/{id}\").host(tenant.host).buildAndExpand(next)"),
            "the host itself" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com/\").host(next)"),
        )
        silentEach(
            "redirect-target",
            "a hole in the path" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com/orders/{id}\").buildAndExpand(next)"),
            "a hole in the path of a constant" to
                go("UriComponentsBuilder.fromUriString(CB).buildAndExpand(next)", "private const val CB = \"https://app.example.com/{id}\""),
            "a constant of an object" to
                go("UriComponentsBuilder.fromUriString(Urls.CB).buildAndExpand(next)", "object Urls { const val CB = \"https://app.example.com/{id}\" }"),
            "a part of the path" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com\").path(\"/orders\").pathSegment(next)"),
            "a query" to go("UriComponentsBuilder.fromUriString(\"https://app.example.com/login\").queryParam(\"next\", next).encode().build()"),
            "a scheme and a host" to go("UriComponentsBuilder.newInstance().scheme(\"https\").host(\"app.example.com\").pathSegment(next)"),
            "a builder with a name" to
                "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String): RedirectView { val base = UriComponentsBuilder.fromUriString(\"https://app.example.com/\")\n" +
                " return RedirectView(base.pathSegment(next).toUriString()) } }",
        )
    }

    @Test
    fun aViewNameWithMoreThanItsInput() {
        fun go(name: String) = "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String) = $name }"
        flagsEach(
            "redirect-target",
            "a slash in front" to go("\"redirect:/\$next\""),
            "a slash in front, in two pieces" to go("\"redirect:/\" + next"),
            "a slash in front, in three pieces" to go("\"redirect:\" + \"/\" + next"),
            "the host" to go("\"redirect:https://\$next/x\""),
            "the host, without a scheme" to go("\"redirect:/\" + \"/\$next/x\""),
            "the end of the host" to go("\"redirect:https://app.example.com\$next\""),
            "behind an address that may end in its host" to go("\"redirect:\$frontend\$next\""),
            "behind a path that may be empty" to go("\"redirect:\${request.contextPath}/\$next\""),
        )
        silentEach(
            "redirect-target",
            "a site of ours" to go("\"redirect:https://app.example.com/orders/\$next\""),
            "a site of ours, in two pieces" to go("\"redirect:https://app.example.com/\" + next"),
            "a path of a site" to go("\"redirect:\$frontend/orders/\$next\""),
            "a query of a page" to go("\"redirect:\$login?next=\$next\""),
            "a line of a log" to go("logger.info(\"redirect: \$next\")"),
        )
    }

    @Test
    fun aLocationHeaderOfSpring() {
        fun go(body: String) = "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String): Any { $body } }"
        flagsEach(
            "redirect-target",
            "of some headers" to go("headers.location = URI.create(next)"),
            "of an answer" to go("response.headers.location = URI.create(next)"),
            "of new headers" to go("return HttpHeaders().apply { location = URI.create(next) }"),
            "of new headers with a name" to go("val h = HttpHeaders()\n h.location = URI.create(next)\n return h"),
            "in the block of an answer" to go("return ResponseEntity.status(302).headers { it.location = URI.create(next) }.build<Void>()"),
            "of a parameter" to "class A { @GetMapping(\"/go\") fun go(@RequestParam next: String, out: HttpHeaders) { out.location = URI.create(next) } }",
        )
        silentEach(
            "redirect-target",
            "a page of ours" to go("headers.location = URI.create(\"/orders/\$next\")"),
            "where somebody lives" to go("profile.location = next"),
            "where somebody lives, in a block" to go("return Profile().apply { location = next }"),
        )
    }

    @Test
    fun aHelperIsWhatItsBodyChecks() {
        fun go(use: String, helper: String) = "@Controller class A { @GetMapping(\"/go\") fun go(@RequestParam next: String): String { $use } }\n$helper"
        val asks = "return if (isSafeRedirect(next)) \"redirect:\$next\" else \"redirect:/\""
        val slashes = "path.startsWith(\"/\") && !path.startsWith(\"//\")"
        val chars = "path.none { it == '\\\\' || it.isISOControl() }"
        flagsEach(
            "redirect-target",
            "only slashes" to go(asks, "fun isSafeRedirect(path: String) = $slashes"),
            "only slashes, under another name" to go(asks.replace("isSafeRedirect", "isLocalPath"), "fun isLocalPath(path: String) = $slashes"),
            "slashes and a backslash" to go(asks, "fun isSafeRedirect(path: String) = $slashes && '\\\\' !in path"),
            "only one of its answers" to go(asks, "fun isSafeRedirect(path: String): Boolean { if (path.startsWith(\"http\")) return true\n return $slashes && $chars }"),
            "another argument" to go(asks.replace("(next)", "(next, \"/\")"), "fun isSafeRedirect(raw: String, path: String) = $slashes && $chars"),
            "a part of the value" to go(asks.replace("(next)", "(next.drop(1))"), "fun isSafeRedirect(path: String) = $slashes && $chars"),
            "another value under the same name" to
                go(asks, "fun isSafeRedirect(path: String): Boolean { val path = home()\n return $slashes && $chars }"),
            "itself" to go(asks, "fun isSafeRedirect(path: String): Boolean = isSafeRedirect(path)"),
            "nothing to read" to go(asks, "interface Check { fun isSafeRedirect(path: String): Boolean }"),
            "a text that it makes safe, with slashes only" to
                go("return \"redirect:\" + safeRedirect(next)", "fun safeRedirect(path: String) = if ($slashes) path else \"/\""),
            "an extension" to go(asks.replace("isSafeRedirect(next)", "next.isLocal()"), "fun String.isLocal() = startsWith(\"/\") && !startsWith(\"//\")"),
        )
        silentEach(
            "redirect-target",
            "all of it" to go(asks, "fun isSafeRedirect(path: String) = $slashes && $chars"),
            "all of it, under another name" to go(asks.replace("isSafeRedirect", "isLocalPath"), "private fun isLocalPath(path: String): Boolean = $slashes && $chars"),
            "step by step" to
                go(asks, "fun isSafeRedirect(path: String): Boolean { if (!path.startsWith(\"/\") || path.startsWith(\"//\")) return false\n return $chars }"),
            "by branches" to go(asks, "fun isSafeRedirect(path: String) = when { path.startsWith(\"//\") -> false; path.startsWith(\"/\") -> $chars; else -> false }"),
            "what it must not be" to
                go("if (isForeign(next)) return \"redirect:/\"\n return \"redirect:\$next\"", "fun isForeign(path: String) = !path.startsWith(\"/\") || path.startsWith(\"//\") || !($chars)"),
            "a list" to go(asks, "fun isSafeRedirect(path: String) = path in ALLOWED_PATHS"),
            "a helper of a helper" to go(asks, "fun isSafeRedirect(path: String) = isPlain(path) && $slashes\nfun isPlain(path: String) = $chars"),
            "a text that it makes safe" to
                go("return \"redirect:\" + safeRedirect(next)", "fun safeRedirect(path: String): String { if ($slashes && $chars) return path\n return \"/\" }"),
            "an extension" to
                go(asks.replace("isSafeRedirect(next)", "next.isLocal()"), "fun String.isLocal() = startsWith(\"/\") && !startsWith(\"//\") && none { it == '\\\\' || it.isISOControl() }"),
            "letters, digits and a few signs" to
                go(asks, "fun isSafeRedirect(path: String) = $slashes && path.all { it.isLetterOrDigit() || it in \"/-_\" }"),
        )
        // The advice must not lead back to the same hole.
        val advice = findings("redirect-target", go("return \"redirect:\$next\"", "")).single().message
        assertTrue(listOf("allowlist", "backslash", "control character").all { it in advice }, advice)
    }

    @Test
    fun aCookieThatAHelperHardens() {
        val harden = "{ cookie.secure = true; cookie.extensions[\"SameSite\"] = \"lax\" }"
        fun ktor(block: String) = "fun Application.a() { install(Sessions) { cookie<UserSession>(\"SESSION\") { $block } } }"
        silentEach(
            "session-cookie",
            "a helper of the file" to ktor("hardened()") + "\nprivate fun Builder.hardened() $harden",
            "a helper of another file" to ktor("cookie.harden()"),
            "a block with the cookie" to
                "fun a(r: R, id: String) { val cookie = Cookie(\"SESSION\", id)\n with(cookie) { isHttpOnly = true; secure = true; setAttribute(\"SameSite\", \"Lax\") }\n r.addCookie(cookie) }",
            "a helper that gets the cookie" to
                "fun a(r: R, id: String) { val cookie = Cookie(\"SESSION\", id)\n harden(cookie)\n r.addCookie(cookie) }\n" +
                "private fun harden(c: Cookie) { c.isHttpOnly = true; c.secure = true; c.setAttribute(\"SameSite\", \"Lax\") }",
            "a cookie that is read" to "fun a(request: Request) = request.cookie<String>(\"session\")",
            "a cookie of http4k" to
                "fun a(id: String) = Response(OK).cookie(Cookie(\"session\", id, secure = true, httpOnly = true, sameSite = SameSite.Lax))",
            "settings of the file" to
                "private val LAX = mapOf(\"SameSite\" to \"Lax\")\nfun a(call: Call, id: String) = call.response.cookies.append(\"session\", id, httpOnly = true, secure = true, extensions = LAX)",
        )
        flagsEach(
            "session-cookie",
            "a cookie of http4k that goes everywhere" to
                "fun a(id: String) = Response(OK).cookie(Cookie(\"session\", id, secure = true, httpOnly = true, sameSite = SameSite.None))",
            "a cookie of Spring that goes everywhere" to
                "fun a(id: String) = ResponseCookie.from(\"session\", id).httpOnly(true).secure(true).sameSite(SameSite.NONE.attributeValue()).build()",
            "plain HTTP beside a call that we don't know" to ktor("requireNotNull(config); cookie.secure = false; cookie.extensions[\"SameSite\"] = \"lax\""),
            "scripts beside a call that we don't know" to ktor("prepare(config); cookie.httpOnly = false; cookie.secure = true; cookie.extensions[\"SameSite\"] = \"lax\""),
            "plain HTTP, and a helper of another file" to ktor("cookie.secure = false; cookie.harden()"),
            "a check of the settings, and nothing else" to ktor("requireNotNull(config)"),
            "a helper of the file that forgets one" to ktor("named()") + "\nprivate fun Builder.named() { cookie.path = \"/\" }",
            "a block with another cookie" to
                "fun a(r: R, id: String) { val cookie = Cookie(\"SESSION\", id)\n with(other) { isHttpOnly = true; secure = true; setAttribute(\"SameSite\", \"Lax\") }\n r.addCookie(cookie) }",
            "settings that nobody sees" to
                "fun a(call: Call, id: String) = call.response.cookies.append(\"session\", id, httpOnly = true, secure = true, extensions = COOKIE_SETTINGS)",
        )
    }
}
