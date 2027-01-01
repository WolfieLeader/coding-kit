package dev.codingkit.kotlin

import org.jetbrains.kotlin.psi.KtCallableDeclaration
import org.jetbrains.kotlin.psi.KtClass
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtFile
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtObjectDeclaration
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtQualifiedExpression
import org.jetbrains.kotlin.psi.psiUtil.containingClassOrObject

/** What a file shows beside the function at hand. An exemption may rest on it, and on no name that is declared elsewhere. */
internal class FileFacts(private val file: KtFile) {
    val functions: Map<String, List<KtNamedFunction>> by lazy { file.descendants<KtNamedFunction>().groupBy { it.name.orEmpty() } }

    /** The enums of this file, as `Tab` and as `Page.Tab`. */
    val enums: Set<String> by lazy {
        file.descendants<KtClass>().filter { it.isEnum() }.flatMap { listOf(it.name, "${it.containingClassOrObject?.name}.${it.name}") }.filterNotNull().toSet()
    }

    /** The value of each `val` whose name nothing else in the file has, be it a parameter. */
    private val constants: Map<String, KtExpression> by lazy {
        file.descendants<KtCallableDeclaration>().groupBy { it.name.orEmpty() }
            .mapNotNull { (name, all) -> (all.singleOrNull() as? KtProperty)?.takeIf { !it.isVar }?.initializer?.let { name to it } }
            .toMap()
    }

    private val objects: Set<String> by lazy {
        file.descendants<KtObjectDeclaration>().mapNotNull { if (it.isCompanion()) it.containingClassOrObject?.name else it.name }.toSet()
    }

    /** The text of [expr], with a `\u0000` for each part that this file doesn't show. */
    fun text(expr: KtExpression): String? {
        val value = expr.unwrapParens()
        val own = (value as? KtQualifiedExpression)?.takeIf { it.receiverExpression.text in objects }?.selectorExpression
        return (own ?: value).stringTemplateTextWithHoles(constants)
    }

    /** What the input of each function must be like for its answer. One that is still being read proves nothing. */
    private val proofs = mutableMapOf<Triple<KtNamedFunction, String, Boolean>, Set<Fact>>()

    fun proves(function: KtNamedFunction, input: String, answer: Boolean): Set<Fact> {
        val key = Triple(function, input, answer)
        return proofs[key] ?: run {
            proofs[key] = emptySet()
            InputFlow.into(function, input, this).provenBy(answer, input).also { proofs[key] = it }
        }
    }
}
