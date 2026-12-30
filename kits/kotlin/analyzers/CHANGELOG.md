# Changelog

All notable changes to the Kotlin analyzers (`coding-kit-kotlin` in `kits/kotlin/analyzers`) are documented in this file. A tag `kits/kotlin/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. Built on `kotlin-compiler-embeddable 2.5.0`.

### Added
- **34 rules:** 14 core rules, 16 for servers (`mobile` runs `select-columns` and `write-needs-where` too), and 4 for mobile and native modules: `mobile-insecure-storage`, `android-runblocking-on-main`, `native-bridge-sync-blocking` and `native-bridge-activity-leak`.
- **Options:** `--profile`, `--rule`, `--allow`, `--json` and `--list-rules`, and exceptions in the code with a reason: `// coding-kit: allow[rule] -- reason`.
- **A `@Suppress` can't turn everything off:** `@Suppress("all")`, a whole rule set of detekt and a locked detekt rule are reported.
- **A file that doesn't parse fails the scan** with exit code `2`.
- **One JAR to download,** `coding-kit-kotlin-0.6.0.jar`, with its SHA-256 checksum in `SHA256SUMS`. It holds everything it needs, and runs with `java -jar` on Java 21 or later.
