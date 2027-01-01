package dev.codingkit.kotlin

import org.jetbrains.kotlin.psi.KtAnnotationEntry
import java.io.IOException
import java.io.PrintWriter
import java.nio.file.Path

object RuleRegistry {
    const val VERSION: String = "0.6.0"

    val all: List<RuleSpec> = CoreRules.rules + ServerSqlRules.rules + ServerWebRules.rules + MobileNativeRules.rules

    val byName: Map<String, RuleSpec> = all.associateBy(RuleSpec::name)

    fun forProfile(profile: Profile): List<RuleSpec> = all.filter { profile in it.profiles }
}

object LockedSuppressions {
    private val BLANKET_TARGETS = setOf("detekt", "kotlin", "warnings")

    private val LOCKED_RULE_SETS = setOf(
        "coroutines",
        "empty-blocks",
        "exceptions",
        "performance",
        "potential-bugs",
        "standard-library",
        "style",
    )

    private val LOCKED_RULES = setOf(
        "EmptyCatchBlock",
        "ExitOutsideMain",
        "ForbiddenImport",
        "ForbiddenMethodCall",
        "ForbiddenSuppress",
        "GlobalCoroutineUsage",
        "MissingUseCall",
        "SleepInsteadOfDelay",
        "SuspendFunSwallowedCancellation",
        "SwallowedException",
        "UnsafeCallOnNullableType",
        "UnsafeCast",
        // UnsafeCast reports the compiler's own CAST_NEVER_SUCCEEDS warning, so the compiler's name silences it.
        "CAST_NEVER_SUCCEEDS",
    ).associateBy(String::lowercase)

    fun check(source: KotlinSource, profile: Profile): List<Finding> {
        if (source.isTest) return emptyList()
        val findings = mutableListOf<Finding>()
        for (ann in source.ktFile.descendants<KtAnnotationEntry>()) {
            val shortName = ann.shortName?.asString() ?: continue
            if (shortName != "Suppress" && shortName != "SuppressWarnings") continue
            for (arg in ann.valueArguments) {
                val expr = arg.getArgumentExpression() ?: continue
                val raw = expr.stringLiteralValue()?.trim() ?: continue
                // `as NSString` and `as dynamic` are casts that the compiler can't check, and interop has no other way.
                if (source.isInterop && raw.equals("CAST_NEVER_SUCCEEDS", ignoreCase = true)) continue
                if (isForbiddenTarget(raw, profile)) {
                    val report = source.reportAt(
                        expr,
                        "suppressing locked rule, rule set, or blanket '$raw' is forbidden: fix the underlying issue instead",
                    )
                    findings.add(Finding(source.path, report.line, report.column, "suppress", report.message))
                }
            }
        }
        return findings
    }

    /**
     * detekt drops a `detekt:` prefix in any case, then accepts `Rule`, `set`, `set:Rule` and `set.Rule`
     * (detekt-core Suppressions.kt), so a locked name counts in every part. A rule set counts as the
     * last part only: `style:MagicNumber` silences one rule, `detekt:style` all of them.
     */
    private fun isForbiddenTarget(raw: String, profile: Profile): Boolean {
        val parts = raw.lowercase().split(':', '.').map(String::trim)
        return parts.singleOrNull() in BLANKET_TARGETS || "all" in parts || parts.last() in LOCKED_RULE_SETS ||
            parts.mapNotNull(LOCKED_RULES::get).any { it != "ExitOutsideMain" || profile != Profile.CLI }
    }
}

object Analyzer {
    fun analyze(
        source: KotlinSource,
        rules: List<RuleSpec>,
        cliAllowed: Set<String> = emptySet(),
        profile: Profile = Profile.SERVICE,
    ): List<Finding> {
        val activeNames = rules.map(RuleSpec::name).toSet()
        val found = mutableSetOf<Finding>()
        for (rule in rules) {
            for (report in rule.check(source)) {
                found.add(Finding(source.path, report.line, report.column, rule.name, report.message))
            }
        }

        val allowErrors = mutableListOf<Finding>()
        for (allow in source.allows) {
            val ruleName = allow.rule
            when {
                ruleName == null -> allowErrors.add(
                    Finding(source.path, allow.line, allow.column, "allow", "name the rule: allow[rule] -- the reason"),
                )
                ruleName !in RuleRegistry.byName -> allowErrors.add(
                    Finding(source.path, allow.line, allow.column, "allow", "no rule is named $ruleName"),
                )
                !allow.hasReason -> allowErrors.add(
                    Finding(source.path, allow.line, allow.column, "allow", "say why: allow[$ruleName] -- the reason"),
                )
                ruleName !in activeNames -> {
                    // Rule is inactive in the selected profile; keep silent so profile-specific allows don't break other runs.
                }
                else -> {
                    val excused = found.filter { it.rule == ruleName && it.line in allow.covers }
                    if (excused.isNotEmpty()) {
                        found.removeAll(excused.toSet())
                    } else {
                        allowErrors.add(
                            Finding(
                                source.path,
                                allow.line,
                                allow.column,
                                "allow",
                                "$ruleName finds nothing here, so delete the exception",
                            ),
                        )
                    }
                }
            }
        }

        val suppressErrors = LockedSuppressions.check(source, profile)
        val filtered = found.filter { finding ->
            finding.rule !in cliAllowed && "${finding.rule}:${source.path}" !in cliAllowed
        }
        return (filtered + allowErrors + suppressErrors).sorted()
    }
}

