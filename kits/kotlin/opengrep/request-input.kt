package fixtures

import java.io.File
import java.io.FileInputStream
import java.net.Socket
import java.net.URI
import java.net.URL
import java.nio.file.Files
import java.nio.file.Path
import java.security.cert.X509Certificate
import java.time.Duration
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLEngine
import javax.net.ssl.X509ExtendedTrustManager
import javax.net.ssl.X509TrustManager

// --- sql-text ---

fun badSqlInterpolated(stmt: java.sql.Statement, name: String) {
    val sql = "DELETE FROM users WHERE name = '$name'"
    // ruleid: sql-text
    stmt.execute(sql)
}

fun badSqlConcat(jdbcTemplate: Any, order: String) {
    val sql = "SELECT id FROM users ORDER BY " + order
    // ruleid: sql-text
    jdbcTemplate.queryForList(sql)
}

fun badSqlRoomRaw(order: String) {
    val sql = "SELECT id FROM items ORDER BY $order"
    // ruleid: sql-text
    RoomRawQuery(sql)
}

fun badSqlTripleQuoted(conn: java.sql.Connection, name: String) {
    val sql = """
        SELECT id FROM users
        WHERE name = '$name'
    """.trimIndent()
    // ruleid: sql-text
    conn.prepareStatement(sql)
}

fun badSqlEscapedQuotes(conn: java.sql.Connection, name: String) {
    val sql = "SELECT \"id\" FROM users WHERE name = '$name'"
    // ruleid: sql-text
    conn.prepareStatement(sql)
}

fun badSqlFormat(conn: java.sql.Connection, name: String) {
    val sql = "SELECT id FROM users WHERE name = '%s'".format(name)
    // ruleid: sql-text
    conn.prepareStatement(sql)
}

// ruleid: sql-text
fun badSqlExprBody(stmt: java.sql.Statement, name: String) = stmt.execute("DELETE FROM users WHERE name = '$name'")

fun badSqlExposedBareExec(name: String) {
    // ruleid: sql-text
    exec("DELETE FROM users WHERE name = '$name'")
}

fun badSqlImplicitIt(ds: Any, name: String) {
    ds.use {
        // ruleid: sql-text
        it.prepareStatement("DELETE FROM users WHERE name = '$name'")
    }
}

fun badSqlShortReceiver(c: java.sql.Connection, name: String) {
    // ruleid: sql-text
    c.prepareStatement("DELETE FROM users WHERE name = '$name'")
}

fun badSqlQueryParamName(conn: java.sql.Connection, query: String) {
    // ruleid: sql-text
    conn.prepareStatement("SELECT id FROM items WHERE title = '$query'")
}

fun goodSqlParameterized(conn: java.sql.Connection, name: String) {
    // ok: sql-text
    val ps = conn.prepareStatement("DELETE FROM users WHERE name = ?")
    ps.setString(1, name)
    ps.executeUpdate()
}

val ALLOWED_SORT = mapOf("name" to "name", "created" to "created_at")

fun goodSqlAllowlisted(conn: java.sql.Connection, key: String) {
    val col = ALLOWED_SORT[key] ?: "id"
    // ok: sql-text
    conn.prepareStatement("SELECT id FROM users ORDER BY $col")
}

// --- shell-text ---

fun badShellProcessBuilder(dir: String) {
    // ruleid: shell-text
    ProcessBuilder("sh", "-c", "ls $dir").start()
}

fun badShellEscapedQuotes(dir: String) {
    // ruleid: shell-text
    ProcessBuilder("sh", "-c", "ls \"$dir\"").start()
}

fun badShellRuntimeExec(arg: String) {
    val cmd = "grep " + arg
    // ruleid: shell-text
    Runtime.getRuntime().exec(cmd)
}

fun badShellBareCmd(cmd: String) {
    // ruleid: shell-text
    Runtime.getRuntime().exec(cmd)
}

fun badShellRuntimeExecWithEnvDir(dir: String, cwd: File) {
    // ruleid: shell-text
    Runtime.getRuntime().exec("ls $dir", null, cwd)
}

