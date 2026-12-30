# Changelog

All notable changes to the Swift analyzers (`coding-kit-swift` in `kits/swift/analyzers`) are documented in this file. A tag `kits/swift/analyzers/vX.Y.Z` releases the `## X.Y.Z` section.

## 0.6.0

**The first release.** Its number is the one of the other `coding-kit` packages. Built on `swift-syntax 604.0.0` with Swift `6.4.4`.

### Added
- **35 rules:** 15 core rules, 16 for servers (`mobile` runs 4 of them, for SQL), and 4 for mobile and native modules: `mobile-insecure-storage`, `mobile-keychain-accessibility`, `native-bridge-sync-blocking` and `native-bridge-ui-thread`.
- **Each rule reads the files its page names:** outside tests, outside tests and migrations, tests only, or always.
- **Options:** `--profile`, `--rule`, `--allow`, `--json` and `--list-rules`, and exceptions in the code with a reason: `// coding-kit: allow[rule] -- reason`.
- **Programs to download:** one for macOS 14 or later on Apple silicon, and one for Linux on x86-64, with their SHA-256 checksums in `SHA256SUMS`. Neither needs a Swift toolchain.
