package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.lexer.KtTokens
import org.jetbrains.kotlin.psi.KtArrayAccessExpression
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtCallableDeclaration
import org.jetbrains.kotlin.psi.KtCatchClause
import org.jetbrains.kotlin.psi.KtDotQualifiedExpression
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtForExpression
import org.jetbrains.kotlin.psi.KtIfExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtLoopExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtParameter
import org.jetbrains.kotlin.psi.KtParenthesizedExpression
import org.jetbrains.kotlin.psi.KtPrefixExpression
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtPropertyAccessor
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtReturnExpression
import org.jetbrains.kotlin.psi.KtStringTemplateExpression
import org.jetbrains.kotlin.psi.KtTryExpression
import org.jetbrains.kotlin.psi.KtUnaryExpression
import org.jetbrains.kotlin.psi.KtValueArgument
import org.jetbrains.kotlin.psi.KtWhenConditionIsPattern
import org.jetbrains.kotlin.psi.KtWhenConditionWithExpression
import org.jetbrains.kotlin.psi.KtWhenExpression
import org.jetbrains.kotlin.psi.KtWhileExpressionBase
import java.net.InetAddress

object CoreRules {
    private val ALL_PROFILES = Profile.entries.toSet()

    val rules: List<RuleSpec> = listOf(
        RuleSpec(
            name = "invisible-characters",
            summary = "invisible Unicode characters, direction overrides, or hidden tags in source",
            profiles = ALL_PROFILES,
            check = ::checkInvisibleCharacters,
        ),
        RuleSpec(
            name = "bounded-read",
            summary = "unbounded decompression or HTTP body read with no size limit",
            profiles = ALL_PROFILES,
            check = ::checkBoundedRead,
        ),
        RuleSpec(
            name = "cipher-nonce",
            summary = "fixed, zeroed, or repeated nonce/IV passed to an AEAD or stream cipher",
            profiles = ALL_PROFILES,
            check = ::checkCipherNonce,
        ),
        RuleSpec(
            name = "fail-open",
            summary = "auth, permission, or verification check that returns true or continues on error",
            profiles = ALL_PROFILES,
            check = ::checkFailOpen,
        ),
        RuleSpec(
            name = "failable-tests",
            summary = "test function that asserts nothing or only compares constants",
            profiles = ALL_PROFILES,
            check = ::checkFailableTests,
        ),
        RuleSpec(
            name = "guessable-token",
            summary = "token, password, or secret generated with a non-cryptographic Random",
            profiles = ALL_PROFILES,
            check = ::checkGuessableToken,
        ),
        RuleSpec(
            name = "password-hash",
            summary = "password hashed with a fast digest (SHA-256/SHA-512/MD5) instead of Argon2/scrypt/bcrypt/PBKDF2",
            profiles = ALL_PROFILES,
            check = ::checkPasswordHash,
        ),
        RuleSpec(
            name = "plain-http",
            summary = "outbound HTTP or WebSocket call to an external host over cleartext http:// or ws://",
            profiles = ALL_PROFILES,
            check = ::checkPlainHttp,
        ),
        RuleSpec(
            name = "safe-logs",
            summary = "secret, password hash, raw headers, raw URL query, or environment written to logs",
            profiles = ALL_PROFILES,
            check = ::checkSafeLogs,
        ),
        RuleSpec(
            name = "secret-compare",
            summary = "secret or signature compared with ==, !=, equals, or contentEquals instead of constant time",
            profiles = ALL_PROFILES,
            check = ::checkSecretCompare,
        ),
        RuleSpec(
            name = "telemetry-keys",
            summary = "personal data on tracing spans or high-cardinality entity IDs in metric labels/names",
            profiles = ALL_PROFILES,
            check = ::checkTelemetryKeys,
        ),
        RuleSpec(
            name = "test-clock",
            summary = "real-time sleep inside a test instead of runTest virtual time or a fake clock",
            profiles = ALL_PROFILES,
            check = ::checkTestClock,
        ),
        RuleSpec(
            name = "token-check",
            summary = "unverified JWT decoding or JWT signing without an expiration claim",
            profiles = ALL_PROFILES,
            check = ::checkTokenCheck,
        ),
        RuleSpec(
            name = "weak-crypto",
            summary = "MD5, SHA-1, DES, RC4, or ECB cipher mode used in cryptographic APIs",
            profiles = ALL_PROFILES,
            check = ::checkWeakCrypto,
        ),
    )

    // -------------------------------------------------------------------------
    // 1. invisible-characters
    // -------------------------------------------------------------------------

    private val SUBDIVISION_FLAGS = listOf(
        "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F", // England
        "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC73\uDB40\uDC63\uDB40\uDC74\uDB40\uDC7F", // Scotland
        "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC77\uDB40\uDC6C\uDB40\uDC73\uDB40\uDC7F", // Wales
    )

    private fun checkInvisibleCharacters(source: KotlinSource): List<Report> {
        if (source.text.all { it.code < 128 }) return emptyList()
        val reports = mutableListOf<Report>()
        val lines = source.text.split('\n')
        for ((lineIdx, line) in lines.withIndex()) {
            if (line.all { it.code < 128 }) continue
            val cps = line.codePoints().toArray()
            var i = 0
            while (i < cps.size) {
                val matchedFlag = SUBDIVISION_FLAGS.firstOrNull { flag ->
                    val fcps = flag.codePoints().toArray()
                    i + fcps.size <= cps.size && fcps.indices.all { cps[i + it] == fcps[it] }
                }
                if (matchedFlag != null) {
                    i += matchedFlag.codePointCount(0, matchedFlag.length)
                    continue
                }
                val cp = cps[i]
                val prev = cps.getOrNull(i - 1)
                val next = cps.getOrNull(i + 1)
                when {
                    isJoiner(cp) -> {
                        var len = 0
                        while (i + len < cps.size && isJoiner(cps[i + len])) len++
                        val after = cps.getOrNull(i + len)
                        val inAsciiWord = prev != null && isAsciiWord(prev) && after != null && isAsciiWord(after)
                        if (len >= 4 || inAsciiWord) {
                            reports.add(
                                Report(
                                    lineIdx + 1,
                                    i + 1,
                                    "joiners that join nothing can hide data: delete them or write Unicode escapes",
                                ),
                            )
                        }
                        i += len
                    }
                    isVariationSelector(cp) -> {
                        var len = 0
                        var selectors = 0
                        while (i + len < cps.size && (isVariationSelector(cps[i + len]) || isJoiner(cps[i + len]))) {
                            if (isVariationSelector(cps[i + len])) selectors++
                            len++
                        }
                        if (selectors > 1) {
                            reports.add(
                                Report(
                                    lineIdx + 1,
                                    i + 1,
                                    "stacked variation selectors can hide data: leave at most one or write Unicode escapes",
                                ),
                            )
                            i += len
                        } else {
                            i++
                        }
                    }
                    cp == 0x200B && prev != null && isNoSpaceScript(prev) && next != null && isNoSpaceScript(next) -> i++
                    isHiddenOrBidi(cp) -> {
                        val hex = cp.toString(16).uppercase().padStart(4, '0')
                        reports.add(
                            Report(
                                lineIdx + 1,
                                i + 1,
                                "invisible or bidi character U+$hex in source: delete it or write a \\u escape",
                            ),
                        )
                        var len = 1
                        while (i + len < cps.size && isHiddenOrBidi(cps[i + len])) len++
                        i += len
                    }
                    else -> i++
                }
            }
        }
        return reports
    }

    private fun isAsciiWord(cp: Int): Boolean =
        cp == '_'.code || cp in '0'.code..'9'.code || cp in 'A'.code..'Z'.code || cp in 'a'.code..'z'.code

    private fun isJoiner(cp: Int): Boolean = cp == 0x200C || cp == 0x200D

    private fun isVariationSelector(cp: Int): Boolean =
        cp in 0xFE00..0xFE0F || cp in 0xE0100..0xE01EF

    private fun isNoSpaceScript(cp: Int): Boolean =
        cp in 0x0E00..0x0EFF || cp in 0x1000..0x109F || cp in 0x1780..0x17FF ||
            cp in 0xA9E0..0xA9FF || cp in 0xAA60..0xAA7F

    private fun isHiddenOrBidi(cp: Int): Boolean =
        cp == 0x00AD || cp == 0x034F || cp == 0x061C || cp == 0x115F || cp == 0x1160 ||
            cp == 0x17B4 || cp == 0x17B5 || cp == 0x180E || cp == 0x200B ||
            cp == 0x200E || cp == 0x200F || cp in 0x202A..0x202E ||
            cp in 0x2060..0x206F || cp == 0x3164 || cp == 0xFEFF || cp == 0xFFA0 ||
            cp in 0xFFF0..0xFFFB || cp in 0x1BCA0..0x1BCA3 ||
            cp in 0x1D173..0x1D17A || cp in 0xE0000..0xE00FF || cp in 0xE01F0..0xE0FFF

    // -------------------------------------------------------------------------
    // 2. bounded-read
    // -------------------------------------------------------------------------

    private val DECOMPRESS_TYPES = setOf(
        "GZIPInputStream", "InflaterInputStream", "ZipInputStream",
        "BZip2CompressorInputStream", "DeflateInputStream", "LZ4BlockInputStream",
    )

    private val UNBOUNDED_READ_CALLS = setOf("readBytes", "readAllBytes", "readText", "copyTo")
    private val BOUND_CALL_NAMES = arrayOf("BoundedInputStream", "readNBytes", "limitedInputStream", "take")
    private val BOUND_COMPARE_NAMES = arrayOf("contentLength", "maxBytes", "MAX_BYTES", "maxSize", "MAX_SIZE", "limit")