data class CliOptions(
    val profile: Profile = Profile.SERVICE,
    val selectedRules: List<String> = emptyList(),
    val allowed: Set<String> = emptySet(),
    val jsonOutput: Boolean = false,
    val targets: List<String> = listOf("."),
)

sealed interface CliRequest {
    data object Help : CliRequest
    data object Version : CliRequest
    data object ListRules : CliRequest
    data class Run(val options: CliOptions) : CliRequest
    data class Error(val message: String) : CliRequest
}

object Cli {
    private const val USAGE =
        "usage: coding-kit-kotlin [--profile service|mobile|native-module|library|cli] [--rule RULE]... [--allow RULE[:PATH]]... [--json] [PATH]..."

    fun parseArgs(args: List<String>): CliRequest {
        var profile = Profile.SERVICE
        val rules = mutableListOf<String>()
        val allowed = mutableSetOf<String>()
        var json = false
        val targets = mutableListOf<String>()
        var parseFlags = true
        var i = 0
        while (i < args.size) {
            val arg = args[i]
            if (!parseFlags || !arg.startsWith("-")) {
                targets.add(arg)
                i++
                continue
            }
            when {
                arg == "--" -> parseFlags = false
                arg == "-h" || arg == "--help" -> return CliRequest.Help
                arg == "--version" -> return CliRequest.Version
                arg == "--list-rules" -> return CliRequest.ListRules
                arg == "--json" -> json = true
                arg == "--profile" || arg.startsWith("--profile=") -> {
                    val value = if (arg == "--profile") {
                        args.getOrNull(++i) ?: return CliRequest.Error("--profile requires a profile name")
                    } else {
                        arg.substringAfter("=")
                    }
                    profile = Profile.parse(value)
                        ?: return CliRequest.Error("unknown profile '$value' (expected: service, mobile, native-module, library, cli)")
                }
                arg == "--rule" || arg.startsWith("--rule=") -> {
                    val value = if (arg == "--rule") {
                        args.getOrNull(++i) ?: return CliRequest.Error("--rule requires a rule name")
                    } else {
                        arg.substringAfter("=")
                    }
                    if (value !in RuleRegistry.byName) {
                        return CliRequest.Error("no rule is named $value")
                    }
                    rules.add(value)
                }
                arg == "--allow" || arg.startsWith("--allow=") -> {
                    val value = if (arg == "--allow") {
                        args.getOrNull(++i) ?: return CliRequest.Error("--allow requires RULE[:PATH]")
                    } else {
                        arg.substringAfter("=")
                    }
                    val ruleName = value.substringBefore(":")
                    if (ruleName !in RuleRegistry.byName) {
                        return CliRequest.Error("no rule is named $ruleName")
                    }
                    val normalized = if (":" in value) {
                        "$ruleName:${normalizeDisplayPath(value.substringAfter(":"))}"
                    } else {
                        ruleName
                    }
                    allowed.add(normalized)
                }
                else -> return CliRequest.Error("unknown option $arg")
            }
            i++
        }
        return CliRequest.Run(
            CliOptions(
                profile = profile,
                selectedRules = rules,
                allowed = allowed,
                jsonOutput = json,
                targets = targets.ifEmpty { listOf(".") },
            ),
        )
    }

