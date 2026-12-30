package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtBreakExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtCatchClause
import org.jetbrains.kotlin.psi.KtClassBody
import org.jetbrains.kotlin.psi.KtContinueExpression
import org.jetbrains.kotlin.psi.KtDestructuringDeclaration
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtFinallySection
import org.jetbrains.kotlin.psi.KtForExpression
import org.jetbrains.kotlin.psi.KtIfExpression
import org.jetbrains.kotlin.psi.KtLabeledExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtLoopExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedDeclaration
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtParenthesizedExpression
import org.jetbrains.kotlin.psi.KtPostfixExpression
import org.jetbrains.kotlin.psi.KtPrefixExpression
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtPropertyAccessor
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtReturnExpression
import org.jetbrains.kotlin.psi.KtSafeQualifiedExpression
import org.jetbrains.kotlin.psi.KtThrowExpression
import org.jetbrains.kotlin.psi.KtTryExpression
import org.jetbrains.kotlin.psi.KtValueArgumentName
import org.jetbrains.kotlin.psi.KtWhenConditionWithExpression
import org.jetbrains.kotlin.psi.KtWhenEntry
import org.jetbrains.kotlin.psi.KtWhenExpression
import org.jetbrains.kotlin.psi.KtWhileExpressionBase

private val THROWING_PARSERS = setOf("parseSignedClaims", "parseClaimsJws")
private val SIGNATURE_WORDS = setOf("token", "jwt", "jws", "signature", "sig", "oidc", "idtoken")

/** `verifyTokenExpiry(jwt)` reads what anyone can write. A stem of four letters or more also matches longer words. */
private val OTHER_CHECK_STEMS = setOf(
    "aud", "iss", "sub", "exp", "nbf", "iat", "age", "not", "non", "is", "has", "null", "blank", "empty", "type", "kind", "size", "hash",
    "audience", "issue", "subject", "expir", "before", "after", "claim", "nonce", "scope", "role", "permission", "tenant", "format",
    "header", "structure", "syntax", "length", "present", "exist", "without", "unsigned", "unverified", "skip", "captcha", "revo",
    "alg", "algorithm", "lifetime", "ttl", "kid", "owner", "csrf", "xsrf", "version", "prefix", "encoding",
)

/** Verifiers of something else. The list is short, because `issuerVerifier` may well check the signature with that issuer's key. */
private val OTHER_VERIFIER_STEMS = setOf("claim", "audience", "expir", "captcha")

/** Members that say which key made the token, and nothing about who holds it. */
private val HEADER_MEMBERS = setOf("keyId", "getKeyId", "algorithm", "getAlgorithm", "header", "getHeader", "getHeaderClaim", "type", "contentType")
private val LAMBDAS_RUN_IN_PLACE = setOf(
    "run", "let", "also", "apply", "with", "use", "withContext", "runBlocking", "coroutineScope", "supervisorScope", "withTimeout", "synchronized",
    "withLock",
)
private val ASSERTIONS = setOf("require", "check", "requireNotNull", "checkNotNull")
private val LOG_LEVELS = setOf("trace", "debug", "info", "warn", "warning", "error")
private val NEVER_RETURNING = setOf("error", "TODO", "fail", "exitProcess")

/** Statuses that turn a caller away. A response with anything else may hold what the caller asked for. */
private val REFUSALS = setOf(
    "BadRequest", "Unauthorized", "Forbidden", "NotFound", "Conflict", "Gone", "UnprocessableEntity", "TooManyRequests",
    "InternalServerError", "ServiceUnavailable",
)
private val RESULT_MEMBERS = setOf("isSuccess", "isFailure", "getOrThrow", "getOrNull", "getOrElse", "getOrDefault", "onSuccess", "onFailure", "fold")

/** Reads that every value has, so they don't show what kind of answer it is. */
private val COMMON_MEMBERS = setOf("let", "also", "run", "apply", "takeIf", "takeUnless", "toString")

private fun saysOtherCheck(name: String): Boolean =
    Names.words(name).any { word -> OTHER_CHECK_STEMS.any { word == it || (it.length > 3 && word.startsWith(it)) } }