fun badShellListVar(dir: String) {
    val args = listOf("sh", "-c", "ls $dir")
    // ruleid: shell-text
    ProcessBuilder(args).start()
}

fun goodDirectProcessBuilder(dir: String) {
    // ok: shell-text
    ProcessBuilder("ls", "--", dir).start()
}

fun goodDirectRuntimeExecArray(d: String) {
    // ok: shell-text
    Runtime.getRuntime().exec(arrayOf("ls", "--", "x$d"))
}

fun goodStaticShellCommand() {
    // ok: shell-text
    ProcessBuilder("sh", "-c", "uname -a").start()
}

fun badShellArrayVar(dir: String) {
    val args = arrayOf("sh", "-c", "ls $dir")
    // ruleid: shell-text
    Runtime.getRuntime().exec(args)
}

fun badShellRuntimeExecWithEnv(dir: String) {
    // ruleid: shell-text
    Runtime.getRuntime().exec(dir, arrayOf("PATH=/bin"))
}

fun goodDirectRuntimeExecArrayVar(d: String, cwd: File) {
    val a = arrayOf("ls", "--", d)
    // ok: shell-text
    Runtime.getRuntime().exec(a)
    // ok: shell-text
    Runtime.getRuntime().exec(a, null, cwd)
}

// --- outbound-url ---

suspend fun badSsrfKtor(call: Any, httpClient: Any) {
    val target = call.parameters["url"] ?: return
    // ruleid: outbound-url
    httpClient.get(target)
}

suspend fun badSsrfKtorDslUrl(call: Any, httpClient: Any) {
    val target = call.queryParameters["url"] ?: return
    // ruleid: outbound-url
    httpClient.get { url(target) }
}

suspend fun badSsrfUrlReadText(call: Any) {
    val target = call.queryParameters["url"] ?: return
    // ruleid: outbound-url
    URL(target).readText()
}

fun badSsrfSpring(@RequestParam target: String, client: Any) {
    // ruleid: outbound-url
    client.get(target)
}

fun badSsrfSpringNamedAnnotation(@RequestParam(name = "u") target: String, restTemplate: Any, webClient: Any) {
    // ruleid: outbound-url
    restTemplate.getForObject(target, String::class.java)
    // ruleid: outbound-url
    webClient.get().uri(target)
}

suspend fun goodSsrfFixedOrigin(call: Any, httpClient: Any) {
    val id = call.parameters["id"] ?: return
    // ok: outbound-url
    httpClient.get("https://api.example.com/orders/$id")
}

val ALLOWED_HOSTS = setOf("api.example.com")

suspend fun goodSsrfAllowlist(call: Any, httpClient: Any) {
    val raw = call.parameters["url"] ?: return
    val uri = URI(raw)
    if (uri.host !in ALLOWED_HOSTS) {
        return
    }
    // ok: outbound-url
    httpClient.get(uri)
}

suspend fun goodSsrfCacheNotHttp(call: Any, cache: Any) {
    val key = call.parameters["id"] ?: return
    // ok: outbound-url
    cache.get(key)
}

// ruleid: outbound-url
fun badSsrfSpringExprBody(@RequestParam u: String) = webClient.get().uri(u)

// ruleid: outbound-url
fun badSsrfSpringExprBodyNamed(@RequestHeader("X-Target") u: String): Any = restTemplate.getForObject(u, String::class.java)

// --- file-path ---

suspend fun badPathTraversalKtor(call: Any) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    File("/srv/uploads", name).readText()
}

suspend fun badPathTraversalFileVar(call: Any, root: File) {
    val name = call.parameters["file"] ?: return
    val f = File(root, name)
    // ruleid: file-path
    f.readText()
}

suspend fun badPathTraversalRespondFile(call: Any, root: File) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    call.respondFile(File(root, name))
}

