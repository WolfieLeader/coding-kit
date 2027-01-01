package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertTimeoutPreemptively
import org.junit.jupiter.api.Test
import java.time.Duration

/** What a condition proves: `&&`, `||` and `!` by their truth tables, and only for the value it reads. */
class GuardLogicTest {
    private fun redirect(body: String) = """
        suspend fun handle(call: Any) {
            val next = call.parameters["next"] ?: "/"
            $body
        }
    """

    private val go = "call.respondRedirect(next)"

    // --- Truth tables ---

    @Test
    fun aConditionProvesOnlyWhatMustHold() {
        flagsEach(
            "redirect-target",
            "exit on &&" to redirect("""if (next !in ALLOWED_PATHS && !next.startsWith("/")) { call.respond(BadRequest); return }; $go"""),
            "require of ||" to redirect("""require(next in ALLOWED || next.startsWith("/")); $go"""),
            "exit on strict &&" to redirect("if (strict && next !in ALLOWED) return; $go"),
            "require of || with a flag" to redirect("require(next in ALLOWED || isAdmin()); $go"),
            "branch on ||" to redirect("if (next in ALLOWED || trusted) $go"),
            "else of &&" to redirect("""if (strict && next !in ALLOWED) call.respond(400) else $go"""),
            "negated group" to redirect("if (!(next in ALLOWED || trusted)) return; $go"),
            "slash in one half of ||" to redirect("""require(next.startsWith("/") || !next.startsWith("//")); $go"""),
            "named condition" to redirect("val ok = next in ALLOWED || trusted\n if (ok) $go"),
            "scheme-relative URL is not absolute" to redirect("""if (URI(next).isAbsolute || !next.startsWith("/")) return; $go"""),
        )
        silentEach(
            "redirect-target",
            "exit on ||" to redirect("if (next !in ALLOWED || !valid) return; $go"),
            "require of &&" to redirect("require(next in ALLOWED && valid); $go"),
            "both halves of || are safe" to redirect("""require(next in ALLOWED || (next.startsWith("/") && !next.startsWith("//") && next.none { it == '\\' || it.isISOControl() })); $go"""),
            "negated && of safe halves" to redirect("if (!(next in ALLOWED && valid)) return; $go"),
            "two exits" to redirect("""if (!next.startsWith("/")) return; if (next.startsWith("//") || next.any { it == '\\' || it.isISOControl() }) return; $go"""),
            "allowed or relative, then no double slash" to
                redirect("""if (next !in ALLOWED && !next.startsWith("/")) return; if (next.startsWith("//") || next.any { it == '\\' || it.isISOControl() }) return; $go"""),
            "no host" to redirect("""if (URI(next).host != null || !next.startsWith("/")) return; $go"""),
            "safe call compared with true" to redirect("""if (next?.startsWith("/") == true && next.startsWith("//") != true && next.none { it == '\\' || it.isISOControl() }) $go"""),
            "null or allowed" to """
                suspend fun handle(call: Any) {
                    val next = call.parameters["next"]
                    if (next != null && next !in ALLOWED) return
                    call.respondRedirect(next ?: "/")
                }
            """,
        )
        flagsEach(
            "code-from-input",
            "require of ||" to """
                suspend fun load(call: Any) {
                    val c = call.parameters["plugin"] ?: return
                    require(c in ALLOWED || isAdmin())
                    Class.forName(c)
                }
            """,
        )
    }

    // --- bounded-read: the size must be below the limit, on every path ---

    private fun read(guard: String, body: String = "return call.receiveText()") = """
        suspend fun handle(call: Any, strict: Boolean): String {
            val contentLength = call.request.contentLength() ?: 0
            $guard
            $body
        }
    """

