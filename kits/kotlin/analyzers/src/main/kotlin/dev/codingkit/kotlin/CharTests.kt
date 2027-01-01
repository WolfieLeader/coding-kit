package dev.codingkit.kotlin

import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtCallableReferenceExpression
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtPrefixExpression
import org.jetbrains.kotlin.psi.KtQualifiedExpression

private val ESCAPES = mapOf('t' to '\t', 'n' to '\n', 'r' to '\r', 'b' to '\b', '\\' to '\\', '\'' to '\'', '"' to '"', '$' to '$')

private val CHAR_TESTS: Map<String, (Char) -> Boolean> = mapOf(
    "isISOControl" to Char::isISOControl,
    "isWhitespace" to Char::isWhitespace,
    "isLetterOrDigit" to Char::isLetterOrDigit,
    "isLetter" to Char::isLetter,
    "isDigit" to Char::isDigit,
)

/** The one character of `'\\'` or `"\\"`. */
fun KtExpression.charLiteral(): Char? {
    val text = unwrapParens().text
    if (!text.startsWith("'")) return stringLiteralValue()?.singleOrNull()
    val body = text.removeSurrounding("'")
    return when {
        body.startsWith("\\u") -> body.drop(2).toIntOrNull(16)?.toChar()
        body.startsWith("\\") -> ESCAPES[body.getOrNull(1)]
        else -> body.singleOrNull()
    }
}

/** What `{ it.isISOControl() }` or `Char::isISOControl` answers for [char], and null when nobody can tell from here. */
fun KtCallExpression.answerFor(char: Char): Boolean? = when (val test = allArgExpressions().firstOrNull()) {
    is KtLambdaExpression -> test.bodyExpression?.statements?.singleOrNull()?.answer(test.valueParameters.firstOrNull()?.name ?: "it", char)
    is KtCallableReferenceExpression -> CHAR_TESTS[test.callableReference.getReferencedName()]?.invoke(char)
    else -> null
}

private fun KtExpression.answer(name: String, char: Char): Boolean? {
    val expr = unwrapParens()
    if (expr is KtPrefixExpression && expr.operationReference.text == "!") return expr.baseExpression?.answer(name, char)?.not()
    if (expr is KtQualifiedExpression && expr.receiverExpression.text == name) {
        return (expr.selectorExpression as? KtCallExpression)?.let { CHAR_TESTS[it.calleeName()] }?.invoke(char)
    }
    val left = (expr as? KtBinaryExpression)?.left ?: return null
    val right = expr.right ?: return null
    fun order(): Int? = left.code(name, char)?.let { a -> right.code(name, char)?.let(a::compareTo) }
    return when (expr.operationReference.text) {
        // One side is enough to decide, even when the other one can't be told.
        "||" -> listOf(left.answer(name, char), right.answer(name, char)).let { if (true in it) true else if (null in it) null else false }
        "&&" -> listOf(left.answer(name, char), right.answer(name, char)).let { if (false in it) false else if (null in it) null else true }
        "in" -> if (left.text == name) right.holds(char) else null
        "!in" -> if (left.text == name) right.holds(char)?.not() else null
        "==" -> order()?.let { it == 0 }
        "!=" -> order()?.let { it != 0 }
        "<" -> order()?.let { it < 0 }
        "<=" -> order()?.let { it <= 0 }
        ">" -> order()?.let { it > 0 }
        ">=" -> order()?.let { it >= 0 }
        else -> null
    }
}

/** The number of a character: `it`, `it.code`, `' '` or `0x20`. */
private fun KtExpression.code(name: String, char: Char): Int? {
    val text = unwrapParens().text
    return when {
        text == name || text == "$name.code" -> char.code
        text.startsWith("0x") -> text.drop(2).toIntOrNull(16)
        text.startsWith("'") -> charLiteral()?.code
        else -> text.toIntOrNull()
    }
}

/** Whether `"/-_"` or `'a'..'z'` holds [char]. */
private fun KtExpression.holds(char: Char): Boolean? {
    val list = unwrapParens()
    if (list is KtBinaryExpression && list.operationReference.text == "..") {
        val start = list.left?.charLiteral() ?: return null
        return list.right?.charLiteral()?.let { char in start..it }
    }
    return stringLiteralValue()?.contains(char)
}