suspend fun badPathTraversalResolve(call: Any, root: Path) {
    val name = call.parameters["file"] ?: return
    val p = root.resolve(name)
    // ruleid: file-path
    Files.readString(p)
}

suspend fun badPathTraversalWriteBytes(call: Any, root: File, data: ByteArray) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    File(root, name).writeBytes(data)
}

suspend fun badPathTraversalLogOnlyGuard(call: Any, root: File, logger: Any) {
    val name = call.parameters["file"] ?: return
    val resolved = File(root, name).canonicalFile
    if (!resolved.startsWith(root.canonicalFile)) {
        logger.warn("path outside root")
    }
    // ruleid: file-path
    Files.readString(resolved.toPath())
}

fun badPathTraversalSpring(@PathVariable name: String) {
    // ruleid: file-path
    FileInputStream(name)
}

// ruleid: file-path
fun badPathTraversalSpringExprBody(@PathVariable name: String) = File("/srv/uploads", name).readBytes()

suspend fun badPathTraversalUseLines(call: Any, root: File) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    File(root, name).useLines { it.count() }
}

suspend fun badPathTraversalCopyFrom(call: Any, root: File, out: File) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    File(root, name).copyTo(out)
}

suspend fun badPathTraversalCopyFromVar(call: Any, root: File, out: File) {
    val name = call.parameters["file"] ?: return
    val f = File(root, name)
    // ruleid: file-path
    f.copyTo(out, overwrite = true)
}

suspend fun badPathTraversalCopyInto(call: Any, root: File, upload: File) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    upload.copyTo(File(root, name))
}

suspend fun badPathTraversalDeleteRecursively(call: Any, root: File) {
    val name = call.parameters["file"] ?: return
    // ruleid: file-path
    File(root, name).deleteRecursively()
}

fun goodStreamCopyIsNotAPath(@RequestBody body: java.io.InputStream, out: java.io.OutputStream) {
    // ok: file-path
    body.copyTo(out)
}

suspend fun goodPathBasename(call: Any) {
    val name = call.parameters["file"] ?: return
    val safeName = File(name).name
    // ok: file-path
    File("/srv/uploads", safeName).readText()
}

suspend fun goodPathCanonicalCheck(call: Any, root: File) {
    val name = call.parameters["file"] ?: return
    val resolved = File(root, name).canonicalFile
    if (!resolved.startsWith(root.canonicalFile)) {
        return
    }
    // ok: file-path
    Files.readString(resolved.toPath())
}

// --- tls-verify ---

fun badHostnameVerifier(): HostnameVerifier {
    // ruleid: tls-verify
    return HostnameVerifier { _, _ -> true }
}

fun badDefaultHostnameVerifier() {
    // ruleid: tls-verify
    HttpsURLConnection.setDefaultHostnameVerifier { _, _ -> true }
}

fun badTrustManager(): X509TrustManager {
    // ruleid: tls-verify
    return object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }
}

// ruleid: tls-verify
class BadTrustAllClass : X509TrustManager {
    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) = Unit
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) = Unit
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

fun badExtendedTrustManager(): X509ExtendedTrustManager {
    // ruleid: tls-verify
    return object : X509ExtendedTrustManager() {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String, socket: Socket) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, socket: Socket) {}
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String, engine: SSLEngine) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, engine: SSLEngine) {}
        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }
}

// ruleid: tls-verify
object BadTrustAllObject : X509TrustManager {
    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

// ruleid: tls-verify
class BadExtendedSocketFirst : X509ExtendedTrustManager() {
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, socket: Socket) {}
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, engine: SSLEngine) {}
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

// ruleid: tls-verify
object BadExtendedObjectSocketOnly : X509ExtendedTrustManager() {
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String, socket: Socket) = Unit
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) = delegate.checkServerTrusted(chain, authType)
}

// ok: tls-verify
object GoodDelegatingTrustManager : X509TrustManager {
    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) = delegate.checkServerTrusted(chain, authType)
    override fun getAcceptedIssuers(): Array<X509Certificate> = delegate.acceptedIssuers
}

