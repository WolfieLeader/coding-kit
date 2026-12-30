package dev.codingkit.kotlin

import org.junit.jupiter.api.Test

/** A decoded token is trusted only where a signature check has surely run and its answer was heard. */
class TokenFlowTest {
    private fun flags(vararg cases: Pair<String, String>) = flagsEach("token-check", *cases)

    private fun silent(vararg cases: Pair<String, String>) = silentEach("token-check", *cases)

    /** Reads the subject after [check]. */
    private fun decoded(check: String) = "fun a(token: String): Any? {\n val jwt = JWT.decode(token)\n $check\n return jwt.subject\n}"

    private fun parsed(check: String) = "fun a(token: String): Any? {\n val jwt = SignedJWT.parse(token)\n $check\n return jwt.subject\n}"

    /** The same, when nothing reads the token afterwards. */
    private fun parsedOnly(check: String) = "fun a(token: String) {\n val jwt = SignedJWT.parse(token)\n $check\n}"

    // --- The check must surely run ---

    private val skippable = listOf(
        "if (strict) CHECK",
        "if (strict) { CHECK }",
        "if (lax) log(1) else CHECK",
        "if (false) CHECK",
        "strict && CHECK",
        "lax || CHECK",
        "when (mode) { Mode.STRICT -> CHECK; else -> Unit }",
        "val f = { CHECK }",
        "fun later() { CHECK }",
        "fun later() = CHECK",
        "runCatching { CHECK }",
        "val r = runCatching { CHECK }",
        "try { CHECK } catch (e: Exception) { log(e) }",
        "try { CHECK } catch (e: A) { throw e } catch (e: B) { log(e) }",
        "try { CHECK } catch (e: Exception) { call.respond(401) }",
        "try { CHECK } catch (e: Exception) { return jwt.subject }",
        "try { load() } catch (e: Exception) { CHECK }",
        "others.forEach { CHECK }",
        "for (other in others) CHECK",
        "while (busy()) { CHECK }",
        "launch { CHECK }",
        "cached ?: CHECK",
        "run { if (lax) return@run\n CHECK }",
    )

    @Test
    fun aCheckThatMayBeSkippedVouchesForNothing() {
        for (check in listOf("verifyToken(jwt)", "verifyToken(token)", "verifier.verify(token)", "parser.parseSignedClaims(token)")) {
            flags(*skippable.map { "$it with $check" to decoded(it.replace("CHECK", check)) }.toTypedArray())
        }
        flags("null verifier" to decoded("verifier?.verify(token)"))
    }

    @Test
    fun aCheckThatSurelyRunsCounts() {
        val sure = listOf(
            "CHECK",
            "val verified = CHECK",
            "try { CHECK } catch (e: Exception) { throw Denied(e) }",
            "try { CHECK } catch (e: Exception) { log(e)\n return null }",
            "try { CHECK } catch (e: Exception) { error(\"bad\") }",
            "try { CHECK } finally { close() }",
            "withContext(Dispatchers.IO) { CHECK }",
            "run { CHECK }",
            "runCatching { CHECK }.getOrThrow()",
            "if (CHECK == null) return null",
        )
        for (check in listOf("verifyToken(jwt)", "verifier.verify(token)")) {
            silent(*sure.map { "$it with $check" to decoded(it.replace("CHECK", check)) }.toTypedArray())
        }
        silent(
            "null verifier leaves" to decoded("verifier?.verify(token) ?: return null"),
            "asserted verifier" to decoded("verifier?.verify(token)!!"),
            "checked first" to "fun a(token: String): Any? {\n verifier.verify(token)\n return JWT.decode(token).subject\n}",
            "both inside one branch" to "fun a(token: String) { if (token != EMPTY) { val jwt = JWT.decode(token)\n verifyToken(jwt)\n use(jwt) } }",
            "both inside one try" to
                "fun a(token: String) { try { val jwt = JWT.decode(token)\n verifyToken(jwt)\n use(jwt.subject) } catch (e: Exception) { log(e) } }",
            "route" to "fun Route.a() { post(\"/a\") { val jwt = JWT.decode(token)\n if (jwt.issuer == null) return@post\n verifyToken(jwt)\n use(jwt) } }",
        )
    }

