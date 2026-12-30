# Changelog

All notable changes to the Swift kit are documented in this file. The analyzers, `coding-kit-swift`, have [their own changelog](analyzers/CHANGELOG.md).

## 0.6.0

- Initial release targeting Swift `6.4.4` (`swift-6.4.4-RELEASE`), `swift-syntax 604.0.0`, `swift-format 604.0.0`, SwiftLint `0.65.1`, Opengrep `v2.2.0`, and OSV-Scanner `v2.8.1`.
- Rendered 5 deterministic profiles (`service`, `mobile`, `native-module`, `library`, `cli`) plus `LINTERS.md` and `STACK.md` from YAML decision sources via `kits/swift/cmd/render`.
- Decided all 256 SwiftLint `0.65.1` rules explicitly with zero SourceKit dependency in default profiles and formatting-only `swift-format.json` (all 43 lint rules disabled).
- Added 6 Opengrep `2.2.0` taint and pattern checks (`sql-text`, `shell-text`, `outbound-url`, `file-path`, `tls-verify`, `outbound-deadline`) with tested fixtures and `RULES.md` examples.
- Added `coding-kit-swift` (`SwiftSyntax 604.0.0`) with 35 rules: 15 core invariant rules, 16 server invariant rules, and 4 mobile/native-module rules (`mobile-insecure-storage`, `mobile-keychain-accessibility`, `native-bridge-sync-blocking`, `native-bridge-ui-thread`).
- Added `scripts/install-swift.sh` with verified SHA-256 checksums for `swift-6.4.4-RELEASE` and `scripts/check-apple-config.ts` for `Info.plist` ATS and `PrivacyInfo.xcprivacy` checks.