    @Test
    fun aByteLimitMustBeAnUpperBoundThatHolds() {
        flagsEach(
            "bounded-read",
            "exit on strict &&" to read("if (strict && contentLength > MAX_BYTES) return \"\""),
            "exit when small" to read("if (contentLength < MAX_BYTES) return \"\""),
            "exit when small, reversed" to read("if (MAX_BYTES > contentLength) return \"\""),
            "exit when small, inclusive" to read("if (contentLength <= MAX_BYTES) return \"\""),
            "read when large" to read("if (contentLength > MAX_BYTES) { return call.receiveText() }", "return \"\""),
            "read when large, reversed" to read("if (MAX_BYTES < contentLength) { return call.receiveText() }", "return \"\""),
            "require large" to read("require(contentLength >= MAX_BYTES)"),
            "require of ||" to read("require(contentLength <= MAX_BYTES || strict)"),
        )
        silentEach(
            "bounded-read",
            "exit when large" to read("if (contentLength > MAX_BYTES) return \"\""),
            "exit when large, inclusive" to read("if (contentLength >= MAX_BYTES) return \"\""),
            "exit when large, reversed" to read("if (MAX_BYTES < contentLength) return \"\""),
            "exit on ||" to read("if (contentLength <= 0 || contentLength > MAX_BYTES) return \"\""),
            "require small" to read("require(contentLength <= MAX_BYTES)"),
            "require small, reversed" to read("require(MAX_BYTES >= contentLength)"),
            "read when small" to read("if (contentLength < MAX_BYTES) { return call.receiveText() }", "return \"\""),
            "else of large" to read("if (contentLength > MAX_BYTES) return \"\" else return call.receiveText()", ""),
            "named condition" to read("val tooLarge = contentLength > MAX_BYTES\n if (tooLarge) return \"\""),
        )
    }

    // --- Allowlist shapes ---

    @Test
    fun everyAllowlistShapeCounts() {
        silentEach(
            "redirect-target",
            "contains" to redirect("if (!ALLOWED.contains(next)) return; $go"),
            "require contains" to redirect("require(ALLOWED.contains(next)); $go"),
            "containsKey" to redirect("if (ALLOWED.containsKey(next)) $go"),
            "when in" to redirect("""when (next) { in ALLOWED -> $go; else -> call.respondRedirect("/") }"""),
            "when !in" to redirect("""when (next) { !in ALLOWED -> call.respondRedirect("/"); else -> $go }"""),
            "when constants" to redirect("""when (next) { "/home", "/settings" -> $go }"""),
            "when over a call" to """
                suspend fun handle(call: Any) {
                    when (val next = call.parameters["next"]) { in ALLOWED -> call.respondRedirect(next) }
                }
            """,
            "equals a literal" to redirect("""if (next == "/home") $go"""),
            "exit unless equal" to redirect("""if (next != "/home" && next != "/settings") return; $go"""),
            "equals a constant" to redirect("if (next.trim() == HOME_PATH) $go"),
        )
        flagsEach(
            "redirect-target",
            "contains, inverted" to redirect("if (ALLOWED.contains(next)) return; $go"),
            "contains of another value" to redirect("if (!ALLOWED.contains(lang)) return; $go"),
            "when in, other branch" to redirect("""when (next) { in ALLOWED -> call.respond(200); else -> $go }"""),
            "when with an open condition" to redirect("""when (next) { in ALLOWED, is String -> $go }"""),
            "when over another value" to redirect("when (lang) { in ALLOWED -> $go }"),
            "not equal" to redirect("""if (next != "/home") $go"""),
            "equals another input" to redirect("if (next == other) $go"),
            "one character" to redirect("""if (next.take(1) == "/") $go"""),
            "one path segment of ||" to redirect("""if (next == "/home" || trusted) $go"""),
        )
    }

    // --- Which value a check is about ---

