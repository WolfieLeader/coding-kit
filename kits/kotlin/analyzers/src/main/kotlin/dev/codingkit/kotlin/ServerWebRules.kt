package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.lexer.KtTokens
import org.jetbrains.kotlin.psi.KtArrayAccessExpression
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtCatchClause
import org.jetbrains.kotlin.psi.KtDotQualifiedExpression
import org.jetbrains.kotlin.psi.KtElement
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtIfExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtLiteralStringTemplateEntry
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtStringTemplateExpression

object ServerWebRules {
    private val SERVICE_ONLY = setOf(Profile.SERVICE)

    val rules: List<RuleSpec> = listOf(
        RuleSpec(
            name = "code-from-input",
            summary = "request input reaching Class.forName, ScriptEngine.eval, SpEL, or dynamic template evaluation",
            profiles = SERVICE_ONLY,
            check = ::checkCodeFromInput,
        ),
        RuleSpec(
            name = "error-text",
            summary = "internal exception message or stack trace sent in an HTTP response",
            profiles = SERVICE_ONLY,
            check = ::checkErrorText,
        ),
        RuleSpec(
            name = "known-origin",
            summary = "prefix, suffix, or substring origin check that matches attacker-controlled domains",
            profiles = SERVICE_ONLY,
            check = ::checkKnownOrigin,
        ),
        RuleSpec(
            name = "own-address",
            summary = "password-reset or callback link constructed from the request Host header",
            profiles = SERVICE_ONLY,
            check = ::checkOwnAddress,
        ),
        RuleSpec(
            name = "redirect-target",
            summary = "HTTP redirect target taken from request input without allowlist or safe relative path validation",
            profiles = SERVICE_ONLY,
            check = ::checkRedirectTarget,
        ),
        RuleSpec(
            name = "secret-answer",
            summary = "password, password hash, or bare secret returned in an HTTP response body",
            profiles = SERVICE_ONLY,
            check = ::checkSecretAnswer,
        ),
        RuleSpec(
            name = "server-html",
            summary = "unescaped dynamic value interpolated into HTML output or kotlinx.html unsafe block",
            profiles = SERVICE_ONLY,
            check = ::checkServerHtml,
        ),
        RuleSpec(
            name = "session-cookie",
            summary = "session or auth cookie set without HttpOnly, Secure, or safe SameSite flags",
            profiles = SERVICE_ONLY,
            check = ::checkSessionCookie,
        ),
        RuleSpec(
            name = "shared-cache",
            summary = "Cache-Control: public or non-zero s-maxage on an authenticated or cookie-setting response",
            profiles = SERVICE_ONLY,
            check = ::checkSharedCache,
        ),
        RuleSpec(
            name = "stop-signal",
            summary = "service registering a SIGINT handler without also handling SIGTERM",
            profiles = SERVICE_ONLY,
            check = ::checkStopSignal,
        ),
        RuleSpec(
            name = "websocket-origin",
            summary = "WebSocket endpoint accepting connections without Origin validation or allowing wildcard *",
            profiles = SERVICE_ONLY,
            check = ::checkWebSocketOrigin,
        ),
    )

    private fun isRequestInput(expr: KtExpression): Boolean = when (expr) {
        is KtArrayAccessExpression -> {
            val target = expr.arrayExpression
            target?.hasReferenceNamed("parameters", "queryParameters", "headers") == true &&
                target.hasReferenceNamed("call", "request")
        }
        is KtCallExpression -> when (expr.calleeName()) {
            "receive" -> expr.receiverExpression()?.hasReferenceNamed("call") == true
            "header" -> expr.receiverExpression()?.hasReferenceNamed("request") == true
            "getParameter", "getHeader" -> true
            else -> false
        }
        else -> false
    }

    // -------------------------------------------------------------------------
    // 20. code-from-input
    // -------------------------------------------------------------------------