    fun run(args: List<String>, out: PrintWriter, err: PrintWriter, workingDir: Path = Path.of("").toAbsolutePath()): Int {
        return when (val req = parseArgs(args)) {
            is CliRequest.Help -> {
                out.println(USAGE)
                out.println()
                out.println("Finds security, reliability, and lifecycle bugs in Kotlin that kotlinc, detekt, and Android Lint miss.")
                out.println()
                out.println("  --profile NAME       service (default), mobile, native-module, library, cli")
                out.println("  --rule NAME          run only the named rule, on or off by default (repeatable)")
                out.println("  --allow RULE[:PATH]  suppress a rule globally or for one file")
                out.println("  --json               emit machine-readable JSON output")
                out.println("  --list-rules         print all ${RuleRegistry.all.size} rules and their profiles")
                out.println("  --version            print the analyzer version")
                out.println("  --help               show this message")
                out.println()
                out.println("Inline exception: // coding-kit: allow[RULE] -- the reason")
                out.println("Exit codes: 0 clean, 1 findings, 2 usage, parse, or I/O error.")
                out.flush()
                0
            }
            is CliRequest.Version -> {
                out.println("coding-kit-kotlin ${RuleRegistry.VERSION}")
                out.flush()
                0
            }
            is CliRequest.ListRules -> {
                for (rule in RuleRegistry.all) {
                    val profiles = rule.profiles.joinToString(",") { it.cliName }.ifEmpty { "off by default" }
                    out.println("${rule.name} [$profiles]: ${rule.summary}")
                }
                out.flush()
                0
            }
            is CliRequest.Error -> {
                err.println(USAGE)
                err.println("coding-kit-kotlin: ${req.message}")
                err.flush()
                2
            }
            is CliRequest.Run -> execute(req.options, out, err, workingDir)
        }
    }

    private fun execute(options: CliOptions, out: PrintWriter, err: PrintWriter, workingDir: Path): Int {
        val activeRules = if (options.selectedRules.isNotEmpty()) {
            options.selectedRules.map { RuleRegistry.byName.getValue(it) }
        } else {
            RuleRegistry.forProfile(options.profile)
        }

        val unreadable = mutableListOf<String>()
        val files = linkedMapOf<Path, DiscoveredFile>()
        for (target in options.targets) {
            val resolved = workingDir.resolve(target).normalize()
            try {
                for (item in discoverKotlinFiles(resolved, workingDir)) {
                    files[item.filePath] = item
                }
            } catch (ex: IOException) {
                unreadable.add(ex.message ?: "$target: unreadable")
            }
        }

        val allFindings = mutableListOf<Finding>()
        for (item in files.values.sortedBy(DiscoveredFile::displayPath)) {
            val source = try {
                KotlinSource.read(item.filePath, item.displayPath, item.relativeToTarget)
            } catch (ex: IOException) {
                unreadable.add("${item.displayPath}: ${ex.message}")
                continue
            }
            if (source.syntaxErrors.isNotEmpty()) {
                for (syntaxErr in source.syntaxErrors) {
                    allFindings.add(Finding(source.path, syntaxErr.line, syntaxErr.column, "parse-error", syntaxErr.message))
                }
                unreadable.add("${source.path}: syntax error, so no rule read this file")
                continue
            }
            allFindings.addAll(Analyzer.analyze(source, activeRules, options.allowed, options.profile))
        }

        allFindings.sort()
        if (options.jsonOutput) {
            out.println(formatJson(options.profile, allFindings))
        } else {
            for (f in allFindings) {
                out.println("${f.path}:${f.line}:${f.column}: ${f.rule}: ${f.message}")
            }
        }
        out.flush()

        for (why in unreadable) {
            err.println("coding-kit-kotlin: $why")
        }
        err.flush()

        return when {
            unreadable.isNotEmpty() -> 2
            allFindings.isNotEmpty() -> 1
            else -> 0
        }
    }

    fun formatJson(profile: Profile, findings: List<Finding>): String {
        val sb = StringBuilder()
        sb.append("{\"profile\":\"").append(escapeJson(profile.cliName)).append("\",\"findings\":[")
        for ((idx, f) in findings.withIndex()) {
            if (idx > 0) sb.append(',')
            sb.append("{\"path\":\"").append(escapeJson(f.path)).append('"')
            sb.append(",\"line\":").append(f.line)
            sb.append(",\"column\":").append(f.column)
            sb.append(",\"rule\":\"").append(escapeJson(f.rule)).append('"')
            sb.append(",\"message\":\"").append(escapeJson(f.message)).append("\"}")
        }
        sb.append("]}")
        return sb.toString()
    }

    private fun escapeJson(text: String): String = buildString(text.length + 8) {
        for (ch in text) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> if (ch.code < 0x20) {
                    append("\\u").append(ch.code.toString(16).padStart(4, '0'))
                } else {
                    append(ch)
                }
            }
        }
    }
}
