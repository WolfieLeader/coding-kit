# Changelog

All notable changes to the Swift analyzers (`coding-kit-swift` in `kits/swift/analyzers`) are documented in this file. A tag `kits/swift/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

The first version that ran on public code: eight repositories with 5,789 files. The rules of 0.6.0 made 214 reports there, and 161 were wrong. Now they make 143, and 89 are wrong: 61 of the 99 of `test-clock`, and 28 of the other 44.

### Changed
- **`weak-crypto`** reports MD5 and SHA-1 where a name says that the hash guards something: in its statement, in the code around it, or where the file uses it, such as `password.md5`. A checksum, a cache key and `HMAC<Insecure.SHA1>` pass.
- **`failable-tests`** passes a test that only runs code, because it still fails when the code throws, traps, or no longer compiles. It reports an empty test, a check of a constant, and one that shows that its check is missing: a pause, a dropped error or comparison, a check in a comment, or an expectation that nobody waits for.
- **`test-clock`** passes a wait that shows that nothing came or that nothing changed, and a wait of zero.
- **`secret-compare`** reads a file of `mobile` and `native-module` only when it opens a listener: nobody else can time a comparison on the device of its owner. It also reports a login code, and the text or the bytes of an HMAC.
- **`plain-http`** passes an address whose whole host comes from a parameter or a setting, and the names of more XML namespaces. It follows the constants of the file to a host that they show.
- **`safe-logs`** also reads `logger.warn` and a log function of your own, such as `appLog("...")`.
- **`session-cookie`** also reads the session cookie that Vapor makes, and the flags that a later line sets. **`write-needs-where`** also reads `.set(...).update()` of Fluent, and **`error-text`** an error text that has a name inside `.init(string:)`.

### Fixed
- **`redirect-target` took a check for slashes as proof,** and its page showed one as the good example. A browser reads `/\evil.example` as `//evil.example`. Compare with a list of your own paths, or with the start of one, such as `/orders/`.
- False reports of `bounded-read` (`inflate(&stream, Z_NO_FLUSH)` of zlib), `secret-answer` (`csrfToken`), `write-needs-where` (`.delete()` on a relation, such as `user.$posts`), `transaction-handle` (the `$0` of an inner closure), and `mobile-keychain-accessibility` (a constant that Expo gives to JavaScript).

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. Built on `swift-syntax 604.0.0` with Swift `6.4.4`.

### Added
- **35 rules:** 15 core rules, 16 for servers (`mobile` runs 4 of them, for SQL), and 4 for mobile and native modules: `mobile-insecure-storage`, `mobile-keychain-accessibility`, `native-bridge-sync-blocking` and `native-bridge-ui-thread`.
- **Each rule reads the files its page names:** outside tests, outside tests and migrations, tests only, or always.
- **Options:** `--profile`, `--rule`, `--allow`, `--json` and `--list-rules`, and exceptions in the code with a reason: `// coding-kit: allow[rule] -- reason`.
- **Programs to download:** one for macOS 14 or later on Apple silicon, and one for Linux on x86-64, with their SHA-256 checksums in `SHA256SUMS`. Neither needs a Swift toolchain.