    // --- Nothing may read the claims before it ---

    @Test
    fun claimsAreNotUsedBeforeTheCheck() {
        flags(
            "returned first" to "fun a(token: String): Any? { val jwt = JWT.decode(token)\n return jwt.subject\n verifyToken(jwt) }",
            "returned early" to "fun a(token: String): Any? { val jwt = JWT.decode(token)\n if (fast) return jwt.subject\n verifyToken(jwt)\n return null }",
            "used first" to "fun a(token: String) { val jwt = JWT.decode(token)\n grant(jwt.subject)\n verifyToken(jwt) }",
            "used through a name" to "fun a(token: String) { val sub = JWT.decode(token).subject\n grant(sub)\n verifyToken(token) }",
            "used where decoded" to "fun a(token: String) { grant(JWT.decode(token).subject)\n verifyToken(token) }",
            "decides first" to "fun a(token: String) { val jwt = JWT.decode(token)\n if (jwt.isAdmin) { grant() }\n verifyToken(jwt) }",
            "answers first" to "fun a(token: String): Boolean { val jwt = JWT.decode(token)\n if (jwt.isAdmin) return true\n verifyToken(jwt)\n return false }",
            "stored in a field" to "fun a(token: String) { current = JWT.decode(token).subject\n verifyToken(token) }",
            "kept after a failed check" to """
                fun a(token: String) {
                    var sub: String? = null
                    try { sub = JWT.decode(token).subject; verifyToken(token) } catch (e: Exception) { log(e) }
                    grant(sub)
                }
            """,
            "a claim named like a header member" to
                "fun a(token: String): Boolean { val claims = JWT.decode(token).claims\n if (claims.type == ADMIN) { grant() }\n verifyToken(token) }",
            "lambda called first" to "fun a(token: String) { val f = { JWT.decode(token).subject }\n grant(f())\n verifyToken(token) }",
        )
        silent(
            "issuer picks the key" to """
                fun a(token: String): String? {
                    val iss = JWT.decode(token).issuer
                    val key = keys[iss] ?: return null
                    val verifier = JWT.require(key).build()
                    return verifier.verify(token).subject
                }
            """,
            "key looked up in place" to "fun a(token: String) = verifiers.getValue(JWT.decode(token).keyId).verify(token).subject",
            "no such key" to "fun a(token: String) = verifiers[JWT.decode(token).keyId]?.verify(token)?.subject",
            "null when the check fails" to """
                fun a(token: String): Any? {
                    val kid = JWT.decode(token).keyId
                    return try { verifierFor(kid).verify(token) } catch (e: Exception) { null }
                }
            """,
            "one verifier per kind" to
                "fun a(token: String) = if (JWT.decode(token).algorithm == RSA) rsa.verify(token) else hmac.verify(token)",
            "early exits" to """
                fun a(token: String): Any? {
                    val jwt = JWT.decode(token)
                    require(jwt.issuer == ISSUER)
                    if (jwt.subject == null) return null
                    logger.debug("token of ${'$'}{jwt.subject}")
                    verifyToken(jwt)
                    return jwt.subject
                }
            """,
            "assigned" to "fun a(token: String) { var jwt: Any? = null\n try { jwt = JWT.decode(token) } catch (e: E) { return }\n verifyToken(jwt)\n use(jwt) }",
        )
    }

    // --- The name must still hold the token ---