    @Test
    fun aCheckOfTheFallbackSaysNothingAboutTheInput() {
        val fallback = "val home = call.parameters[\"home\"] ?: \"/\"\n"
        flagsEach(
            "redirect-target",
            "checked fallback" to """
                suspend fun handle(call: Any, param: String?) {
                    val param = call.parameters["next"]
                    ${fallback}val next = param ?: home
                    if (home !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
            "checked untainted fallback" to """
                suspend fun handle(call: Any, home: String) {
                    val param = call.parameters["next"]
                    val next = param ?: home
                    if (home !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
            "checked branch of if" to """
                suspend fun handle(call: Any, home: String) {
                    val param = call.parameters["next"]
                    val next = if (param != null) param else home
                    if (home !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
        )
        silentEach(
            "redirect-target",
            "checked result" to """
                suspend fun handle(call: Any, home: String) {
                    val param = call.parameters["next"]
                    val next = param ?: home
                    if (next !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
            "both sides checked" to """
                suspend fun handle(call: Any) {
                    val param = call.parameters["next"]
                    ${fallback}val next = param ?: home
                    if (param !in ALLOWED || home !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
            "checked source with a fixed fallback" to """
                suspend fun handle(call: Any) {
                    val param = call.parameters["next"]
                    val next = param ?: "/"
                    if (param !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
        )
    }

    // --- Reassignment ---

    @Test
    fun anAssignmentReplacesWhatWasKnown() {
        flagsEach(
            "redirect-target",
            "literal, then input" to """
                suspend fun handle(call: Any) {
                    var next = "/"
                    next = call.parameters["next"]!!
                    call.respondRedirect(next)
                }
            """,
            "declared, then input" to """
                suspend fun handle(call: Any) {
                    var next: String
                    next = call.parameters["next"]!!
                    call.respondRedirect(next)
                }
            """,
            "input in one branch" to """
                suspend fun handle(call: Any) {
                    var next = "/"
                    if (call.isLogin) { next = call.parameters["next"]!! }
                    call.respondRedirect(next)
                }
            """,
            "checked, then replaced" to """
                suspend fun handle(call: Any) {
                    var next = call.parameters["next"]!!
                    if (next !in ALLOWED) return
                    next = call.parameters["other"]!!
                    call.respondRedirect(next)
                }
            """,
            "replaced by input when not allowed" to """
                suspend fun handle(call: Any) {
                    var next = call.parameters["next"]!!
                    if (next !in ALLOWED) next = call.parameters["other"]!!
                    call.respondRedirect(next)
                }
            """,
            "checked under an old name" to """
                suspend fun handle(call: Any) {
                    var next = call.parameters["next"]!!
                    val old = next
                    next = call.parameters["other"]!!
                    if (old !in ALLOWED) return
                    call.respondRedirect(next)
                }
            """,
            "condition named before the replacement" to """
                suspend fun handle(call: Any) {
                    var next = call.parameters["next"]!!
                    val ok = next in ALLOWED
                    next = call.parameters["other"]!!
                    if (ok) call.respondRedirect(next)
                }
            """,
            "appended input" to """
                suspend fun handle(call: Any) {
                    var next = "https://"
                    next += call.parameters["host"]!!
                    call.respondRedirect(next)
                }
            """,
        )
        silentEach(
            "redirect-target",
            "input, then literal" to """
                suspend fun handle(call: Any) {
                    var next = call.parameters["next"]!!
                    log(next)
                    next = "/home"
                    call.respondRedirect(next)
                }
            """,
            "checked in the branch that assigns" to """
                suspend fun handle(call: Any) {
                    var next = "/"
                    val raw = call.parameters["next"]
                    if (raw in ALLOWED) next = raw!!
                    call.respondRedirect(next)
                }
            """,
            "checked after the assignment" to """
                suspend fun handle(call: Any) {
                    var next = "/"
                    next = call.parameters["next"]!!
                    if (next !in ALLOWED) next = "/"
                    call.respondRedirect(next)
                }
            """,
        )
    }

    @Test
    fun aBuilderWithManyBranchesIsReadInLinearTime() {
        val branches = (1..60).joinToString("\n") { "if (mode == \"$it\") url = url + \"&p$it=1\"" }
        fun builder(check: String) = """
            suspend fun handle(call: Any, mode: String) {
                val raw = call.parameters["next"]!!
                var url = raw
                $branches
                $check
                call.respondRedirect(url)
            }
        """
        assertTimeoutPreemptively(Duration.ofSeconds(10)) {
            silentEach("redirect-target", "checked" to builder("if (raw !in ALLOWED) return"))
            flagsEach("redirect-target", "unchecked" to builder(""))
        }
    }

    @Test
    fun assignmentsOutsideAStraightLineStillCount() {
        flagsEach(
            "redirect-target",
            "field" to """
                class Login {
                    private var target = "/"
                    suspend fun go(call: Any) { target = call.parameters["next"]!!; call.respondRedirect(target) }
                }
            """,
            "inside try" to """
                suspend fun go(call: Any) {
                    var next = "/"
                    try { next = call.parameters["next"]!! } catch (e: IOException) { log(e) }
                    call.respondRedirect(next)
                }
            """,
            "shadowed parameter" to "fun go(@RequestParam next: String, r: Any) { val next = next.trim(); r.sendRedirect(next) }",
            "null after a conversion" to redirect("if (next.toIntOrNull() == null) $go"),
        )
    }

    // --- `if (bad(x)) x = "/"` ---

    private fun target(body: String, start: String = "\"/\"") = """
        suspend fun handle(call: Any) {
            val next = call.parameters["next"]
            var target = $start
            $body
            call.respondRedirect(target)
        }
    """

    @Test
    fun aConditionalAssignmentOfInputIsNoCheck() {
        flagsEach(
            "redirect-target",
            "unless null" to target("if (next != null) target = next"),
            "unless null, through a copy" to target("val raw = next\n if (raw != null) target = raw"),
            "inverted allowlist" to target("if (next !in ALLOWED) target = next!!"),
            "inverted slashes" to target("""if (!next!!.startsWith("/") || next.startsWith("//") || next.any { it == '\\' || it.isISOControl() }) target = next"""),
            "unless empty" to target("""if (next != "") target = next!!"""),
            "with an else" to target("""if (next != null) { target = next } else { target = "/" }"""),
            "in the else" to target("""if (next == null) { target = "/" } else { target = next }"""),
            "clamped, then assigned" to target("""if (next !in ALLOWED) target = "/"; if (call.isLogin) target = next!!"""),
            "Spring parameter" to """
                fun handle(@RequestParam next: String?, response: Any) {
                    var target = "/"
                    if (next != null) target = next
                    response.sendRedirect(target)
                }
            """,
            "servlet parameter" to """
                fun handle(request: Any, response: Any) {
                    val next = request.getParameter("next")
                    var target = "/"
                    if (next != null) target = next
                    response.sendRedirect(target)
                }
            """,
        )
    }

    @Test
    fun aConditionalAssignmentOfAClassNameIsNoCheck() {
        flagsEach(
            "code-from-input",
            "class name" to """
                suspend fun handle(call: Any) {
                    val name = call.parameters["class"]
                    var c = "demo.Default"
                    if (name != null) c = name
                    Class.forName(c)
                }
            """,
        )
    }

    @Test
    fun aConditionalAssignmentOfTheHostIsNoCheck() {
        flagsEach(
            "own-address",
            "host header" to """
                fun handle(call: Any): String {
                    var host = "example.com"
                    val sent = call.request.header("Host")
                    if (sent != null) host = sent
                    return "https://${'$'}host/reset"
                }
            """,
            "host header, read inside" to """
                fun handle(call: Any): String {
                    var host = "example.com"
                    if (call.request.header("Host") != null) host = call.request.header("Host")
                    return "https://${'$'}host/reset"
                }
            """,
        )
    }

    @Test
    fun aLimitThatOnlySetsAFlagBoundsNothing() {
        flagsEach("bounded-read", "limit only noted" to read("var big = false\n if (contentLength > MAX_BYTES) { big = true }"))
    }

    @Test
    fun aFixedReplacementIsACheck() {
        silentEach(
            "redirect-target",
            "clamped input" to redirect("var t = next\n if (t !in ALLOWED) t = \"/\"\n call.respondRedirect(t)"),
            "clamped by its source" to target("""if (next !in ALLOWED) target = "/"""", start = "next ?: \"/\""),
            "clamped in the else" to target("""if (next in ALLOWED) log(next) else target = "/"""", start = "next ?: \"/\""),
            "assigned after a check" to target("""if (next != null && next in ALLOWED) target = next"""),
            "assigned, then clamped" to target("""if (next != null) target = next; if (target !in ALLOWED) target = "/""""),
        )
    }

    // --- Values that cannot leave the site ---

    @Test
    fun aFixedPathKeepsItsHost() {
        silentEach(
            "redirect-target",
            "appended query" to target("if (next != null) target += \"?next=${'$'}next\"", start = "\"/login\""),
            "encoded query" to target("if (next != null) target += \"?next=\" + next.encodeURLParameter()", start = "\"/login\""),
            "named template" to redirect("val u = \"/login?next=${'$'}next\"\n call.respondRedirect(u)"),
            "named sum" to redirect("val u = \"/login?next=\" + next\n call.respondRedirect(u)"),
            "template over a named path" to redirect("val base = \"/login\"\n call.respondRedirect(\"${'$'}base?next=${'$'}next\")"),
            "one branch" to redirect("val u = if (s) \"/login?next=${'$'}next\" else \"/\"\n call.respondRedirect(u)"),
        )
        flagsEach(
            "redirect-target",
            "appended to a slash" to target("target += next"),
            "appended to nothing" to target("target += next", start = "\"\""),
            "appended to one of two starts" to
                target("if (s) target = \"/\"\n target += next", start = "\"/login\""),
            "named slash" to redirect("val u = \"/${'$'}next\"\n call.respondRedirect(u)"),
            "two slashes" to redirect("val u = \"//${'$'}next\"\n call.respondRedirect(u)"),
            "input first" to redirect("val u = next + \"/login\"\n call.respondRedirect(u)"),
            "replaced after the path" to target("target += \"?a=1\"; target = next!!", start = "\"/login\""),
        )
    }

    @Test
    fun aValuePickedByTheInputIsNotTheInput() {
        silentEach(
            "redirect-target",
            "when with an allowlist" to redirect("""val t = when (next) { in ALLOWED -> next; else -> "/" }; call.respondRedirect(t)"""),
            "when with fixed results" to redirect("""call.respondRedirect(when (next) { "a" -> "/a"; else -> "/" })"""),
            "map lookup" to redirect("""val t = allowedRedirects[next] ?: "/"; call.respondRedirect(t)"""),
            "map lookup by call" to redirect("""val t = ROUTES.getOrDefault(next, "/"); call.respondRedirect(t)"""),
            "map lookup with let" to redirect("routes[next]?.let { call.respondRedirect(it) }"),
        )
        flagsEach(
            "redirect-target",
            "when that passes the rest" to redirect("""val t = when (next) { "a" -> "/a"; else -> next }; call.respondRedirect(t)"""),
            "map lookup by call with the input as fallback" to
                redirect("val t = ROUTES.getOrDefault(next, next); call.respondRedirect(t)"),
            "map lookup with the input as fallback" to redirect("val t = ALLOWED[next] ?: next; call.respondRedirect(t)"),
        )
    }

    @Test
    fun aTableFilledWithInputIsNoAllowlist() {
        val go = """call.respondRedirect(routes[next] ?: "/")"""
        val empty = "val routes = mutableMapOf(\"a\" to \"/a\")\n"
        flagsEach(
            "redirect-target",
            "query parameters" to redirect("val routes = call.request.queryParameters\n $go"),
            "form parameters" to redirect("val routes = call.receiveParameters()\n $go"),
            "form parameters, copied" to redirect("val form = call.receiveParameters()\n val routes = form\n $go"),
            "parameterMap" to redirect("val allowed = request.parameterMap\n call.respondRedirect(allowed[next]!!.first())"),
            "built from input" to redirect("val routes = mapOf(\"a\" to next)\n $go"),
            "constant name" to redirect("val ROUTES = call.request.queryParameters\n call.respondRedirect(ROUTES[next]!!)"),
            "through a variable" to redirect("val routes = call.request.queryParameters\n val t = routes[next] ?: \"/\"\n call.respondRedirect(t)"),
            "read by call" to redirect("val routes = call.receiveParameters()\n call.respondRedirect(routes.get(next)!!)"),
            "index assignment" to redirect(empty + "routes[\"b\"] = next\n $go"),
            "put" to redirect(empty + "routes.put(\"b\", next)\n $go"),
            "putAll" to redirect(empty + "routes.putAll(call.receiveParameters())\n $go"),
            "plus assignment" to redirect(empty + "routes += \"b\" to next\n $go"),
            "field" to redirect("routes[\"b\"] = next\n $go"),
        )
        silentEach(
            "redirect-target",
            "constant table" to redirect("val routes = mapOf(\"a\" to \"/a\")\n $go"),
            "table filled with constants" to
                redirect(empty + "routes[\"b\"] = \"/b\"; routes.put(\"c\", \"/c\"); routes += \"d\" to \"/d\"\n $go"),
            "undeclared table" to redirect(go),
            "ROUTES" to redirect("call.respondRedirect(ROUTES[next] ?: \"/\")"),
            "another table filled with input" to redirect("seen[\"b\"] = next\n $go"),
        )
    }

    @Test
    fun aStrippedPathIsNoFixedPath() {
        val login = "\"/login?next=${'$'}next\""
        val calls = listOf(
            "substring(12)", "substringAfter(\"=\")", "substringAfterLast(\"=\")", "removePrefix(\"/login?next=\")", "drop(12)",
            "trimStart('/')", "trim('/')", "replace(\"/login?next=\", \"\")", "replaceFirst(\"/login?next=\", \"\")",
            "replaceBefore(\"=\", \"\")", "replaceRange(0, 12, \"\")",
            "slice(12..20)", "subSequence(12, 20)", "split(\"=\")[1]", "split(\"=\").last()",
        )
        flagsEach(
            "redirect-target",
            *calls.map { "inline $it" to redirect("call.respondRedirect($login.$it)") }.toTypedArray(),
            *calls.map { "variable $it" to redirect("val u = $login\n call.respondRedirect(u.$it)") }.toTypedArray(),
            "shortened prefix" to redirect("call.respondRedirect(\"/r/${'$'}next\".replace(\"/r/\", \"/\"))"),
            "sum" to redirect("call.respondRedirect((\"/r/\" + next).drop(3))"),
            "second variable" to redirect("val u = $login\n val v = u\n call.respondRedirect(v.drop(12))"),
            "stripped into a variable" to redirect("val u = $login\n val v = u.drop(12)\n call.respondRedirect(v)"),
            "inside let" to redirect("$login.let { call.respondRedirect(it.drop(12)) }"),
            "appended" to redirect("var u = \"/login\"\n u += next\n call.respondRedirect(u.drop(6))"),
        )
        silentEach(
            "redirect-target",
            "blanks trimmed" to redirect("call.respondRedirect($login.trim())"),
            "end removed" to redirect("val u = $login\n call.respondRedirect(u.removeSuffix(\"&\"))"),
            "input stripped behind the path" to redirect("call.respondRedirect(\"/login?next=\" + next.drop(1))"),
            "stripped for the log only" to redirect("val u = $login\n log(u.drop(12))\n call.respondRedirect(u)"),
        )
    }

    @Test
    fun aControlCharacterAfterTheSlashIsNoPath() {
        val quotes = "\"\"\""
        flagsEach(
            "redirect-target",
            "raw tab" to redirect("call.respondRedirect($quotes/\t${'$'}next$quotes)"),
            "raw tab in a variable" to redirect("val u = $quotes/\t${'$'}next$quotes\n call.respondRedirect(u)"),
            "raw newline" to redirect("call.respondRedirect($quotes/\n${'$'}next$quotes)"),
            "escaped tab" to redirect("call.respondRedirect(\"/\\t${'$'}next\")"),
            "escaped tab in a sum" to redirect("call.respondRedirect(\"/\\t\" + next)"),
        )
    }

    @Test
    fun anElseThatLeavesIsACheck() {
        silentEach(
            "redirect-target",
            "return" to redirect("if (next in ALLOWED) { log(next) } else { return }; $go"),
            "throw" to redirect("if (next in ALLOWED) log(next) else throw BadRequest(); $go"),
        )
        flagsEach("redirect-target", "inverted" to redirect("if (next !in ALLOWED) { log(next) } else { return }; $go"))
    }

    @Test
    fun aRangeWithAnUpperLimitBoundsARead() {
        silentEach(
            "bounded-read",
            "exit outside" to read("if (contentLength !in 0..MAX_BYTES) return \"\""),
            "require inside" to read("require(contentLength in 1 until MAX_BYTES)"),
        )
        flagsEach(
            "bounded-read",
            "exit inside" to read("if (contentLength in 0..MAX_BYTES) return \"\""),
            "lower limit" to read("if (contentLength !in MAX_BYTES..Long.MAX_VALUE) return \"\""),
        )
    }

    // --- let ---

    @Test
    fun letHandsOnItsReceiver() {
        flagsEach(
            "redirect-target",
            "it" to """suspend fun a(call: Any) { call.parameters["next"]?.let { call.respondRedirect(it) } }""",
            "named" to """suspend fun a(call: Any) { call.parameters["next"]?.let { to -> call.respondRedirect(to) } }""",
            "also" to """suspend fun a(call: Any) { call.parameters["next"]!!.also { call.respondRedirect(it) } }""",
            "inside launch" to redirect("next.let { launch { call.respondRedirect(it) } }"),
            "variable" to redirect("next.let { call.respondRedirect(it.trim()) }"),
            "result" to redirect("val t = next.let { it.trim() }\n call.respondRedirect(t)"),
        )
        silentEach(
            "redirect-target",
            "checked inside" to redirect("next.let { if (it in ALLOWED) call.respondRedirect(it) }"),
            "checked before" to
                """suspend fun a(call: Any) { call.parameters["next"]?.takeIf { it in ALLOWED }?.let { call.respondRedirect(it) } }""",
            "checked result" to redirect("val t = next.let { if (it in ALLOWED) it else \"/\" }\n call.respondRedirect(t)"),
            "another lambda's it" to redirect("next.let { PATHS.forEach { call.respondRedirect(it) } }"),
        )
    }

    // --- Time ---

    @Test
    fun chainedNamedConditionsAreReadInLinearTime() {
        val chain = (1..30).joinToString("\n") { "val a$it = a${it - 1} && (a${it - 1} || s)" }
        assertTimeoutPreemptively(Duration.ofSeconds(5)) {
            silentEach("redirect-target", "allowed" to redirect("val a0 = next in ALLOWED\n $chain\n if (a30) $go"))
            flagsEach("redirect-target", "open" to redirect("val a0 = next in ALLOWED || s\n $chain\n if (a30) $go"))
        }
    }
}
