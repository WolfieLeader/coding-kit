package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.psi.KtAnnotated
import org.jetbrains.kotlin.psi.KtAnonymousInitializer
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtBreakExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtClassOrObject
import org.jetbrains.kotlin.psi.KtConstantExpression
import org.jetbrains.kotlin.psi.KtContinueExpression
import org.jetbrains.kotlin.psi.KtDotQualifiedExpression
import org.jetbrains.kotlin.psi.KtElement
import org.jetbrains.kotlin.psi.KtEscapeStringTemplateEntry
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtFile
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtLiteralStringTemplateEntry
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtParenthesizedExpression
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtPropertyAccessor
import org.jetbrains.kotlin.psi.KtReturnExpression
import org.jetbrains.kotlin.psi.KtSafeQualifiedExpression
import org.jetbrains.kotlin.psi.KtSecondaryConstructor
import org.jetbrains.kotlin.psi.KtStringTemplateExpression
import org.jetbrains.kotlin.psi.KtThrowExpression
import org.jetbrains.kotlin.psi.KtValueArgument

inline fun <reified T : PsiElement> PsiElement.descendants(): List<T> =
    PsiTreeUtil.findChildrenOfType(this, T::class.java).toList()

inline fun <reified T : PsiElement> PsiElement.descendantsAndSelf(): List<T> {
    val children = PsiTreeUtil.findChildrenOfType(this, T::class.java)
    return if (this is T) listOf(this) + children else children.toList()
}

fun KtExpression.unwrapParens(): KtExpression {
    var cur = this
    while (cur is KtParenthesizedExpression) {
        cur = cur.expression ?: break
    }
    return cur
}

fun KtCallExpression.calleeName(): String =
    calleeExpression?.text?.trim().orEmpty()

fun KtCallExpression.receiverExpression(): KtExpression? =
    when (val p = parent) {
        is KtDotQualifiedExpression if p.selectorExpression === this -> p.receiverExpression
        is KtSafeQualifiedExpression if p.selectorExpression === this -> p.receiverExpression
        else -> null
    }

fun KtCallExpression.fullCalleeText(): String {
    val recv = receiverExpression()?.text?.trim()
    val name = calleeName()
    return if (recv != null) "$recv.$name" else name
}

fun KtCallExpression.argByNameOrIndex(name: String, index: Int): KtExpression? {
    val args = valueArguments
    val named = args.firstOrNull { it.getArgumentName()?.asName?.asString() == name }
    if (named != null) return named.getArgumentExpression()
    return args.getOrNull(index)?.takeIf { !it.isNamed() }?.getArgumentExpression()
}

fun KtCallExpression.allArgExpressions(): List<KtExpression> =
    valueArguments.mapNotNull(KtValueArgument::getArgumentExpression) +
        lambdaArguments.mapNotNull { it.getLambdaExpression() }

fun KtExpression.stringLiteralValue(locals: Map<String, KtExpression> = emptyMap(), depth: Int = 0): String? {
    if (depth > 6) return null
    return when (val expr = unwrapParens()) {
        is KtStringTemplateExpression -> {
            if (expr.hasInterpolation()) return null
            expr.entries.joinToString("") { entry ->
                when (entry) {
                    is KtLiteralStringTemplateEntry -> entry.text
                    is KtEscapeStringTemplateEntry -> entry.unescapedValue
                    else -> entry.text.removePrefix("\\")
                }
            }
        }
        is KtBinaryExpression if expr.operationReference.text == "+" -> {
            val l = expr.left?.stringLiteralValue(locals, depth + 1) ?: return null
            val r = expr.right?.stringLiteralValue(locals, depth + 1) ?: return null
            l + r
        }
        is KtNameReferenceExpression -> {
            val init = locals[expr.getReferencedName()] ?: return null
            init.stringLiteralValue(locals, depth + 1)
        }
        is KtDotQualifiedExpression -> {
            val sel = (expr.selectorExpression as? KtCallExpression)?.calleeName()
            if (sel in setOf("trimIndent", "trimMargin", "trim", "lowercase", "uppercase")) {
                expr.receiverExpression.stringLiteralValue(locals, depth + 1)
            } else {
                null
            }
        }
        else -> null
    }
}

fun KtExpression.stringTemplateTextWithHoles(locals: Map<String, KtExpression> = emptyMap(), depth: Int = 0): String? {
    if (depth > 6) return null
    return when (val expr = unwrapParens()) {
        is KtStringTemplateExpression -> {
            val sb = StringBuilder()
            for (entry in expr.entries) {
                if (entry is KtLiteralStringTemplateEntry) {
                    sb.append(entry.text)
                } else {
                    val inner = entry.expression
                    val resolved = inner?.stringTemplateTextWithHoles(locals, depth + 1)
                    sb.append(resolved ?: "\u0000")
                }
            }
            sb.toString()
        }
        is KtBinaryExpression if expr.operationReference.text == "+" -> {
            val l = expr.left?.stringTemplateTextWithHoles(locals, depth + 1) ?: "\u0000"
            val r = expr.right?.stringTemplateTextWithHoles(locals, depth + 1) ?: "\u0000"
            if (l == "\u0000" && r == "\u0000") null else l + r
        }
        is KtNameReferenceExpression -> {
            val init = locals[expr.getReferencedName()] ?: return null
            init.stringTemplateTextWithHoles(locals, depth + 1)
        }
        is KtDotQualifiedExpression -> {
            val sel = (expr.selectorExpression as? KtCallExpression)?.calleeName()
            if (sel in setOf("trimIndent", "trimMargin", "trim")) {
                expr.receiverExpression.stringTemplateTextWithHoles(locals, depth + 1)
            } else {
                null
            }
        }
        else -> null
    }
}