private fun isSignatureCheck(callee: String): Boolean {
    if (callee in THROWING_PARSERS || callee == "verify") return true
    val words = Names.words(callee)
    return words.firstOrNull() == "verify" && words.any { it in SIGNATURE_WORDS } && !saysOtherCheck(callee)
}

/** How a check says no: it throws, or it gives `false`, `null` or a failed `Result`, which somebody must read. */
private enum class Refusal { THROWS, FALSE, NULL, FAILURE }

private class Check(val call: KtCallExpression, val expr: KtExpression, val refusal: Refusal)

/**
 * Follows what [decode] gave through one scope. The token is trusted when nothing uses its claims
 * except where a signature check of the same token has surely run, and has surely been heard.
 */
class TokenFlow(private val scope: AnalysisScope, private val decode: KtCallExpression) {
    private val decoded = decode.withReceiver()
    private val tokenName = (decode.allArgExpressions().firstOrNull()?.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
    private val decodedName = nameThatGets(decoded)
    private val named = scope.localValInitializers() + lateInitializers()

    fun isVerified(): Boolean = scope.descendantsAndSelf<KtCallExpression>()
        .filter { it !== decode && isSignatureCheck(it.calleeName()) }
        .any(::vouches)

    /** How surely a check runs once the code after [decode] does. */
    private enum class Runs { ALWAYS, OR_GIVES_NOTHING, UNKNOWN }

    private fun vouches(call: KtCallExpression): Boolean {
        val expr = call.withReceiver()
        val receiver = (expr as? KtQualifiedExpression)?.receiverExpression
        val isFirst = expr.textRange.endOffset <= decode.textRange.startOffset
        // Before the decode, the variable still holds an older token.
        val names = setOfNotNull(tokenName, decodedName.takeUnless { isFirst }).filter { isSameValue(it, expr) }
        val takesToken = call.valueArguments.mapNotNull { it.getArgumentExpression()?.unwrapParens() }.any { it === decoded || it.text in names }
        val asksToken = receiver === decoded || (receiver?.text in names && receiver?.text == decodedName)
        if (!asksToken && (!takesToken || receiver?.let(::lastName)?.lowercase()?.let { name -> OTHER_VERIFIER_STEMS.any { it in name } } == true)) return false

        val check = Check(call, expr, refusalOf(call, expr, asksToken))
        return (check.refusal != Refusal.FALSE && isPassed(check, isFirst)) || (check.refusal != Refusal.THROWS && isAnswered(check, isFirst))
    }

    private fun lastName(receiver: KtExpression): String? {
        val last = receiver.unwrapParens().let { (it as? KtQualifiedExpression)?.selectorExpression ?: it }
        return (last as? KtCallExpression)?.calleeName() ?: (last as? KtNameReferenceExpression)?.getReferencedName()
    }

    /** Whether the code that uses the claims runs only after [check] came back without a refusal. */
    private fun isPassed(check: Check, isFirst: Boolean): Boolean {
        val refusal = if (check.refusal == Refusal.FAILURE) refusalAfterResult(check.call) else check.refusal
        if (refusal == Refusal.FAILURE) return false
        val runs = runs(check.expr, mayBeNull = refusal == Refusal.NULL || check.expr is KtSafeQualifiedExpression)
        return when {
            runs == Runs.UNKNOWN -> false
            isFirst -> runs == Runs.ALWAYS && !handlesFailureOf(check.expr, decode)
            runs == Runs.ALWAYS -> usesOnly(check) { it.textRange.startOffset > check.expr.textRange.endOffset && !handlesFailureOf(check.expr, it) }
            else -> usesOnly(check) { false }
        }
    }

    /** Whether the code that uses the claims runs only where the answer of [check] is known to be good. */
    private fun isAnswered(check: Check, isFirst: Boolean): Boolean {
        if (isFirst) return isProvenAt(decoded, check)
        var isHeard = isHeard(check)
        return usesOnly(check) { use -> isProvenAt(use, check).also { isHeard = isHeard || it } } && isHeard
    }

    // --- Whether a name still holds the token ---

    private fun isSameValue(name: String, check: KtExpression): Boolean {
        val between = minOf(decode.textRange.endOffset, check.textRange.endOffset)..maxOf(decode.textRange.startOffset, check.textRange.startOffset)
        return scope.descendantsAndSelf<PsiElement>().none { node ->
            val rebinds = (node is KtNamedDeclaration && node !is KtNamedFunction && node.name == name) ||
                (node is KtBinaryExpression && node.operationReference.text in setOf("=", "+=") && node.left?.text == name)
            rebinds && node.textRange.startOffset in between && !contains(node, check) && !contains(node, decode)
        }
    }

    /** The variable that gets [value] itself, and not a part of it such as `JWT.decode(token).subject`. */
    private fun nameThatGets(value: KtExpression): String? {
        val whole = generateSequence<PsiElement>(value) { it.parent }.first { !passesOn(it) }
        return holderOf(whole)
    }

    /** `x` for the value in `val x = value` and `x = value`. */
    private fun holderOf(value: PsiElement): String? = when (val holder = value.parent) {
        is KtProperty -> holder.name
        is KtBinaryExpression -> holder.left?.text.takeIf { holder.operationReference.text == "=" && holder.right === value }
        else -> null
    }

    /** Whether the parent of [element] has the same value, as `try { x }` and `x ?: y` do. */
    private fun passesOn(element: PsiElement): Boolean = when (val parent = element.parent) {
        is KtParenthesizedExpression, is KtTryExpression -> true
        is KtBlockExpression -> parent.parent !is KtNamedFunction && parent.statements.lastOrNull() === element
        is KtBinaryExpression -> parent.operationReference.text == "?:"
        is KtPostfixExpression -> parent.operationReference.text == "!!"
        else -> false
    }

    // --- Whether the check runs ---

    private fun runs(check: KtExpression, mayBeNull: Boolean = false): Runs {
        var outermostCondition: PsiElement? = null
        var givesNull = mayBeNull
        var child: PsiElement = check
        while (!contains(child, decode)) {
            val parent = child.parent
            when (parent) {
                is KtNamedFunction, is KtClassBody, is KtPropertyAccessor -> return Runs.UNKNOWN
                is KtSafeQualifiedExpression -> if (child === parent.selectorExpression) givesNull = true
                is KtPostfixExpression -> if (parent.operationReference.text == "!!") givesNull = false
                is KtBinaryExpression -> {
                    val isRight = child === parent.right
                    when (parent.operationReference.text) {
                        "&&", "||" -> if (isRight) return Runs.UNKNOWN
                        "?:" -> if (isRight) outermostCondition = parent else givesNull = givesNull && !leaves(parent.right)
                    }
                }
                is KtIfExpression -> if (!contains(child, parent.condition)) outermostCondition = parent
                is KtWhenExpression -> if (child is KtWhenEntry) outermostCondition = parent
                is KtLoopExpression -> if (!isRunByLoop(parent, child)) return Runs.UNKNOWN
                is KtTryExpression -> when {
                    child is KtCatchClause -> return Runs.UNKNOWN
                    child !is KtFinallySection && !parent.catchClauses.all { leaves(it.catchBody) } -> outermostCondition = parent
                }
                is KtLambdaExpression -> {
                    val owner = PsiTreeUtil.getParentOfType(parent, KtCallExpression::class.java) ?: return Runs.UNKNOWN
                    when {
                        isLeftEarly(parent, owner, check) -> return Runs.UNKNOWN
                        owner.calleeName() == "runCatching" -> when (refusalAfterResult(owner)) {
                            Refusal.THROWS -> Unit
                            Refusal.NULL -> givesNull = true
                            else -> outermostCondition = owner.withReceiver()
                        }
                        owner.calleeName() !in LAMBDAS_RUN_IN_PLACE -> return Runs.UNKNOWN
                    }
                }
            }
            child = parent
        }
        return when {
            givesNull -> if (isDiscarded(outermostCondition ?: check)) Runs.UNKNOWN else Runs.OR_GIVES_NOTHING
            outermostCondition == null -> Runs.ALWAYS
            else -> if (isDiscarded(outermostCondition)) Runs.UNKNOWN else Runs.OR_GIVES_NOTHING
        }
    }

    private fun isRunByLoop(loop: KtLoopExpression, child: PsiElement): Boolean =
        contains(child, (loop as? KtWhileExpressionBase)?.condition) || contains(child, (loop as? KtForExpression)?.loopRange)

    /** What is left of a failed `Result` after the member that reads it, as in `verifyToken(jwt).getOrThrow()`. */
    private fun refusalAfterResult(result: KtCallExpression): Refusal {
        val value = result.withReceiver()
        val fallback = ((value.parent as? KtQualifiedExpression)?.selectorExpression as? KtCallExpression)?.lambdaArguments?.firstOrNull()
        return when (memberReadFrom(value)) {
            "getOrThrow" -> Refusal.THROWS
            "getOrElse" -> if (leaves(fallback?.getLambdaExpression()?.bodyExpression)) Refusal.THROWS else Refusal.FAILURE
            "getOrNull" -> Refusal.NULL
            else -> Refusal.FAILURE
        }
    }

    private fun memberReadFrom(value: KtExpression): String? =
        (value.parent as? KtQualifiedExpression)?.takeIf { it.receiverExpression === value }?.selectorExpression
            ?.let { (it as? KtCallExpression)?.calleeName() ?: it.text }

    /** `run { if (lax) return@run; verifyToken(jwt) }` goes on without the check. */
    private fun isLeftEarly(lambda: KtLambdaExpression, owner: KtCallExpression, check: KtExpression): Boolean {
        val labels = setOfNotNull(owner.calleeName(), (lambda.parent as? KtLabeledExpression)?.getLabelName())
        return lambda.descendants<KtReturnExpression>()
            .any { it.getLabelName() in labels && it.textRange.startOffset < check.textRange.startOffset }
    }

    private fun isDiscarded(value: PsiElement): Boolean {
        val whole = generateSequence(value) { it.parent }.first { !passesOn(it) && !(it.parent is KtQualifiedExpression) }
        return whole.parent is KtBlockExpression
    }

    /** Whether [branch] ends all code that can see the token. A helper such as `respond(401)` doesn't. */
    private fun leaves(branch: KtExpression?): Boolean = when (val last = branch?.unwrapParens()) {
        is KtBlockExpression -> leaves(last.statements.lastOrNull())
        is KtThrowExpression, is KtBreakExpression, is KtContinueExpression -> true
        is KtReturnExpression -> {
            val label = last.getLabelName()
            val left = generateSequence<PsiElement>(last) { it.parent }.firstOrNull { node ->
                val name = (node as? KtNamedFunction)?.name ?: (node as? KtLabeledExpression)?.getLabelName() ?: (node as? KtCallExpression)?.calleeName()
                name == label
            }
            label == null || contains(left, decode)
        }
        is KtCallExpression -> last.calleeName() in NEVER_RETURNING
        else -> false
    }

    // --- Who uses the claims ---

    /** Whether every use of the claims [isSafe], or only helps to find the key or to turn the token down. */
    private fun usesOnly(check: Check, isSafe: (PsiElement) -> Boolean): Boolean {
        val held = mutableSetOf<String>()
        var isAssigned = false
        val reads = scope.descendantsAndSelf<KtExpression>().filter { read ->
            read === decoded || (read is KtNameReferenceExpression && !isMemberOrLabel(read) && read.textRange.startOffset > decode.textRange.endOffset)
        }
        for (read in reads) {
            if (read !== decoded && read.text !in held) continue
            if (contains(check.expr, read) || isHeaderRead(read) || isSafe(read)) continue
            when (val end = endOf(read)) {
                is KtProperty -> held.add(end.name.orEmpty())
                is KtDestructuringDeclaration -> held.addAll(end.entries.mapNotNull { it.name })
                is KtBinaryExpression -> {
                    val target = end.left?.text.orEmpty()
                    if (scope.properties.none { it.isLocal && it.name == target }) return false
                    held.add(target)
                    isAssigned = true
                }
                is KtExpression -> if (!turnsDown(end, read)) return false
                else -> return false
            }
        }
        // A variable from outside keeps the claims when the check throws into a `catch` that goes on.
        return !isAssigned || generateSequence<PsiElement>(check.expr) { it.parent }.none { node ->
            (node is KtTryExpression && !node.catchClauses.all { leaves(it.catchBody) }) ||
                (node is KtCallExpression && node.calleeName() == "runCatching")
        }
    }

    private fun isMemberOrLabel(name: KtNameReferenceExpression): Boolean {
        val parent = name.parent
        return parent is KtValueArgumentName ||
            (parent is KtQualifiedExpression && parent.selectorExpression === name && parent.receiverExpression.text != "this") ||
            (parent is KtBinaryExpression && parent.left === name && parent.operationReference.text == "=")
    }

    private fun isHeaderRead(read: KtExpression): Boolean {
        if (read !== decoded && read.text != decodedName) return false
        val selector = (read.parent as? KtQualifiedExpression)?.takeIf { it.receiverExpression === read }?.selectorExpression
        return ((selector as? KtCallExpression)?.calleeName() ?: selector?.text) in HEADER_MEMBERS
    }

    /** Where a value made from [read] ends up: a variable, a decision, or, as null, somewhere that this rule can't follow. */
    private fun endOf(read: KtExpression): PsiElement? {
        var child: PsiElement = read
        while (true) {
            val parent = child.parent
            when {
                parent is KtProperty || parent is KtDestructuringDeclaration || parent is KtThrowExpression -> return parent
                parent is KtBinaryExpression && parent.operationReference.text == "=" -> return parent
                parent is KtIfExpression && contains(child, parent.condition) -> return parent
                parent is KtCallExpression && (parent.calleeName() in ASSERTIONS || isLog(parent)) -> return parent
                parent is KtBlockExpression && !passesOn(child) -> return null
                parent is KtWhenExpression && parent.entries.any { leaves(it.expression) && !rejects(it.expression) } -> return null
                parent == null || parent is KtReturnExpression || parent is KtNamedFunction || parent is KtClassBody -> return null
            }
            child = parent
        }
    }

    private fun isLog(call: KtCallExpression): Boolean {
        val receiver = call.receiverExpression()?.text?.lowercase()
        return if (receiver == null) {
            call.calleeName() in setOf("log", "println", "print")
        } else {
            call.calleeName() in LOG_LEVELS && (receiver.endsWith("log") || receiver.endsWith("logger"))
        }
    }

    /**
     * `if (jwt.issuer != ISSUER) return null` only turns the token down. In `if (jwt.isAdmin) return adminPage()`
     * the claim lets somebody in, so the other side of an `if` that turns down must be empty.
     */
    private fun turnsDown(end: KtExpression, read: KtExpression): Boolean {
        if (end !is KtIfExpression || !contains(end.condition, read)) return true
        val (rejecting, other) = listOf(end.then, end.`else`).partition(::rejects)
        return rejecting.isNotEmpty() && other.all { it == null || (it as? KtBlockExpression)?.statements?.isEmpty() == true }
    }

    /** Whether [branch] gives nothing away: it leaves with an error or an empty hand, after no more than a log or a refusal. */
    private fun rejects(branch: KtExpression?): Boolean {
        val statements = (branch as? KtBlockExpression)?.statements ?: listOfNotNull(branch)
        val last = statements.lastOrNull() ?: return false
        val isEmptyHanded = when (last) {
            is KtReturnExpression -> last.returnedExpression.let { it == null || it.text in setOf("null", "false") || isRefusal(it) }
            is KtBreakExpression -> false
            else -> true
        }
        return leaves(last) && isEmptyHanded && statements.dropLast(1).all { isRefusal(it) || it.asCall()?.let(::isLog) == true }
    }

    /** `call.respond(HttpStatusCode.Unauthorized)`, but not `call.respond(adminPage())`. */
    private fun isRefusal(statement: KtExpression): Boolean {
        val call = statement.asCall()?.takeIf { it.calleeName().startsWith("respond") } ?: return false
        return call.valueArguments.mapNotNull { it.getArgumentExpression() }.any { argument ->
            argument.text.toIntOrNull() in 400..599 || argument.hasReferenceNamed(*REFUSALS.toTypedArray())
        }
    }

    /** `log(...)` for the value in `log(value)`. */
    private fun KtExpression.callGivenTo(): KtCallExpression? = parent.parent.parent as? KtCallExpression

    private fun KtExpression.asCall(): KtCallExpression? = ((this as? KtQualifiedExpression)?.selectorExpression ?: this) as? KtCallExpression

    /** Whether [element] is in code that runs when [check] fails: the `catch` or `finally` of its `try`, `getOrElse`, or the right of `?:`. */
    private fun handlesFailureOf(check: KtExpression, element: PsiElement): Boolean =
        generateSequence(element) { it.parent }.any { node ->
            val parent = node.parent
            ((node is KtCatchClause || node is KtFinallySection) && contains(parent, check) && !contains(node, check)) ||
                (parent is KtBinaryExpression && parent.operationReference.text == "?:" && node === parent.right && contains(parent.left, check)) ||
                (node is KtCallExpression && node.calleeName() == "getOrElse" && contains(node.receiverExpression(), check))
        }

    // --- Whether somebody hears a yes or no ---

    private fun refusalOf(call: KtCallExpression, expr: KtExpression, asksToken: Boolean): Refusal {
        if (call.calleeName() in THROWING_PARSERS) return Refusal.THROWS
        val reads = readsOfNameOf(expr)
        val members = (reads + expr).mapNotNull(::memberReadFrom)
        // `assert` throws only when the JVM runs with `-ea`, so it hears nothing.
        val isAsserted = (reads + expr).any { it.callGivenTo()?.calleeName() == "assert" }
        val isBoolean = "not" in members || isAsserted || isKeptAsBoolean(expr) || (reads + expr + readsInLambdaOf(expr)).any(::isCondition)
        if (isBoolean) return Refusal.FALSE
        val declared = helpersNamedLike(call, asksToken).map { refusalOf(it, members - COMMON_MEMBERS) }
        val isLogged = expr.callGivenTo()?.let(::isLog) == true
        return when {
            declared.isNotEmpty() -> declared.maxBy { listOf(Refusal.THROWS, Refusal.NULL, Refusal.FAILURE, Refusal.FALSE).indexOf(it) }
            asksToken || isLogged -> Refusal.FALSE
            members.any { it in RESULT_MEMBERS } -> Refusal.FAILURE
            (reads + expr).any(::isAskedForNull) -> Refusal.NULL
            else -> Refusal.THROWS
        }
    }

    /** `val ok: Boolean = verifyToken(jwt)`, or `ok = verifyToken(jwt)` after `var ok = false`. */
    private fun isKeptAsBoolean(expr: KtExpression): Boolean {
        val name = holderOf(expr)
        return scope.properties.any { it.name == name && (it.typeReference?.text == "Boolean" || it.initializer?.text in setOf("true", "false")) }
    }

    /** Functions of this file that [call] may mean. `keys.verify(token)` inside a method `verify` calls another one. */
    private fun helpersNamedLike(call: KtCallExpression, asksToken: Boolean): List<KtNamedFunction> {
        val receiver = call.receiverExpression()?.takeIf { it.text != "this" }
        return scope.element.containingFile.descendants<KtNamedFunction>().filter { helper ->
            val isExtension = helper.receiverTypeReference != null
            helper.name == call.calleeName() && !contains(helper, call) && (!asksToken || isExtension) &&
                (receiver == null || isExtension || call.calleeName() != "verify")
        }
    }

    /** [membersRead] are what the caller reads from the result: no Boolean has a `subject`. */
    private fun refusalOf(helper: KtNamedFunction, membersRead: List<String>): Refusal {
        val type = helper.typeReference?.text
        val name = type.orEmpty().removeSuffix("?").substringBefore('<').substringAfterLast('.')
        return when {
            name == "Boolean" -> Refusal.FALSE
            name == "Result" || (type == null && membersRead.any { it in RESULT_MEMBERS }) -> Refusal.FAILURE
            type == null && !helper.hasBlockBody() && membersRead.isEmpty() -> Refusal.FALSE
            type?.endsWith('?') == true -> Refusal.NULL
            else -> Refusal.THROWS
        }
    }

    private fun isAskedForNull(value: KtExpression): Boolean {
        val parent = value.parent as? KtBinaryExpression ?: return false
        return parent.left === value && (parent.operationReference.text == "?:" || parent.right?.text == "null")
    }

    /** `val ok: Boolean` that gets its only value in a statement of its own. */
    private fun lateInitializers(): Map<String, KtExpression> {
        val assigned = scope.descendantsAndSelf<KtBinaryExpression>().filter { it.operationReference.text == "=" }.groupBy { it.left?.text }
        return buildMap {
            for (property in scope.properties.filter { it.isLocal && it.initializer == null }) {
                val name = property.name ?: continue
                assigned[name]?.singleOrNull()?.right?.let { put(name, it) }
            }
        }
    }

    /** The places that read `ok` after `val ok = jwt.verify(key)` or `ok = jwt.verify(key)`. */
    private fun readsOfNameOf(value: KtExpression): List<KtExpression> {
        val name = holderOf(value) ?: return emptyList()
        return scope.descendantsAndSelf<KtNameReferenceExpression>()
            .filter { it.getReferencedName() == name && !isMemberOrLabel(it) && it.textRange.startOffset > value.textRange.endOffset }
    }

    /** The places that read `it` in `verifyToken(jwt).also { if (!it) log("bad") }`. */
    private fun readsInLambdaOf(value: KtExpression): List<KtExpression> {
        val call = (value.parent as? KtQualifiedExpression)?.selectorExpression as? KtCallExpression
        val lambda = call?.takeIf { it.calleeName() in setOf("let", "also") }?.lambdaArguments?.firstOrNull()?.getLambdaExpression()
        val name = lambda?.valueParameters?.firstOrNull()?.name ?: "it"
        return lambda?.descendants<KtNameReferenceExpression>().orEmpty().filter { it.getReferencedName() == name }
    }

    /** The whole condition that [part] belongs to: `!ok || late` for `ok`. */
    private fun conditionAround(part: KtExpression): KtExpression {
        var whole = part
        while (true) {
            val parent = whole.parent as? KtExpression ?: return whole
            val isPart = parent is KtParenthesizedExpression || (parent is KtPrefixExpression && parent.operationReference.text == "!") ||
                (parent is KtBinaryExpression && parent.operationReference.text in setOf("&&", "||")) ||
                (parent is KtBinaryExpression && parent.operationReference.text in setOf("==", "!=") && parent.right?.text in setOf("true", "false"))
            if (!isPart) return whole
            whole = parent
        }
    }

    private fun isCondition(value: KtExpression): Boolean {
        val whole = conditionAround(value)
        return whole.unwrapParens() !== value || decisionOn(whole) != null
    }

    /** The `if`, `when`, `check` or `require` that [condition] decides. */
    private fun decisionOn(condition: KtExpression): KtExpression? {
        val branch = PsiTreeUtil.getParentOfType(condition, KtIfExpression::class.java)?.takeIf { it.condition === condition }
        val call = PsiTreeUtil.getParentOfType(condition, KtCallExpression::class.java)
            ?.takeIf { it.calleeName() in setOf("require", "check") && it.valueArguments.firstOrNull()?.getArgumentExpression() === condition }
        val cases = PsiTreeUtil.getParentOfType(condition, KtWhenExpression::class.java)?.takeIf { cases ->
            val tests = cases.entries.flatMap { it.conditions.toList() }.filterIsInstance<KtWhenConditionWithExpression>().mapNotNull { it.expression }
            if (cases.subject() == null) condition in tests else cases.subject() === condition && tests.any { it.text in setOf("true", "false") }
        }
        return branch ?: call ?: cases
    }

    private fun KtWhenExpression.subject(): KtExpression? = subjectVariable?.initializer ?: subjectExpression

    /** Whether the answer of [check], read at [place], is returned or decides about the code after it. */
    private fun isHeard(check: Check, place: KtExpression = check.expr): Boolean {
        val whole = conditionAround(place)
        val end = generateSequence<PsiElement>(whole) { it.parent }.first { !passesOn(it) }
        val function = end.parent as? KtNamedFunction
        val isReturned = end.parent is KtReturnExpression || (function?.bodyExpression === end && function.hasBlockBody().not())
        return isReturned || (runs(place) == Runs.ALWAYS && decides(whole, check)) || readsOfNameOf(place).any { isHeard(check, it) }
    }

    private fun decides(condition: KtExpression, check: Check): Boolean = when (val decision = decisionOn(condition)) {
        is KtIfExpression -> decision.guardsAfterwards(::leaves).any { it.claim.shows(check) } || condition.claim(true).shows(check)
        is KtWhenExpression -> claimAfter(decision).shows(check)
        is KtCallExpression -> condition.claim(true).shows(check)
        else -> false
    }

    /** What the code after [cases] knows: one of the branches that go on was taken, or none was. */
    private fun claimAfter(cases: KtWhenExpression): Claim {
        val subject = cases.subject()
        val entries = cases.entries
        val ways = entries.withIndex().filterNot { (_, entry) -> leaves(entry.expression) }.map { (index, entry) ->
            Claim.Every(entries.take(index).map { it.claim(subject, holds = false) } + entry.claim(subject, holds = true))
        }
        val none = Claim.Every(entries.map { it.claim(subject, holds = false) }).takeUnless { entries.any(KtWhenEntry::isElse) }
        return Claim.Either(ways + listOfNotNull(none))
    }

    /** Whether this claim proves that [check] did not refuse the token. */
    private fun Claim.shows(check: Check): Boolean = proves(named) { claim -> setOfNotNull(Unit.takeIf { accepts(claim, check) }) }.isNotEmpty()

    private fun accepts(claim: Claim, check: Check): Boolean = when (claim) {
        is Claim.Tests -> {
            val member = (claim.expr as? KtQualifiedExpression)?.takeIf { isResultOf(it.receiverExpression, check) }?.selectorExpression?.text
            (claim.expr === check.expr && claim.holds) || (member == "isSuccess" && claim.holds) || (member == "isFailure" && !claim.holds)
        }
        is Claim.Equals -> check.refusal == Refusal.NULL && !claim.holds && claim.right.text == "null" && isResultOf(claim.left, check)
        else -> false
    }

    private fun isResultOf(expr: KtExpression, check: Check): Boolean =
        expr.unwrapParens().let { it === check.expr || (it is KtNameReferenceExpression && named[it.text] === check.expr) }

    /** Whether [use] is reached, or has a say, only when [check] said yes. */
    private fun isProvenAt(use: PsiElement, check: Check): Boolean =
        use.guards(::leaves).any { it.alias == null && it.replacement == null && it.claim.shows(check) } ||
            generateSequence(use) { it.parent }.takeWhile { it !is KtNamedFunction }.any { child ->
                when (val parent = child.parent) {
                    is KtBlockExpression ->
                        parent.statements.takeWhile { it !== child }.filterIsInstance<KtWhenExpression>().any { claimAfter(it).shows(check) }
                    is KtBinaryExpression -> isProvenBesides(child, parent, check)
                    else -> false
                }
            }

    private fun isProvenBesides(child: PsiElement, parent: KtBinaryExpression, check: Check): Boolean {
        val operator = parent.operationReference.text
        return (child === parent.right && operator in setOf("&&", "||") && parent.left?.claim(operator == "&&")?.shows(check) == true) ||
            (child === parent.left && operator == "&&" && parent.right?.claim(true)?.shows(check) == true)
    }

    private fun contains(outer: PsiElement?, inner: PsiElement?): Boolean = outer != null && inner != null && PsiTreeUtil.isAncestor(outer, inner, false)
}

private fun KtCallExpression.withReceiver(): KtExpression =
    (parent as? KtQualifiedExpression)?.takeIf { it.selectorExpression === this } ?: this
