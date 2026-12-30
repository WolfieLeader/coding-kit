package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.psi.KtAnonymousInitializer
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtBlockExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtElement
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtFile
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtPrimaryConstructor
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtPropertyAccessor
import org.jetbrains.kotlin.psi.KtSecondaryConstructor
import org.jetbrains.kotlin.psi.KtStringTemplateExpression

private val ROUTE_BUILDERS = setOf("get", "post", "put", "delete", "patch", "head", "options", "handle")

/**
 * One piece of code that a rule reads on its own: a function, constructor, `init` block, accessor,
 * property, or the body of one route. [carvedOut] holds the parts inside [element] that are scopes
 * of their own, so each node belongs to exactly one scope.
 */
class AnalysisScope(
    val element: KtElement,
    private val carvedOut: Set<PsiElement>,
) {
    val function: KtNamedFunction? get() = element as? KtNamedFunction

    val nodes: List<PsiElement> by lazy {
        buildList {
            var node: PsiElement? = element
            while (node != null) {
                val isOwn = node === element || node !in carvedOut
                if (isOwn) add(node)
                node = node.firstChild?.takeIf { isOwn }
                    ?: generateSequence(node) { it.parent }.takeWhile { it !== element }.firstNotNullOfOrNull { it.nextSibling }
            }
        }
    }

    /** The properties declared in this scope, after those that the code around a route shares with it. */
    val properties: List<KtProperty> by lazy {
        val own = nodes.filterIsInstance<KtProperty>()
        val ownNames = own.mapNotNull(KtProperty::getName).toSet()
        sharedProperties().filter { it.name !in ownNames } + own
    }

    private fun sharedProperties(): List<KtProperty> {
        if (element !in carvedOut || element !is KtBlockExpression) return emptyList()
        return generateSequence(element.parent) { it.parent }
            .takeWhile { it !is KtFile }
            .filterIsInstance<KtBlockExpression>()
            .flatMap { block -> block.statements.filterIsInstance<KtProperty>() }
            .filter { it.textRange.startOffset < element.textRange.startOffset }
            .toList()
            .asReversed()
    }

    inline fun <reified T : PsiElement> descendants(): List<T> =
        nodes.filterIsInstance<T>().filter { it !== element }

    inline fun <reified T : PsiElement> descendantsAndSelf(): List<T> = nodes.filterIsInstance<T>()
}

/**
 * Returns every scope in the file. The body of a route such as `get("/a") { ... }` is a scope of its
 * own wherever it stands, so what one route checks says nothing about its neighbour.
 */
fun KtFile.analysisScopes(): List<AnalysisScope> {
    fun isNested(element: PsiElement): Boolean =
        PsiTreeUtil.getParentOfType(
            element,
            KtNamedFunction::class.java,
            KtSecondaryConstructor::class.java,
            KtAnonymousInitializer::class.java,
            KtPropertyAccessor::class.java,
            KtLambdaExpression::class.java,
        ) != null

    val accessors = descendants<KtPropertyAccessor>()
    val roots = descendants<KtNamedFunction>().filterNot { it.isTestFunction() } +
        descendants<KtPrimaryConstructor>() +
        descendants<KtSecondaryConstructor>() +
        descendants<KtAnonymousInitializer>() +
        accessors +
        descendants<KtProperty>().filter { !it.isLocal }

    return roots.filterNot(::isNested).flatMap { root ->
        val routes = root.descendants<KtCallExpression>().filter(::isRoute).mapNotNull(::routeBody)
        val carvedOut = (accessors + routes).toSet()
        (listOf(root) + routes).map { AnalysisScope(it, carvedOut) }
    }
}

/** A route builder has no receiver. `client.get(url) { ... }` is a call, and `map.get(key)` a lookup. */
private fun isRoute(call: KtCallExpression): Boolean =
    call.calleeName() in ROUTE_BUILDERS && (call.receiverExpression()?.text ?: "this") == "this"

private fun routeBody(call: KtCallExpression): KtBlockExpression? =
    call.lambdaArguments.firstOrNull()?.getLambdaExpression()?.bodyExpression

fun AnalysisScope.localValInitializers(base: Map<String, KtExpression> = emptyMap()): Map<String, KtExpression> =
    valInitializers(properties, base)

fun AnalysisScope.hasCallNamed(vararg names: String): Boolean =
    descendantsAndSelf<KtCallExpression>().any { it.calleeName() in names }

fun AnalysisScope.hasReferenceNamed(vararg names: String): Boolean =
    descendantsAndSelf<KtNameReferenceExpression>().any { it.getReferencedName() in names }

fun AnalysisScope.hasStringLiteral(value: String): Boolean =
    descendantsAndSelf<KtStringTemplateExpression>().any { it.stringLiteralValue().equals(value, ignoreCase = true) }

fun AnalysisScope.hasBinaryAssignment(lhsName: String, rhsText: String): Boolean =
    descendantsAndSelf<KtBinaryExpression>().any { bin ->
        bin.operationReference.text == "=" &&
            bin.left?.unwrapParens()?.text?.substringAfterLast('.')?.trim() == lhsName &&
            bin.right?.unwrapParens()?.text?.trim() == rhsText
    }
