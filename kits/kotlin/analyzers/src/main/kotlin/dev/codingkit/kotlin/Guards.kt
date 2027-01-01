package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.lexer.KtTokens
import org.jetbrains.kotlin.psi.KtArrayAccessExpression
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtEscapeStringTemplateEntry
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtIfExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtPostfixExpression
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtReturnExpression
import org.jetbrains.kotlin.psi.KtStringTemplateExpression
import org.jetbrains.kotlin.psi.KtThisExpression
import org.jetbrains.kotlin.psi.KtThrowExpression
import org.jetbrains.kotlin.psi.KtWhenCondition
import org.jetbrains.kotlin.psi.KtWhenEntry
import org.jetbrains.kotlin.psi.KtWhenExpression

/** A [claim] that holds wherever the guarded code runs. */
class Guard(
    val claim: Claim,
    /** The name `takeIf { ... }` gives the guarded value inside the claim. */
    val alias: String? = null,
    /**
     * Set when the branch assigns a variable instead of leaving: `x = "/"` in `if (bad(x)) x = "/"`.
     * The claim then holds only for a value of that variable from before the assignment.
     */
    val replacement: KtBinaryExpression? = null,
)

/** Every condition that decides whether this element runs: branches around it, and checks before it whose other side [leaves]. */
fun PsiElement.guards(leaves: (KtExpression) -> Boolean = KtExpression::endsWithAbort): List<Guard> = buildList {
    var child = this@guards
    while (child !is KtNamedFunction) {
        val parent = child.parent ?: break
        when (parent) {
            is KtIfExpression -> parent.condition?.let { condition ->
                if (PsiTreeUtil.isAncestor(child, parent.then ?: condition, false)) add(Guard(condition.claim(true)))
                if (PsiTreeUtil.isAncestor(child, parent.`else` ?: condition, false)) add(Guard(condition.claim(false)))
            }
            is KtWhenExpression -> if (child is KtWhenEntry) {
                val subject = parent.subjectVariable?.initializer ?: parent.subjectExpression
                for (entry in parent.entries.takeWhile { it !== child }) add(Guard(entry.claim(subject, holds = false)))
                add(Guard(child.claim(subject, holds = true)))
            }
            is KtQualifiedExpression -> if (parent.receiverExpression === child) addAll(listOfNotNull(parent.takeGuard()))
            is KtBlockExpression -> parent.statements.takeWhile { it !== child }.forEach { addAll(it.guardsAfterwards(leaves)) }
        }
        child = parent
    }
}

private fun KtQualifiedExpression.takeGuard(): Guard? {
    val call = selectorExpression as? KtCallExpression ?: return null
    if (call.calleeName() !in setOf("takeIf", "takeUnless")) return null
    val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression() ?: return null
    val condition = lambda.bodyExpression?.statements?.lastOrNull() ?: return null
    return Guard(condition.claim(call.calleeName() == "takeIf"), alias = lambda.valueParameters.firstOrNull()?.name ?: "it")
}

fun KtExpression.guardsAfterwards(leaves: (KtExpression) -> Boolean): List<Guard> = when (this) {
    is KtIfExpression -> listOfNotNull(guardAfterBranch(then, taken = true, leaves), guardAfterBranch(`else`, taken = false, leaves))
    is KtCallExpression ->
        if (calleeName() in setOf("require", "check")) {
            listOfNotNull(allArgExpressions().firstOrNull()).map { Guard(it.claim(true)) }
        } else {
            emptyList()
        }
    else -> emptyList()
}

/** What the code after this `if` knows because [branch] leaves, or replaces the value it was taken for. */
private fun KtIfExpression.guardAfterBranch(branch: KtExpression?, taken: Boolean, leaves: (KtExpression) -> Boolean): Guard? {
    val last = (branch as? KtBlockExpression)?.statements?.lastOrNull() ?: branch
    val assignment = (last as? KtBinaryExpression)?.takeIf { it.operationReference.text == "=" }
    val claim = condition?.claim(!taken) ?: return null
    return if (branch?.let(leaves) == true || assignment != null) Guard(claim, replacement = assignment) else null
}

private val KEYED_READS = setOf("get", "getValue", "getOrDefault", "getParameter", "getHeader", "header", "receive")
private val HOST_PARTS = setOf("host", "hostname", "authority", "origin")
private val COPYING_CALLS = setOf("trim", "lowercase", "uppercase", "toString", "orEmpty", "create")

/**
 * Names the values that this expression passes on unchanged or cleaned up: `next` for `next.trim()`,
 * `raw` for `URI(raw).host`. A member such as `form.next` is a value of its own. `a ?: b` names only `a`,
 * and `if` names nothing: a check of the result says nothing about the side that was not chosen.
 */
