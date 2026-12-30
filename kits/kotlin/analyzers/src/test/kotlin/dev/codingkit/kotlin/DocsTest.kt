package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class DocsTest {
    private val docsDir: Path = Path.of("docs")

    @Test
    fun everyRuleHasDocPageLinkedInReadmeAndVerifiedExamples() {
        assertTrue(Files.isDirectory(docsDir), "Missing docs directory at ${docsDir.toAbsolutePath()}")
        val readme = Files.readString(docsDir.resolve("README.md"))
        val blockRegex = Regex("""(?ms)^(❌|✅)[^\n]*\n\n```kotlin\n(.*?)\n```""")

        for (rule in RuleRegistry.all) {
            assertTrue(
                readme.contains("(${rule.name}.md)"),
                "docs/README.md must link to ${rule.name}.md",
            )
            val pagePath = docsDir.resolve("${rule.name}.md")
            assertTrue(Files.exists(pagePath), "Missing rule doc page: $pagePath")
            val content = Files.readString(pagePath)
            assertTrue(content.startsWith("# ${rule.name}\n"), "${rule.name}.md must start with `# ${rule.name}`")

            val matches = blockRegex.findAll(content).toList()
            val badBlocks = matches.filter { it.groupValues[1] == "❌" }
            val goodBlocks = matches.filter { it.groupValues[1] == "✅" }
            assertTrue(badBlocks.isNotEmpty(), "${rule.name}.md must have at least one ❌ bad example")
            assertTrue(goodBlocks.isNotEmpty(), "${rule.name}.md must have at least one ✅ good example")

            val fileName = if (rule.name in setOf("failable-tests", "test-clock")) {
                "src/test/kotlin/ExampleTest.kt"
            } else {
                "src/main/kotlin/Example.kt"
            }
            for ((idx, block) in badBlocks.withIndex()) {
                val code = decodeDocMarkers(block.groupValues[2])
                val findings = Analyzer.analyze(KotlinSource.parse(fileName, code), listOf(rule))
                assertTrue(
                    findings.isNotEmpty() && findings.all { it.rule == rule.name },
                    "${rule.name}.md bad example #${idx + 1} expected finding from ${rule.name}, got $findings",
                )
            }
            for ((idx, block) in goodBlocks.withIndex()) {
                val code = decodeDocMarkers(block.groupValues[2])
                val findings = Analyzer.analyze(KotlinSource.parse(fileName, code), listOf(rule))
                assertEquals(
                    emptyList<Finding>(),
                    findings,
                    "${rule.name}.md good example #${idx + 1} must be clean, got $findings",
                )
            }
        }
    }

    private fun decodeDocMarkers(text: String): String =
        text.replace("<U+200B>", "\u200B").replace("<U+202E>", "\u202E")
}
