package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.PrintWriter
import java.io.StringWriter
import java.nio.file.Files
import java.nio.file.Path

class CliAndRegistryTest {
    @Test
    fun registryHasExact34RulesAndNoCheckAnswer() {
        assertEquals(34, RuleRegistry.all.size)
        assertEquals(34, RuleRegistry.byName.size)
        assertNull(RuleRegistry.byName["check-answer"], "check-answer is owned by kotlinc 2.5 -Xreturn-value-checker=full")
        assertEquals(29, RuleRegistry.forProfile(Profile.SERVICE).size)
        assertEquals(17, RuleRegistry.forProfile(Profile.MOBILE).size)
        assertEquals(18, RuleRegistry.forProfile(Profile.NATIVE_MODULE).size)
        assertEquals(14, RuleRegistry.forProfile(Profile.LIBRARY).size)
        assertEquals(14, RuleRegistry.forProfile(Profile.CLI).size)
    }

    /** A forgotten `WHERE` and a write to the whole table look the same, so a project has to ask for this rule. */
    @Test
    fun aRuleThatIsOffByDefaultRunsByItsName(@TempDir tempDir: Path) {
        val off = RuleRegistry.all.filter { it.profiles.isEmpty() }.map(RuleSpec::name)
        assertEquals(listOf("write-needs-where"), off)
        Files.writeString(tempDir.resolve("App.kt"), "fun a(c: java.sql.Connection) = c.prepareStatement(\"DELETE FROM sessions\")\n")
        fun output(vararg args: String): Pair<Int, String> {
            val out = StringWriter()
            return Cli.run(args.toList(), PrintWriter(out), PrintWriter(StringWriter()), tempDir) to out.toString().trim()
        }
        for (profile in Profile.entries) assertEquals(0 to "", output("--profile", profile.cliName, "."), "on for $profile")
        val (code, found) = output("--rule", "write-needs-where", ".")
        assertEquals(1, code)
        assertTrue(found.startsWith("App.kt:1:") && "write-needs-where: " in found, found)
        val listed = output("--list-rules").second.lines().single { it.startsWith("write-needs-where ") }
        assertTrue(listed.startsWith("write-needs-where [off by default]: "), listed)
    }

    @Test
    fun parsesKotlin25SyntaxFeatures() {
        val code = """
            package demo
            fun greet(name: Any): String = when (name) {
                is String if name.isNotBlank() -> "hi ${'$'}name"
                else -> "anon"
            }
        """.trimIndent()
        val src = KotlinSource.parse("Demo.kt", code)
        assertEquals("demo", src.ktFile.packageFqName.asString())
        assertEquals(1 to 1, src.lineAndColumn(0))
        assertEquals("String", src.resolveImport("String"))
    }

    @Test
    fun inlineAllowDirectivesExcuseAndValidateErrors() {
        val code = """
            package demo
            import java.security.MessageDigest
            fun okWithAbove() {
                // coding-kit: allow[weak-crypto] -- legacy checksum compatibility
                MessageDigest.getInstance("MD5")
            }
            fun okInline() {
                MessageDigest.getInstance("SHA-1") // coding-kit: allow[weak-crypto] -- protocol requires SHA-1
            }
            fun brokenAllows() {
                // coding-kit: allow -- missing brackets
                val x = 1
                // coding-kit: allow[does-not-exist] -- typo
                val y = 2
                // coding-kit: allow[weak-crypto]
                MessageDigest.getInstance("MD5")
                // coding-kit: allow[weak-crypto] -- unused exception
                val z = 3
            }
        """.trimIndent()
        val source = KotlinSource.parse("Allow.kt", code)
        val findings = Analyzer.analyze(source, listOf(RuleRegistry.byName.getValue("weak-crypto")))
        val rules = findings.map(Finding::rule)
        assertEquals(1, rules.count { it == "weak-crypto" }, "only the reason-less MD5 remains reported: $findings")
        assertEquals(4, rules.count { it == "allow" }, "4 broken allow comments reported: $findings")
    }