fun KtExpression.valuePaths(): Set<String> = when (val expr = unwrapParens()) {
    is KtNameReferenceExpression -> setOf(expr.getReferencedName())
    is KtThisExpression -> setOf("this")
    is KtArrayAccessExpression -> setOf(expr.text)
    is KtPostfixExpression -> expr.baseExpression?.valuePaths().orEmpty()
    is KtBinaryExpression ->
        if (expr.operationReference.text == "?:") {
            expr.left?.valuePaths().orEmpty()
        } else {
            emptySet()
        }
    is KtCallExpression -> expr.valueArguments.flatMap { it.getArgumentExpression()?.valuePaths().orEmpty() }.toSet()
    is KtQualifiedExpression -> {
        val selector = expr.selectorExpression
        val owner = (expr.receiverExpression.unwrapParens() as? KtNameReferenceExpression)?.getReferencedName()
        when {
            selector is KtCallExpression && selector.calleeName() in KEYED_READS -> setOf(expr.text)
            selector is KtCallExpression && owner?.firstOrNull()?.isUpperCase() == true -> selector.valuePaths()
            selector is KtCallExpression || selector?.text in HOST_PARTS -> expr.receiverExpression.valuePaths()
            else -> setOf(expr.text.replace("?.", ".").replace("!!", ""))
        }
    }
    else -> emptySet()
}

/** Whether [valuePaths] names the full value, and not a part or a measure such as `next.take(1)`. */
private fun KtExpression.isWholeValue(): Boolean =
    descendantsAndSelf<KtCallExpression>().all {
        val callee = it.calleeName()
        callee in COPYING_CALLS || callee in KEYED_READS || callee.firstOrNull()?.isUpperCase() == true
    }

private val ALLOWLIST_WORDS = setOf(
    "allow", "allowed", "allowlist", "whitelist", "permitted", "trusted", "known", "valid", "safe",
    "supported", "redirects", "routes",
)
private val COLLECTION_BUILDERS = setOf("setOf", "listOf", "arrayOf", "hashSetOf")
private val RANGE_OPERATORS = setOf("..", "..<", "until", "downTo")

private val LAMBDAS_WITHOUT_IT = setOf(
    "launch", "async", "withContext", "runBlocking", "coroutineScope", "run", "runCatching", "apply", "with", "synchronized", "transaction",
)

private val REQUEST_TABLES = arrayOf(
    "parameters", "queryParameters", "rawQueryParameters", "formParameters", "receiveParameters", "parameterMap", "headers", "cookies",
)
private val START_CHANGERS = setOf(
    "substring", "substringAfter", "substringAfterLast", "removePrefix", "removeRange", "removeSurrounding", "drop", "dropWhile",
    "takeLast", "takeLastWhile", "replace", "replaceFirst", "replaceBefore", "replaceBeforeLast", "replaceRange",
    "slice", "subSequence", "split",
)

/**
 * What a redirect target still needs, and it needs all of them to stay on this site. A browser reads `/\evil.example`
 * as `//evil.example`, and drops each tab and line break, as in `/<tab>/evil.example`.
 */
internal enum class Fact(val absent: Char? = null) {
    LEADING_SLASH,
    NO_DOUBLE_SLASH,
    NO_BACKSLASH('\\'),
    NO_TAB('\t'),
    NO_LINE_FEED('\n'),
    NO_RETURN('\r'),
}

private val SAFE = Fact.entries.toSet()

private fun factsWithout(isAbsent: (Char) -> Boolean): Set<Fact> = SAFE.filter { it.absent?.let(isAbsent) == true }.toSet()

/** A start that fixes the site, whatever follows: `/app/` and `https://app.example.com/`, but not `https://app.example.com`. */
private val FIXED_SITE = Regex("""^(?:/[^/\\\s\p{Cntrl}]|https?://[^/\\?#@\s]+/)""")

/** What keeps the site after a first part that holds no input, be it empty: the `/orders/` of `"$home/orders/$id"`. */
private val FIXED_PATH = Regex("""^(?:[?#]|/[^/\\\s\p{Cntrl}])""")

/** A scheme and a host without a hole, which end before the next part begins. */
private val FIXED_HOST = Regex("""^https?://[^/\\?#@\s{}\p{Cntrl}]+(?:[/?#]|\z)""")
private val URI_MAKERS = setOf("fromUriString", "fromHttpUrl", "fromUri")

/** The calls of a URI builder that leave its scheme and its host as they are. */
private val BEHIND_HOST = setOf("path", "pathSegment", "queryParam", "fragment", "encode", "build")

/** Spring refuses every text that is none of these, so no address gets through. Any other type may hold one. */
private val NUMBER_OR_ID = Regex("""(?:kotlin\.|kotlin\.uuid\.|java\.math\.|java\.util\.)?(?:U?(?:Byte|Short|Int|Long)|Float|Double|BigDecimal|BigInteger|UUID|Uuid)\??""")