    @Test
    fun aCheckOfAnotherValueUnderTheSameNameCountsForNothing() {
        flags(
            "decoded value replaced" to
                "fun a(token: String): Any? { var jwt = JWT.decode(token)\n val sub = jwt.subject\n jwt = other\n verifyToken(jwt)\n return sub }",
            "token replaced" to "fun a(token: String): Any? { val jwt = JWT.decode(token)\n token = other\n verifier.verify(token)\n return jwt.subject }",
            "token replaced after the check" to "fun a(token: String) { verifier.verify(token)\n token = next()\n use(JWT.decode(token)) }",
            "shadowed by a parameter" to decoded("others.forEach { jwt -> verifyToken(jwt) }"),
            "shadowed in a block that runs" to decoded("other.let { jwt -> verifyToken(jwt) }"),
            "shadowed by a value" to decoded("run { val jwt = other\n verifyToken(jwt) }"),
            "shadowed by a loop" to decoded("for (token in others) verifier.verify(token)"),
        )
    }

    // --- Somebody must hear the answer ---

    private val unheard = listOf(
        "jwt.verify(key)",
        "if (strict) jwt.verify(key)",
        "val ok = jwt.verify(key)",
        "val _ = jwt.verify(key)",
        "log(jwt.verify(key))",
        "if (!jwt.verify(key)) log(\"bad\")",
        "if (!jwt.verify(key)) call.respond(401)",
        "if (strict && !jwt.verify(key)) throw Denied()",
        "if (strict) check(jwt.verify(key))",
        "check(jwt.verify(key) || lax)",
        "val ok = jwt.verify(key)\n if (!ok) log(\"bad\")",
        "val ok = jwt.verify(key)\n log(ok)",
        "val ok = if (strict) jwt.verify(key) else true\n if (!ok) return null",
        "if (!verifyToken(jwt)) log(\"bad\")",
        "val ok = verifyToken(jwt)\n if (!ok) log(\"bad\")",
        "strict && verifyToken(jwt)",
    )

