# Changelog

## 0.1.0

- Initial release of `coding-kit-swift` built on `swift-syntax 604.0.0` and Swift 6.4.
- Implemented 15 core invariant rules, 16 server invariant rules (4 SQL rules shared with `mobile`), and 4 mobile/native-module rules (`mobile-insecure-storage`, `mobile-keychain-accessibility`, `native-bridge-sync-blocking`, `native-bridge-ui-thread`).
- Each rule reads the files its page names: outside tests, outside tests and migrations, tests only, or always.
- Added `--profile`, `--rule`, `--allow`, `--json`, `--list-rules`, and inline `// coding-kit: allow[rule] -- reason` exception validation.
