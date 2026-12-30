package dev.codingkit.kotlin

import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtPrefixExpression
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.KtWhenConditionInRange
import org.jetbrains.kotlin.psi.KtWhenConditionWithExpression
import org.jetbrains.kotlin.psi.KtWhenEntry

/** What must be so once a condition is known to be true, or known to be false. */
sealed interface Claim {
    data class Every(val claims: List<Claim>) : Claim

    /** At least one of [claims] is so, and nobody knows which. */
    data class Either(val claims: List<Claim>) : Claim

    data class Tests(val expr: KtExpression, val holds: Boolean) : Claim

    data class IsIn(val value: KtExpression, val collection: KtExpression, val holds: Boolean) : Claim

    data class Equals(val left: KtExpression, val right: KtExpression, val holds: Boolean) : Claim
}

private val NOTHING_KNOWN = Claim.Every(emptyList())

/** A true `&&` proves both sides and a false one proves neither; `||` is the other way around. */
private fun join(bothHold: Boolean, claims: List<Claim>): Claim = if (bothHold) Claim.Every(claims) else Claim.Either(claims)

fun KtExpression.claim(holds: Boolean): Claim {
    val expr = unwrapParens()
    if (expr is KtPrefixExpression && expr.operationReference.text == "!") {
        return expr.baseExpression?.claim(!holds) ?: NOTHING_KNOWN
    }
    if (expr is KtQualifiedExpression) {
        val call = expr.selectorExpression as? KtCallExpression
        val member = call?.valueArguments?.firstOrNull()?.getArgumentExpression()
        if (member != null && call.calleeName() in setOf("contains", "containsKey")) {
            return Claim.IsIn(member, expr.receiverExpression, holds)
        }
    }
    val left = (expr as? KtBinaryExpression)?.left ?: return Claim.Tests(expr, holds)
    val right = expr.right ?: return NOTHING_KNOWN
    return when (val operator = expr.operationReference.text) {
        "&&", "and" -> join(holds, listOf(left.claim(holds), right.claim(holds)))
        "||", "or" -> join(!holds, listOf(left.claim(holds), right.claim(holds)))
        "in", "!in" -> Claim.IsIn(left, right, holds == (operator == "in"))
        "==", "!=" -> equality(left, right, holds == (operator == "=="))
        else -> Claim.Tests(expr, holds)
    }
}

/** Reads `next?.startsWith("/") == true` as the call itself. */
private fun equality(left: KtExpression, right: KtExpression, holds: Boolean): Claim =
    when (right.unwrapParens().text) {
        "true" -> left.claim(holds)
        "false" -> left.claim(!holds)
        else -> Claim.Equals(left, right, holds)
    }

fun KtWhenEntry.claim(subject: KtExpression?, holds: Boolean): Claim {
    val matches = conditions.map { condition ->
        when (condition) {
            is KtWhenConditionInRange -> {
                val collection = condition.rangeExpression
                if (subject == null || collection == null) {
                    NOTHING_KNOWN
                } else {
                    Claim.IsIn(subject, collection, holds != condition.isNegated)
                }
            }
            is KtWhenConditionWithExpression -> {
                val expr = condition.expression
                if (subject == null || expr == null) expr?.claim(holds) ?: NOTHING_KNOWN else equality(subject, expr, holds)
            }
            else -> NOTHING_KNOWN
        }
    }
    val extra = guard?.getExpression()?.claim(holds)
    return join(holds, listOfNotNull(join(!holds, matches).takeIf { !isElse }, extra))
}

/**
 * Collects what [read] learns from the parts of this claim. An alternative proves only what all of its
 * sides prove. [named] holds the conditions that a guard may mention by name, as in `if (isLocal)`, and
 * [known] keeps what each of them proves, so a chain of names is read once per name.
 */
fun <P> Claim.proves(
    named: Map<String, KtExpression>,
    known: MutableMap<Pair<KtExpression, Boolean>, Set<P>> = mutableMapOf(),
    read: (Claim) -> Set<P>,
): Set<P> = when (this) {
    is Claim.Every -> claims.flatMap { it.proves(named, known, read) }.toSet()
    is Claim.Either -> claims.map { it.proves(named, known, read) }.reduceOrNull { a, b -> a intersect b }.orEmpty()
    is Claim.Tests -> {
        val condition = (expr as? KtNameReferenceExpression)?.let { named[it.getReferencedName()] }
        if (condition == null) {
            read(this)
        } else {
            val key = condition to holds
            known[key] ?: run {
                known[key] = emptySet() // A name that leads back to itself proves nothing.
                condition.claim(holds).proves(named, known, read).also { known[key] = it }
            }
        }
    }
    else -> read(this)
}