    private fun checkCodeFromInput(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val input = InputFlow(scope, source.facts, isSource = ::isRequestInput)
            val hasScriptEngine = scope.hasReferenceNamed("ScriptEngine", "ScriptEngineManager", "engine") ||
                source.imports.values.any { it.startsWith("javax.script") }
            val hasTemplate = scope.hasReferenceNamed("Template", "TemplateEngine", "Configuration")
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                val recv = call.receiverExpression()
                val isCodeSink = (callee == "forName" && recv?.hasReferenceNamed("Class") == true) ||
                    callee == "loadClass" ||
                    callee == "parseExpression" ||
                    (callee == "eval" && hasScriptEngine) ||
                    (callee == "compile" && hasTemplate)
                if (!isCodeSink) continue
                val arg = call.allArgExpressions().firstOrNull() ?: continue
                if (arg.stringLiteralValue() != null) continue
                if (input.exposes(arg)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "request input selects code, class, or expression to execute: map input through a fixed allowlist",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 21. error-text
    // -------------------------------------------------------------------------

    private val HTTP_RESPOND_CALLS = setOf("respond", "respondText", "body", "write", "sendError")
    private val EXCEPTION_DETAIL_MEMBERS = setOf("message", "localizedMessage", "stackTraceToString", "toString")

    private fun checkErrorText(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (catchClause in source.ktFile.descendants<KtCatchClause>()) {
            if (catchClause.isInsideTestFunction()) continue
            val errParam = catchClause.catchParameter?.name ?: continue
            val errType = catchClause.catchParameter?.typeReference?.text?.substringAfterLast('.')?.trim().orEmpty()
            if (errType in setOf("ValidationException", "BadRequestException", "IllegalArgumentException", "NumberFormatException")) continue
            val body = catchClause.catchBody ?: continue
            val aliases = mutableSetOf<String>()
            for (prop in body.descendants<KtProperty>()) {
                val init = prop.initializer ?: continue
                if (exprReadsExceptionDetail(init, errParam, aliases)) {
                    prop.name?.let { aliases.add(it) }
                }
            }
            for (call in body.descendants<KtCallExpression>()) {
                if (call.calleeName() !in HTTP_RESPOND_CALLS) continue
                val leaksError = call.allArgExpressions().any { arg ->
                    exprReadsExceptionDetail(arg, errParam, aliases)
                }
                if (leaksError) {
                    reports.add(
                        source.reportAt(
                            call,
                            "internal error text or stack trace returned to caller: log the exception internally and return a fixed message",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun exprReadsExceptionDetail(expr: KtExpression, errParam: String, aliases: Set<String>): Boolean {
        if (expr.descendantsAndSelf<KtDotQualifiedExpression>().any { dot ->
                val recv = (dot.receiverExpression.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
                val sel = when (val s = dot.selectorExpression) {
                    is KtNameReferenceExpression -> s.getReferencedName()
                    is KtCallExpression -> s.calleeName()
                    else -> null
                }
                recv == errParam && sel in EXCEPTION_DETAIL_MEMBERS
            }
        ) {
            return true
        }
        if (expr.descendantsAndSelf<KtStringTemplateExpression>().any { tmpl ->
                tmpl.entries.any { entry ->
                    entry.expression?.hasReferenceNamed(errParam) == true
                }
            }
        ) {
            return true
        }
        return expr.descendantsAndSelf<KtNameReferenceExpression>().any { it.getReferencedName() in aliases }
    }

    // -------------------------------------------------------------------------
    // 22. known-origin
    // -------------------------------------------------------------------------

    private val ORIGIN_NAMES = setOf("origin", "referer", "referrer", "host", "hostname", "domain")

    private fun checkKnownOrigin(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee in setOf("endsWith", "startsWith", "contains")) {
                    val recv = call.receiverExpression() ?: continue
                    val recvWords = Names.words(recv.text.substringAfterLast('.'))
                    if (recvWords.none { it in ORIGIN_NAMES }) continue
                    val pattern = call.allArgExpressions().firstOrNull()?.stringLiteralValue() ?: continue
                    val isSafeSubdomainSuffix = callee == "endsWith" && pattern.startsWith(".") &&
                        (recvWords.lastOrNull() == "host" || recvWords.lastOrNull() == "hostname")
                    val isWeak = when (callee) {
                        "endsWith" -> !isSafeSubdomainSuffix && pattern.contains('.')
                        "startsWith" -> pattern.startsWith("http://") || pattern.startsWith("https://")
                        "contains" -> pattern.contains('.')
                        else -> false
                    }
                    if (isWeak) {
                        reports.add(
                            source.reportAt(
                                call,
                                "origin check with $callee(\"$pattern\") is bypassable by attacker domains: parse the origin and compare against an exact allowlist",
                            ),
                        )
                    }
                }
                if (callee == "anyHost" && scope.hasBinaryAssignment("allowCredentials", "true")) {
                    reports.add(
                        source.reportAt(
                            call,
                            "CORS anyHost() combined with allowCredentials = true exposes authenticated responses to arbitrary origins",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 23. own-address
    // -------------------------------------------------------------------------

    private fun checkOwnAddress(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val host = InputFlow(scope, source.facts, annotatedParameters = false, isSource = ::isHostHeader)
            for (str in scope.descendantsAndSelf<KtStringTemplateExpression>()) {
                if (!str.hasInterpolation()) continue
                val firstLiteral = (str.entries.firstOrNull() as? KtLiteralStringTemplateEntry)?.text.orEmpty()
                if (!firstLiteral.startsWith("http://") && !firstLiteral.startsWith("https://")) continue
                if (str.entries.any { entry -> entry.expression?.let(host::exposes) == true }) {
                    reports.add(
                        source.reportAt(
                            str,
                            "link origin built from request Host header enables host-header poisoning: use a configured base URL",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun isHostHeader(expr: KtExpression): Boolean = when (expr) {
        is KtCallExpression -> {
            val header = expr.allArgExpressions().firstOrNull()?.stringLiteralValue()?.lowercase()
            (expr.calleeName() == "host" && expr.receiverExpression()?.hasReferenceNamed("request") == true) ||
                (expr.calleeName() in setOf("header", "getHeader") && header in Names.HOST_HEADERS)
        }
        is KtArrayAccessExpression ->
            expr.arrayExpression?.hasReferenceNamed("headers") == true &&
                expr.indexExpressions.firstOrNull()?.stringLiteralValue()?.lowercase() in Names.HOST_HEADERS
        is KtDotQualifiedExpression -> expr.selectorExpression?.text == "serverName"
        // `@RequestHeader("Host") host: String`
        is KtNameReferenceExpression -> expr.enclosingFunction()?.valueParameters.orEmpty().any { param ->
            param.name == expr.getReferencedName() && param.annotationEntries.any { annotation ->
                annotation.shortName?.asString() == "RequestHeader" &&
                    annotation.valueArguments.any { it.getArgumentExpression()?.stringLiteralValue()?.lowercase() in Names.HOST_HEADERS }
            }
        }
        else -> false
    }

    // -------------------------------------------------------------------------
    // 24. redirect-target
    // -------------------------------------------------------------------------

    /** The start of a Spring view name that redirects, and not of a line for a log: `"redirect: $next"`. */
    private val REDIRECTING_VIEW = Regex("""^$REDIRECT_VIEW(?:\z|/|https?:)""")

    /** Where [expr] sends the browser, when it does. */
    private fun redirectTarget(scope: AnalysisScope, expr: KtExpression): KtExpression? {
        if (expr is KtBinaryExpression && expr.operationToken == KtTokens.EQ) return expr.right.takeIf { setsLocation(scope, expr) }
        if (expr is KtStringTemplateExpression || expr is KtBinaryExpression) {
            // `"redirect:" + base + next` is one name.
            val isPart = (expr.parent as? KtBinaryExpression)?.operationToken == KtTokens.PLUS
            return expr.takeIf { !isPart && (expr.textParts().firstOrNull() as? String)?.let(REDIRECTING_VIEW::containsMatchIn) == true }
        }
        val call = expr as? KtCallExpression ?: return null
        val args = call.allArgExpressions()
        return when (call.calleeName()) {
            "respondRedirect", "sendRedirect", "RedirectView" -> args.firstOrNull()
            "header" -> args.getOrNull(1)?.takeIf { args[0].stringLiteralValue().equals("Location", ignoreCase = true) }
            "location" -> args.firstOrNull()?.takeIf { call.receiverExpression()?.hasReferenceNamed("ResponseEntity") == true }
            else -> null
        }
    }

    /** `headers.location = uri`, and `location = uri` in `HttpHeaders().apply { }` and in `headers { }`. */
    private fun setsLocation(scope: AnalysisScope, assignment: KtBinaryExpression): Boolean {
        val target = assignment.left?.unwrapParens()
        val owner = (target as? KtQualifiedExpression)?.receiverExpression
        return ((target as? KtQualifiedExpression)?.selectorExpression ?: target)?.text == "location" && isHeaders(scope, owner, assignment)
    }

    private fun isHeaders(scope: AnalysisScope, owner: KtExpression?, at: PsiElement): Boolean {
        val value = owner?.unwrapParens()
        val name = value?.text?.takeIf { it != "this" }
        if (((value as? KtQualifiedExpression)?.selectorExpression ?: value).let { it?.text == "HttpHeaders()" || Names.words(it?.text.orEmpty()).lastOrNull() == "headers" }) return true
        for (lambda in generateSequence(at.parent) { it.parent }.takeWhile { it !is KtNamedFunction }.filterIsInstance<KtLambdaExpression>()) {
            if (name != null && name != (lambda.valueParameters.firstOrNull()?.name ?: "it")) continue
            val call = PsiTreeUtil.getParentOfType(lambda, KtCallExpression::class.java) ?: continue
            val given = if (call.calleeName() == "with") call.allArgExpressions().firstOrNull() else call.receiverExpression()
            if (call.calleeName() == "headers") return true
            if (given != null) return isHeaders(scope, given, call)
        }
        val declared = scope.properties.lastOrNull { it.name == name }
        return name != null && (declared?.initializer?.let { isHeaders(scope, it, declared) } == true ||
            (listOfNotNull(declared) + scope.function?.valueParameters.orEmpty().filter { it.name == name }).any { it.typeReference?.text?.substringAfterLast('.') == "HttpHeaders" })
    }

    private fun checkRedirectTarget(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val input = InputFlow(scope, source.facts, redirectChecks = true, isSource = ::isRequestInput)
            for (expr in scope.descendantsAndSelf<KtExpression>()) {
                val target = redirectTarget(scope, expr) ?: continue
                if (input.exposes(target)) {
                    reports.add(
                        source.reportAt(
                            expr,
                            "open redirect to unvalidated request target: take it from an allowlist or keep a fixed prefix (`/app/`), or check for one leading slash, no backslash and no control character",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 25. secret-answer
    // -------------------------------------------------------------------------

    private val NEVER_RETURN_SECRETS = setOf(
        "password", "passwd", "passphrase", "passwordhash", "passwdhash", "pwdhash",
        "privatekey", "signingkey", "secretkey", "clientsecret", "masterkey", "encryptionkey",
    )

    private val MAP_BUILDERS = setOf("mapOf", "mutableMapOf", "linkedMapOf", "hashMapOf", "buildJsonObject", "JsonObject")

    private val TEXT_CLEANERS = setOf("trim", "trimIndent", "trimMargin", "toString")

    private fun checkSecretAnswer(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                val recv = call.receiverExpression()
                val isResponse = (callee in setOf("respond", "respondText") && recv?.hasReferenceNamed("call") == true) ||
                    (callee == "ok" && recv?.hasReferenceNamed("ResponseEntity") == true) ||
                    (callee == "body" && recv?.hasReferenceNamed("ResponseEntity") == true)
                if (!isResponse) continue
                val bad = call.allArgExpressions().firstNotNullOfOrNull(::findResponseSecret)
                if (bad != null) {
                    reports.add(
                        source.reportAt(
                            call,
                            "sensitive credential ($bad) returned in HTTP response: omit passwords/hashes and never return bare secrets",
                        ),
                    )
                }
            }
        }
        return reports
    }

    private fun findResponseSecret(expr: KtExpression): String? {
        val unwrapped = expr.unwrapParens()
        // Bare variable returned directly: `call.respondText(apiKey)` or `call.respond(user.passwordHash)`.
        when (unwrapped) {
            is KtNameReferenceExpression -> {
                val name = unwrapped.getReferencedName()
                if (Names.words(name).contains("csrf")) return null
                if (Names.isLoggedSecret(name)) return name
                return null
            }
            is KtDotQualifiedExpression -> {
                val sel = unwrapped.selectorExpression
                // `call.respond(service.login(name, password))` is a function call whose result is NOT a secret
                // merely because `password` was passed as an argument; only inspect direct property access or DTO/map builders.
                if (sel is KtCallExpression) {
                    return if (sel.calleeName() in TEXT_CLEANERS) findResponseSecret(unwrapped.receiverExpression) else null
                }
                if (sel is KtNameReferenceExpression) {
                    val name = sel.getReferencedName()
                    if (Names.words(name).contains("csrf")) return null
                    if (Names.isLoggedSecret(name)) return name
                }
                return null
            }
            is KtCallExpression -> {
                val callee = unwrapped.calleeName()
                val isMapOrDto = callee in MAP_BUILDERS || callee.firstOrNull()?.isUpperCase() == true
                if (!isMapOrDto) return null
                for (arg in unwrapped.allArgExpressions()) {
                    val argUnwrapped = arg.unwrapParens()
                    if (argUnwrapped is KtBinaryExpression && argUnwrapped.operationReference.text == "to") {
                        val key = argUnwrapped.left?.stringLiteralValue()
                        if (key != null && Names.words(key).joinToString("") in NEVER_RETURN_SECRETS) return key
                        val valSecret = argUnwrapped.right?.let { findSecretValue(it) }
                        if (valSecret != null) return valSecret
                    } else {
                        val valSecret = findSecretValue(argUnwrapped)
                        if (valSecret != null) return valSecret
                    }
                }
                return null
            }
            is KtStringTemplateExpression -> {
                val inserted = unwrapped.entries.mapNotNull { it.expression }
                // JSON and HTML name their values, so an issued token in one is an answer, as it is in a map.
                val isStructured = unwrapped.entries.firstOrNull()?.text.orEmpty().trimStart().firstOrNull() in setOf('{', '[', '<')
                return inserted.firstNotNullOfOrNull { if (isStructured) findSecretValue(it) else findResponseSecret(it) }
            }
            is KtBinaryExpression -> {
                if (unwrapped.operationReference.text != "+") return null
                return listOfNotNull(unwrapped.left, unwrapped.right).firstNotNullOfOrNull(::findResponseSecret)
            }
            is KtLambdaExpression -> return unwrapped.bodyExpression?.statements?.lastOrNull()?.let(::findResponseSecret)
            else -> return null
        }
    }

    private fun findSecretValue(expr: KtExpression): String? = when (val u = expr.unwrapParens()) {
        is KtNameReferenceExpression -> {
            val n = u.getReferencedName()
            n.takeIf { Names.words(it).joinToString("") in NEVER_RETURN_SECRETS }
        }
        is KtDotQualifiedExpression -> {
            val sel = u.selectorExpression as? KtNameReferenceExpression
            sel?.getReferencedName()?.takeIf { Names.words(it).joinToString("") in NEVER_RETURN_SECRETS }
        }
        else -> null
    }

    // -------------------------------------------------------------------------
    // 26. server-html
    // -------------------------------------------------------------------------

    private val HTML_ESCAPERS = setOf("escapeHTML", "escapeHtml", "htmlEscape", "escapeHtml4", "encodeForHTML")

    private fun checkServerHtml(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers()
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee == "unsafe") {
                    val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression()
                    val body = lambda?.bodyExpression
                    if (body != null && (body.descendants<org.jetbrains.kotlin.psi.KtPrefixExpression>().any { it.operationReference.text == "+" } ||
                            body.hasCallNamed("raw"))
                    ) {
                        reports.add(
                            source.reportAt(
                                call,
                                "kotlinx.html `unsafe { ... }` bypasses HTML escaping and opens XSS: use typed DSL text (`+value`) instead",
                            ),
                        )
                    }
                    continue
                }
                if (callee !in setOf("respondText", "respond", "body", "write")) continue
                val args = call.allArgExpressions()
                val isHtml = args.any { arg ->
                    arg.hasReferenceNamed("Html", "TEXT_HTML") || arg.hasStringLiteral("text/html", ignoreCase = true)
                }
                if (!isHtml) continue
                val firstArg = args.firstOrNull() ?: continue
                val resolved = if (firstArg is KtNameReferenceExpression) locals[firstArg.getReferencedName()] ?: firstArg else firstArg
                val hasDynamic = (resolved is KtStringTemplateExpression && resolved.hasInterpolation()) ||
                    (resolved is KtBinaryExpression && resolved.operationReference.text == "+")
                val isEscaped = resolved.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in HTML_ESCAPERS }
                if (hasDynamic && !isEscaped) {
                    reports.add(
                        source.reportAt(
                            call,
                            "unescaped dynamic text interpolated into HTML response opens XSS: escape values or use kotlinx.html typed DSL",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 27. session-cookie
    // -------------------------------------------------------------------------

    private val SESSION_COOKIE_WORDS = setOf("session", "sid", "auth", "token", "jwt", "access", "refresh", "login")

    /** A page has to read these to send them back. */
    private val SCRIPT_COOKIE_WORDS = setOf("csrf", "xsrf")

    /** What a cookie is told after its name: by an argument, a call of the builder, an assignment, or a helper of this file. */
    private fun cookieSettings(source: KotlinSource, call: KtCallExpression, constants: Map<String, KtExpression>): List<Pair<String, KtExpression?>> {
        val whole = generateSequence<KtExpression>(call) { it.parent as? KtQualifiedExpression }.last()
        val name = (whole.parent as? KtProperty)?.name
        val later = call.enclosingFunction()?.takeIf { name != null }?.descendants<KtExpression>().orEmpty()
            // `cookie.secure = true`, `with(cookie) { ... }` and `harden(cookie)`
            .filter { (it is KtQualifiedExpression && it.receiverExpression.text == name) || (it is KtCallExpression && it.allArgExpressions().any { arg -> arg.text == name }) }
            .map { use -> (use.parent as? KtBinaryExpression)?.takeIf { it.left == use } ?: use }
        fun settingName(text: String) = text.removePrefix("set").removePrefix("is").lowercase()
        val arguments = call.valueArguments.mapNotNull { arg ->
            arg.getArgumentName()?.asName?.asString()?.let { settingName(it) to arg.getArgumentExpression() }
        }
        val parts = listOf(whole) + later
        val called = parts.flatMap { it.descendantsAndSelf<KtCallExpression>() }.map { it.calleeName() }.toSet()
        val helpers = functionsOf(source).filter { it.name in called && it !== call.enclosingFunction() }.mapNotNull { it.bodyExpression }
        val extensions = arguments.filter { it.first == "extensions" }.mapNotNull { constants[it.second?.text] }
        return arguments + (parts + helpers + extensions).flatMap { part ->
            part.descendantsAndSelf<KtCallExpression>().filter { it != call }.map { inner ->
                val args = inner.allArgExpressions()
                args.firstOrNull()?.stringLiteralValue()?.takeIf { args.size == 2 }?.let { it.lowercase() to args[1] }
                    ?: (settingName(inner.calleeName()) to args.firstOrNull())
            } + part.descendantsAndSelf<KtBinaryExpression>().mapNotNull { bin ->
                val left = bin.left
                when {
                    bin.operationReference.text == "to" -> left?.stringLiteralValue()
                    bin.operationToken != KtTokens.EQ -> null
                    left is KtArrayAccessExpression -> left.indexExpressions.firstOrNull()?.stringLiteralValue()
                    else -> ((left as? KtQualifiedExpression)?.selectorExpression ?: left)?.text?.let(::settingName)
                }?.let { it.lowercase() to bin.right }
            }
        }
    }

    private fun functionsOf(source: KotlinSource): List<KtNamedFunction> = source.ktFile.descendants()

    private val SESSION_BUILDER_CALLS = setOf("apply", "identity", "serializer", "transform", "require", "requireNotNull", "check", "checkNotNull")

    /** `{ cookie.harden() }` with a helper of another file, so nobody can tell from here what is missing. */
    private fun asksUnknownHelper(source: KotlinSource, session: KtCallExpression): Boolean {
        val statements = session.lambdaArguments.firstOrNull()?.getLambdaExpression()?.bodyExpression?.statements.orEmpty()
        val calls = statements.mapNotNull { (it as? KtQualifiedExpression)?.takeIf { on -> on.receiverExpression.text == "cookie" }?.selectorExpression ?: it }
        return calls.filterIsInstance<KtCallExpression>().map { it.calleeName() }
            .any { name -> name !in SESSION_BUILDER_CALLS && functionsOf(source).none { it.name == name } }
    }

    /** `None` for `SameSite.None` and for `SameSite.NONE.attributeValue()`. */
    private fun lastWord(value: KtExpression): String {
        val member = value.unwrapParens() as? KtQualifiedExpression ?: return value.text
        val call = member.selectorExpression as? KtCallExpression ?: return member.selectorExpression?.text.orEmpty()
        return if (call.valueArguments.isEmpty()) lastWord(member.receiverExpression) else call.text
    }

    private fun checkSessionCookie(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (!source.text.contains("Cookie", ignoreCase = true)) return emptyList()
        val constants = source.ktFile.topLevelValInitializers()
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.isInsideTestFunction()) continue
            val callee = call.calleeName()
            val recv = call.receiverExpression()
            // `install(Sessions) { cookie<UserSession>("SESSION") }` sends HttpOnly by itself, and neither of the others.
            // `request.cookie<String>("session")` reads one.
            val isKtorSession = callee == "cookie" && call.typeArguments.size == 1 && recv == null
            val isCookieCall = callee == "Cookie" || isKtorSession ||
                (callee == "append" && recv?.hasReferenceNamed("cookies") == true) ||
                (callee == "from" && recv?.hasReferenceNamed("ResponseCookie") == true)
            if (!isCookieCall) continue
            val cookieName = (call.argByNameOrIndex("name", 0) ?: call.allArgExpressions().firstOrNull())
                ?.stringLiteralValue(constants) ?: continue
            val words = Names.words(cookieName) + call.typeArguments.flatMap { Names.words(it.text) }
            if (words.none { it in SESSION_COOKIE_WORDS } || words.any { it in SCRIPT_COOKIE_WORDS }) continue

            val settings = cookieSettings(source, call, constants)
            fun lastValue(name: String) = settings.lastOrNull { it.first == name }?.second?.unwrapParens()
            fun isTurnedOff(name: String, off: String) = lastValue(name)?.let { off.equals(it.stringLiteralValue() ?: lastWord(it), ignoreCase = true) } == true
            // A value that the program works out, such as `!developmentMode`, is on.
            fun isSet(name: String, off: String) = lastValue(name) != null && !isTurnedOff(name, off)
            // A helper that nobody sees can add what is missing, and what is turned off here stays off.
            val isOff = isTurnedOff("httponly", "false") || isTurnedOff("secure", "false") || isTurnedOff("samesite", "none")
            if (isKtorSession && !isOff && asksUnknownHelper(source, call)) continue
            val value = if (isKtorSession) null else call.argByNameOrIndex("value", 1)
            val isCleared = value?.text in setOf("\"\"", "null") || isSet("expired", "false") ||
                settings.any { it.first == "maxage" && it.second?.text in setOf("0", "0L", "Duration.ZERO") } ||
                settings.any { it.first == "expires" && it.second?.hasReferenceNamed("START", "EPOCH") == true }
            if (isCleared) continue

            val isHiddenFromScripts = isSet("httponly", "false") || (isKtorSession && settings.none { it.first == "httponly" })
            if (!isHiddenFromScripts || !isSet("secure", "false") || !isSet("samesite", "none")) {
                reports.add(
                    source.reportAt(
                        call,
                        "session cookie '$cookieName' must set httpOnly = true, secure = true, and SameSite=Lax or Strict",
                    ),
                )
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 28. shared-cache
    // -------------------------------------------------------------------------

    private val NON_ZERO_S_MAXAGE = Regex("""(?i)\bs-maxage\s*=\s*([1-9]\d*)""")
    private val NON_ZERO_AGE = Regex("""(?i)\b(?:s-maxage|max-age)\s*=\s*([1-9]\d*)""")
    private val HEADER_WRITES = setOf("header", "append", "setHeader", "addHeader")
    private val PROXIED_HEADERS = Names.VARYING_HEADERS - setOf("authorization", "cookie")

    /** Says whether the answer is made from how a proxy was reached, which it writes into its own links. */
    private fun readsProxied(scope: AnalysisScope): Boolean {
        val reads = scope.descendantsAndSelf<KtCallExpression>()
            .filter { it.calleeName() in setOf("header", "getHeader") && it.allArgExpressions().size == 1 }
            .map { it to it.allArgExpressions().first() } +
            scope.descendantsAndSelf<KtArrayAccessExpression>()
                .filter { it.arrayExpression?.hasReferenceNamed("headers") == true }
                .mapNotNull { read -> read.indexExpressions.firstOrNull()?.let { read to it } }
        return reads.any { (read, name) ->
            // `if (scheme == "http") return redirect()` leaves, and what follows is the same for all.
            name.stringLiteralValue()?.lowercase() in PROXIED_HEADERS &&
                generateSequence<PsiElement>(read) { it.parent }.none { (it.parent?.parent as? KtIfExpression)?.condition == it }
        }
    }

    private fun isVaried(scope: AnalysisScope): Boolean =
        scope.descendantsAndSelf<KtCallExpression>().any { call ->
            val args = call.allArgExpressions()
            call.calleeName() in HEADER_WRITES &&
                args.firstOrNull()?.stringLiteralValue().equals("Vary", ignoreCase = true) &&
                args.getOrNull(1)?.stringLiteralValue().orEmpty().lowercase().split(",")
                    .any { it.trim() == "*" || it.trim() in Names.VARYING_HEADERS }
        }

    private fun checkSharedCache(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (scope in source.scopes) {
            val isPersonalized = scope.hasReferenceNamed("sessions", "principal", "cookies") ||
                scope.hasStringLiteral("Authorization") ||
                scope.hasStringLiteral("Set-Cookie") ||
                scope.function?.valueParameters.orEmpty().any { it.hasAnnotationNamed("AuthenticationPrincipal") } ||
                readsProxied(scope)
            if (!isPersonalized || isVaried(scope)) continue
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee !in HEADER_WRITES && callee != "cacheControl") continue
                val args = call.allArgExpressions()
                val key = args.firstOrNull()?.stringLiteralValue()?.lowercase()
                val headerArg = if (callee == "cacheControl") {
                    args.firstOrNull()
                } else {
                    if (key == "cache-control" || key in Names.CACHE_HEADERS) args.getOrNull(1) else null
                } ?: continue
                // `"s-maxage=$ttl"` is some time, which the code works out.
                val lit = headerArg.stringTemplateTextWithHoles()?.replace('\u0000', '9')
                    // `CacheControl.maxAge(60, SECONDS).cachePublic()` of Spring, and `visibility = Visibility.Public` of Ktor.
                    ?: "public".takeIf { headerArg.hasCallNamed("cachePublic", "sMaxAge") || headerArg.hasReferenceNamed("Public") }
                    ?: continue
                val lower = lit.lowercase()
                val isPublic = lower.contains("public") || NON_ZERO_S_MAXAGE.containsMatchIn(lit) ||
                    (key in Names.CACHE_HEADERS && NON_ZERO_AGE.containsMatchIn(lit))
                val isPrivate = lower.contains("private") || lower.contains("no-store")
                if (isPublic && !isPrivate) {
                    reports.add(
                        source.reportAt(
                            headerArg,
                            "shared cache directive (`${headerArg.text.trim('"')}`) on an authenticated or cookie-bearing response leaks one visitor's data to another: use `private, no-store`",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 29. stop-signal
    // -------------------------------------------------------------------------

    private fun checkStopSignal(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (!source.ktFile.hasCallNamed("Signal")) return emptyList()
        val handlesTerm = source.ktFile.hasCallNamed("addShutdownHook") ||
            source.ktFile.descendants<KtCallExpression>().any {
                it.calleeName() == "Signal" && it.allArgExpressions().firstOrNull()?.stringLiteralValue() == "TERM"
            }
        if (handlesTerm) return emptyList()
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.calleeName() == "Signal" && call.allArgExpressions().firstOrNull()?.stringLiteralValue() == "INT") {
                reports.add(
                    source.reportAt(
                        call,
                        "service handles SIGINT without SIGTERM: containers and systemd send SIGTERM; handle Signal(\"TERM\") or Runtime.getRuntime().addShutdownHook",
                    ),
                )
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 30. websocket-origin
    // -------------------------------------------------------------------------

    private fun checkWebSocketOrigin(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.isInsideTestFunction()) continue
            val callee = call.calleeName()
            if (callee in setOf("setAllowedOrigins", "setAllowedOriginPatterns")) {
                val hasWildcard = call.allArgExpressions().any { it.stringLiteralValue() == "*" }
                if (hasWildcard) {
                    reports.add(
                        source.reportAt(
                            call,
                            "WebSocket endpoint allows wildcard origin '*': validate Origin against an explicit allowlist",
                        ),
                    )
                }
            }
            if (callee == "webSocket") {
                val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression() ?: continue
                val body = lambda.bodyExpression ?: continue
                val isClientCall = call.receiverExpression()?.descendantsAndSelf<KtNameReferenceExpression>()?.any {
                    val n = it.getReferencedName().lowercase()
                    n.contains("client") || n.contains("http")
                } == true
                if (isClientCall) continue
                val readsOrigin = body.hasStringLiteral("Origin", ignoreCase = true) || body.hasReferenceNamed("Origin")
                val validatesOrigin = body.descendantsAndSelf<KtBinaryExpression>().any {
                    it.operationReference.text in setOf("in", "!in", "==", "!=")
                } || body.hasCallNamed("contains")
                if (!(readsOrigin && validatesOrigin)) {
                    reports.add(
                        source.reportAt(
                            call,
                            "WebSocket route accepts connections without validating the Origin header: reject unknown origins before upgrading or processing frames",
                        ),
                    )
                }
            }
        }
        return reports
    }
}
