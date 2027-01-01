package dev.codingkit.kotlin

import org.jetbrains.kotlin.cli.common.environment.setIdeaIoUseFallback
import org.jetbrains.kotlin.com.intellij.core.CoreApplicationEnvironment
import org.jetbrains.kotlin.com.intellij.core.CoreProjectEnvironment
import org.jetbrains.kotlin.com.intellij.openapi.Disposable
import org.jetbrains.kotlin.com.intellij.openapi.util.Disposer
import org.jetbrains.kotlin.com.intellij.psi.PsiComment
import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.com.intellij.psi.PsiErrorElement
import org.jetbrains.kotlin.com.intellij.psi.PsiFileFactory
import org.jetbrains.kotlin.com.intellij.psi.util.PsiTreeUtil
import org.jetbrains.kotlin.idea.KotlinFileType
import org.jetbrains.kotlin.idea.KotlinLanguage
import org.jetbrains.kotlin.parsing.KotlinParserDefinition
import org.jetbrains.kotlin.psi.KtFile
import org.jetbrains.kotlin.psi.KtNamedFunction
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.extension
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile

enum class Profile(val cliName: String) {
    SERVICE("service"),
    MOBILE("mobile"),
    NATIVE_MODULE("native-module"),
    LIBRARY("library"),
    CLI("cli"),
    ;

    companion object {
        fun parse(raw: String): Profile? = entries.firstOrNull { it.cliName == raw.lowercase() }
    }
}

data class Report(
    val line: Int,
    val column: Int,
    val message: String,
) : Comparable<Report> {
    override fun compareTo(other: Report): Int =
        compareValuesBy(this, other, Report::line, Report::column, Report::message)
}

data class Finding(
    val path: String,
    val line: Int,
    val column: Int,
    val rule: String,
    val message: String,
) : Comparable<Finding> {
    override fun compareTo(other: Finding): Int =
        compareValuesBy(this, other, Finding::path, Finding::line, Finding::column, Finding::rule, Finding::message)
}

data class AllowDirective(
    val line: Int,
    val column: Int,
    val rule: String?,
    val hasReason: Boolean,
    val covers: IntRange,
)

data class RuleSpec(
    val name: String,
    val summary: String,
    /** The profiles that run it. A rule without one is off by default, and `--rule` runs it. */
    val profiles: Set<Profile>,
    val check: (KotlinSource) -> List<Report>,
)

data class DiscoveredFile(
    val filePath: Path,
    val displayPath: String,
    val relativeToTarget: String,
)

object KotlinPsiParser {
    private val disposable: Disposable = Disposer.newDisposable("coding-kit-kotlin")
    private val psiFileFactory: PsiFileFactory by lazy {
        System.setProperty("ide.can.use.coroutines.fork", "false")
        if (System.getProperty("idea.home.path").isNullOrBlank()) {
            val home = Files.createTempDirectory("coding-kit-kotlin-psi").toFile()
            home.deleteOnExit()
            System.setProperty("idea.home.path", home.absolutePath)
        }
        setIdeaIoUseFallback()
        val appEnv = CoreApplicationEnvironment(disposable)
        appEnv.registerFileType(KotlinFileType.INSTANCE, "kt")
        appEnv.registerFileType(KotlinFileType.INSTANCE, "kts")
        appEnv.registerParserDefinition(KotlinParserDefinition())
        val projectEnv = CoreProjectEnvironment(disposable, appEnv)
        PsiFileFactory.getInstance(projectEnv.project)
    }

    fun parse(path: String, text: String): KtFile {
        val normalized = text.replace("\r\n", "\n")
        val psiFile = psiFileFactory.createFileFromText(path, KotlinLanguage.INSTANCE, normalized)
        return checkNotNull(psiFile as? KtFile) { "Failed to parse Kotlin PSI for $path" }
    }
}