    private fun checkBoundedRead(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers()
            val decompressVars = mutableSetOf<String>()
            for (prop in scope.properties) {
                val init = prop.initializer ?: continue
                val wrapsDecompress = init.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in DECOMPRESS_TYPES }
                val wrappedByBound = init.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in BOUND_CALL_NAMES }
                if (wrapsDecompress && !wrappedByBound) {
                    prop.name?.let { decompressVars.add(it) }
                }
            }
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val name = call.calleeName()
                val recvExpr = call.receiverExpression()
                val recvCallName = (recvExpr?.unwrapParens() as? KtCallExpression)?.calleeName()
                val recvRefName = (recvExpr?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
                val recvMemberName = ((recvExpr?.unwrapParens() as? KtDotQualifiedExpression)?.selectorExpression as? KtNameReferenceExpression)?.getReferencedName()
                val recvSelectorCall = ((recvExpr?.unwrapParens() as? KtDotQualifiedExpression)?.selectorExpression as? KtCallExpression)?.calleeName()

                val isDecompressRead = name in UNBOUNDED_READ_CALLS &&
                    (recvCallName in DECOMPRESS_TYPES || recvRefName in decompressVars)
                val isHttpBodyRead = (name == "receiveText" && (recvRefName == "call" || recvMemberName == "call")) ||
                    (name in setOf("readBytes", "readAllBytes") &&
                        ((recvMemberName == "inputStream" && !isLimitedSource(source, recvExpr)) || recvSelectorCall == "receiveStream"))
                if ((isDecompressRead || isHttpBodyRead) && !isBounded(call, locals)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "unbounded read or decompression can exhaust memory: enforce an explicit byte limit before reading",
                        ),
                    )
                }
            }
        }
        return reports
    }

    /** What a child process says, a file that we ship, and an upload to Spring. A `Part` of a servlet has no limit until somebody sets one. */
    private val LIMITED_TYPES = Regex(""".*\b(?:Process|ClassPathResource|MultipartFile)\b.*""", RegexOption.DOT_MATCHES_ALL)
    private val HANDS_ON_RECEIVER = setOf("let", "also", "use", "map", "flatMap", "mapNotNull", "associate", "forEach", "onEach")

    /** Whether the code shows that [stream] is the `inputStream` of one of these, by a declared type or by the call that made it. */
    private fun isLimitedSource(source: KotlinSource, stream: KtExpression): Boolean =
        comesFromLimited(source, (stream.unwrapParens() as KtDotQualifiedExpression).receiverExpression)

    private fun comesFromLimited(source: KotlinSource, owner: KtExpression): Boolean {
        val value = owner.unwrapParens()
        val name = (value as? KtNameReferenceExpression)?.getReferencedName() ?: return makesLimited(source, value)
        for (lambda in generateSequence<PsiElement>(value) { it.parent }.filterIsInstance<KtLambdaExpression>()) {
            val call = PsiTreeUtil.getParentOfType(lambda, KtCallExpression::class.java) ?: continue
            if (name == (lambda.valueParameters.firstOrNull()?.name ?: "it") && call.calleeName() in HANDS_ON_RECEIVER) {
                return call.receiverExpression()?.let { comesFromLimited(source, it) } == true
            }
        }
        val declarations = source.ktFile.descendants<KtCallableDeclaration>().filter { it.name == name }
        // A name of this function hides one of the class.
        val nearest = declarations.filter { it.enclosingFunction() === value.enclosingFunction() }.ifEmpty { declarations }
        return nearest.isNotEmpty() && nearest.all { declaration ->
            declaration.typeReference?.text?.let(LIMITED_TYPES::matches) ?: ((declaration as? KtProperty)?.initializer?.let { makesLimited(source, it) } == true)
        }
    }

    /** `ProcessBuilder("uname").start()`, `Runtime.getRuntime().exec("uname")` and `ClassPathResource("icon.svg")`. */
    private fun makesLimited(source: KotlinSource, maker: KtExpression): Boolean {
        val value = maker.unwrapParens()
        val call = ((value as? KtQualifiedExpression)?.selectorExpression ?: value) as? KtCallExpression
        val receiver = (value as? KtQualifiedExpression)?.receiverExpression
        return when (call?.calleeName()) {
            "ProcessBuilder", "ClassPathResource" -> true
            "exec" -> receiver != null && isRuntime(source, receiver)
            "let", "run" -> false
            else -> receiver != null && makesLimited(source, receiver)
        }
    }

    private fun isRuntime(source: KotlinSource, owner: KtExpression): Boolean {
        fun isGetter(expr: KtExpression?) = expr?.text?.filterNot(Char::isWhitespace)?.removePrefix("java.lang.") == "Runtime.getRuntime()"
        val named = source.ktFile.descendants<KtCallableDeclaration>().filter { it.name == owner.text }
        return isGetter(owner) || (named.isNotEmpty() && named.all { it.typeReference?.text?.let("Runtime"::equals) ?: isGetter((it as? KtProperty)?.initializer) })
    }

    /** Whether an upper limit applies to the stream that [read] drains, and not to some other value. */
    private fun isBounded(read: KtCallExpression, locals: Map<String, KtExpression>): Boolean {
        val stream = withInitializers(listOfNotNull(read.receiverExpression()) + read.allArgExpressions(), locals)
        if (stream.any { it.hasCallNamed(*BOUND_CALL_NAMES) }) return true
        val streamNames = stream.flatMap(::valueNames).toSet()
        fun isSize(side: KtExpression) = withInitializers(listOf(side), locals).any {
            it.hasReferenceNamed("contentLength") || it.hasStringLiteral("Content-Length", ignoreCase = true) ||
                valueNames(it).any(streamNames::contains)
        }
        fun isUpperBound(claim: Claim): Boolean {
            if (claim is Claim.IsIn) {
                val range = claim.collection.unwrapParens() as? KtBinaryExpression ?: return false
                val limit = range.right ?: return false
                return claim.holds && range.operationReference.text in setOf("..", "..<", "until") &&
                    limit.hasReferenceNamed(*BOUND_COMPARE_NAMES) && isSize(claim.value) && !isSize(limit)
            }
            val compared = (claim as? Claim.Tests)?.expr as? KtBinaryExpression ?: return false
            val (left, right) = listOf(compared.left ?: return false, compared.right ?: return false)
            val sizeIsSmaller = when (compared.operationReference.text) {
                "<", "<=" -> isSize(left) && !isSize(right)
                ">", ">=" -> isSize(right) && !isSize(left)
                else -> return false
            }
            val sizeIsLarger = isSize(left) != isSize(right) && !sizeIsSmaller
            return compared.hasReferenceNamed(*BOUND_COMPARE_NAMES) && (if (claim.holds) sizeIsSmaller else sizeIsLarger)
        }
        // `if (length > MAX_BYTES) big = true` leaves the read as it was.
        return read.guards().filter { it.replacement == null }.any { guard ->
            guard.claim.proves(locals) { if (isUpperBound(it)) setOf(Unit) else emptySet() }.isNotEmpty()
        }
    }

    /** Adds what each local name in [roots] was initialized with, so `entry` leads to `zip.nextEntry`. */
    private fun withInitializers(roots: List<KtExpression>, locals: Map<String, KtExpression>): Set<KtExpression> {
        val found = roots.toMutableSet()
        val queue = ArrayDeque(roots)
        while (queue.isNotEmpty()) {
            for (name in valueNames(queue.removeFirst())) {
                locals[name]?.let { if (found.add(it)) queue.add(it) }
            }
        }
        return found
    }

    private fun valueNames(expr: KtExpression): List<String> =
        expr.descendantsAndSelf<KtNameReferenceExpression>()
            .filter { (it.parent as? KtCallExpression)?.calleeExpression !== it }
            .map { it.getReferencedName() }
            .filter { it !in setOf("call", "request") && it !in BOUND_COMPARE_NAMES }

    // -------------------------------------------------------------------------
    // 3. cipher-nonce
    // -------------------------------------------------------------------------

    private val NONCE_CONSTRUCTORS = setOf("GCMParameterSpec", "IvParameterSpec", "ChaCha20ParameterSpec")

    private fun checkCipherNonce(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (NONCE_CONSTRUCTORS.none { source.text.contains(it) }) return emptyList()
        val reports = mutableListOf<Report>()
        val topVals = source.ktFile.topLevelValInitializers()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers(topVals)
            val randomizedVars = mutableSetOf<String>()
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                if (call.calleeName() == "nextBytes") {
                    val arg = call.valueArguments.firstOrNull()?.getArgumentExpression()?.unwrapParens()
                    if (arg is KtNameReferenceExpression) {
                        randomizedVars.add(arg.getReferencedName())
                    }
                }
            }
            // Handle `val nonce = ByteArray(12).also { rng.nextBytes(it) }` and `.apply { rng.nextBytes(this) }`.
            for (prop in scope.properties) {
                val init = prop.initializer ?: continue
                if (isRandomizedByteArrayExpr(init)) {
                    prop.name?.let { randomizedVars.add(it) }
                }
            }
            val usedNonces = mutableSetOf<String>()
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee !in NONCE_CONSTRUCTORS) continue
                if (isUsedInDecryptInit(call)) continue
                val nonceArg = when (callee) {
                    "GCMParameterSpec" -> call.valueArguments.getOrNull(1)?.getArgumentExpression()
                    else -> call.valueArguments.firstOrNull()?.getArgumentExpression()
                } ?: continue
                val raw = nonceArg.unwrapParens()
                val rawName = (raw as? KtNameReferenceExpression)?.getReferencedName()
                if (rawName != null && rawName in randomizedVars) {
                    if (!usedNonces.add(rawName)) {
                        reports.add(
                            source.reportAt(
                                call,
                                "repeated nonce '$rawName' breaks authenticated encryption: generate a fresh SecureRandom nonce per message",
                            ),
                        )
                    }
                    continue
                }
                if (isRandomizedByteArrayExpr(raw)) continue
                val initExpr = if (rawName != null) locals[rawName] else raw
                val isFixed = isFixedByteArrayExpr(initExpr) ||
                    (rawName != null && rawName.all { it.isUpperCase() || it == '_' || it.isDigit() })
                val isReused = rawName != null && !usedNonces.add(rawName)
                if (isFixed || isReused) {
                    reports.add(
                        source.reportAt(
                            call,
                            "fixed, zeroed, or repeated nonce breaks authenticated encryption: generate a fresh SecureRandom nonce per message",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun isRandomizedByteArrayExpr(expr: KtExpression): Boolean {
        val unwrapped = expr.unwrapParens()
        if (unwrapped is KtDotQualifiedExpression) {
            val sel = unwrapped.selectorExpression as? KtCallExpression ?: return false
            if (sel.calleeName() in setOf("also", "apply")) {
                return sel.descendantsAndSelf<KtCallExpression>().any { it.calleeName() == "nextBytes" }
            }
        }
        return false
    }

    private fun isFixedByteArrayExpr(expr: KtExpression?): Boolean {
        val unwrapped = expr?.unwrapParens() ?: return false
        if (unwrapped is KtCallExpression) {
            return unwrapped.calleeName() in setOf("ByteArray", "byteArrayOf")
        }
        if (unwrapped is KtDotQualifiedExpression) {
            val sel = unwrapped.selectorExpression as? KtCallExpression
            if (sel?.calleeName() == "toByteArray") return true
        }
        return false
    }

    private fun isUsedInDecryptInit(specCall: KtCallExpression): Boolean {
        var cur = specCall.parent
        while (cur != null && cur !is KtNamedFunction && cur !is KtLambdaExpression) {
            if (cur is KtCallExpression && cur.calleeName() == "init") {
                val firstArg = cur.allArgExpressions().firstOrNull()
                if (firstArg?.hasReferenceNamed("DECRYPT_MODE") == true) return true
            }
            cur = cur.parent
        }
        return false
    }

    // -------------------------------------------------------------------------
    // 4. fail-open
    // -------------------------------------------------------------------------

    private val SECURITY_CHECK_WORDS = setOf(
        "admin", "auth", "authenticated", "authorized", "authorize", "authenticate",
        "permission", "permissions", "role", "roles", "access", "allowed", "allow",
        "permitted", "permit", "valid", "validate", "verify", "verified",
        "signature", "token", "csrf", "session", "credential", "owner", "member",
        "privileged", "granted", "grant", "entitled", "scope", "scopes", "policy",
    )

    private val DENY_GUARD_WORDS = setOf(
        "expired", "revoked", "blocked", "banned", "denied", "locked",
        "invalid", "disabled", "suspended", "missing", "absent", "empty", "closed",
    )

    private val FAIL_OPEN_VERIFY_CALLS = setOf(
        "verify", "verifySignature", "verifyToken", "checkPermission",
        "authorize", "authenticate", "validateToken",
    )

    private fun checkFailOpen(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val function = scope.function
            if (function != null) {
                val fnWords = Names.words(function.name.orEmpty())
                val isSecurityCheck = fnWords.isNotEmpty() &&
                    fnWords.any { it in SECURITY_CHECK_WORDS } &&
                    fnWords.none { it in DENY_GUARD_WORDS }
                val returnType = function.typeReference?.text?.trim()
                val returnsBool = returnType == "Boolean" || returnType == null

                if (isSecurityCheck && returnsBool) {
                    for (catchClause in scope.descendants<KtCatchClause>()) {
                        val body = catchClause.catchBody as? KtBlockExpression ?: continue
                        val returnsTrue = body.descendants<KtReturnExpression>().any {
                            it.returnedExpression?.unwrapParens()?.text == "true" && PsiTreeUtil.getParentOfType(it, KtCatchClause::class.java) === catchClause
                        } || body.statements.lastOrNull()?.unwrapParens()?.text == "true"
                        if (returnsTrue) {
                            reports.add(
                                source.reportAt(
                                    catchClause,
                                    "security check returns true on failure (fail-open): return false or rethrow",
                                ),
                            )
                        }
                    }
                    for (call in scope.descendants<KtCallExpression>()) {
                        val name = call.calleeName()
                        if (name in setOf("getOrDefault", "getOrElse")) {
                            val arg = call.allArgExpressions().firstOrNull()?.unwrapParens()
                            val defaultsTrue = arg?.text == "true" ||
                                (arg is KtLambdaExpression && arg.bodyExpression?.statements?.lastOrNull()?.unwrapParens()?.text == "true")
                            if (defaultsTrue) {
                                reports.add(
                                    source.reportAt(
                                        call,
                                        "security check defaults to true on failure (fail-open): default to false",
                                    ),
                                )
                            }
                        }
                    }
                    for (bin in scope.descendants<KtBinaryExpression>()) {
                        if (bin.operationReference.text == "?:" && bin.right?.unwrapParens()?.text == "true") {
                            reports.add(
                                source.reportAt(
                                    bin,
                                    "security check uses `?: true` on failure (fail-open): default to false",
                                ),
                            )
                        }
                    }
                }
            }

            // Catching a verification call without aborting execution.
            for (tryExpr in scope.descendantsAndSelf<KtTryExpression>()) {
                val tryCallsVerify = tryExpr.tryBlock.descendantsAndSelf<KtCallExpression>().any {
                    it.calleeName() in FAIL_OPEN_VERIFY_CALLS
                }
                if (!tryCallsVerify) continue
                val parentBlock = tryExpr.parent as? KtBlockExpression ?: continue
                val stmts = parentBlock.statements
                val idx = stmts.indexOf(tryExpr)
                if (idx < 0 || idx == stmts.lastIndex) continue
                for (catchClause in tryExpr.catchClauses) {
                    val catchBlock = catchClause.catchBody as? KtBlockExpression ?: continue
                    if (!catchBlock.endsWithJump()) {
                        reports.add(
                            source.reportAt(
                                catchClause,
                                "verification failure is caught and execution continues (fail-open): return or throw on failure",
                            ),
                        )
                    }
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 5. failable-tests
    // -------------------------------------------------------------------------

    private val ASSERT_WORDS = setOf(
        "assert", "asserts", "check", "checks", "compare", "ensure", "expect", "expects",
        "fail", "fails", "must", "should", "verify", "validate", "require",
    )

    private val QUIET_CALLS = setOf("println", "print", "info", "debug", "warn", "error", "trace", "sleep", "delay")

    private fun checkFailableTests(source: KotlinSource): List<Report> {
        val allFunctions = source.ktFile.descendants<KtNamedFunction>()
        val tests = allFunctions.filter { it.isTestFunction() }
        if (tests.isEmpty()) return emptyList()

        val constants = source.ktFile.descendants<KtProperty>().filter { it.hasModifier(KtTokens.CONST_KEYWORD) }.mapNotNull { it.name }.toSet()
        val helperNames = mutableSetOf<String>()
        var changed = true
        while (changed) {
            changed = false
            for (fn in allFunctions) {
                val name = fn.name ?: continue
                if (fn.isTestFunction() || name in helperNames) continue
                if (blockHasRealAssertion(fn.bodyExpression, helperNames, constants)) {
                    helperNames.add(name)
                    changed = true
                }
            }
        }

        val reports = mutableListOf<Report>()
        for (test in tests) {
            if (test.hasAnnotationNamed("Disabled", "Ignore")) continue
            val body = test.bodyExpression ?: continue
            val calls = body.descendantsAndSelf<KtCallExpression>()
            val hasRealCheck = blockHasRealAssertion(body, helperNames, constants)
            val hasMeaningfulWork = calls.any { it.calleeName() !in QUIET_CALLS && !isTautologicalAssertion(it, constants) }
            // `handle(error); assertTrue(true)` shows that nothing throws.
            val provesNothing = !hasRealCheck && !hasMeaningfulWork
            val comparesWithItself = !hasRealCheck && calls.any { isTautologicalAssertion(it, constants) && it.allArgExpressions().any { arg -> !arg.isConstantExpr() && arg.text !in constants } }
            if (provesNothing || comparesWithItself) {
                reports.add(
                    source.reportAt(
                        test.nameIdentifier ?: test,
                        "${test.name} passes whatever the code does: assert real behavior or expected failures",
                    ),
                )
            }
        }
        return reports
    }

    private fun blockHasRealAssertion(body: KtExpression?, helpers: Set<String>, constants: Set<String>): Boolean {
        if (body == null) return false
        for (call in body.descendantsAndSelf<KtCallExpression>()) {
            if (isTautologicalAssertion(call, constants)) continue
            val name = call.calleeName()
            val words = Names.words(name)
            if (name in helpers || words.any { it in ASSERT_WORDS }) {
                return true
            }
        }
        for (bin in body.descendantsAndSelf<KtBinaryExpression>()) {
            val op = bin.operationReference.text
            if (op.startsWith("should")) return true
        }
        return false
    }

    private fun isTautologicalAssertion(call: KtCallExpression, constants: Set<String>): Boolean {
        val name = call.calleeName()
        val args = call.allArgExpressions()
        if (name == "assertTrue" && args.size == 1) {
            val expr = args[0].unwrapParens()
            if (expr.text == "true") return true
            if (expr is KtBinaryExpression && expr.operationReference.text == "==" &&
                expr.left?.text == expr.right?.text
            ) {
                return true
            }
        }
        if (name in setOf("assertEquals", "assertSame") && args.size >= 2) {
            val left = args[0].unwrapParens()
            val right = args[1].unwrapParens()
            // The first of three can be the message: `assertEquals("keeps its size", 2, buffer.size)`.
            if (args.all { it.isConstantExpr() || it.text in constants }) return true
            if (left.text == right.text && left is KtNameReferenceExpression) return true
        }
        return false
    }

    // -------------------------------------------------------------------------
    // 6. guessable-token
    // -------------------------------------------------------------------------

    private val WEAK_RANDOM_METHODS = setOf("nextInt", "nextLong", "nextBytes", "nextDouble", "nextFloat", "nextBoolean", "random")

    private fun checkGuessableToken(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val weakRngVars = scope.properties
                .filter { prop -> prop.initializer?.let { isWeakRandomInit(it, source.imports) } == true }
                .mapNotNull { it.name }
                .toSet()
            val weakValues = mutableSetOf<String>()

            for (prop in scope.properties) {
                val propName = prop.name ?: continue
                val init = prop.initializer ?: prop.delegateExpression ?: continue
                if (propName in weakRngVars) continue
                if (usesWeakRandom(init, weakRngVars, weakValues, source.imports)) {
                    weakValues.add(propName)
                    if (Names.isUnguessableName(propName)) {
                        reports.add(
                            source.reportAt(
                                prop,
                                "token or secret '$propName' uses a predictable Random generator: use java.security.SecureRandom",
                            ),
                        )
                    }
                }
            }

            for (param in scope.descendants<KtParameter>()) {
                val paramName = param.name ?: continue
                val default = param.defaultValue ?: continue
                if (Names.isUnguessableName(paramName) && usesWeakRandom(default, weakRngVars, weakValues, source.imports)) {
                    reports.add(
                        source.reportAt(
                            param,
                            "token or secret '$paramName' defaults to a predictable Random generator: use java.security.SecureRandom",
                        ),
                    )
                }
            }

            val function = scope.function ?: (scope.element as? KtPropertyAccessor)?.takeIf { it.isGetter }
            if (function != null) {
                val fnName = (function as? KtPropertyAccessor)?.property?.name ?: function.name.orEmpty()
                if (Names.isUnguessableName(fnName)) {
                    val returns = scope.descendants<KtReturnExpression>()
                    val exprBody = if (!function.hasBlockBody()) function.bodyExpression else null
                    val checked = returns.mapNotNull { it.returnedExpression } + listOfNotNull(exprBody)
                    for (ret in checked) {
                        if (usesWeakRandom(ret, weakRngVars, weakValues, source.imports)) {
                            reports.add(
                                source.reportAt(
                                    ret,
                                    "secret-generating function '$fnName' uses a predictable Random generator: use java.security.SecureRandom",
                                ),
                            )
                        }
                    }
                }
            }
        }
        return reports
    }

    private fun isWeakRandomInit(init: KtExpression, imports: Map<String, String>): Boolean {
        if (init.hasReferenceNamed("SecureRandom")) return false
        val call = init.unwrapParens() as? KtCallExpression
            ?: (init.unwrapParens() as? KtDotQualifiedExpression)?.selectorExpression as? KtCallExpression
        if (call != null) {
            val name = call.calleeName()
            if (name == "Random" && imports["Random"] != "java.security.SecureRandom") return true
            if (name == "current" && call.receiverExpression()?.hasReferenceNamed("ThreadLocalRandom") == true) return true
        }
        if (init is KtDotQualifiedExpression && init.receiverExpression.hasReferenceNamed("Random") &&
            init.selectorExpression?.text == "Default" && imports["Random"] != "java.security.SecureRandom"
        ) {
            return true
        }
        return false
    }

    /** `Uuid.random()` and `SecretKey.random()` are written by the type, which knows what it is for. `LETTERS` is a text. */
    private fun makesOwnRandom(receiver: KtExpression): Boolean {
        val type = lastName(receiver) ?: return false
        return type in setOf("UUID", "ULID") || (type.startsUpperCase() && !type.isUpperConstantName() && type !in setOf("Math", "Random"))
    }

    private fun usesWeakRandom(
        expr: KtExpression,
        weakRngVars: Set<String>,
        weakValues: Set<String>,
        imports: Map<String, String>,
    ): Boolean {
        if (expr.hasReferenceNamed("SecureRandom")) return false
        for (call in expr.descendantsAndSelf<KtCallExpression>()) {
            val callee = call.calleeName()
            val recv = call.receiverExpression()
            // `Math.random()`, and `letters.random()` and `letters.shuffled()` of the standard library.
            if (callee in setOf("random", "shuffled") && recv != null && call.allArgExpressions().isEmpty() && !makesOwnRandom(recv)) return true
            if (callee == "current" && recv?.hasReferenceNamed("ThreadLocalRandom") == true) return true
            if (callee in WEAK_RANDOM_METHODS && recv != null) {
                val recvRef = (recv.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
                val isKotlinRandom = recv.hasReferenceNamed("Random") && imports["Random"] != "java.security.SecureRandom"
                if (isKotlinRandom || recvRef in weakRngVars) {
                    return true
                }
            }
        }
        return expr.descendantsAndSelf<KtNameReferenceExpression>().any { it.getReferencedName() in weakValues }
    }

    // -------------------------------------------------------------------------
    // 7. password-hash
    // -------------------------------------------------------------------------

    private val FAST_HASH_ALGOS = setOf("SHA-256", "SHA256", "SHA-512", "SHA512", "SHA-1", "SHA1", "MD5")
    private val FAST_HASH_HELPERS = setOf("sha256", "sha256Hex", "sha512", "sha512Hex", "md5", "md5Hex", "sha1", "sha1Hex")

    private fun checkPasswordHash(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val fastDigests = mutableSetOf<String>()
            for (prop in scope.properties) {
                val init = prop.initializer ?: continue
                if (isFastMessageDigestExpr(init)) {
                    prop.name?.let { fastDigests.add(it) }
                }
            }
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val name = call.calleeName()
                val recv = call.receiverExpression()
                val recvName = (recv?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
                val isFastDigestCall = (
                    name in setOf("digest", "update") &&
                        (recvName in fastDigests || (recv != null && isFastMessageDigestExpr(recv)))
                    ) || name in FAST_HASH_HELPERS
                if (!isFastDigestCall) continue
                val hashesPassword = call.allArgExpressions().any { arg ->
                    arg.descendantsAndSelf<KtNameReferenceExpression>().any { Names.isTypedPassword(it.getReferencedName()) }
                }
                if (hashesPassword) {
                    reports.add(
                        source.reportAt(
                            call,
                            "fast cryptographic hashes can be brute-forced at billions of guesses/sec: hash passwords with Argon2id, scrypt, bcrypt, or PBKDF2",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun isFastMessageDigestExpr(expr: KtExpression): Boolean =
        expr.descendantsAndSelf<KtCallExpression>().any { c ->
            c.calleeName() == "getInstance" &&
                c.receiverExpression()?.hasReferenceNamed("MessageDigest") == true &&
                c.allArgExpressions().firstOrNull()?.stringLiteralValue()?.trim()?.uppercase() in FAST_HASH_ALGOS
        }

    // -------------------------------------------------------------------------
    // 8. plain-http
    // -------------------------------------------------------------------------

    private val INTERNAL_TLDS = setOf(
        "arpa", "consul", "corp", "default", "home", "internal", "intranet", "lan",
        "local", "localdomain", "localhost", "logging", "monitoring", "observability",
        "prod", "production", "staging", "svc", "test",
    )

    private val HTTP_URL_REGEX = Regex("""(?i)\b(http|ws)://([^\s"'/?#@]+@)?(\[[^]]+]|[^/\s"'?:]+)""")

    private val HTTP_CALL_NAMES = setOf(
        "get", "post", "put", "patch", "delete", "head", "request", "url",
        "webSocket", "webSocketSession", "URI", "create", "URL", "newBuilder",
    )

    private fun checkPlainHttp(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (!source.text.contains("http://") && !source.text.contains("ws://")) return emptyList()
        val reports = mutableListOf<Report>()
        val topVals = source.ktFile.topLevelValInitializers()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers(topVals)
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee !in HTTP_CALL_NAMES || call.enclosingFunction()?.isPreview() == true) continue
                val recvRefs = call.receiverExpression()?.descendantsAndSelf<KtNameReferenceExpression>()
                    ?.map { it.getReferencedName().lowercase() }.orEmpty()
                val looksHttp = callee in setOf("URL", "URI", "create", "webSocket", "webSocketSession", "url", "newBuilder") ||
                    recvRefs.any { it.contains("http") || it.contains("client") || it.contains("ktor") || it.contains("request") }
                if (!looksHttp) continue
                for (arg in call.allArgExpressions()) {
                    val str = arg.stringTemplateTextWithHoles(locals) ?: continue
                    val match = HTTP_URL_REGEX.find(str) ?: continue
                    val scheme = match.groupValues[1].lowercase()
                    val host = match.groupValues[3].lowercase().trim('[', ']')
                    if (host.isEmpty() || host.contains('\u0000') || isInternalHost(host)) continue
                    val secure = if (scheme == "http") "https://" else "wss://"
                    reports.add(
                        source.reportAt(
                            arg,
                            "cleartext $scheme:// to external host $host exposes traffic and credentials: use $secure",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun isInternalHost(host: String): Boolean {
        val clean = host.trimEnd('.')
        if (clean == "localhost" || clean == "0.0.0.0" || clean == "::1") return true
        if (clean.all { it.isDigit() || it == '.' } && clean.count { it == '.' } == 3) {
            val addr = runCatching { InetAddress.getByName(clean) }.getOrNull()
            if (addr != null) {
                val bytes = addr.address
                val b0 = bytes[0].toInt() and 0xFF
                val b1 = bytes[1].toInt() and 0xFF
                return addr.isLoopbackAddress || addr.isSiteLocalAddress || addr.isLinkLocalAddress ||
                    addr.isAnyLocalAddress || (b0 == 100 && b1 in 64..127)
            }
        }
        if (clean.contains(':')) {
            return clean == "::1" || clean == "::" || clean.startsWith("fe80:") ||
                clean.startsWith("fc") || clean.startsWith("fd")
        }
        if (!clean.contains('.')) return true
        val tld = clean.substringAfterLast('.')
        return tld in INTERNAL_TLDS || (tld.contains('-') && !tld.startsWith("xn--"))
    }

    // -------------------------------------------------------------------------
    // 9. safe-logs
    // -------------------------------------------------------------------------

    private val LOG_METHODS = setOf("trace", "debug", "info", "warn", "warning", "error", "v", "d", "i", "w", "e", "wtf")
    private val LOG_RECEIVERS = setOf("logger", "log", "Log", "Timber")
    private val MASKS = setOf("mask", "redact", "masked", "redacted", "sanitize", "sha", "hash")

    /** What is left of a secret in `token.length`, and what `jwt.subject` or `card.last4` holds beside it. */
    private val FACTS = setOf(
        "isNullOrBlank", "isNullOrEmpty", "isBlank", "isEmpty", "isNotBlank", "isNotEmpty", "length", "size",
        "name", "id", "type", "kind", "brand", "last4", "tag",
        "subject", "issuer", "audience", "expiresAt", "issuedAt", "notBefore",
    )

    /** An amount or a yes is no secret, whatever its name. A code can be an `Int`. */
    private val OPEN_TYPES = setOf("BigDecimal", "Boolean", "Double", "Float")
    private val ENTRY_READS = setOf("get", "getValue", "header", "getHeader")
    private val BODY_READS = setOf("receive", "receiveNullable", "receiveText", "receiveParameters")
    private val SIGN_IN_COOKIES = setOf("session", "sid", "auth")

    /** `maskToken(token)`, but not `hashMapOf(1 to token)`. */
    private fun isMask(function: String): Boolean {
        val words = Names.words(function)
        return words.firstOrNull() in MASKS && words.lastOrNull() != "of"
    }

    /** Whether [part] of a log [text] goes into a mask: `mask(token)` and `token.masked()`. */
    private fun isMasked(part: PsiElement, text: PsiElement): Boolean =
        generateSequence(part) { it.parent }.takeWhile { it !== text.parent }.any { step ->
            val after = (step.parent as? KtQualifiedExpression)?.takeIf { it.receiverExpression === step }?.selectorExpression
            listOf(step, after).any { it is KtCallExpression && isMask(it.calleeName()) }
        }

    private fun tellsOnlyAFact(secret: KtNameReferenceExpression): Boolean {
        val value = secret.parent.takeIf { it is KtQualifiedExpression && it.selectorExpression === secret } ?: secret
        return when (val parent = value.parent) {
            is KtQualifiedExpression -> {
                val selector = parent.selectorExpression
                val call = selector as? KtCallExpression
                // `jwt.getClaimAsStringList("roles")`, but not `jwt.getClaim("access_token")`
                val claim = call?.takeIf { it.calleeName().startsWith("getClaim") }?.allArgExpressions()?.singleOrNull()?.stringLiteralValue()
                parent.receiverExpression === value &&
                    ((call?.calleeName() ?: selector?.text) in FACTS || (claim != null && !Names.isLoggedSecret(claim)))
            }
            is KtBinaryExpression -> parent.operationReference.text in COMPARE_OPS && parent.right?.text == "null"
            else -> false
        } || declaredType(secret) in OPEN_TYPES
    }

    /** The type that this function gives its parameter or value [name], when it says so. */
    private fun declaredType(name: KtNameReferenceExpression): String? {
        val function = name.enclosingFunction() ?: return null
        val declared = function.valueParameters + function.descendants<KtProperty>()
        return declared.singleOrNull { it.name == name.getReferencedName() }?.typeReference?.text?.removeSuffix("?")?.substringAfterLast('.')
    }

    private fun checkSafeLogs(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers()
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                val recv = call.receiverExpression()?.text?.substringAfterLast('.')?.trim().orEmpty()
                val isLog = callee in LOG_METHODS && (recv in LOG_RECEIVERS || recv.endsWith("Logger") || recv.endsWith("Log"))
                // `logger.atInfo().addKeyValue("auth_token", value)`
                val namedSecret = call.allArgExpressions().firstOrNull()?.takeIf { callee == "addKeyValue" }?.stringLiteralValue()
                if (!isLog && (namedSecret == null || !Names.isLoggedSecret(namedSecret))) continue
                val badRef = namedSecret ?: findLoggedSecret(call, locals)
                if (badRef != null) {
                    reports.add(
                        source.reportAt(
                            call,
                            "secret or raw request data ($badRef) written to logs: redact credentials and log only safe identifiers",
                        ),
                    )
                }
            }
        }
        return reports
    }

    /** What `headers["Cookie"]`, `cookies.get("theme")` or `request.header("Accept")` reads, and by which name. */
    private fun entriesIn(arg: KtExpression): List<Pair<KtExpression, String>> {
        val byIndex = arg.descendantsAndSelf<KtArrayAccessExpression>().map { it.arrayExpression to it.indexExpressions.singleOrNull() }
        val byCall = arg.descendantsAndSelf<KtCallExpression>().filter { it.calleeName() in ENTRY_READS }
            .map { it.receiverExpression() to it.allArgExpressions().firstOrNull() }
        return (byIndex + byCall).mapNotNull { (owner, key) -> owner?.let { found -> key?.stringLiteralValue()?.let { found to it } } }
    }

    /** `order` and `call.receive()`, but not the start of `order.itemId`. */
    private fun isWholeValue(expr: KtExpression): Boolean {
        val value = expr.parent.takeIf { it is KtQualifiedExpression && it.selectorExpression === expr } ?: expr
        return (value.parent as? KtQualifiedExpression)?.receiverExpression !== value
    }

    private fun findLoggedSecret(call: KtCallExpression, locals: Map<String, KtExpression>): String? {
        for (arg in call.allArgExpressions()) {
            val shown = arg.descendantsAndSelf<KtExpression>().filterNot { isMasked(it, arg) }
            val callsInArg = shown.filterIsInstance<KtCallExpression>()
            if (callsInArg.any { it.calleeName() == "getenv" && it.allArgExpressions().isEmpty() }) {
                return "System.getenv()"
            }
            val entries = entriesIn(arg).filterNot { (owner, _) -> isMasked(owner, arg) }
            entries.firstOrNull { (owner, key) ->
                Names.isLoggedSecret(key) || (lastName(owner) == "cookies" && Names.words(key).any { it in SIGN_IN_COOKIES })
            }?.let { (_, key) -> return key }
            val dotProps = shown.filterIsInstance<KtDotQualifiedExpression>().filter { dot -> entries.none { it.first === dot } }
                .mapNotNull { (it.selectorExpression as? KtNameReferenceExpression)?.getReferencedName() }
            if ("headers" in dotProps) return "request headers"
            if (callsInArg.any { it.calleeName() in BODY_READS && it.receiverExpression()?.text == "call" && isWholeValue(it) }) return "request body"
            if ("queryString" in dotProps || ("uri" in dotProps && "path" !in dotProps)) {
                return "raw request URL/query"
            }
            for (ref in shown.filterIsInstance<KtNameReferenceExpression>()) {
                val refName = ref.getReferencedName()
                val parentCall = ref.parent as? KtCallExpression
                if (parentCall != null && parentCall.calleeExpression === ref) continue
                if (tellsOnlyAFact(ref)) continue
                if (Names.isLoggedSecret(refName)) return refName
                val init = locals[refName]?.unwrapParens() ?: continue
                if (isWholeValue(ref) && lastName(init)?.let(Names::isLoggedSecret) == true) {
                    return refName
                }
                val initCalls = init.descendantsAndSelf<KtCallExpression>()
                if (initCalls.any { it.calleeName() == "getenv" } ||
                    initCalls.any { it.calleeName() == "header" && it.allArgExpressions().firstOrNull()?.stringLiteralValue()?.equals("Authorization", true) == true }
                ) {
                    return refName
                }
            }
        }
        return null
    }

    // -------------------------------------------------------------------------
    // 10. secret-compare
    // -------------------------------------------------------------------------

    private val COMPARE_OPS = setOf("==", "!=")
    private const val LIST_LOOKUP =
        "a list compares a guess with one secret after the other and leaks timing information: use MessageDigest.isEqual on each"
    private val LIST_BUILDERS = setOf("listOf", "mutableListOf", "listOfNotNull", "arrayOf")

    /** `tokens` are the words of a text as often as not, and nobody keeps passwords in a list but the ones that are too easy. */
    private val NO_SECRETS = Regex("""tokens|.*(?:passwords|passphrases)""", RegexOption.IGNORE_CASE)
    private val LIST_TYPE = Regex("""(?:Mutable)?(?:List|Collection)<.*|Array<.*""")

    /** `given in tokens`, but not `secretName in secrets`. */
    private fun looksThroughSecrets(source: KotlinSource, list: KtExpression?, guess: KtExpression?, signatures: Set<String>): Boolean {
        val asked = guess?.let(::lastName) ?: return false
        return Names.words(asked).lastOrNull() !in LABEL_WORDS + "id" && isListOfSecrets(source, list, signatures)
    }

    /** `tokens: List<String>`, or `listOf(token)`. A set finds a guess by its hash, and a word of a text is no secret. */
    private fun isListOfSecrets(source: KotlinSource, list: KtExpression?, signatures: Set<String>): Boolean {
        val value = list?.unwrapParens() ?: return false
        if (value is KtCallExpression) return value.calleeName() in LIST_BUILDERS && value.allArgExpressions().any { isSecretValue(it, signatures) }
        val name = lastName(value)?.takeIf { it.endsWith("s") && Names.isComparedSecret(it.dropLast(1)) && !NO_SECRETS.matches(it) } ?: return false
        val declarations = source.ktFile.descendants<KtCallableDeclaration>().filter { it.name == name }
        val declaration = declarations.filter { it.enclosingFunction() === value.enclosingFunction() }.ifEmpty { declarations }.singleOrNull() ?: return false
        return declaration.typeReference?.text?.let(LIST_TYPE::matches)
            ?: ((declaration as? KtProperty)?.initializer?.let(::callOf)?.calleeName() in LIST_BUILDERS)
    }

    private fun checkSecretCompare(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            // `val expected = mac.doFinal(body)` is a signature, whatever its name.
            val signatures = if (!scope.hasReferenceNamed("Mac")) emptySet() else scope.properties
                .filter { it.initializer?.hasCallNamed("doFinal") == true }.mapNotNull { it.name }.toSet()
            for (bin in scope.descendantsAndSelf<KtBinaryExpression>()) {
                if (bin.operationReference.text in setOf("in", "!in") && looksThroughSecrets(source, bin.right, bin.left, signatures)) {
                    reports.add(source.reportAt(bin, LIST_LOOKUP))
                }
                if (bin.operationReference.text !in COMPARE_OPS) continue
                val left = bin.left?.unwrapParens() ?: continue
                val right = bin.right?.unwrapParens() ?: continue
                if (isNoGuess(left, right)) continue
                if (listOf(left, right).any { isSecretValue(it, signatures) || isListOfSecrets(source, (it as? KtArrayAccessExpression)?.arrayExpression, signatures) }) {
                    reports.add(
                        source.reportAt(
                            bin,
                            "secret comparison with ${bin.operationReference.text} leaks timing information: use MessageDigest.isEqual(a, b)",
                        ),
                    )
                }
            }
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee == "contains" && looksThroughSecrets(source, call.receiverExpression(), call.allArgExpressions().firstOrNull(), signatures)) {
                    reports.add(source.reportAt(call, LIST_LOOKUP))
                }
                if (callee !in setOf("equals", "contentEquals")) continue
                val recv = call.receiverExpression() ?: continue
                val arg = call.allArgExpressions().firstOrNull() ?: continue
                if (isNoGuess(recv, arg)) continue
                if (isSecretValue(recv, signatures) || isSecretValue(arg, signatures)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "secret comparison with $callee leaks timing information: use MessageDigest.isEqual(a, b)",
                        ),
                    )
                }
            }
            for (whenExpr in scope.descendantsAndSelf<KtWhenExpression>()) {
                val subject = whenExpr.subjectExpression ?: continue
                val readsNoSecret = whenExpr.entries.filter { !it.isElse }.all { entry ->
                    entry.conditions.all { cond ->
                        val expr = (cond as? KtWhenConditionWithExpression)?.expression
                        cond is KtWhenConditionIsPattern || (expr != null && isNoGuess(expr, subject))
                    }
                }
                if (readsNoSecret && whenExpr.entries.any { !it.isElse }) continue
                if (isSecretValue(subject, signatures) && whenExpr.entries.any { !it.isElse }) {
                    reports.add(
                        source.reportAt(
                            whenExpr,
                            "branching on a secret in `when` leaks timing information: compare bytes with MessageDigest.isEqual",
                        ),
                    )
                }
            }
        }
        return reports
    }

    /** Whether nobody who sends one side can learn the other from the time that the comparison takes. */
    private fun isNoGuess(a: KtExpression, b: KtExpression): Boolean =
        isNullOrEmptyCheck(a, b) || isPasswordConfirmationPair(a.text, b.text) ||
            listOf(a to b, b to a).any { (side, other) -> isLabelConstant(side, other) || side.stringLiteralValue()?.let(SIGN::matches) == true }

    /** `token == ".."` is a parser's question: such a short text opens nothing. */
    private val SIGN = Regex("""\W{1,3}""")

    private fun isNullOrEmptyCheck(a: KtExpression, b: KtExpression): Boolean {
        val ta = a.text.trim()
        val tb = b.text.trim()
        return ta in setOf("null", "\"\"", "true", "false") || tb in setOf("null", "\"\"", "true", "false")
    }

    private val LABEL_WORDS = setOf("type", "kind", "field", "mode", "grant", "scheme", "column", "key", "name", "event", "permission")
    private val OUTCOME_WORDS = setOf("cause", "error", "status", "reason", "state", "result", "failure", "exception", "outcome", "code")
    private val SECRET_HOLDERS = setOf("secrets", "credentials", "keys", "config", "configuration", "settings", "env", "environment")

    /**
     * Whether [expr] is a constant such as `Token.EOF`, which names a kind of thing and hides nothing.
     * A constant with a secret's name is one only beside a label or an outcome: `token == Token.PASSWORD`,
     * `grantType == GrantType.REFRESH_TOKEN` or `it == LoginError.InvalidCredentials`, but not
     * `token == BuildConfig.SECRET`. Beside a secret, every member of `Secrets` or `Config` is one too.
     */
    private fun isLabelConstant(expr: KtExpression, comparedWith: KtExpression): Boolean {
        val dot = expr.unwrapParens() as? KtQualifiedExpression ?: return false
        val owner = lastName(dot.receiverExpression) ?: return false
        val member = (dot.selectorExpression as? KtNameReferenceExpression)?.getReferencedName() ?: return false
        if (!owner.startsUpperCase() || !(member.isUpperConstantName() || member.startsUpperCase())) return false
        val other = lastName(comparedWith).orEmpty()
        if (Names.words(other) == Names.words(owner)) return true
        if (!Names.isComparedSecret(member)) return !(holdsSecrets(owner) && Names.isComparedSecret(other))
        return isLabel(owner) || isLabel(other) || Names.words(owner).lastOrNull() in OUTCOME_WORDS
    }

    private fun String.startsUpperCase(): Boolean = firstOrNull()?.isUpperCase() == true

    /** `Secrets.GITHUB` and `ApiKey.GITHUB`, but not `JsonToken.NULL`: a type named after a token is a parser's. */
    private fun holdsSecrets(owner: String): Boolean {
        val last = Names.words(owner).lastOrNull()
        return last in SECRET_HOLDERS || (last != "token" && Names.isComparedSecret(owner))
    }

    private fun isLabel(name: String): Boolean =
        Names.words(name).lastOrNull() in LABEL_WORDS && !Names.isComparedSecret(name)

    private fun lastName(expr: KtExpression): String? {
        val target = expr.unwrapParens()
        return ((target as? KtQualifiedExpression)?.selectorExpression ?: target).let { it as? KtNameReferenceExpression }?.getReferencedName()
    }

    private val CONFIRMED = setOf("password", "passwd", "passphrase")

    private fun isPasswordConfirmationPair(a: String, b: String): Boolean {
        val wa = Names.words(a)
        val wb = Names.words(b)
        val confirmWords = setOf("confirm", "confirmation", "repeat", "retype", "verify", "again", "new")
        val aIsPwd = wa.any { it in CONFIRMED }
        val bIsPwd = wb.any { it in CONFIRMED }
        return aIsPwd && bIsPwd && (wa.any { it in confirmWords } || wb.any { it in confirmWords } ||
            (a.endsWith("1") && b.endsWith("2")) || (a.endsWith("2") && b.endsWith("1")))
    }

    private fun isSecretValue(expr: KtExpression, signatures: Set<String>): Boolean {
        val target = when (val e = expr.unwrapParens()) {
            is KtQualifiedExpression -> {
                val sel = e.selectorExpression
                if (sel is KtCallExpression && sel.calleeName() in setOf("trim", "lowercase", "uppercase", "toByteArray", "toString")) {
                    e.receiverExpression
                } else {
                    sel ?: e
                }
            }
            else -> e
        }
        val name = when (target) {
            is KtNameReferenceExpression -> target.getReferencedName()
            is KtQualifiedExpression -> (target.selectorExpression as? KtNameReferenceExpression)?.getReferencedName()
            else -> null
        } ?: return false
        return name in signatures || Names.isComparedSecret(name)
    }

    // -------------------------------------------------------------------------
    // 11. telemetry-keys
    // -------------------------------------------------------------------------

    private val METRIC_BUILDERS = setOf("counter", "timer", "gauge", "distributionSummary", "longTaskTimer", "counterBuilder", "histogramBuilder")

    private val INSTRUMENTS = setOf("counter", "histogram", "gauge")

    /** `"user.email"`, or `AttributeKey.stringKey("user.email")`. */
    private fun attributeName(key: KtExpression): String? =
        key.stringLiteralValue() ?: callOf(key)?.takeIf { it.calleeName().endsWith("Key") }?.allArgExpressions()?.firstOrNull()?.stringLiteralValue()

    private fun checkTelemetryKeys(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            val callee = call.calleeName()
            if (callee == "setAttribute" || callee == "setTag") {
                val key = call.allArgExpressions().firstOrNull()?.let(::attributeName)
                if (key != null && Names.isPersonalKey(key)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "personal or secret attribute '$key' on a tracing span leaks PII into telemetry backends",
                        ),
                    )
                }
            }
            if (callee in METRIC_BUILDERS) {
                val args = call.allArgExpressions()
                val first = args.firstOrNull()
                if (first is KtStringTemplateExpression && first.hasInterpolation()) {
                    reports.add(
                        source.reportAt(
                            first,
                            "interpolating dynamic values into a metric name explodes time-series cardinality",
                        ),
                    )
                }
                // A name and its value take turns.
                for (arg in args.drop(1).filterIndexed { i, _ -> i % 2 == 0 }) {
                    val lit = arg.stringLiteralValue()
                    if (lit != null && Names.isHighCardinalityMetricKey(lit)) {
                        reports.add(
                            source.reportAt(
                                arg,
                                "high-cardinality tag '$lit' on a metric explodes time-series storage: keep entity IDs on traces or logs",
                            ),
                        )
                    }
                }
            }
            if (callee in setOf("add", "record") && Names.words(call.receiverExpression()?.let(::lastName).orEmpty()).lastOrNull() in INSTRUMENTS) {
                val keys = call.descendants<KtCallExpression>().filter { it.calleeName().endsWith("Key") }
                for (key in keys.filter { Names.isHighCardinalityMetricKey(attributeName(it).orEmpty()) }) {
                    reports.add(
                        source.reportAt(
                            key,
                            "high-cardinality attribute '${attributeName(key)}' on a metric explodes time-series storage: keep entity IDs on traces or logs",
                        ),
                    )
                }
            }
            if (callee == "tag" || callee == "tags" || callee == "of") {
                val recv = call.receiverExpression()
                if (recv != null && recv.hasReferenceNamed("Tag", "Tags", "Counter", "Timer", "Gauge")) {
                    val key = call.allArgExpressions().firstOrNull()?.stringLiteralValue()
                    if (key != null && Names.isHighCardinalityMetricKey(key)) {
                        reports.add(
                            source.reportAt(
                                call,
                                "high-cardinality tag '$key' on a metric explodes time-series storage",
                            ),
                        )
                    }
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 12. test-clock
    // -------------------------------------------------------------------------

    private fun checkTestClock(source: KotlinSource): List<Report> {
        val reports = mutableListOf<Report>()
        for (fn in source.ktFile.descendants<KtNamedFunction>()) {
            if (!fn.isTestFunction()) continue
            val usesRunTest = fn.hasCallNamed("runTest")
            val constants by lazy {
                fn.localValInitializers(source.ktFile.topLevelValInitializers()).filterValues { it.isConstantExpr() }.keys
            }
            for (call in fn.descendants<KtCallExpression>()) {
                val full = call.fullCalleeText()
                val callee = call.calleeName()
                val recv = call.receiverExpression()
                val isRealSleep = (callee == "sleep" && recv?.hasReferenceNamed("Thread", "TimeUnit") == true) ||
                    (callee == "parkNanos" && recv?.hasReferenceNamed("LockSupport") == true) ||
                    (callee == "delay" && !usesRunTest && !call.takesOnlyALambda())
                if (!isRealSleep) continue
                if (!isPollingBackoff(call) { constants } && !isStoppedSampler(call, fn) && !playsSlowPeer(call, fn) && !showsThatNothingChanged(call, fn)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "real-time wait ($full) in test '${fn.name}' causes flakiness and slow suites: use runTest virtual time or a fake clock",
                        ),
                    )
                }
            }
        }
        return reports
    }

    /** `delay { delays.add(it) }` configures a retry; a real delay needs a time. */
    private fun KtCallExpression.takesOnlyALambda(): Boolean =
        valueArguments.isNotEmpty() && valueArguments.all { it.getArgumentExpression() is KtLambdaExpression }

    private fun isPollingBackoff(call: KtCallExpression, constants: () -> Set<String>): Boolean {
        var cur = call.parent
        val looks = mutableListOf<KtExpression>()
        while (cur != null && cur !is KtNamedFunction) {
            if (cur is KtIfExpression) cur.condition?.let(looks::add)
            val isLoop = cur is KtLoopExpression ||
                (cur is KtCallExpression && cur.calleeName() == "repeat")
            if (isLoop) {
                (cur as? KtWhileExpressionBase)?.condition?.let(looks::add)
                // `repeat(50) { if (owner.id != null) sleep(10) }` looks before each pause, and `if (it < 3)` only counts.
                val counters by lazy { countersIn(cur) + stepsOf(cur) }
                val exits = cur.descendants<KtReturnExpression>() + cur.descendants<org.jetbrains.kotlin.psi.KtBreakExpression>()
                val hasExit = exits.any { !asksOnlyItem(it, stepsOf(cur)) } ||
                    looks.any { waitsForState(it, counters, constants()) }
                if (hasExit) return true
            }
            cur = cur.parent
        }
        return false
    }

    /** The name that a `for` or a `repeat` gives to the number of its round. */
    private fun stepsOf(loop: PsiElement): Set<String> = when (loop) {
        is KtForExpression -> setOfNotNull(loop.loopParameter?.name)
        is KtCallExpression -> loop.lambdaArguments.flatMap { it.getLambdaExpression()?.valueParameters.orEmpty() }.mapNotNull { it.name }.toSet() + "it"
        else -> emptySet()
    }

    /** `if (row.isLast) break` of a loop over rows, which waits for nothing. */
    private fun asksOnlyItem(exit: KtExpression, items: Set<String>): Boolean {
        val condition = PsiTreeUtil.getParentOfType(exit, KtIfExpression::class.java)?.condition ?: return false
        return condition.hasReferenceNamed(*items.toTypedArray()) && condition.descendantsAndSelf<KtCallExpression>().isEmpty()
    }

    /** `val sampler = launch { while (true) { most = max(most, load()); delay(10) } }`, until the test cancels it. */
    private fun isStoppedSampler(wait: KtCallExpression, test: KtNamedFunction): Boolean {
        val loop = PsiTreeUtil.getParentOfType(wait, KtWhileExpressionBase::class.java)?.takeIf { it.condition?.text == "true" } ?: return false
        val job = PsiTreeUtil.getParentOfType(loop, KtProperty::class.java)?.takeIf { it.initializer?.let(::callOf)?.calleeName() == "launch" } ?: return false
        return test.descendants<KtCallExpression>().any { it.calleeName() in setOf("cancel", "cancelAndJoin") && it.receiverExpression()?.text == job.name }
    }

    private val PEERS = setOf("answers", "coAnswers", "doAnswer", "doSuspendableAnswer", "thenAnswer", "thread", "Thread", "schedule")

    /**
     * Whether the wait is the work of somebody else, whom the test wants to be slow: the answer of a mock,
     * a fake, a callback of the fake that the test builds, or a thread that writes late. A body that checks
     * something after its wait is the test itself.
     */
    private fun playsSlowPeer(wait: KtCallExpression, test: KtNamedFunction): Boolean =
        generateSequence(wait.parent) { it.parent }.takeWhile { it !== test }.any { around ->
            val isPeer = when (around) {
                is KtNamedFunction -> around.hasModifier(KtTokens.OVERRIDE_KEYWORD)
                is KtLambdaExpression -> when (val owner = around.parent) {
                    is KtBinaryExpression -> owner.operationReference.text in PEERS
                    is KtValueArgument -> {
                        // `FakeDevice(onShell = { ... })`
                        val callee = PsiTreeUtil.getParentOfType(owner, KtCallExpression::class.java)?.calleeName().orEmpty()
                        callee in PEERS || (owner.isNamed() && callee.startsUpperCase())
                    }
                    else -> false
                }
                else -> false
            }
            isPeer && statementsAfter(wait, around).none { assertionsIn(it).isNotEmpty() }
        }

    /** Each call or `a shouldBe b` in [scope] that can fail. */
    private fun assertionsIn(scope: PsiElement): List<KtExpression> =
        scope.descendantsAndSelf<KtCallExpression>().filter { call -> Names.words(call.calleeName()).any { it in ASSERT_WORDS } } +
            scope.descendantsAndSelf<KtQualifiedExpression>().filter { it.selectorExpression?.text == "assert" } +
            scope.descendantsAndSelf<KtBinaryExpression>().filter { it.operationReference.text.startsWith("should") }

    /** The statements that run after [wait] and inside [scope], the nearest first. */
    private fun statementsAfter(wait: KtCallExpression, scope: PsiElement): List<KtExpression> =
        generateSequence<PsiElement>(wait) { it.parent }.takeWhile { it !== scope }.flatMap { step ->
            val statements = (step.parent as? KtBlockExpression)?.statements.orEmpty()
            statements.drop(statements.indexOfFirst { it === step } + 1)
        }.toList()

    /**
     * Whether the wait shows that something stays as it is. No signal comes for that, so only time can show it.
     * The test itself has to prove it: it makes the same check before the wait, compares with a value that it
     * read before, or ends a loop that ran meanwhile. `assertFalse(model.isLoading)` alone waits for a change.
     */
    private fun showsThatNothingChanged(wait: KtCallExpression, test: KtNamedFunction): Boolean {
        // What stands below a loop says nothing about a pause in it.
        val after = statementsAfter(wait, PsiTreeUtil.getParentOfType(wait, KtLoopExpression::class.java) ?: test)
        if (after.firstOrNull()?.let { endsLoop(it, test) } == true) return true
        val check = firstCheck(after)?.unwrapParens() ?: return false
        val start = wait.textRange.startOffset
        val earlier = assertionsIn(test).map { generateSequence(it) { part -> part.parent as? KtQualifiedExpression }.last() }
            .filter { it.textRange.endOffset <= start }
        if (earlier.any { it.text == check.text }) return true
        val values = test.descendants<KtProperty>().partition { it.textRange.startOffset < start }
            .toList().map { part -> part.associate { it.name to it.initializer?.text } }
        return comparedIn(check).any { (subject, expected) ->
            // `val before = calls(); …; assertEquals(before, calls())`, but not `before + 1`.
            val before = values[0][expected.text]?.filterNot(Char::isWhitespace) ?: return@any false
            val now = (values[1][subject.text] ?: subject.text).filterNot(Char::isWhitespace)
            before == now || before.startsWith("$now.")
        }
    }

    /** `running.set(false)` or `running = false` for a `while (running)` of the test: the wait is how long it runs. */
    private fun endsLoop(next: KtExpression, test: KtNamedFunction): Boolean {
        val assigned = (next as? KtBinaryExpression)?.takeIf { it.operationReference.text == "=" && it.right?.text == "false" }?.left
        val flag = assigned ?: (next as? KtQualifiedExpression)?.takeIf { it.selectorExpression?.text == "set(false)" }?.receiverExpression
        return flag?.let(::lastName)?.let { name ->
            test.descendants<KtWhileExpressionBase>().any { it.condition?.hasReferenceNamed(name) == true }
        } == true
    }

    private val EQUALITIES = setOf("assertEquals", "assertSame", "isEqualTo", "isSameAs", "shouldBe", "shouldBeEqualTo")

    /** The two sides of an equality, each beside the other. */
    private fun comparedIn(check: KtExpression): List<Pair<KtExpression, KtExpression>> {
        val sides = if (check is KtBinaryExpression) {
            listOfNotNull(check.left, check.right).takeIf { check.operationReference.text in EQUALITIES }
        } else {
            callOf(check)?.takeIf { it.calleeName() in EQUALITIES }?.let { call ->
                // `assertThat(calls).isEqualTo(before)` and `calls.assert.isEqualTo(before)`
                val subject = call.receiverExpression()?.let { receiver ->
                    receiver.descendantsAndSelf<KtCallExpression>().firstOrNull { it.calleeName() == "assertThat" }?.allArgExpressions()?.firstOrNull()
                        ?: (receiver as? KtQualifiedExpression)?.receiverExpression
                }
                // `assertEquals("stays", before, now)`
                listOfNotNull(subject) + call.allArgExpressions().dropWhile { subject == null && call.valueArguments.size > 2 && it is KtStringTemplateExpression }
            }
        }.orEmpty()
        return if (sides.size < 2) emptyList() else listOf(sides[0] to sides[1], sides[1] to sides[0])
    }

    private fun callOf(expr: KtExpression): KtCallExpression? =
        ((expr as? KtQualifiedExpression)?.selectorExpression ?: expr) as? KtCallExpression

    /** The check that [statements] begin with: `val logs = load()` leads to the one that reads `logs`, and `inTransaction { … }` to its first. */
    private fun firstCheck(statements: List<KtExpression>): KtExpression? {
        val first = statements.firstOrNull() ?: return null
        if (first is KtProperty) {
            val name = first.name ?: return null
            return firstCheck(statements.drop(1).dropWhile { !it.hasReferenceNamed(name) })
        }
        val block = callOf(first)?.takeIf { call -> Names.words(call.calleeName()).none { it in ASSERT_WORDS } }
            ?.lambdaArguments?.firstOrNull()?.getLambdaExpression()?.bodyExpression
        return if (block != null) firstCheck(block.statements) else first
    }

    private val CLOCK_READS = setOf(
        "currentTimeMillis", "nanoTime", "elapsedRealtime", "uptimeMillis", "now", "elapsedNow", "hasPassedNow", "hasNotPassedNow",
        "millis", "timeInMillis", "Date", "Calendar",
    )
    private val COUNTING_CALLS = setOf(
        "inc", "dec", "incrementAndGet", "decrementAndGet", "getAndIncrement", "getAndDecrement", "addAndGet", "getAndAdd",
    )

    /** Whether something outside the loop can end it, and not only a count, the clock, or the end of the test itself. */
    private fun waitsForState(condition: KtExpression, counters: Set<String>, constants: Set<String>): Boolean {
        val expr = condition.unwrapParens()
        val operator = (expr as? KtBinaryExpression)?.operationReference?.text
        return when {
            expr is KtPrefixExpression && expr.operationReference.text == "!" ->
                expr.baseExpression?.let { waitsForState(it, counters, constants) } == true
            expr is KtBinaryExpression && operator in setOf("&&", "||") -> {
                val sides = listOfNotNull(expr.left, expr.right).map { waitsForState(it, counters, constants) }
                if (operator == "&&") sides.any { it } else sides.all { it }
            }
            expr is KtBinaryExpression && expr.right?.text in setOf("true", "false") ->
                expr.left?.let { waitsForState(it, counters, constants) } == true
            else -> {
                val names = expr.descendantsAndSelf<KtNameReferenceExpression>().map { it.getReferencedName() }
                !asksOwnCoroutine(expr) && names.any { it !in constants } &&
                    names.none { it in counters || it in CLOCK_READS || it.startsWith("elapsed") }
            }
        }
    }

    /** `isActive` or `coroutineContext.job.isActive` of the test's own coroutine, and not of a job that it waits for. */
    private fun asksOwnCoroutine(expr: KtExpression): Boolean {
        val names = expr.descendantsAndSelf<KtNameReferenceExpression>().map { it.getReferencedName() } - "this"
        return names.lastOrNull() == "isActive" && names.first() in setOf("isActive", "coroutineContext", "currentCoroutineContext")
    }

    /** The names that `i++`, `i += 1`, `i = i + 1` or `i.incrementAndGet()` change in [loop]. */
    private fun countersIn(loop: PsiElement): Set<String> {
        val steps = loop.descendants<KtUnaryExpression>()
            .filter { it.operationReference.text in setOf("++", "--") }
            .mapNotNull { it.baseExpression?.text }
        val sums = loop.descendants<KtBinaryExpression>().filter { bin ->
            val sum = bin.right?.unwrapParens() as? KtBinaryExpression
            val call = bin.right?.unwrapParens() as? KtDotQualifiedExpression
            bin.operationReference.text in setOf("+=", "-=") ||
                (bin.operationReference.text == "=" && sum?.operationReference?.text in setOf("+", "-") &&
                    bin.left?.text in setOf(sum?.left?.text, sum?.right?.text)) ||
                (bin.operationReference.text == "=" && call?.receiverExpression?.text == bin.left?.text &&
                    (call?.selectorExpression as? KtCallExpression)?.calleeName() in setOf("plus", "minus"))
        }
        val calls = loop.descendants<KtCallExpression>().filter { it.calleeName() in COUNTING_CALLS }
        return (steps + sums.mapNotNull { it.left?.text } + calls.mapNotNull { it.receiverExpression()?.text }).map { it.substringAfterLast('.') }.toSet()
    }

    // -------------------------------------------------------------------------
    // 13. token-check
    // -------------------------------------------------------------------------

    private val JWT_EXP_SETTERS = setOf("withExpiresAt", "expiration", "setExpiration", "expirationTime")

    private fun checkTokenCheck(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                val recv = call.receiverExpression()
                val isUnverifiedDecode = (callee == "decode" && recv?.hasReferenceNamed("JWT") == true) ||
                    callee in setOf("parseUnsecuredClaims", "parseClaimsJwt") ||
                    (callee == "parse" && recv?.hasReferenceNamed("SignedJWT") == true)
                if (isUnverifiedDecode) {
                    if (!TokenFlow(scope, call).isVerified()) {
                        reports.add(
                            source.reportAt(
                                call,
                                "JWT claims are read without verifying the signature: verify with a trusted key and pinned algorithm first",
                            ),
                        )
                    }
                }

                // Check signing chain directly on the call expression's receiver chain (not unrelated code or comments).
                if (recv != null &&
                    (
                        (callee == "sign" && recv.hasCallNamed("create") && recv.hasReferenceNamed("JWT")) ||
                            (callee == "compact" && recv.hasCallNamed("builder") && recv.hasReferenceNamed("Jwts"))
                        )
                ) {
                    val hasExp = recv.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in JWT_EXP_SETTERS } ||
                        recv.hasStringLiteral("exp")
                    if (!hasExp) {
                        reports.add(
                            source.reportAt(
                                call,
                                "JWT signed without an expiration claim (`exp`): set withExpiresAt/expiration so leaked tokens expire",
                            ),
                        )
                    }
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 14. weak-crypto
    // -------------------------------------------------------------------------

    private val WEAK_DIGESTS = setOf("MD5", "MD2", "SHA-1", "SHA1")
    private val WEAK_MACS = setOf("HMACMD5", "HMACSHA1")

    private fun checkWeakCrypto(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) for (call in scope.descendantsAndSelf<KtCallExpression>()) {
            val recv = call.receiverExpression()
            val callee = call.calleeName()
            val firstLit = call.allArgExpressions().firstOrNull()?.stringLiteralValue()?.trim()?.uppercase()
            when {
                callee == "getInstance" && recv?.hasReferenceNamed("MessageDigest") == true &&
                    firstLit != null && firstLit in WEAK_DIGESTS -> {
                    reports.add(
                        source.reportAt(
                            call,
                            "weak hash algorithm '$firstLit' has practical collision attacks: use SHA-256 or HMAC-SHA-256",
                        ),
                    )
                }
                callee == "getInstance" && recv?.hasReferenceNamed("Mac") == true &&
                    firstLit != null && firstLit.replace("-", "") in WEAK_MACS -> {
                    reports.add(
                        source.reportAt(
                            call,
                            "weak MAC algorithm '$firstLit': use HmacSHA256 or HmacSHA512",
                        ),
                    )
                }
                callee == "getInstance" && recv?.hasReferenceNamed("Cipher") == true &&
                    firstLit != null && isWeakCipher(firstLit) -> {
                    val better = if (firstLit.startsWith("RSA")) "RSA/ECB/OAEPWithSHA-256AndMGF1Padding" else "AES/GCM/NoPadding or ChaCha20-Poly1305"
                    reports.add(source.reportAt(call, "weak or unauthenticated cipher '$firstLit': use $better"))
                }
                callee in setOf("md5Hex", "sha1Hex", "md5", "sha1") &&
                    recv?.hasReferenceNamed("DigestUtils", "Hashing") == true -> {
                    reports.add(
                        source.reportAt(
                            call,
                            "weak digest helper '$callee': use SHA-256 or HMAC-SHA-256",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun isWeakCipher(transform: String): Boolean {
        val parts = transform.split('/')
        val alg = parts[0]
        val mode = parts.getOrNull(1)
        if (alg in setOf("DES", "DESEDE", "RC4", "RC2", "BLOWFISH", "ARCFOUR")) return true
        // The JCA writes `ECB` into the name of RSA, which has no blocks to chain. Its padding decides.
        if (mode == "ECB") return alg != "RSA" || !parts.last().startsWith("OAEP")
        return alg == "AES" && parts.size == 1 // JCA defaults bare "AES" to AES/ECB/PKCS5Padding
    }
}