/** One place that gives a name its value. */
private class Definition(
    val end: Int,
    /** Null for a parameter that holds a request value. */
    val value: KtExpression?,
    /** Where the name exists; null for an assignment, which has no region of its own. */
    val region: PsiElement? = null,
    /** Everything later in here reads this value and no earlier one; null when it may be skipped. */
    val replacesIn: PsiElement? = region,
    /** The left side of `x += value`. */
    val appendsTo: KtExpression? = null,
)

/** A place that reads input. [keepsStart] is false once a call such as `drop(12)` may have cut the start of the text it is in. */
private data class Input(val expr: KtExpression, val keepsStart: Boolean)

/**
 * Follows untrusted input through one scope and reports where it arrives unchecked. A check counts
 * only for the value it reads, only while the name still holds that value, and only where the code
 * runs because the check passed.
 *
 * @param isSource whether an expression reads the input itself
 * @param file what the file around the scope shows
 * @param redirectChecks whether a checked path, a helper that checks it, and a fixed site in front also make a value safe
 * @param annotatedParameters whether `@RequestParam` and its kind mark input
 */
internal class InputFlow(
    private val scope: AnalysisScope,
    private val file: FileFacts,
    private val redirectChecks: Boolean = false,
    private val annotatedParameters: Boolean = true,
    private val isSource: (KtExpression) -> Boolean,
) {
    private val named = scope.localValInitializers()
    private val definitions: Map<String, List<Definition>> = definitionsByName()
    private val tableEntries: Map<String, List<Definition>> = tableEntriesByName()
    private val carriers = mutableMapOf<Pair<Definition, Boolean>, Boolean>()
    private val fixedPaths = mutableMapOf<Definition, Boolean>()
    private val requestTables = mutableMapOf<Definition, Boolean>()

    private fun definitionsByName(): Map<String, List<Definition>> {
        val found = mutableListOf<Pair<String, Definition>>()
        for (param in scope.function?.valueParameters.orEmpty()) {
            val isRequestValue = param.hasAnnotationNamed("RequestBody") ||
                (param.hasAnnotationNamed("RequestParam", "PathVariable", "RequestHeader", "CookieValue") && !isHarmless(param.typeReference?.text.orEmpty()))
            if (annotatedParameters && isRequestValue) found.add(param.name.orEmpty() to Definition(param.textRange.endOffset, null))
        }
        for (prop in scope.properties) {
            prop.initializer?.let { found.add(prop.name.orEmpty() to Definition(prop.textRange.endOffset, it, region = prop.parent)) }
        }
        for (assignment in scope.descendantsAndSelf<KtBinaryExpression>()) {
            val operator = assignment.operationReference.text
            val target = assignment.left as? KtNameReferenceExpression ?: continue
            val value = assignment.right ?: continue
            val definition = when (operator) {
                "=" -> Definition(assignment.textRange.endOffset, value, replacesIn = assignment.parent as? KtBlockExpression)
                "+=" -> Definition(assignment.textRange.endOffset, value, appendsTo = target)
                else -> continue
            }
            found.add(target.getReferencedName() to definition)
        }
        for (call in scope.descendantsAndSelf<KtCallExpression>().filter { it.calleeName() in setOf("let", "also") }) {
            val receiver = call.receiverExpression() ?: continue
            val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression() ?: continue
            val name = lambda.valueParameters.firstOrNull()?.name ?: "it"
            found.add(name to Definition(receiver.textRange.endOffset, receiver, region = lambda))
        }
        return found.groupBy({ it.first }, { it.second }).mapValues { (_, all) -> all.sortedBy(Definition::end) }
    }

    /** A number, an ID, or an enum of this file, whose values are ours. */
    private fun isHarmless(type: String): Boolean = NUMBER_OR_ID.matches(type) || type.removeSuffix("?") in file.enums

    /** What `table[k] = v`, `table.put(k, v)` and `table.putAll(other)` add. */
    private fun tableEntriesByName(): Map<String, List<Definition>> {
        val assigned = scope.descendantsAndSelf<KtBinaryExpression>().mapNotNull { assignment ->
            val table = (assignment.left as? KtArrayAccessExpression)?.arrayExpression
            if (assignment.operationReference.text == "=") tableName(table) to listOfNotNull(assignment.right) else null
        }
        val put = scope.descendantsAndSelf<KtCallExpression>().mapNotNull { call ->
            when (call.calleeName()) {
                "put", "set", "putIfAbsent" -> tableName(call.receiverExpression()) to call.allArgExpressions().drop(1)
                "putAll" -> tableName(call.receiverExpression()) to call.allArgExpressions()
                else -> null
            }
        }
        return (assigned + put)
            .flatMap { (name, values) -> values.map { name.orEmpty() to Definition(it.textRange.endOffset, it) } }
            .groupBy({ it.first }, { it.second })
    }

    /** The definitions of [name] whose value [use] may read: the last one that always runs, and those after it. */
    private fun reaching(name: String, use: PsiElement): List<Definition> {
        val before = definitions[name].orEmpty().filter {
            it.end <= use.textRange.startOffset && (it.region == null || isVisible(name, it.region, use))
        }
        val last = before.indexOfLast { it.replacesIn != null && PsiTreeUtil.isAncestor(it.replacesIn, use, true) }
        return before.drop(maxOf(last, 0))
    }

    /** A lambda between a `let` and [use] can give the same name to a value of its own, as most bare lambdas do with `it`. */
    private fun isVisible(name: String, region: PsiElement, use: PsiElement): Boolean {
        if (!PsiTreeUtil.isAncestor(region, use, true)) return false
        val between = generateSequence(use.parent) { it.parent }.takeWhile { it !== region }.filterIsInstance<KtLambdaExpression>()
        return region !is KtLambdaExpression || between.none { lambda ->
            val callee = PsiTreeUtil.getParentOfType(lambda, KtCallExpression::class.java)?.calleeName()
            lambda.valueParameters.any { it.name == name } ||
                (name == "it" && lambda.valueParameters.isEmpty() && callee !in LAMBDAS_WITHOUT_IT)
        }
    }

    /** Whether unchecked input becomes part of the value of [expr]. */
    fun exposes(expr: KtExpression): Boolean = inputsOf(expr).any { isExposed(it, null) }

    private fun inputsOf(expr: KtExpression, keepsStart: Boolean = true): List<Input> =
        expr.descendantsAndSelf<KtExpression>()
            .filter { isSource(it) || (it is KtNameReferenceExpression && it.getReferencedName() in definitions) }
            .filterNot { isOnlyTestedOrCleaned(it, expr, keepsStart) }
            .map { Input(it, keepsStart && keepsStart(it, expr)) }

    /** Whether no call between [part] and [whole] may cut or rewrite the start of the text. */
    private fun keepsStart(part: PsiElement, whole: PsiElement): Boolean =
        generateSequence(part) { it.parent }.takeWhile { it !== whole }.none { child ->
            val call = (child.parent as? KtQualifiedExpression)?.takeIf { it.receiverExpression === child }?.selectorExpression as? KtCallExpression
            // Without an argument, these two remove blanks only.
            val trimsMore = call?.calleeName() in setOf("trim", "trimStart") && call?.allArgExpressions()?.isNotEmpty() == true
            trimsMore || call?.calleeName() in START_CHANGERS
        }

    /** Whether [expr] may hold input at all, before any check. */
    private fun carriesInput(expr: KtExpression, keepsStart: Boolean = true): Boolean =
        inputsOf(expr, keepsStart).any { input ->
            isSource(input.expr) || reaching(input.expr.text, input.expr).any { carriesInput(it, input.keepsStart) }
        }

    private fun carriesInput(definition: Definition, keepsStart: Boolean): Boolean = carriers.getOrPut(definition to keepsStart) {
        when {
            definition.value == null -> true
            keepsStart && definition.appendsTo != null && startsWithFixedPath(definition.appendsTo) -> false
            else -> carriesInput(definition.value, keepsStart)
        }
    }

    /**
     * `"/login?next=$next"` stays on its site whatever follows the first letters, and so does all that is appended to it.
     * So does `"$home/orders/$id"`, when no input is in `home`.
     */
    private fun startsWithFixedPath(expr: KtExpression): Boolean {
        val value = expr.unwrapParens()
        if (!redirectChecks) return false
        if (value is KtNameReferenceExpression) {
            val starts = reaching(value.getReferencedName(), value)
            return starts.isNotEmpty() && starts.all(::startsWithFixedPath)
        }
        val parts = value.textParts()
        val start = parts.takeWhile { it is String }.joinToString("").removePrefix(REDIRECT_VIEW)
        if (start.isNotEmpty()) return FIXED_SITE.containsMatchIn(start)
        val rest = parts.dropWhile { it is String }
        val first = (rest.firstOrNull() as? KtExpression)?.takeIf { it !== value } ?: return false
        return startsWithFixedPath(first) ||
            (FIXED_PATH.containsMatchIn(rest.drop(1).takeWhile { it is String }.joinToString("")) && !carriesInput(first))
    }

    private fun startsWithFixedPath(definition: Definition): Boolean = fixedPaths.getOrPut(definition) {
        (definition.appendsTo ?: definition.value)?.let(::startsWithFixedPath) == true
    }

    /** The checks around the final use of a value, and what they say about each definition behind it. */
    private class Use(val guards: List<Guard>) {
        val exposed = mutableMapOf<Pair<Definition, Boolean>, Boolean>()
    }

    /** [finalUse] is null when [read] is the final use itself. */
    private fun isExposed(read: Input, finalUse: Use?): Boolean {
        val (input, keepsStart) = read
        val path = input.wholePath()
        val names = path.valuePaths() + path.text.substringBefore('.').removeSuffix("?")
        val (replacing, leaving) = path.guards().partition { it.replacement != null }
        // `if (next != null) target = next` checks nothing: only a replacement without input makes the claim useful.
        val clamps = replacing.filter { it.replacement?.left?.text in names && it.replacement?.right?.let(::carriesInput) == false }
        val always = leaving + finalUse?.guards.orEmpty()
        fun isChecked(guards: List<Guard>, since: Int, known: Set<Fact> = emptySet()): Boolean =
            guards.flatMap { guard -> guard.claim.proves(named) { readClaim(it, Subject(names, guard.alias, since, input)) } }
                .toSet() + known == SAFE
        if (isSource(input)) return !isChecked(always + clamps, since = 0)
        val uses = mutableMapOf<List<Guard>, Use>()
        return reaching(input.text, input).any { definition ->
            val guards = always + clamps.filter { it.replacement != null && it.replacement.textRange.startOffset >= definition.end }
            val use = finalUse ?: uses.getOrPut(guards) { Use(guards.filter { it.alias == null }.map { Guard(it.claim) }) }
            val known = definition.value?.takeIf { redirectChecks && definition.appendsTo == null }?.cleanedOf().orEmpty()
            carriesInput(definition, keepsStart) && !isChecked(guards, definition.end, known) && use.exposed.getOrPut(definition to keepsStart) {
                definition.value == null || inputsOf(definition.value, keepsStart).any { isExposed(it, use) }
            }
        }
    }

    /** What `next.replace('\\', '/')` and `next.filterNot { it.isISOControl() }` leave none of. */
    private fun KtExpression.cleanedOf(): Set<Fact> {
        val value = unwrapParens() as? KtQualifiedExpression
        val call = value?.selectorExpression as? KtCallExpression ?: return emptySet()
        val before = value.receiverExpression.cleanedOf()
        return when (call.calleeName()) {
            "filterNot" -> before + factsWithout { call.answerFor(it) == true }
            "filter" -> before + factsWithout { call.answerFor(it) == false }
            "replace" -> {
                val (from, to) = call.allArgExpressions().takeIf { it.size == 2 } ?: return emptySet()
                val added = to.charLiteral()?.toString() ?: to.stringLiteralValue() ?: return emptySet()
                (before + factsWithout { it == from.charLiteral() }) - factsWithout { it in added }
            }
            else -> emptySet()
        }
    }

    private fun isOnlyTestedOrCleaned(input: PsiElement, expr: PsiElement, keepsStart: Boolean): Boolean {
        var child = input
        while (child !== expr) {
            val parent = child.parent ?: return false
            if (parent is KtIfExpression && PsiTreeUtil.isAncestor(child, parent.condition ?: expr, false)) return true
            if (parent is KtWhenCondition || (parent is KtWhenExpression && child !is KtWhenEntry)) return true
            if (parent is KtArrayAccessExpression && child !== parent.arrayExpression && isLookupTable(parent.arrayExpression)) return true
            if (parent is KtQualifiedExpression && child === parent.receiverExpression && parent.isLetWithLambda()) return true
            if (keepsStart && parent is KtExpression && startsWithFixedPath(parent) && keepsStart(parent, expr)) return true
            if (parent is KtCallExpression) {
                if (parent.calleeName() in setOf("takeIf", "takeUnless")) return true
                if (redirectChecks && (isCleanedBy(parent, input) || fillsBehindHost(parent))) return true
                val key = parent.valueArguments.firstOrNull()
                val isLookup = parent.calleeName() in setOf("get", "getValue", "getOrDefault", "getOrElse")
                if (isLookup && key != null && PsiTreeUtil.isAncestor(key, input, true) && isLookupTable(parent.receiverExpression())) return true
            }
            child = parent
        }
        return false
    }

    /** `safeRedirect(next)` gives a checked path, unless its body in this file shows that it may not, and `isSafeRedirect(next)` gives yes or no. */
    private fun isCleanedBy(call: KtCallExpression, input: PsiElement): Boolean = when (call.calleeName()) {
        "isSafeRedirect" -> true
        "safeRedirect" -> file.functions["safeRedirect"].orEmpty().all { helper ->
            val name = helper.inputs(call) { PsiTreeUtil.isAncestor(it, input, false) }.singleOrNull()
            helper.bodyExpression != null && name != null && !into(helper, name, file).givesInput()
        }
        else -> false
    }

    /** `pathSegment(id)` and `buildAndExpand(id)` of a builder whose scheme and host this file shows. */
    private fun fillsBehindHost(call: KtCallExpression): Boolean =
        call.calleeName() in setOf("pathSegment", "queryParam", "buildAndExpand") && call.receiverExpression()?.let(::hasFixedHost) == true

    private fun hasFixedHost(builder: KtExpression): Boolean {
        var scheme: String? = null
        var host: String? = null
        var rest: KtExpression? = builder.unwrapParens()
        // From the last call to the first: a builder keeps what it was told last.
        while (rest != null) {
            if (rest is KtNameReferenceExpression) {
                val starts = reaching(rest.getReferencedName(), rest)
                return scheme == null && host == null && starts.isNotEmpty() && starts.all { it.appendsTo == null && it.value?.let(::hasFixedHost) == true }
            }
            val call = ((rest as? KtQualifiedExpression)?.selectorExpression ?: rest) as? KtCallExpression ?: return false
            val text = call.allArgExpressions().firstOrNull()?.let(file::text)
            when (call.calleeName()) {
                in URI_MAKERS -> return scheme == null && host == null && text?.let(FIXED_HOST::containsMatchIn) == true
                "newInstance" -> return host != null && FIXED_HOST.matches("$scheme://$host")
                "scheme" -> scheme = scheme ?: text ?: return false
                "host" -> host = host ?: text ?: return false
                !in BEHIND_HOST -> return false
            }
            rest = call.receiverExpression()?.unwrapParens()
        }
        return false
    }

    /** The lambda decides what comes out, and it reads the receiver by a name that is followed on its own. */
    private fun KtQualifiedExpression.isLetWithLambda(): Boolean =
        (selectorExpression as? KtCallExpression)?.let { it.calleeName() == "let" && it.lambdaArguments.isNotEmpty() } == true

    /** `ROUTES[next]` and `allowedRedirects[next]` give one of their own values, whatever the key, unless input filled them. */
    private fun isLookupTable(expr: KtExpression?): Boolean {
        val name = tableName(expr) ?: return false
        val isNamedLikeOne = name.isUpperConstantName() || Names.words(name).any { it in ALLOWLIST_WORDS } ||
            listOf("allow", "redirect", "route").any { it in name.lowercase() }
        return isNamedLikeOne && expr != null && reaching(name, expr).none(::holdsRequest) &&
            tableEntries[name].orEmpty().none { it.end <= expr.textRange.startOffset && holdsRequest(it) }
    }

    private fun tableName(expr: KtExpression?): String? {
        val table = expr?.unwrapParens()
        return ((table as? KtQualifiedExpression)?.selectorExpression ?: table).let { it as? KtNameReferenceExpression }?.getReferencedName()
    }

    /** Whether the value is input, or a whole set of it such as `call.receiveParameters()`. */
    private fun holdsRequest(definition: Definition): Boolean = requestTables.getOrPut(definition) {
        carriesInput(definition, keepsStart = false) || definition.value?.hasReferenceNamed(*REQUEST_TABLES) == true ||
            definition.value?.descendantsAndSelf<KtNameReferenceExpression>().orEmpty()
                .any { reaching(it.getReferencedName(), it).any(::holdsRequest) }
    }

    /** Grows `form` to `form.next`, and `receive()` to `call.receive()`. */
    private fun KtExpression.wholePath(): KtExpression {
        var path = this
        while (true) {
            val parent = path.parent as? KtQualifiedExpression ?: return path
            val extends = parent.selectorExpression === path ||
                (parent.selectorExpression is KtNameReferenceExpression && parent.selectorExpression?.text !in HOST_PARTS)
            if (!extends) return path
            path = parent
        }
    }

    /** The value a check must be about: what [names] hold where [use] reads them, given at offset [since] or later. */
    private class Subject(val names: Set<String>, val alias: String?, val since: Int, val use: PsiElement)

    /** @param whole whether [operand] must be the value itself, and not a part such as `next.drop(1)` */
    private fun Subject.isReadBy(operand: KtExpression, whole: Boolean = false): Boolean =
        (!whole || operand.isWholeValue()) && operand.valuePaths().any { path ->
            when (path) {
                alias -> true
                in names -> isStillHeldAt(path, operand.textRange.startOffset)
                else -> reaching(path, operand).singleOrNull()?.value?.let { isReadBy(it, whole) } == true
            }
        }

    /** Whether [call] is on the value itself: `next.startsWith("/")`, or `startsWith("/")` in a function that extends it. */
    private fun Subject.isReceiverOf(call: KtCallExpression): Boolean {
        val receiver = call.receiverExpression()
        return if (receiver != null) isReadBy(receiver, whole = true) else "this" in names && call.isOnThisOfFunction()
    }

    private fun Subject.isStillHeldAt(name: String, offset: Int): Boolean =
        offset >= since && definitions[name].orEmpty().none { it.end in use.textRange.endOffset..offset }

    private fun isWhole(operand: KtExpression): Boolean =
        operand.isWholeValue() && operand.singleDefinition()?.let(::isWhole) != false

    private fun isHost(operand: KtExpression): Boolean {
        val value = operand.unwrapParens()
        return (value as? KtQualifiedExpression)?.selectorExpression?.text in setOf("host", "authority") ||
            value.singleDefinition()?.let(::isHost) == true
    }

    private fun KtExpression.singleDefinition(): KtExpression? =
        (unwrapParens() as? KtNameReferenceExpression)?.let { reaching(it.getReferencedName(), it).singleOrNull()?.value }

    private fun readClaim(claim: Claim, subject: Subject): Set<Fact> = when (claim) {
        is Claim.IsIn -> when {
            claim.holds -> SAFE.takeIf { isAllowlist(claim.collection) && subject.isReadBy(claim.value) }
            else -> claim.value.charLiteral()?.takeIf { redirectChecks && subject.isReadBy(claim.collection, whole = true) }?.let { char -> factsWithout { it == char } }
        }
        is Claim.Equals ->
            listOf(claim.left to claim.right, claim.right to claim.left)
                .firstOrNull { (operand, fixed) -> claim.holds && fixed.isFixedValue() && isWhole(operand) && subject.isReadBy(operand) }
                // No input at all is as safe as an allowed one, but no host still leaves the path.
                ?.let { (operand, fixed) -> if (fixed.text == "null" && isHost(operand)) SAFE - Fact.LEADING_SLASH else SAFE }
        is Claim.Tests -> readCall(claim, subject).takeIf { redirectChecks }
        else -> null
    }.orEmpty()

    private fun readCall(claim: Claim.Tests, subject: Subject): Set<Fact>? {
        val call = claim.expr.let { (it as? KtQualifiedExpression)?.selectorExpression ?: it } as? KtCallExpression ?: return null
        file.functions[call.calleeName()]?.let { helpers -> return helpers.map { readHelper(it, call, claim.holds, subject) }.reduce(Set<Fact>::intersect) }
        if (call.calleeName() == "isSafeRedirect" && claim.holds && call.allArgExpressions().any { subject.isReadBy(it, whole = true) }) return SAFE
        if (!subject.isReceiverOf(call)) return null
        val argument = call.allArgExpressions().firstOrNull()
        val prefix = argument?.stringLiteralValue() ?: argument?.charLiteral()?.toString()
        return when (call.calleeName()) {
            "startsWith" -> when {
                claim.holds && prefix == "/" -> setOf(Fact.LEADING_SLASH)
                claim.holds && prefix != null && FIXED_SITE.containsMatchIn(prefix) -> SAFE
                !claim.holds && prefix == "//" -> setOf(Fact.NO_DOUBLE_SLASH)
                !claim.holds && prefix == "/\\" -> setOf(Fact.NO_BACKSLASH)
                else -> null
            }
            "contains" -> factsWithout { !claim.holds && prefix == it.toString() }
            "none" -> factsWithout { claim.holds && call.answerFor(it) == true }
            "any" -> factsWithout { !claim.holds && call.answerFor(it) == true }
            "all" -> factsWithout { claim.holds && call.answerFor(it) == false }
            else -> null
        }
    }

    /** What the body of [helper] proves about the value that [call] hands it. */
    private fun readHelper(helper: KtNamedFunction, call: KtCallExpression, answer: Boolean, subject: Subject): Set<Fact> {
        val extended = listOf("this").filter { helper.receiverTypeReference != null && subject.isReceiverOf(call) }
        return (helper.inputs(call) { subject.isReadBy(it, whole = true) } + extended).flatMap { file.proves(helper, it, answer) }.toSet()
    }

    /** What [input] must be like when this function answers [answer], whichever way it gets there. */
    fun provenBy(answer: Boolean, input: String): Set<Fact> {
        val outcomes = scope.function?.outcomes().orEmpty().filter { it.text != (!answer).toString() && it !is KtThrowExpression }
        val proven = outcomes.map { outcome ->
            val guards = outcome.guards().filter { it.replacement == null } + Guard(outcome.claim(answer))
            guards.flatMap { guard ->
                val subject = Subject(setOf(input), guard.alias, since = 0, use = scope.function?.valueParameterList ?: scope.element)
                guard.claim.proves(named) { readClaim(it, subject) }
            }.toSet()
        }
        return proven.reduceOrNull(Set<Fact>::intersect).orEmpty()
    }

    /** Whether this function may give its input back unchecked. */
    private fun givesInput(): Boolean = scope.function?.outcomes().orEmpty().any(::exposes)

    companion object {
        /** Follows one parameter of [function], or the value that it extends under the name `this`. */
        fun into(function: KtNamedFunction, input: String, file: FileFacts): InputFlow =
            InputFlow(AnalysisScope(function, emptySet()), file, redirectChecks = true, annotatedParameters = false) {
                if (input == "this") it is KtThisExpression else (it as? KtNameReferenceExpression)?.getReferencedName() == input
            }
    }

    private fun isAllowlist(expr: KtExpression): Boolean {
        val list = expr.unwrapParens()
        if (list is KtBinaryExpression && list.operationReference.text in RANGE_OPERATORS) return false
        if (list is KtCallExpression && list.calleeName() in COLLECTION_BUILDERS) {
            return list.allArgExpressions().all { it.isConstantExpr() }
        }
        return list.descendantsAndSelf<KtNameReferenceExpression>().any { ref ->
            ref.getReferencedName().isUpperConstantName() || Names.words(ref.getReferencedName()).any { it in ALLOWLIST_WORDS }
        }
    }
}