fun badNettyInsecure(): Any {
    // ruleid: tls-verify
    return InsecureTrustManagerFactory.INSTANCE
}

fun goodHostnameVerifier(): HostnameVerifier {
    // ok: tls-verify
    return HostnameVerifier { host, session ->
        HttpsURLConnection.getDefaultHostnameVerifier().verify(host, session)
    }
}

// --- outbound-deadline ---

fun badOkHttpDefault(): Any {
    // ruleid: outbound-deadline
    return OkHttpClient()
}

fun badOkHttpNoCallTimeout(): Any {
    // ruleid: outbound-deadline
    return OkHttpClient.Builder()
        .followRedirects(false)
        .build()
}

fun badKtorBare(): Any {
    // ruleid: outbound-deadline
    return HttpClient()
}

fun badKtorBareEngine(): Any {
    // ruleid: outbound-deadline
    return HttpClient(CIO)
}

fun badKtorNoTimeout(): Any {
    // ruleid: outbound-deadline
    return HttpClient(CIO) {
        expectSuccess = true
    }
}

fun badKtorDefaultEngineNoTimeout(): Any {
    // ruleid: outbound-deadline
    return HttpClient {
        expectSuccess = true
    }
}

fun badJdkNoTimeout(): Any {
    // ruleid: outbound-deadline
    return java.net.http.HttpClient.newHttpClient()
}

fun badOkHttpApplyReadTimeoutOnly(): Any {
    // ruleid: outbound-deadline
    return OkHttpClient.Builder().apply {
        readTimeout(Duration.ofSeconds(10))
    }.build()
}

fun goodOkHttpTimeout(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder()
        .connectTimeout(Duration.ofSeconds(5))
        .callTimeout(Duration.ofSeconds(15))
        .build()
}

fun goodOkHttpApplyTimeout(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder().apply {
        callTimeout(Duration.ofSeconds(10))
    }.build()
}

fun goodOkHttpConnectAndReadTimeout(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder()
        .connectTimeout(Duration.ofSeconds(5))
        .readTimeout(Duration.ofSeconds(10))
        .build()
}

fun goodKtorTimeout(): Any {
    // ok: outbound-deadline
    return HttpClient(CIO) {
        install(HttpTimeout) {
            requestTimeoutMillis = 10_000
            connectTimeoutMillis = 3_000
        }
    }
}

fun goodKtorMultiPluginTimeout(): Any {
    // ok: outbound-deadline
    return HttpClient(CIO) {
        install(ContentNegotiation) {
            json()
        }
        install(HttpTimeout) {
            requestTimeoutMillis = 10_000
            connectTimeoutMillis = 3_000
        }
    }
}

fun goodKtorDefaultEngineTimeout(): Any {
    // ok: outbound-deadline
    return HttpClient {
        install(HttpTimeout) {
            requestTimeoutMillis = 10_000
        }
    }
}

fun goodJdkTimeout(): Any {
    // ok: outbound-deadline
    return java.net.http.HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .build()
}

fun goodOkHttpApplyConnectAndRead(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder().apply {
        connectTimeout(Duration.ofSeconds(5))
        readTimeout(Duration.ofSeconds(10))
    }.build()
}

fun goodOkHttpApplyReadAndConnect(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder().apply {
        readTimeout(Duration.ofSeconds(10))
        connectTimeout(Duration.ofSeconds(5))
    }.build()
}

fun goodOkHttpConnectThenApplyRead(): Any {
    // ok: outbound-deadline
    return OkHttpClient.Builder().connectTimeout(Duration.ofSeconds(5)).apply {
        readTimeout(Duration.ofSeconds(10))
    }.build()
}

fun goodKtorThisInstall(): Any {
    // ok: outbound-deadline
    return HttpClient(CIO) {
        this.install(HttpTimeout) {
            requestTimeoutMillis = 10_000
        }
    }
}

fun goodKtorThisInstallBare(): Any {
    // ok: outbound-deadline
    return HttpClient {
        this.install(HttpTimeout)
    }
}
