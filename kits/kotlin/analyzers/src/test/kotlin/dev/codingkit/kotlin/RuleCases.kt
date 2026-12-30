package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals

internal fun findings(rule: String, code: String): List<Finding> =
    Analyzer.analyze(
        KotlinSource.parse("src/main/kotlin/App.kt", "package demo\n" + code.trimIndent()),
        listOf(RuleRegistry.byName.getValue(rule)),
    )

/** Names every case whose result is wrong, so one broken case doesn't hide the next. */
internal fun assertCases(rule: String, expected: Int, cases: Map<String, String>) {
    val wrong = cases.mapValues { (_, code) -> findings(rule, code).size }.filterValues { it != expected }
    assertEquals(emptyMap<String, Int>(), wrong, "$rule must report $expected for each case, but reported")
}

internal fun flagsEach(rule: String, vararg cases: Pair<String, String>) = assertCases(rule, 1, cases.toMap())

internal fun silentEach(rule: String, vararg cases: Pair<String, String>) = assertCases(rule, 0, cases.toMap())