    @Test
    fun cliHandlesHelpVersionListRulesProfilesJsonAllowAndErrors(@TempDir tempDir: Path) {
        fun invoke(vararg args: String): Triple<Int, String, String> {
            val outSw = StringWriter()
            val errSw = StringWriter()
            val code = Cli.run(args.toList(), PrintWriter(outSw), PrintWriter(errSw), tempDir)
            return Triple(code, outSw.toString(), errSw.toString())
        }

        val (helpCode, helpOut, _) = invoke("--help")
        assertEquals(0, helpCode)
        assertTrue(helpOut.contains("coding-kit-kotlin"))

        val (verCode, verOut, _) = invoke("--version")
        assertEquals(0, verCode)
        assertTrue(verOut.contains(RuleRegistry.VERSION))

        val (listCode, listOut, _) = invoke("--list-rules")
        assertEquals(0, listCode)
        assertEquals(34, listOut.trim().lines().size)

        // Error cases
        assertEquals(2, invoke("--profile", "invalid").first)
        assertEquals(2, invoke("--profile").first)
        assertEquals(2, invoke("--rule", "nope").first)
        assertEquals(2, invoke("--rule").first)
        assertEquals(2, invoke("--allow", "nope").first)
        assertEquals(2, invoke("--allow").first)
        assertEquals(2, invoke("--unknown-flag").first)
        assertEquals(2, invoke("missing-file.kt").first)

        // Scan clean and bad files
        val srcDir = tempDir.resolve("src")
        Files.createDirectories(srcDir)
        val badFile = srcDir.resolve("Bad.kt")
        Files.writeString(
            badFile,
            """
            package demo
            import java.security.MessageDigest
            fun weak() {
                MessageDigest.getInstance("MD5")
            }
            """.trimIndent(),
        )
        val skippedDir = tempDir.resolve("build")
        Files.createDirectories(skippedDir)
        Files.writeString(skippedDir.resolve("Ignored.kt"), "fun x() { MessageDigest.getInstance(\"MD5\") }\n")

        val (findCode, findOut, _) = invoke("--profile=library", "--json", "src")
        assertEquals(1, findCode)
        assertTrue(findOut.contains("\"profile\":\"library\""))
        assertTrue(findOut.contains("\"rule\":\"weak-crypto\""))

        val (textCode, textOut, _) = invoke("--rule=weak-crypto", badFile.toString())
        assertEquals(1, textCode)
        assertTrue(textOut.contains("weak-crypto:"))

        val (allowCode, allowOut, _) = invoke("--profile", "library", "--allow", "weak-crypto:src/Bad.kt", "--", "src")
        assertEquals(0, allowCode)
        assertTrue(allowOut.isBlank())

        // Empty directory yields exit code 2
        val emptyDir = tempDir.resolve("empty")
        Files.createDirectories(emptyDir)
        assertEquals(2, invoke(emptyDir.toString()).first)
    }

    @Test
    fun namesHelpersClassifyEdgeCases() {
        assertEquals(listOf("api", "key"), Names.words("apiKey"))
        assertEquals(listOf("http", "url"), Names.words("HTTPUrl"))
        assertFalse(Names.isSecret("pageToken"))
        assertFalse(Names.isSecret("isPasswordValid"))
        assertFalse(Names.isSecret("secretName"))
        assertTrue(Names.isSecret("clientSecret"))
        assertTrue(Names.isPasswordHash("passwordHash"))
        assertTrue(Names.isLoginCode("totpCode"))
        assertTrue(Names.isKeyPem("signingKeyPem"))
        assertFalse(Names.isKeyPem("publicCertPem"))
        assertTrue(Names.isTypedPassword("userPassword"))
        assertFalse(Names.isTypedPassword("dbPassword"))
        assertTrue(Names.isPersonalKey("email"))
        assertTrue(Names.isHighCardinalityMetricKey("userId"))
        assertFalse(Names.isHighCardinalityMetricKey("statusId"))
        assertTrue(isTestPath("src/test/kotlin/Foo.kt"))
        assertFalse(isTestPath("src/main/kotlin/SpeedTest.kt"))
        assertFalse(isTestPath("AppTest.kt"))
        assertFalse(KotlinSource.parse("SpeedTest.kt", "fun run() {}").isTest)
        assertTrue(KotlinSource.parse("AppTest.kt", "@Test fun run() {}").isTest)
        assertFalse(isTestPath("src/main/kotlin/App.kt"))
    }

    /** The cases of the Go kit's `sensitive_test.go`, and what only this kit knows. */
    @Test
    fun namesAreReadAsInTheOtherKits() {
        val secrets = listOf(
            "jwt", "userJwt", "cvv", "cardCvv", "ssn", "creditCard", "card.number", "accesstoken", "refreshtoken",
            "user_accesstoken", "sessiontoken", "x-api-key", "token_value", "http.request.header.authorization", "KEY_REFRESH_TOKEN",
            "pwd", "accessKey",
        )
        assertEquals(emptyList<String>(), secrets.filterNot(Names::isSecret), "secrets")
        val open = listOf(
            "tokenCount", "nextPageToken", "time_to_first_token", "password_reset", "password.length", "secret.name",
            "tokenAddress", "token_number", "hashed_token", "hasPassword", "shouldShowToken", "encryptedAccessToken", "KEY_ENCRYPTED_TOKEN", "syncToken", "tokens",
        )
        assertEquals(emptyList<String>(), open.filter(Names::isSecret), "opens nothing")
        val personal = listOf(
            "user.email", "userEmail", "customer.phone_number", "iban", "birthdate", "user.ip", "ip", "client.address", "remote_ip",
            "customer_ip", "visitor.ip", "url.full", "url.query", "session_cookie", "session.id", "user.mobile", "card.pan", "home_address", "jwt", "password_hash", "otp_code", "dateOfBirth",
        )
        assertEquals(emptyList<String>(), personal.filterNot(Names::isPersonalKey), "personal data")
        val facts = listOf(
            "user.id", "email.verified", "email.domain", "email_hash", "hashed_email", "server.ip_address", "server.ip", "pod_ip", "server.address",
            "token.address", "next_page_token", "token_count",
        )
        assertEquals(emptyList<String>(), facts.filter(Names::isPersonalKey), "facts about it")
    }
}
