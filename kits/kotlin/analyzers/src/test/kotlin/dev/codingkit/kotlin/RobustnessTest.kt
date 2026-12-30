package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** One file that crashes a rule loses the findings of every file, so no code that parses may crash one. */
class RobustnessTest {
    private val values = listOf(
        "\"\"", "\"\"\"\"\"\"", "\" \"", "\"\$x\"", "\"\${x}\"", "\";\"", "\"/\"", "\"http://\"", "\"--\"", "''", "x", "`_`", "`1`",
        "()", "{}", "{ }", "null", "0", "-1", "listOf()", "x[0]", "x?.y", "x!!", "X.Y", "`_`.`_`", "X()", "if (x) {} else {}",
        "when (x) {}", "when { else -> {} }", "x ?: y", "object {}", "{ it }", "\"\" to \"\"", "return",
    )
    private val shapes = listOf(
        "call.respondText(%s)", "call.respond(%s)", "ResponseEntity.ok(%s)", "call.respondRedirect(%s)", "Class.forName(%s)",
        "call.response.header(%s, %s)", "token == %s", "%s.equals(token)", "when (%s) { %s -> 1; in %s -> 2; !is X -> 3 }",
        "db.executeQuery(%s)", "db.execute(%s)", "log.info(%s)", "client.get(%s)", "URL(%s)", "prefs.edit { putString(%s, %s) }",
        "MessageDigest.getInstance(%s)", "GCMParameterSpec(128, %s)", "GZIPInputStream(%s).readBytes()", "counter(%s, %s)",
        "span.setAttribute(%s, %s)", "Cookie(%s, %s)", "if (%s == %s) return", "require(%s)", "require(x in %s)", "check(%s < %s)",
        "val token = %s", "var next = x; next = %s; call.respondRedirect(next)", "Signal(%s)", "webSocket(%s) { }", "unsafe { +%s }",
        "%s.takeIf { it in %s }", "runBlocking { %s }", "Function(%s) { %s }", "transaction { %s }", "try { verify(%s) } catch (e: X) { }",
        "@Suppress(%s) val y = 1", "https@{ %s }", "\"https://\${%s}/a\"", "call.respondText()", "call.respondRedirect()", "require()",
    )

    @Test
    fun noRuleCrashesOnEmptyOrOddCode() {
        val crashes = shapes.flatMap { shape -> values.map { shape.replace("%s", it) } }.distinct().mapNotNull { statement ->
            val code = "package demo\nclass A(val token: Any = $statement)\nfun f(call: Any, x: Any) {\n    $statement\n}\n"
            listOf(code, "package demo\nfun f(call: Any, x: Any) {\n    $statement\n}\n").firstNotNullOfOrNull { text ->
                val source = KotlinSource.parse("src/main/kotlin/App.kt", text)
                if (source.syntaxErrors.isNotEmpty()) return@firstNotNullOfOrNull null
                runCatching { Analyzer.analyze(source, RuleRegistry.all) }.exceptionOrNull()?.let { "$statement: $it" }
            }
        }
        assertEquals(emptyList<String>(), crashes)
    }
}
