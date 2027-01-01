# bounded-read

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

A tiny compressed payload can expand to gigabytes (zip/gzip bomb), and an unbounded HTTP body read can exhaust heap memory. Enforce an explicit byte limit before reading. An `inputStream` passes only when its declaration shows a child process (`ProcessBuilder(…)` or `Runtime.getRuntime().exec(…)`), a resource of the classpath, or an upload that Spring limits (`file: MultipartFile`). A `Part` of a servlet is reported, because `@MultipartConfig` has no limit until you set `maxFileSize`. The limit must apply to the stream that is read: `names.take(3)` or a page limit nearby bounds nothing. A comparison must prove an upper bound where the read runs: `if (length > MAX_BYTES) return` does, but `if (length < MAX_BYTES) return` and `if (strict && length > MAX_BYTES) return` don't.

❌ Unbounded `GZIPInputStream.readBytes()`:

```kotlin
package demo
import java.io.InputStream
import java.util.zip.GZIPInputStream
fun unpack(raw: InputStream): ByteArray = GZIPInputStream(raw).readBytes()
```

✅ Explicit byte limit with `readNBytes`:

```kotlin
package demo
import java.io.InputStream
import java.util.zip.GZIPInputStream
fun unpack(raw: InputStream, maxBytes: Int): ByteArray = GZIPInputStream(raw).readNBytes(maxBytes)
```