/** The view name of Spring that redirects: `"redirect:/home"`. */
internal const val REDIRECT_VIEW = "redirect:"

/** A text in its order: a `String` for what is written there, and an expression for what puts something in. */
internal fun KtExpression.textParts(): List<Any> {
    fun leaf(expr: KtExpression): List<Any> = when (val value = expr.unwrapParens()) {
        is KtStringTemplateExpression -> value.entries.map { it.expression ?: (it as? KtEscapeStringTemplateEntry)?.unescapedValue ?: it.text }
        is KtBinaryExpression if value.operationToken == KtTokens.PLUS -> value.textParts()
        else -> listOf(value)
    }
    val sums = generateSequence(unwrapParens()) { sum ->
        (sum as? KtBinaryExpression)?.takeIf { it.operationToken == KtTokens.PLUS }?.left?.unwrapParens()
    }.toList().asReversed()
    return leaf(sums.first()) + sums.drop(1).flatMap { sum -> (sum as KtBinaryExpression).right?.let(::leaf).orEmpty() }
}

/** The names of the parameters whose argument in [call] is one that [isInput]. */
private fun KtNamedFunction.inputs(call: KtCallExpression, isInput: (KtExpression) -> Boolean): List<String> =
    valueParameters.filterIndexed { i, param -> call.argByNameOrIndex(param.name.orEmpty(), i)?.let(isInput) == true }.mapNotNull { it.name }

