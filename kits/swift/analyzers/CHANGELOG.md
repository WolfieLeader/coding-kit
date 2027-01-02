# Changelog

All notable changes to the Swift analyzers (`coding-kit-swift` in `kits/swift/analyzers`) are documented in this file. A tag `kits/swift/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## Unreleased

The first version that ran on public code: eight repositories with apps, servers and libraries. A report goes only where the code at hand proves it wrong, so some stay that a person can rule out by reading on.

### Changed
- **`weak-crypto`** passes `HMAC<Insecure.SHA1>`, which no attack on SHA-1 reaches, and which one-time codes ask for. It still reports MD5 and SHA-1 everywhere else, whatever the names around them say.
- **`failable-tests`** passes a test that only runs code, because it still fails when the code throws, traps, or no longer compiles. It reports an empty test, a check of a constant, and one that shows that its check is missing: a pause, a dropped error or comparison, a check in a comment, or an expectation that nobody waits for.
- **`test-clock`** passes a wait that shows that nothing changed, when the test made the same check right before it or read the old value there, and a wait of zero. A check for nothing, such as `#expect(queue.isEmpty)`, is still reported on its own.
- **`secret-compare`** also reads a file that imports SwiftUI, UIKit or another framework of an app, because an app can take connections too. It also reports a login code, and the text or the bytes of an HMAC.
- **`plain-http`** passes an address whose host is a name for this machine in the same file, such as `let host = "localhost"`, and the names of more XML namespaces. A host from a parameter, a setting or a server is still reported.
- **`safe-logs`** also reads `logger.warn` and a log function of your own, such as `appLog("...")`.
- **`session-cookie`** also reads the session cookie that Vapor makes, and the flags that a later line sets. **`write-needs-where`** also reads `.set(...).update()` of Fluent, and **`error-text`** an error text that has a name inside `.init(string:)`.

### Fixed
- **`redirect-target` took a check for slashes as proof,** and its page showed one as the good example. A browser reads `/\evil.example` as `//evil.example`. Compare with a list of your own paths, or with the start of one, such as `/orders/`. The report says so now.
- **Helpers of the same file were trusted by their name.** `redirect-target`, `known-origin`, `own-address` and `code-from-input` read the body of a helper such as `isLocalPath(next)` now, as if it stood at the call.
- False reports of `bounded-read` (`inflate(&stream, Z_NO_FLUSH)` of zlib), `secret-answer` (`csrfToken`), `write-needs-where` (`.delete()` on a relation, such as `user.$posts`), `transaction-handle` (the `$0` of an inner closure), and `mobile-keychain-accessibility` (a constant that Expo gives to JavaScript).

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. Built on `swift-syntax 604.0.0` with Swift `6.4.4`.

### Added
- **35 rules:** 15 core rules, 16 for servers (`mobile` runs 4 of them, for SQL), and 4 for mobile and native modules: `mobile-insecure-storage`, `mobile-keychain-accessibility`, `native-bridge-sync-blocking` and `native-bridge-ui-thread`.
- **Each rule reads the files its page names:** outside tests, outside tests and migrations, tests only, or always.
- **Options:** `--profile`, `--rule`, `--allow`, `--json` and `--list-rules`, and exceptions in the code with a reason: `// coding-kit: allow[rule] -- reason`.
- **Programs to download:** one for macOS 14 or later on Apple silicon, and one for Linux on x86-64, with their SHA-256 checksums in `SHA256SUMS`. Neither needs a Swift toolchain.
