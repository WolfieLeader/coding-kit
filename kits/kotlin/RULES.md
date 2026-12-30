# Kotlin rules

Each check of [`opengrep/request-input.yaml`](opengrep/request-input.yaml): its [severity](../README.md#severity), why it exists, what it reports, and what to write instead. [Rules of other tools](#rules-of-other-tools) (`kotlinc`, `detekt`, `ktlint`, Android Lint, and `coding-kit-kotlin`) are summarized at the end.

`go test ./kits/kotlin/` runs every example below against Opengrep `2.2.0` and fails unless every bad example triggers its own rule alone and every good example stays silent.

## sql-text

**Severity:** 🔴 Critical

Interpolating or concatenating values into SQL text allows an attacker to change query structure, read unrelated tables, or delete rows. Pass a static SQL literal and bind parameters via `PreparedStatement`, Exposed, SQLDelight, or Room `@Query`.

❌ Value interpolated into SQL text:

```kotlin
fun remove(stmt: java.sql.Statement, name: String) {
    val sql = "DELETE FROM users WHERE name = '$name'"
    stmt.execute(sql)
}
```

❌ Value concatenated into a JDBC query:

```kotlin
fun sorted(jdbcTemplate: Any, order: String) {
    val sql = "SELECT id FROM users ORDER BY " + order
    jdbcTemplate.queryForList(sql)
}
```

✅ Static SQL literal with bound parameter:

```kotlin
fun remove(conn: java.sql.Connection, name: String) {
    val ps = conn.prepareStatement("DELETE FROM users WHERE name = ?")
    ps.setString(1, name)
    ps.executeUpdate()
}
```

✅ Column name chosen from an allowlist map:

```kotlin
val ALLOWED_SORT = mapOf("name" to "name", "created" to "created_at")

fun sorted(conn: java.sql.Connection, key: String) {
    val col = ALLOWED_SORT[key] ?: "id"
    conn.prepareStatement("SELECT id FROM users ORDER BY $col")
}
```

## shell-text

**Severity:** 🔴 Critical

Passing an interpolated or concatenated string to `sh -c` or `Runtime.getRuntime().exec(String)` turns untrusted input into OS commands. Execute the target binary directly with `ProcessBuilder` and pass `--` before dynamic arguments.

❌ Dynamic script executed through `sh -c`:

```kotlin
fun list(dir: String) {
    ProcessBuilder("sh", "-c", "ls $dir").start()
}
```

❌ Concatenated command string passed to `Runtime.exec`:

```kotlin
fun search(pattern: String) {
    Runtime.getRuntime().exec("grep " + pattern)
}
```

✅ Direct binary execution with `--` separating arguments:

```kotlin
fun list(dir: String) {
    ProcessBuilder("ls", "--", dir).start()
}
```

## outbound-url

**Severity:** 🟠 High

Letting request input choose the destination URL of an outbound HTTP client exposes internal services and cloud metadata endpoints. Keep the origin fixed in code or verify the parsed host against an allowlist first.

❌ Ktor request parameter passed straight to `httpClient.get`:

```kotlin
suspend fun proxy(call: Any, httpClient: Any) {
    val target = call.parameters["url"] ?: return
    httpClient.get(target)
}
```

❌ Spring `@RequestParam` passed to `client.get`:

```kotlin
fun proxy(@RequestParam target: String, client: Any) {
    client.get(target)
}
```

✅ Fixed origin with request input only in the path:

```kotlin
suspend fun fetchOrder(call: Any, httpClient: Any) {
    val id = call.parameters["id"] ?: return
    httpClient.get("https://api.example.com/orders/$id")
}
```

✅ Parsed host verified against an allowlist:

```kotlin
val ALLOWED_HOSTS = setOf("api.example.com")

suspend fun fetchPartner(call: Any, httpClient: Any) {
    val raw = call.parameters["url"] ?: return
    val uri = java.net.URI(raw)
    if (uri.host !in ALLOWED_HOSTS) return
    httpClient.get(uri)
}
```

## file-path

**Severity:** 🟠 High

Passing request input directly into `File` or `Files` lets `../` segments read or overwrite files outside the intended directory. Strip directory components with `File(name).name` / `Path.of(name).fileName` or verify `canonicalFile.startsWith(root.canonicalFile)`.

❌ Request parameter joined directly to a folder:

```kotlin
suspend fun readUpload(call: Any) {
    val name = call.parameters["file"] ?: return
    java.io.File("/srv/uploads", name).readText()
}
```

✅ Filename stripped with `File(name).name`:

```kotlin
suspend fun readUpload(call: Any) {
    val name = call.parameters["file"] ?: return
    val safeName = java.io.File(name).name
    java.io.File("/srv/uploads", safeName).readText()
}
```

✅ Canonical path verified inside root:

```kotlin
suspend fun readChecked(call: Any, root: java.io.File) {
    val name = call.parameters["file"] ?: return
    val resolved = java.io.File(root, name).canonicalFile
    if (!resolved.startsWith(root.canonicalFile)) return
    java.nio.file.Files.readString(resolved.toPath())
}
```

## tls-verify

**Severity:** 🔴 Critical

Disabling TLS certificate or hostname verification lets any network attacker intercept or tamper with requests. Trust private certificate authorities via a `KeyStore` and `TrustManagerFactory` instead.

❌ Always-true `HostnameVerifier`:

```kotlin
fun insecureVerifier(): javax.net.ssl.HostnameVerifier =
    javax.net.ssl.HostnameVerifier { _, _ -> true }
```

❌ Empty `X509TrustManager.checkServerTrusted`:

```kotlin
fun insecureTrustManager(): javax.net.ssl.X509TrustManager =
    object : javax.net.ssl.X509TrustManager {
        override fun checkClientTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
        override fun checkServerTrusted(chain: Array<java.security.cert.X509Certificate>, authType: String) {}
        override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
    }
```

✅ Default hostname verification preserved:

```kotlin
fun strictVerifier(): javax.net.ssl.HostnameVerifier =
    javax.net.ssl.HostnameVerifier { host, session ->
        javax.net.ssl.HttpsURLConnection.getDefaultHostnameVerifier().verify(host, session)
    }
```

## outbound-deadline

**Severity:** 🟠 High

An outbound HTTP client without an explicit timeout can hold coroutines, threads, and sockets open indefinitely on a stalled peer. Set `callTimeout` on OkHttp, install `HttpTimeout` on Ktor `HttpClient`, or configure `connectTimeout` on `java.net.http.HttpClient`.

❌ Default `OkHttpClient()` (sets `callTimeout = 0`, unbounded):

```kotlin
fun buildClient(): Any = OkHttpClient()
```

❌ Ktor `HttpClient` without `install(HttpTimeout)`:

```kotlin
fun buildKtor(): Any = HttpClient(CIO) {
    expectSuccess = true
}
```

✅ OkHttp client with explicit `callTimeout`:

```kotlin
fun buildClient(): Any = OkHttpClient.Builder()
    .connectTimeout(java.time.Duration.ofSeconds(5))
    .callTimeout(java.time.Duration.ofSeconds(15))
    .build()
```

✅ Ktor `HttpClient` with `HttpTimeout` installed:

```kotlin
fun buildKtor(): Any = HttpClient(CIO) {
    install(HttpTimeout) {
        requestTimeoutMillis = 10_000
        connectTimeoutMillis = 3_000
    }
}
```

## Rules of other tools

- **Kotlin `2.5.0` compiler:** `-Werror`, `-Xreturn-value-checker=full` (owns `check-answer`), `-Xconsistent-data-class-copy-visibility`, `-Xjsr305=strict`, and `explicitApi()` (`library`). See [`LINTERS.md`](LINTERS.md).
- **`detekt 2.0.0-alpha.8`:** All 238 built-in rules decided in [`detekt.yaml`](detekt.yaml) and explained in [`LINTERS.md`](LINTERS.md).
- **`ktlint 2.0.0`:** Formatting-only `.editorconfig` rendered per profile.
- **Android Lint (`AGP 9.5.3` / `lint-checks 32.5.3`):** 31 security, correctness, and lifecycle issue IDs decided in [`android-lint.yaml`](android-lint.yaml) for `mobile` and `native-module`.
- **Custom Kotlin PSI analyzers (`coding-kit-kotlin`):** 34 invariant and mobile/native-module rules documented in [`analyzers/docs/README.md`](analyzers/docs/README.md).
  - **`token-check` limit:** a value computed between the decode and the signature check, as in `val x = grant(jwt.subject)`, isn't reported. It looks the same as the key lookup `val verifier = verifierFor(jwt.issuer)`, so do nothing with side effects there. See [`token-check`](analyzers/docs/token-check.md).