/** Every expression that a function may give back: each `return`, and each branch of an `if` or a `when`. */
private fun KtNamedFunction.outcomes(): List<KtExpression> {
    fun ends(expr: KtExpression?): List<KtExpression> = when (val value = expr?.unwrapParens()) {
        null -> emptyList()
        is KtIfExpression -> ends(value.then) + ends(value.`else`)
        is KtWhenExpression -> value.entries.flatMap { ends(it.expression) }
        is KtBlockExpression -> ends(value.statements.lastOrNull())
        is KtReturnExpression -> emptyList()
        else -> listOf(value)
    }
    val body = bodyExpression ?: return emptyList()
    return body.descendantsAndSelf<KtReturnExpression>().flatMap { ends(it.returnedExpression) } + if (hasBlockBody()) emptyList() else ends(body)
}

/** Whether a call without a receiver, such as `startsWith("/")`, is on the value that its function extends. */
private fun KtCallExpression.isOnThisOfFunction(): Boolean =
    generateSequence(parent) { it.parent }.takeWhile { it !is KtNamedFunction }.none { it is KtLambdaExpression }

/** `"/home"`, `null`, `HOME_PATH`, or `Paths.HOME`. */
private fun KtExpression.isFixedValue(): Boolean {
    val value = unwrapParens()
    val name = ((value as? KtQualifiedExpression)?.selectorExpression ?: value) as? KtNameReferenceExpression
    return value.isConstantExpr() || name?.getReferencedName()?.isUpperConstantName() == true
}

