# Kotlin analyzer rules

All **34** custom rules implemented by [`coding-kit-kotlin`](../README.md). Each page explains why the rule exists and includes bad and good Kotlin examples verified by `DocsTest`.

> Note: `check-answer` is intentionally omitted here because `kotlinc 2.5.0 -Xreturn-value-checker=full` owns unused return value checking natively.

## Core (all 5 profiles)

| Rule | Severity | In one line |
| --- | --- | --- |
| [`invisible-characters`](invisible-characters.md) | 🟠 High | Rejects invisible Unicode characters, BiDi overrides, and hidden tags in source. |
| [`bounded-read`](bounded-read.md) | 🟠 High | Enforces an explicit byte limit before reading compressed streams or HTTP bodies. |
| [`cipher-nonce`](cipher-nonce.md) | 🔴 Critical | Rejects fixed, zeroed, or repeated nonces/IVs passed to AEAD or stream ciphers. |
| [`fail-open`](fail-open.md) | 🔴 Critical | Rejects auth, permission, or verification checks that return `true` or continue on error. |
| [`failable-tests`](failable-tests.md) | 🟡 Medium | Rejects `@Test` functions that assert nothing or only compare constants. |
| [`guessable-token`](guessable-token.md) | 🟠 High | Requires `SecureRandom` instead of `kotlin.random.Random` or `java.util.Random` for secrets. |
| [`password-hash`](password-hash.md) | 🔴 Critical | Rejects fast digests (`SHA-256`, `SHA-512`, `MD5`) for passwords; use Argon2id, scrypt, bcrypt, or PBKDF2. |
| [`plain-http`](plain-http.md) | 🟠 High | Rejects outbound `http://` and `ws://` calls to external hosts. |
| [`safe-logs`](safe-logs.md) | 🟠 High | Keeps secrets, password hashes, raw headers, raw URL queries, and `System.getenv()` out of logs. |
| [`secret-compare`](secret-compare.md) | 🟠 High | Requires constant-time comparison (`MessageDigest.isEqual`) for secrets and signatures. |
| [`telemetry-keys`](telemetry-keys.md) | 🟡 Medium | Keeps PII off tracing spans and high-cardinality entity IDs out of metric labels and names. |
| [`test-clock`](test-clock.md) | ⚪ Low | Rejects real-time sleeps in tests outside `runTest` virtual time or bounded polling loops. |
| [`token-check`](token-check.md) | 🔴 Critical | Requires signature verification on JWT decodes and an `exp` claim when signing JWTs. |
| [`weak-crypto`](weak-crypto.md) | 🔴 Critical | Rejects `MD5`, `SHA-1`, `DES`, `RC4`, and `ECB` / bare `"AES"` cipher transforms. |

## Server (`service`; `select-columns` also runs in `mobile`)

| Rule | Severity | In one line |
| --- | --- | --- |
| [`code-from-input`](code-from-input.md) | 🔴 Critical | Blocks request input flowing into `Class.forName`, `ScriptEngine.eval`, or expression compilers. |
| [`error-text`](error-text.md) | 🟡 Medium | Keeps internal exception messages and stack traces out of HTTP responses. |
| [`known-origin`](known-origin.md) | 🟠 High | Rejects bypassable `endsWith`/`startsWith`/`contains` origin checks and credentialed `anyHost()`. |
| [`own-address`](own-address.md) | 🟠 High | Prevents building password-reset or callback URLs from the request `Host` header. |
| [`pooled-session`](pooled-session.md) | 🟠 High | Rejects session-scoped `SET`, advisory locks, `LISTEN`, and un-dropped temp tables on pooled connections. |
| [`redirect-target`](redirect-target.md) | 🟠 High | Prevents open redirects from unvalidated request parameters. |
| [`secret-answer`](secret-answer.md) | 🔴 Critical | Rejects returning passwords, password hashes, or bare secrets in HTTP responses. |
| [`select-columns`](select-columns.md) | 🟡 Medium | Rejects `SELECT *`, `SELECT t.*`, and `RETURNING *` in JDBC, Exposed, and a `@Query` without a typed row. |
| [`server-html`](server-html.md) | 🟠 High | Rejects unescaped dynamic HTML responses and `kotlinx.html` `unsafe { ... }` blocks. |
| [`session-cookie`](session-cookie.md) | 🟠 High | Requires `httpOnly = true`, `secure = true`, and safe `SameSite` on session cookies. |
| [`shared-cache`](shared-cache.md) | 🟠 High | Rejects `Cache-Control: public` or non-zero `s-maxage` on authenticated or cookie-setting responses. |
| [`stale-write`](stale-write.md) | 🟠 High | Flags read-modify-write `UPDATE` sequences without atomic SQL arithmetic, `FOR UPDATE`, or CAS. |
| [`stop-signal`](stop-signal.md) | 🟡 Medium | Requires handling `SIGTERM` alongside `SIGINT` for graceful container shutdown. |
| [`transaction-handle`](transaction-handle.md) | 🟠 High | Flags queries on the outer DB/pool handle inside a transaction block. |
| [`websocket-origin`](websocket-origin.md) | 🟠 High | Requires explicit `Origin` allowlist checks on WebSocket server routes. |
| [`write-needs-where`](write-needs-where.md) | 🔴 Critical | **Off by default.** Rejects `UPDATE` and `DELETE` SQL statements without a `WHERE` or `LIMIT` clause. |

## Mobile and Native Modules (`mobile` / `native-module`)

| Rule | Severity | In one line |
| --- | --- | --- |
| [`mobile-insecure-storage`](mobile-insecure-storage.md) | 🔴 Critical | Rejects storing secrets or tokens in plain `SharedPreferences` or unencrypted Jetpack `DataStore`. |
| [`android-runblocking-on-main`](android-runblocking-on-main.md) | 🟠 High | Rejects `runBlocking` in `Activity`, `Fragment`, `ViewModel`, `@Composable`, or main-thread callbacks. |
| [`native-bridge-sync-blocking`](native-bridge-sync-blocking.md) | 🟠 High | Rejects blocking I/O or `runBlocking` inside synchronous Expo `Function`, Nitro non-`Promise`, or `@ReactMethod(isBlockingSynchronousMethod = true)`. |
| [`native-bridge-activity-leak`](native-bridge-activity-leak.md) | 🟠 High | Rejects holding `Activity` or `ReactApplicationContext` in `companion object`, singleton `object`, or top-level fields. |