fun KtExpression.isConstantExpr(): Boolean = when (val e = unwrapParens()) {
    is KtConstantExpression -> true
    is KtStringTemplateExpression -> !e.hasInterpolation()
    else -> false
}

fun KtAnnotated.hasAnnotationNamed(vararg names: String): Boolean {
    val wanted = names.toSet()
    return annotationEntries.any { entry ->
        val shortName = entry.shortName?.asString()
        val raw = entry.calleeExpression?.text?.substringAfterLast('.')
        shortName in wanted || raw in wanted
    }
}

fun KtNamedFunction.isTestFunction(): Boolean =
    hasAnnotationNamed("Test", "ParameterizedTest", "RepeatedTest", "TestFactory")

private val PREVIEW = Regex("""Preview.*|.*Previews?""")

/** A composable that Android Studio draws, and no device runs: `@Preview`, `@PreviewLightDark`, `@TabletPreviews`. */
fun KtNamedFunction.isPreview(): Boolean =
    hasAnnotationNamed("Composable") && annotationEntries.any { it.shortName?.asString()?.let(PREVIEW::matches) == true }

fun KtClassOrObject.superTypeShortNames(): List<String> =
    superTypeListEntries.mapNotNull { entry ->
        entry.typeReference?.text?.substringBefore('<')?.substringBefore('(')?.substringAfterLast('.')?.trim()
    }

fun PsiElement.enclosingFunction(): KtNamedFunction? =
    PsiTreeUtil.getParentOfType(this, KtNamedFunction::class.java, false)

fun PsiElement.enclosingClassOrObject(): KtClassOrObject? =
    PsiTreeUtil.getParentOfType(this, KtClassOrObject::class.java, false)

fun PsiElement.isInsideTestFunction(): Boolean =
    enclosingFunction()?.isTestFunction() == true

fun KtFile.topLevelValInitializers(): Map<String, KtExpression> = buildMap {
    for (prop in descendants<KtProperty>()) {
        if (!prop.isLocal && !prop.isVar) {
            val name = prop.name ?: continue
            val init = prop.initializer ?: continue
            put(name, init)
        }
    }
}

fun PsiElement.localValInitializers(base: Map<String, KtExpression> = emptyMap()): Map<String, KtExpression> =
    valInitializers(descendants<KtProperty>(), base)

fun valInitializers(properties: List<KtProperty>, base: Map<String, KtExpression>): Map<String, KtExpression> {
    val map = base.toMutableMap()
    val counts = mutableMapOf<String, Int>()
    for (prop in properties) {
        val name = prop.name ?: continue
        counts[name] = (counts[name] ?: 0) + if (prop.isVar) 2 else 1
        val init = prop.initializer
        if (init != null) {
            map[name] = init
        }
    }
    for ((k, v) in counts) {
        if (v > 1) map.remove(k)
    }
    return map
}

fun PsiElement.hasCallNamed(vararg names: String): Boolean {
    val wanted = names.toSet()
    return descendantsAndSelf<KtCallExpression>().any { it.calleeName() in wanted }
}

fun PsiElement.hasReferenceNamed(vararg names: String): Boolean {
    val wanted = names.toSet()
    return descendantsAndSelf<KtNameReferenceExpression>().any { it.getReferencedName() in wanted }
}

fun PsiElement.hasStringLiteral(value: String, ignoreCase: Boolean = false): Boolean =
    descendantsAndSelf<KtStringTemplateExpression>().any {
        val lit = it.stringLiteralValue()
        lit != null && lit.equals(value, ignoreCase = ignoreCase)
    }

fun KtBlockExpression.endsWithJump(): Boolean {
    val last = statements.lastOrNull() ?: return false
    return last is KtReturnExpression ||
        last is KtThrowExpression ||
        last is KtBreakExpression ||
        last is KtContinueExpression ||
        (last is KtDotQualifiedExpression && (last.selectorExpression as? KtCallExpression)?.calleeName()?.startsWith("respond") == true) ||
        (last is KtCallExpression && last.calleeName().startsWith("respond"))
}

/** Whether a branch leaves, so that the code after it runs only when the branch was not taken. */
fun KtExpression.endsWithAbort(): Boolean = when (val branch = unwrapParens()) {
    is KtBlockExpression -> branch.endsWithJump()
    is KtReturnExpression, is KtThrowExpression, is KtBreakExpression, is KtContinueExpression -> true
    is KtDotQualifiedExpression -> (branch.selectorExpression as? KtCallExpression)?.calleeName()?.startsWith("respond") == true
    is KtCallExpression -> branch.calleeName().startsWith("respond")
    else -> false
}
