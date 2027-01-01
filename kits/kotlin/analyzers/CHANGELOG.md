# Changelog

All notable changes to the Kotlin analyzers (`coding-kit-kotlin` in `kits/kotlin/analyzers`) are documented in this file. A tag `kits/kotlin/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

**`write-needs-where` is off by default now.** A scan with `--profile` alone no longer reports an `UPDATE` or `DELETE` without a `WHERE`. To keep the rule, add a second run with your own profile: `--profile service --rule write-needs-where`.

The first version that ran on public code: eight repositories with apps, servers, libraries and a CLI. Most reports of 0.6.0 were wrong there, and more than half of the wrong ones are gone. A report goes only where the code at hand proves it wrong, so some stay that a person can rule out by reading on.

### Changed
- **`write-needs-where` is off by default.** None of its 15 reports on those repositories was a forgotten `WHERE`, which looks the same in one file as a write to the whole table.
- **`select-columns` passes a `@Query` that returns a class,** because Room checks the columns against it, and the overrides of a migration: `migrate`, `onPostMigrate`, `onUpgrade` and `onDowngrade` of the types of Room, Flyway and SQLite. One that returns `Any`, a `Cursor`, a `Map`, `Flux<Row>` or `List<Record>` is still reported. **`write-needs-where`** leaves out the same overrides, and nothing for its name.
- **`test-clock` lets a test wait** when nothing can signal: a slow answer of a fake, a sampler, and a check that the test made before the wait too.
- **`bounded-read` passes an `inputStream`** whose declaration shows a child process, a resource of the classpath or a `MultipartFile` of Spring. A `Part` of a servlet has no limit by default, so it is reported.
- **`weak-crypto` passes RSA with OAEP,** which has `ECB` in its name, and recommends it for RSA with another padding.
- **`android-runblocking-on-main` passes the callbacks** that Firebase and Wear OS call on a background thread, such as `onMessageReceived`.
- **`safe-logs` passes what stands beside a secret,** such as `jwt.subject` and `card.last4`, and a mask hides only what it wraps.
- Fewer wrong reports in `error-text`, `fail-open`, `failable-tests`, `mobile-insecure-storage`, `native-bridge-activity-leak`, `native-bridge-sync-blocking`, `plain-http`, `secret-compare` and `telemetry-keys`.

### Fixed
- **`session-cookie` reported nearly every correct cookie** of Spring and the servlet API, and any whose `secure` comes from a setting. It reads builders, `apply { }`, later assignments and helpers of the same file now, and the sessions of Ktor, which it never saw. `SameSite.None` of http4k is reported, and so is `secure = false` or `httpOnly = false` beside a helper that the file doesn't show.
- **`redirect-target` reports a check that forgets the backslash** (`/\evil.example`) **or the control characters** (`/\t/evil.example`, where browsers drop the tab). The old message asked for a path with one leading slash, which isn't enough, so a path that passed 0.6.0 may need `next.none { it.isISOControl() }` too. It reads the body of a helper in the same file, and `"redirect:$next"`, `"redirect:/$next"`, `RedirectView`, `ResponseEntity…location()` and `headers.location` of Spring. A number, a `UUID`, an enum of the file and a builder with a literal scheme and host pass.
- **`own-address`** reads `@RequestHeader("Host")`, and **`shared-cache`** the typed `CacheControl` of Spring and Ktor and a computed `s-maxage`.
- **`transaction-handle`** reads your own helpers, callbacks with a name, and the pool under another name. Only the handle that opened the transaction counts.
- **`secret-compare`** reports a lookup in a list of secrets, and **`guessable-token`** reports `letters.random()` and `letters.shuffled()`.
- **The lists of secret names** match the other kits: `jwt`, `cvv`, `ssn`, `accesstoken`, `refreshtoken` and more were missing.

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. Built on `kotlin-compiler-embeddable 2.5.0`.

### Added
- **34 rules:** 14 core rules, 16 for servers (`mobile` runs `select-columns` and `write-needs-where` too), and 4 for mobile and native modules: `mobile-insecure-storage`, `android-runblocking-on-main`, `native-bridge-sync-blocking` and `native-bridge-activity-leak`.
- **Options:** `--profile`, `--rule`, `--allow`, `--json` and `--list-rules`, and exceptions in the code with a reason: `// coding-kit: allow[rule] -- reason`.
- **A `@Suppress` can't turn everything off:** `@Suppress("all")`, a whole rule set of detekt and a locked detekt rule are reported.
- **A file that doesn't parse fails the scan** with exit code `2`.
- **One JAR to download,** `coding-kit-kotlin-0.6.0.jar`, with its SHA-256 checksum in `SHA256SUMS`. It holds everything it needs, and runs with `java -jar` on Java 21 or later.