fun String.isUpperConstantName(): Boolean = all { it.isUpperCase() || it == '_' || it.isDigit() }

/**
 * The expression whose lambda hands [this] call its receiver: `Bundle()` for `Bundle().apply { putString(...) }`.
 * A lambda with an unknown receiver gives its owner, `prefs` for `prefs.edit { putString(...) }`, and
 * null means that no lambda is involved.
 */
fun KtCallExpression.resolvedReceiver(): KtExpression? {
    val written = receiverExpression()?.unwrapParens()
    val name = when {
        written == null || written.text == "this" -> null
        written is KtNameReferenceExpression -> written.getReferencedName()
        else -> return written
    }
    for (lambda in generateSequence(parent) { it.parent }.takeWhile { it !is KtNamedFunction }.filterIsInstance<KtLambdaExpression>()) {
        val owner = PsiTreeUtil.getParentOfType(lambda, KtCallExpression::class.java) ?: continue
        val callee = owner.calleeName()
        if (name == null) {
            if (callee in setOf("apply", "run")) return owner.resolvedReceiver()
            if (callee == "with") return owner.valueArguments.firstOrNull()?.getArgumentExpression()?.unwrapParens()
            if (callee !in LAMBDAS_WITHOUT_RECEIVER) return owner.receiverExpression() ?: owner
        } else if (name == (lambda.valueParameters.firstOrNull()?.name ?: "it")) {
            return if (callee in setOf("also", "let")) owner.resolvedReceiver() else owner.receiverExpression() ?: owner
        }
    }
    return written
}

private val LAMBDAS_WITHOUT_RECEIVER = setOf(
    "also", "let", "forEach", "forEachIndexed", "onEach", "map", "use", "repeat", "takeIf", "takeUnless", "runCatching",
)