    @Test
    fun anAnswerThatNobodyHearsChecksNothing() {
        flags(*unheard.map { it to parsed(it) }.toTypedArray())
        flags(*unheard.map { "$it, unread" to parsedOnly(it) }.toTypedArray())
        flags(
            "declared as Boolean" to parsed("verifyToken(jwt)") + "\nfun verifyToken(jwt: SignedJWT): Boolean = jwt.verify(KEY)",
            "used in the wrong branch" to parsed("if (jwt.verify(key)) return null"),
            "returned when it fails" to parsed("if (!jwt.verify(key)) return jwt.subject"),
            "empty branch" to parsed("if (jwt.verify(key)) { }"),
            "or first" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n return jwt.isAdmin || jwt.verify(key) }",
            "or" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n return jwt.verify(key) || jwt.subject == ROOT }",
        )
    }

    @Test
    fun anAnswerThatDecidesCounts() {
        val heard = listOf(
            "check(jwt.verify(key))",
            "require(jwt.verify(key)) { \"bad token\" }",
            "if (!jwt.verify(key)) return null",
            "if (!jwt.verify(key)) { logger.warn(\"bad \${jwt.subject}\")\n throw Denied() }",
            "if (jwt.verify(key) == false) return null",
            "if (!jwt.verify(key) || jwt.isExpired) return null",
            "val ok = jwt.verify(key)\n if (!ok) return null",
            "val ok = jwt.verify(key)\n check(ok)",
            "if (!verifyToken(jwt)) return null",
        )
        silent(*heard.map { it to parsed(it) }.toTypedArray())
        silent(*heard.map { "$it, unread" to parsedOnly(it.replace("return null", "return")) }.toTypedArray())
        silent(
            "inside the branch" to "fun a(token: String) { val jwt = SignedJWT.parse(token)\n if (jwt.verify(key)) use(jwt) }",
            "with a null check" to "fun a(token: String) { val jwt = SignedJWT.parse(token)\n if (jwt != null && jwt.verify(key)) use(jwt) }",
            "returned" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n return jwt.verify(key) }",
            "returned with an expiry" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n return jwt.verify(key) && jwt.expiry > now }",
            "returned after an expiry" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n return jwt.expiry > now && jwt.verify(key) }",
            "when" to "fun a(token: String): Any? { val jwt = SignedJWT.parse(token)\n return when { jwt.verify(key) -> jwt.subject; else -> null } }",
            "returned from a try" to "fun a(token: String) = try { val jwt = SignedJWT.parse(token)\n jwt.verify(key) } catch (e: Exception) { false }",
            "returned by name" to "fun a(token: String): Boolean { val jwt = SignedJWT.parse(token)\n val ok = jwt.verify(key)\n return ok }",
            "throwing extension" to parsed("jwt.verifySignature(key)") + "\nfun SignedJWT.verifySignature(key: Key) { check(verify(key)) }",
        )
    }

    // --- The name must be about the signature ---

    @Test
    fun onlyACheckOfTheSignatureCounts() {
        val others = listOf(
            "verifyNotBefore", "verifyExpiresAt", "verifyIssuedAt", "verifyAudiences", "verifyTenant", "verifyPermissions", "verifyNotNull",
            "verifyNotBlank", "verifyCaptcha", "verifyWithoutSignature", "verifyUser", "verifySignIn", "verifyAudience", "verifyExpiration",
            "verifyTokenExpiry", "verifyTokenAudience", "verifyTokenIssuer", "verifyTokenFormat", "verifyTokenType", "verifyJwtClaims",
            "verifyTokenNotRevoked", "verifyTokenIsPresent", "verifyUnsignedToken",
        )
        flags(*others.map { it to decoded("$it(jwt)") }.toTypedArray())
        val signature = listOf(
            "verify", "verifyToken", "verifyJwt", "verifyJwtToken", "verifyJWT", "verifyJws", "verifySignature", "verifySig", "verifyIdToken",
            "verifyAccessToken", "verifyOidc", "auth.verifyToken",
        )
        silent(*signature.map { it to decoded("$it(jwt)") }.toTypedArray())
    }

    // --- A forged claim decides nothing ---

    @Test
    fun anUncheckedClaimMayOnlyTurnTheTokenDown() {
        flags(
            *listOf(
                "if (jwt.isAdmin) return adminPage()",
                "if (jwt.isAdmin) { grantAdmin(); return null }",
                "if (jwt.isAdmin) { grantAdmin() } else { return null }",
                "if (jwt.isAdmin) return null else grantAdmin()",
                "if (jwt.isAdmin) { call.respond(adminPage()); return null }",
                "if (jwt.isAdmin) return call.respond(adminPage())",
                "val key = when (jwt.role) { ADMIN -> return adminPage(); else -> KEY }",
            ).map { it to decoded("$it\n verifyToken(jwt)") }.toTypedArray(),
            "leaves the loop" to
                "fun a(tokens: List<String>) { for (token in tokens) { val jwt = JWT.decode(token)\n if (jwt.isAdmin) break\n verifyToken(jwt) } }",
        )
        silent(
            *listOf(
                "if (jwt.isStale) return null",
                "if (jwt.isStale) return false",
                "if (jwt.isStale) throw Denied()",
                "if (jwt.isStale) error(\"stale\")",
                "if (jwt.isStale) { logger.info(\"stale\")\n call.respond(HttpStatusCode.Unauthorized)\n return null }",
                "if (jwt.isStale) { log(\"stale\")\n call.respond(401)\n return null }",
                "if (jwt.isStale) return call.respond(HttpStatusCode.Forbidden, \"stale\")",
                "if (jwt.issuer == ISSUER) { } else { return null }",
                "val key = when (jwt.issuer) { ISSUER -> KEY; else -> return null }",
            ).map { it to decoded("$it\n verifyToken(jwt)") }.toTypedArray(),
            "next token" to
                "fun a(tokens: List<String>) { for (token in tokens) { val jwt = JWT.decode(token)\n if (jwt.isStale) continue\n verifyToken(jwt) } }",
        )
    }

    // --- A failed check ---

    @Test
    fun aCheckSaysNothingWhereItsFailureIsHandled() {
        flags(
            "decoded in the catch" to
                "fun a(token: String): Any? { try { verifyToken(token) } catch (e: Exception) { return JWT.decode(token).subject }\n return null }",
            "decoded in the finally" to "fun a(token: String) { try { verifyToken(token) } finally { grant(JWT.decode(token).subject) } }",
            "used in the finally" to decoded("try { verifyToken(jwt) } finally { grant(jwt.subject) }"),
            "used in an outer finally" to
                decoded("try { try { verifyToken(jwt) } catch (e: A) { throw e } } finally { grant(jwt.subject) }"),
            "decoded where the Result failed" to
                "fun a(token: String): Any? { return runCatching { verifyToken(token) }.getOrElse { return JWT.decode(token).subject } }",
            "used where the Result failed" to decoded("runCatching { verifyToken(jwt) }.getOrElse { return jwt.subject }"),
            "used where the check gave null" to decoded("val v = verifyToken(jwt) ?: return jwt.subject"),
            "used where the Result gave null" to decoded("val v = runCatching { verifyToken(jwt) }.getOrNull() ?: return jwt.subject"),
            "answer in the finally" to parsed("try { check(jwt.verify(key)) } finally { grant(jwt.subject) }"),
        )
        silent(
            "both in the finally" to
                "fun a(token: String) { try { load() } finally { val jwt = JWT.decode(token)\n verifyToken(jwt)\n use(jwt.subject) } }",
            "retried in the catch" to
                "fun a(token: String) { try { load() } catch (e: Exception) { verifyToken(token)\n use(JWT.decode(token).subject) } }",
        )
    }

    // --- Helpers in the same file ---

    private val yesOrNo = listOf(
        "fun verifyToken(j: SignedJWT) = j.verify(KEY)",
        "fun verifyToken(j: SignedJWT): Boolean? = j.verify(KEY)",
        "fun verifyToken(j: SignedJWT): Boolean { return j.verify(KEY) }",
        "class Keys { fun verifyToken(j: SignedJWT) = j.verify(KEY) }",
    )

    @Test
    fun aHelperThatAnswersMustBeHeard() {
        val ignored = listOf(
            "verifyToken(jwt)", "if (!verifyToken(jwt)) log(\"bad\")", "if (!verifyToken(jwt)) call.respond(401)", "val ok = verifyToken(jwt)",
        )
        for (helper in yesOrNo + "fun verifyToken(j: SignedJWT): Result<Unit> = runCatching { check(j.verify(KEY)) }") {
            flags(*ignored.map { "$it with $helper" to parsed(it) + "\n" + helper }.toTypedArray())
        }
        for (helper in yesOrNo) {
            silent(
                "exit with $helper" to parsed("if (!verifyToken(jwt)) return null") + "\n" + helper,
                "check with $helper" to parsed("check(verifyToken(jwt) == true)") + "\n" + helper,
            )
        }
        val nullable = "\nfun verifyToken(j: SignedJWT): Claims? = load(j)"
        flags(
            "a condition whatever the helper says" to parsed("if (!verifyToken(jwt)) log(1)") + "\nfun verifyToken(j: SignedJWT): Unit = check(j)",
            "null ignored" to parsed("verifyToken(jwt)") + nullable,
            "null only logged" to parsed("val v = verifyToken(jwt)\n if (v == null) log(1)") + nullable,
            "null replaced" to parsed("val v = verifyToken(jwt) ?: Guest") + nullable,
            "null only logged, helper elsewhere" to parsed("val v = verifyToken(jwt)\n if (v == null) log(1)"),
            "failure only logged" to
                parsed("if (verifyToken(jwt).isFailure) log(1)") + "\nfun verifyToken(j: SignedJWT): Result<Unit> = load(j)",
        )
        silent(
            "Unit" to parsed("verifyToken(jwt)") + "\nfun verifyToken(j: SignedJWT): Unit = check(j.verify(KEY))",
            "block" to parsed("verifyToken(jwt)") + "\nfun verifyToken(j: SignedJWT) { check(j.verify(KEY)) }",
            "object" to parsed("verifyToken(jwt)") + "\nfun verifyToken(j: SignedJWT): DecodedJWT = verifier.verify(j)",
            "object without a type" to parsed("val v = verifyToken(jwt)\n use(v.subject)") + "\nfun verifyToken(j: SignedJWT) = verifier.verify(j)",
            "null leaves" to parsed("val v = verifyToken(jwt) ?: return null") + nullable,
            "null leaves by name" to parsed("val v = verifyToken(jwt)\n if (v == null) return null") + nullable,
            "null leaves in place" to parsed("if (verifyToken(jwt) == null) return null") + nullable,
            "Result thrown" to parsed("verifyToken(jwt).getOrThrow()") + "\nfun verifyToken(j: SignedJWT): Result<Unit> = load(j)",
            "Result failure leaves" to
                parsed("if (verifyToken(jwt).isFailure) return null") + "\nfun verifyToken(j: SignedJWT): kotlin.Result<Unit> = load(j)",
            "the method around it has the same name" to
                "class A { fun verify(token: String): Boolean { val kid = JWT.decode(token).keyId\n keys.of(kid).verify(token)\n return true } }",
        )
    }

    // --- The token that was checked ---

    @Test
    fun aCheckOfTheLastTokenSaysNothingAboutTheNext() {
        fun next(check: String) =
            "fun a(first: String, token: String) { var jwt = JWT.decode(first)\n $check\n jwt = JWT.decode(token)\n use(jwt.subject) }"
        flags(
            "throws" to next("verifyToken(jwt)"),
            "answers" to next("if (!jwt.verify(key)) return"),
        )
        silent("checked by its text" to next("verifyToken(jwt)\n verifier.verify(token)"))
    }

    // --- Smaller gaps ---

    @Test
    fun aReceiverThatChecksSomethingElseCountsForNothing() {
        flags(
            *listOf(
                "claimsVerifier.verify(jwt)", "audienceVerifier.verify(jwt)", "captcha.verify(jwt)", "AudienceVerifier(APP).verify(jwt)",
                "auth.captcha.verifyToken(jwt)", "recaptcha.verify(jwt)", "expiryVerifier.verify(jwt)", "verifyTokenAlgorithm(jwt)", "verifySignatureAlgorithm(jwt)", "verifyTokenLifetime(jwt)",
                "verifyTokenKid(jwt)", "verifyTokenOwner(jwt)", "verifyCsrfToken(jwt)",
            ).map { it to decoded(it) }.toTypedArray(),
        )
        silent(
            *listOf(
                "tokenVerifier.verify(jwt)", "issuerVerifier.verify(token)", "tenantVerifier.verify(token)", "headerVerifier.verify(token)",
                "existingVerifier.verify(token)", "JWT.require(KEY).withAudience(APP).build().verify(token)", "this.verifyToken(jwt)",
            ).map { it to decoded(it) }.toTypedArray(),
        )
    }

    @Test
    fun aLabeledExitSkipsTheCheck() {
        flags(
            *listOf(
                "run skip@{ if (lax) return@skip\n verifyToken(jwt) }",
                "other.let skip@{ if (lax) return@skip\n verifyToken(jwt) }",
                "withContext(IO) skip@{ if (lax) return@skip\n verifyToken(jwt) }",
                "runCatching { if (lax) return@runCatching\n verifyToken(jwt) }.getOrThrow()",
                "runCatching skip@{ if (lax) return@skip\n verifyToken(jwt) }.getOrThrow()",
                "run { try { verifyToken(jwt) } catch (e: Exception) { return@run } }",
            ).map { it to decoded(it) }.toTypedArray(),
            "leaves only the inner lambda" to
                "fun a(token: String) = run { val jwt = SignedJWT.parse(token)\n run { if (!jwt.verify(key)) return@run }\n use(jwt) }",
        )
        silent(
            "leaves the lambda that decodes" to
                "fun a(token: String) = run skip@{ val jwt = SignedJWT.parse(token)\n if (!jwt.verify(key)) return@skip null\n use(jwt) }",
        )
    }

    @Test
    fun anAnswerInAWhenOrALaterAssignmentMustBeHeard() {
        flags(
            *listOf(
                "var ok = false\n ok = verifyToken(jwt)\n if (!ok) log(\"bad\")",
                "val ok: Boolean\n ok = verifyToken(jwt)\n if (!ok) log(\"bad\")",
                "var ok = true\n if (!ok) return null\n ok = verifyToken(jwt)",
                "when (verifyToken(jwt)) { false -> log(\"bad\"); else -> Unit }",
                "when (verifyToken(jwt)) { true -> Unit; false -> log(\"bad\") }",
                "when (val ok = verifyToken(jwt)) { false -> log(ok) }",
                "when { lax -> Unit; !verifyToken(jwt) -> return null }",
                "when { !verifyToken(jwt) -> log(\"bad\") }",
                "log(verifyToken(jwt))",
                "logger.info(verifyToken(jwt))",
                // `assert` throws only when the JVM runs with `-ea`.
                "assert(verifyToken(jwt))",
                "assert(jwt.verify(key))",
                "assert(verifier.verify(token) != null)",
                "val ok = verifyToken(jwt)\n assert(ok)",
            ).map { it to decoded(it) }.toTypedArray(),
        )
        silent(
            *listOf(
                "val ok: Boolean\n ok = verifyToken(jwt)\n if (!ok) return null",
                "when (verifyToken(jwt)) { false -> return null; else -> Unit }",
                "when (verifyToken(jwt)) { true -> Unit; false -> return null }",
                "when { !verifyToken(jwt) -> return null }",
                "when { lax -> return null; !verifyToken(jwt) -> return null }",
            ).map { it to decoded(it) }.toTypedArray(),
        )
    }

    @Test
    fun whatTheCallerDoesWithTheAnswerSaysWhatItIs() {
        val helper = "\nfun verifyToken(j: SignedJWT) = j.verify(KEY)"
        val ignored = listOf(
            "if (verifyToken(jwt).not()) log(1)",
            "verifyToken(jwt).let { if (!it) log(1) }",
            "verifyToken(jwt).also { ok -> if (!ok) log(1) }",
            "val r = verifyToken(jwt)\n if (r.isFailure) log(1)",
            "verifyToken(jwt).onFailure { log(it) }",
            "verifyToken(jwt).getOrNull()",
            "verifyToken(jwt).getOrElse { log(it) }",
            "runCatching { verifyToken(jwt) }.getOrElse { log(it) }",
            "runCatching { verifyToken(jwt) }.getOrNull()",
        )
        flags(*ignored.map { it to decoded(it) }.toTypedArray())
        flags(*ignored.map { "$it with a helper" to decoded(it) + helper }.toTypedArray())
        silent(
            *listOf(
                "verifyToken(jwt).also { log(it.id) }",
                "val r = verifyToken(jwt)\n if (r.isFailure) return null",
                "check(verifyToken(jwt).isSuccess)",
                "val v = verifyToken(jwt).getOrElse { return null }",
                "val v = verifyToken(jwt).getOrNull() ?: return null",
                "val v = runCatching { verifyToken(jwt) }.getOrElse { return null }",
                "val v = runCatching { verifyToken(jwt) }.getOrNull() ?: return null",
                "mutex.withLock { verifyToken(jwt) }",
            ).map { it to decoded(it) }.toTypedArray(),
        )
    }
}