class KotlinSource(
    val path: String,
    val text: String,
    val ktFile: KtFile,
    val imports: Map<String, String>,
    val allows: List<AllowDirective>,
    val isTest: Boolean,
    /** Whether only Kotlin/Native or Kotlin/JS compiles this file, so that it may need casts such as `as NSString`. */
    val isInterop: Boolean,
    val syntaxErrors: List<Report>,
) {
    private val lineStarts: IntArray = computeLineStarts(text)

    val scopes: List<AnalysisScope> by lazy { ktFile.analysisScopes() }

    internal val facts: FileFacts by lazy { FileFacts(ktFile) }

    fun lineAndColumn(offset: Int): Pair<Int, Int> {
        val clamped = offset.coerceIn(0, text.length)
        var lo = 0
        var hi = lineStarts.lastIndex
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (lineStarts[mid] <= clamped) {
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        val lineIndex = hi.coerceAtLeast(0)
        return (lineIndex + 1) to (clamped - lineStarts[lineIndex] + 1)
    }

    fun reportAt(element: PsiElement, message: String): Report {
        val (line, column) = lineAndColumn(element.textRange.startOffset)
        return Report(line, column, message)
    }

    fun resolveImport(simpleName: String): String = imports[simpleName] ?: simpleName

    companion object {
        private const val ALLOW_PREFIX = "// coding-kit: allow"

        fun parse(path: String, rawText: String, relativePath: String = path): KotlinSource {
            val withoutBom = rawText.removePrefix("\uFEFF").replace("\r\n", "\n")
            val ktFile = KotlinPsiParser.parse(path, withoutBom)
            val imports = buildMap {
                for (directive in ktFile.importDirectives) {
                    val fqName = directive.importedFqName?.asString() ?: continue
                    val alias = directive.aliasName ?: fqName.substringAfterLast('.')
                    put(alias, fqName)
                }
            }
            val lineStarts = computeLineStarts(withoutBom)
            val allows = parseAllows(withoutBom, ktFile, lineStarts)
            val syntaxErrors = PsiTreeUtil.findChildrenOfType(ktFile, PsiErrorElement::class.java)
                .map { err ->
                    val (line, col) = offsetToLineCol(lineStarts, err.textRange.startOffset)
                    Report(line, col, "syntax error: ${err.errorDescription}")
                }
                .distinctBy { it.line }
            val hasTestAnnotation = PsiTreeUtil.findChildrenOfType(ktFile, KtNamedFunction::class.java)
                .any { it.isTestFunction() }
            return KotlinSource(
                path = normalizeDisplayPath(path),
                text = withoutBom,
                ktFile = ktFile,
                imports = imports,
                allows = allows,
                isTest = isTestSource(relativePath, hasTestAnnotation),
                isInterop = isInteropPath(relativePath),
                syntaxErrors = syntaxErrors,
            )
        }

        fun read(
            path: Path,
            displayPath: String = normalizeDisplayPath(path.toString()),
            relativePath: String = displayPath,
        ): KotlinSource {
            val bytes = Files.readAllBytes(path)
            val text = String(bytes, StandardCharsets.UTF_8)
            return parse(displayPath, text, relativePath)
        }

        private fun parseAllows(text: String, ktFile: KtFile, lineStarts: IntArray): List<AllowDirective> {
            if (!text.contains(ALLOW_PREFIX)) return emptyList()
            val lines = text.split('\n')
            val comments = PsiTreeUtil.findChildrenOfType(ktFile, PsiComment::class.java)
            val aloneLines = mutableSetOf<Int>()
            val parsed = mutableListOf<Triple<Int, Int, String>>()
            for (comment in comments) {
                val commentText = comment.text
                if (!commentText.startsWith("//")) continue
                val startOffset = comment.textRange.startOffset
                val (line, col) = offsetToLineCol(lineStarts, startOffset)
                val prefixBeforeComment = lines.getOrElse(line - 1) { "" }.substring(0, (col - 1).coerceAtLeast(0))
                if (prefixBeforeComment.isBlank()) {
                    aloneLines.add(line)
                }
                val idx = commentText.indexOf(ALLOW_PREFIX)
                if (idx >= 0) {
                    parsed.add(Triple(line, col + idx, commentText.substring(idx + ALLOW_PREFIX.length)))
                }
            }
            return parsed.map { (line, col, rest) ->
                val (rule, afterBracket) = if (rest.startsWith("[")) {
                    val close = rest.indexOf(']')
                    if (close > 1) {
                        rest.substring(1, close).trim().ifEmpty { null } to rest.substring(close + 1)
                    } else {
                        null to ""
                    }
                } else {
                    null to ""
                }
                val hasReason = afterBracket.startsWith(" -- ") && afterBracket.substring(4).isNotBlank()
                val covers = if (line in aloneLines) {
                    var target = line + 1
                    while (target in aloneLines) {
                        target++
                    }
                    (line + 1)..target
                } else {
                    line..line
                }
                AllowDirective(line, col, rule, hasReason, covers)
            }
        }

        private fun offsetToLineCol(lineStarts: IntArray, offset: Int): Pair<Int, Int> {
            var lo = 0
            var hi = lineStarts.lastIndex
            while (lo <= hi) {
                val mid = (lo + hi) ushr 1
                if (lineStarts[mid] <= offset) lo = mid + 1 else hi = mid - 1
            }
            val idx = hi.coerceAtLeast(0)
            return (idx + 1) to (offset - lineStarts[idx] + 1)
        }
    }
}

private fun computeLineStarts(text: String): IntArray {
    val starts = mutableListOf(0)
    for (i in text.indices) {
        if (text[i] == '\n') {
            starts.add(i + 1)
        }
    }
    return starts.toIntArray()
}

fun normalizeDisplayPath(raw: String): String {
    val slashes = raw.replace('\\', '/')
    return slashes.removePrefix("./")
}

private val TEST_SOURCE_SET_DIRS = setOf(
    "test",
    "tests",
    "androidTest",
    "commonTest",
    "jvmTest",
    "androidUnitTest",
    "androidInstrumentedTest",
    "screenshotTest",
    "testFixtures",
)

/** Targets that never compile to JVM bytecode. */
private val INTEROP_TARGETS = setOf(
    "apple", "darwin", "ios", "macos", "tvos", "watchos", "linux", "mingw", "androidNative", "js", "wasmJs",
)
private val ARCHITECTURES = setOf("", "Arm32", "Arm32Hfp", "Arm64", "X64", "X86", "SimulatorArm64", "DeviceArm64")

/** The folders of a multiplatform module that keeps its code in `jvm/src` and `jvm/test`. */
private val PLATFORM_DIRS = INTEROP_TARGETS +
    setOf("common", "jvm", "nonJvm", "jvmAndPosix", "android", "desktop", "native", "posix", "nix", "windows", "web")
private val LANGUAGE_DIRS = setOf("kotlin", "java")

private fun directoriesOf(relativePath: String): List<String> =
    normalizeDisplayPath(relativePath).split('/').filter { it.isNotEmpty() }.dropLast(1)

/** `src/iosMain/kotlin` or `darwin/src`. The first source root decides: below it, a folder is a package. */
private fun isInteropPath(relativePath: String): Boolean {
    val dirs = directoriesOf(relativePath)
    val sourceSet = dirs.windowed(3).firstOrNull { (src, _, language) -> src == "src" && language in LANGUAGE_DIRS }?.get(1)
    if (sourceSet != null) {
        val target = sourceSet.removeSuffix("Main")
        return target != sourceSet && (INTEROP_TARGETS + setOf("native", "web")).any {
            target.startsWith(it) && target.removePrefix(it) in ARCHITECTURES
        }
    }
    val src = dirs.indexOf("src")
    val below = dirs.getOrNull(src + 1).orEmpty()
    return dirs.getOrNull(src - 1) in INTEROP_TARGETS && below != "main" && !below.endsWith("Main")
}

fun isTestPath(relativePath: String): Boolean {
    val dirs = directoriesOf(relativePath)
    if (dirs.zipWithNext().any { (a, b) -> a == "src" && b == "main" }) return false
    if (dirs.zipWithNext().any { (a, b) -> a == "src" && b in TEST_SOURCE_SET_DIRS }) return true
    if (dirs.firstOrNull() in TEST_SOURCE_SET_DIRS) return true
    // Paths start at the multiplatform module, so a `jvm/test` further down is a package.
    return dirs.firstOrNull() in PLATFORM_DIRS && dirs.getOrNull(1) == "test"
}

private fun isTestSource(relativePath: String, hasTestAnnotation: Boolean): Boolean {
    val normalized = normalizeDisplayPath(relativePath)
    val segments = normalized.split('/').filter { it.isNotEmpty() }
    val dirs = segments.dropLast(1)
    if (dirs.zipWithNext().any { (a, b) -> a == "src" && b == "main" }) return false
    if (isTestPath(relativePath)) return true
    val stem = segments.lastOrNull().orEmpty().removeSuffix(".kt").removeSuffix(".kts")
    val looksTestFileName = stem == "Test" || stem == "Tests" ||
        stem.endsWith("Test") || stem.endsWith("Tests") || stem.endsWith("Spec")
    return looksTestFileName && hasTestAnnotation
}

private val ALWAYS_SKIPPED_DIRS = setOf(".git", ".gradle", ".idea", "node_modules", "testdata")
private val GRADLE_MARKERS = setOf("build.gradle.kts", "build.gradle", "settings.gradle.kts", "settings.gradle")
private val PROJECT_MARKERS = GRADLE_MARKERS + ".git"
private val GRADLE_BUILD_OUTPUT_SUBDIRS = setOf("classes", "libs", "generated", "reports", "tmp", "intermediates")

private fun hasMarker(dir: Path, markers: Set<String>): Boolean = markers.any { Files.exists(dir.resolve(it)) }

/**
 * `src/main/resources`, or `resources` beside a build file. A `.kt` file in there is a template or test
 * data that no compiler reads. A package or a module can be named `resources` too, and holds real code.
 */
private fun isResourceRoot(dir: Path, parent: Path): Boolean {
    if (hasMarker(parent, GRADLE_MARKERS)) return !hasMarker(dir, GRADLE_MARKERS + "src")
    val sourceSet = parent.fileName?.toString().orEmpty()
    return parent.parent?.fileName?.toString() == "src" && (
        sourceSet in setOf("main", "test") || sourceSet.endsWith("Main") || sourceSet.endsWith("Test") ||
            LANGUAGE_DIRS.any { parent.resolve(it).isDirectory() }
        )
}

private fun isSkippedDirectory(dir: Path, scanRoot: Path): Boolean {
    val name = dir.fileName?.toString().orEmpty()
    if (name in ALWAYS_SKIPPED_DIRS || name.startsWith('.')) return true
    val parent = dir.parent ?: return false
    if (name == "resources") return isResourceRoot(dir, parent)
    if (name == "build") {
        // Never skip a Kotlin package directory inside src/ (e.g. src/main/kotlin/com/acme/build/).
        val relParts = if (dir.startsWith(scanRoot)) scanRoot.relativize(dir).map(Path::toString) else emptyList()
        if ("src" in relParts) return false
        val hasGradleSibling = hasMarker(parent, GRADLE_MARKERS)
        val hasOutputSubdir = GRADLE_BUILD_OUTPUT_SUBDIRS.any { Files.isDirectory(dir.resolve(it)) }
        return hasGradleSibling || hasOutputSubdir
    }
    if (name == "target") {
        val relParts = if (dir.startsWith(scanRoot)) scanRoot.relativize(dir).map(Path::toString) else emptyList()
        if ("src" in relParts) return false
        return Files.exists(parent.resolve("pom.xml")) || Files.exists(parent.resolve("Cargo.toml"))
    }
    return false
}

private fun foldersInModule(folder: Path): Sequence<Path> =
    generateSequence(folder) { it.parent }.takeWhile { !hasMarker(it, PROJECT_MARKERS) }

/** The module that keeps [folder] below a platform folder such as `jvm`, which stands beside the build file. */
private fun platformModule(folder: Path): Path? = foldersInModule(folder)
    .firstOrNull { dir -> dir.fileName?.toString() in PLATFORM_DIRS && dir.parent?.let { hasMarker(it, GRADLE_MARKERS) } == true }
    ?.parent

/**
 * The folder that paths are classified from: [folder], or the parent of `src` when [folder] is inside
 * a source set, so that scanning `src/test` still reads test code. For a multiplatform module's
 * `jvm/test`, it is the module. The search stops at the project's own root: a checkout in
 * `~/src/test/project` is not test code.
 */
private fun classificationRoot(folder: Path): Path {
    platformModule(folder)?.let { return it }
    val sourceSet = foldersInModule(folder)
        .takeWhile { dir -> !dir.resolve("src").isDirectory() }
        .firstOrNull { it.parent?.fileName?.toString() == "src" }
    return sourceSet?.parent?.parent ?: folder
}

fun discoverKotlinFiles(target: Path, workingDir: Path = Path.of("").toAbsolutePath()): List<DiscoveredFile> {
    if (!Files.exists(target)) {
        throw IOException("$target: no such file or folder")
    }
    val absTarget = target.toAbsolutePath().normalize()
    val realRoot = absTarget.toRealPath()
    val absWork = workingDir.toAbsolutePath().normalize()
    fun displayFor(p: Path): String {
        val norm = p.toAbsolutePath().normalize()
        val rel = if (norm.startsWith(absWork)) absWork.relativize(norm) else norm
        return normalizeDisplayPath(rel.toString())
    }
    if (absTarget.isRegularFile()) {
        return listOf(DiscoveredFile(absTarget, displayFor(absTarget), classificationRoot(absTarget.parent).relativize(absTarget).toString()))
    }
    if (!absTarget.isDirectory()) {
        throw IOException("$target: not a regular file or folder")
    }
    val root = classificationRoot(absTarget)
    val found = mutableListOf<DiscoveredFile>()
    val visitedDirs = mutableSetOf(realRoot)
    val visitedFiles = mutableSetOf<Path>()
    val stack = ArrayDeque<Path>()
    stack.add(absTarget)
    while (stack.isNotEmpty()) {
        val dir = stack.removeLast()
        val dirRoot = platformModule(dir) ?: root
        Files.list(dir).use { stream ->
            val entries = stream.sorted().toList()
            for (entry in entries) {
                val realEntry = runCatching { entry.toRealPath() }.getOrNull() ?: continue
                if (!realEntry.startsWith(realRoot)) continue
                if (entry.isDirectory()) {
                    if (!isSkippedDirectory(entry, absTarget) && visitedDirs.add(realEntry)) {
                        stack.add(entry)
                    }
                } else if (entry.isRegularFile() && entry.extension == "kt" && visitedFiles.add(realEntry)) {
                    val relToTarget = dirRoot.relativize(entry).toString()
                    found.add(DiscoveredFile(entry, displayFor(entry), relToTarget))
                }
            }
        }
    }
    found.sortBy(DiscoveredFile::displayPath)
    if (found.isEmpty()) {
        throw IOException("$target: no Kotlin file in it")
    }
    return found
}
