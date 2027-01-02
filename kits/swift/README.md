# Swift kit

Targets Swift `6.4.4` (`swift-6.4.4-RELEASE`), `swift-syntax 604.0.0`, `swift-format 604.0.0` (bundled `swift format`), SwiftLint `0.65.1`, Opengrep `v2.3.0`, and OSV-Scanner `v2.8.1`.

| Path | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml) | Pinned Swift 6.4.4 toolchain and companion CLI versions (`tools.tsv` parity checked for shared tools). |
| [`swiftlint.yaml`](swiftlint.yaml) | All 256 SwiftLint `0.65.1` built-in rules decided explicitly (101 on, 155 off; zero SourceKit rules in default profiles). |
| [`picks.yaml`](picks.yaml) | One pick per job across server, mobile, native-module, library, and CLI profiles; renders custom SwiftLint rules and [`STACK.md`](STACK.md). |
| [`checks.yaml`](checks.yaml) | The kit's 6 Opengrep security and reliability checks with severities and rationales. |
| [`opengrep/request-input.yaml`](opengrep/request-input.yaml) | Opengrep `2.3.0` taint and pattern rules for SQL injection, shell injection, SSRF, path traversal, TLS verification, and outbound deadlines. |
| [`analyzers/`](analyzers/README.md) | Pure `SwiftSyntax` CLI (`coding-kit-swift`, `swift-syntax 604.0.0`): 35 rules (31 share their names with the other kits + 4 for mobile and native modules), [a page for each](analyzers/docs/README.md), zero SourceKit dependency. |
| `profiles/{service,mobile,native-module,library,cli}/` | Generated `.swiftlint.yml`, `swift-format.json`, `SwiftSettings.swift`, and `profile.json` per role. |
| [`LINTERS.md`](LINTERS.md) | Generated table explaining layer ownership and all 256 SwiftLint decisions. |
| [`STACK.md`](STACK.md) | Generated stack picks and 5-profile feature matrix. |
| [`RULES.md`](RULES.md) | Severity, rationale, bad code, and good code for each Opengrep check, verified by `docs_test.go`. |
| [`scripts/install-swift.sh`](scripts/install-swift.sh) | SHA-256-verified `swift-6.4.4-RELEASE` installer for Linux (`ubuntu24.04`, `ubuntu22.04`, `debian12`, `amd64`/`arm64`) and macOS. |
| [`scripts/check-apple-config.ts`](scripts/check-apple-config.ts) | Zero-dependency Node 26+ checker for `Info.plist` App Transport Security (`NSAllowsArbitraryLoads`, arbitrary networking exceptions) and `PrivacyInfo.xcprivacy` completeness. |
| [`templates/`](templates/Makefile) | Copy-and-adapt verification `Makefile`, formatting-only `swift-format.json`, and starter manifests. |

## Profiles

Five rendered profiles keep one owner per finding across every Swift target role:

- **`service`:** Swift 6 strict concurrency, Linux-portable `FoundationEssentials`, bans `print`/`URLSession.shared`/`exit`, runs all 31 invariant rules in `coding-kit-swift` plus all 6 Opengrep rules.
- **`mobile`:** iOS and macOS SwiftUI + UIKit (`private_swiftui_state`, `accessibility_label_for_image`, `accessibility_trait_for_button`, `private_outlet`, `strong_iboutlet`, `prohibited_interface_builder`, `legacy_swiftui_aspect_ratio`, `nslocalizedstring_key`), bans `print` (use `os.Logger`), runs Core 15 + 4 SQL (GRDB/SQLite) + 2 mobile rules (`mobile-insecure-storage`, `mobile-keychain-accessibility`) plus `check-apple-config.ts`.
- **`native-module`:** Expo Modules API, Nitro Modules, and React Native TurboModules. Hard-errors `force_unwrapping` and `force_cast` at the JS boundary, enforces `@MainActor` UI isolation (`native-bridge-ui-thread`) and non-blocking sync bridge methods (`native-bridge-sync-blocking`), runs `mobile-insecure-storage`, `mobile-keychain-accessibility`, `check-apple-config.ts`, and verifies generated bridge code with `git diff --exit-code` in CI.
- **`library`:** Requires `missing_docs` on `public` and `open` declarations, bans `print`, `exit`, and `fatalError` (use typed `throws` or `preconditionFailure` for programmer invariants), runs Core 15 analyzer rules.
- **`cli`:** Allows `print`, `exit`, `Process`/`Subprocess`, `FileHandle.standardOutput`, and localhost `http://127.0.0.1`, while still enforcing Swift 6 concurrency, `force_cast`/`force_try`/`force_unwrapping`, Core 15 analyzer rules, and Opengrep security sinks.

## Quick start

1. **Install Swift 6.4.4 and companion tools:**

   ```sh
   sh kits/swift/scripts/install-swift.sh
   sh kits/repo/tools/macos.sh   # or: sh kits/repo/tools/ubuntu.sh
   ```

   Download the analyzers, check them, and put `coding-kit-swift` on your `PATH`. The `Makefile` looks for it there. On an Intel Mac or Linux on ARM, [build it from a commit](analyzers/README.md#install-and-run).

   ```sh
   gh release download kits/swift/analyzers/v0.6.0 --repo WolfieLeader/coding-kit --dir tools
   (cd tools && shasum -a 256 --check SHA256SUMS)
   tar -xzf tools/coding-kit-swift-*-macos-arm64.tar.gz -C tools coding-kit-swift   # or linux-x86_64
   export PATH="$PWD/tools:$PATH"
   ```

2. **Copy a profile** (`service`, `mobile`, `native-module`, `library`, or `cli`) into your repository root:

   ```sh
   PROFILE=service
   cp kits/swift/profiles/$PROFILE/.swiftlint.yml .swiftlint.yml
   cp kits/swift/profiles/$PROFILE/swift-format.json swift-format.json
   mkdir -p opengrep
   cp kits/swift/opengrep/request-input.yaml opengrep/request-input.yaml
   cp kits/repo/betterleaks.toml .betterleaks.toml
   ```

   For `mobile` or `native-module`, also copy `kits/swift/scripts/check-apple-config.ts` to `scripts/check-apple-config.ts`.
   Apply the `SwiftSetting` entries from `kits/swift/profiles/$PROFILE/SwiftSettings.swift` to each target in your `Package.swift`.

3. **Copy the `Makefile` and run the verification loop:**

   ```sh
   cp kits/swift/templates/Makefile Makefile
   make verify PROFILE=service
   ```

   Or run the exact commands directly:

   ```sh
   swift format lint --strict --recursive --parallel --configuration swift-format.json Sources Tests
   swiftlint lint --strict --config .swiftlint.yml
   swift test --force-resolved-versions
   coding-kit-swift --profile service .
   opengrep scan --config opengrep/request-input.yaml --no-rewrite-rule-ids --error --quiet .
   ```

   For release or full checks (`make full`), also run:

   ```sh
   swift test --enable-code-coverage --force-resolved-versions
   osv-scanner scan --lockfile Package.resolved
   ```

## What each check catches

### Opengrep taint and sink checks

[RULES.md](RULES.md) shows bad and good code for each.

| Check | [Severity](../README.md#severity) | Fails on | Write instead |
| --- | --- | --- | --- |
| [`sql-text`](RULES.md#sql-text) | 🔴 Critical | Interpolated, concatenated, or formatted strings reaching `PostgresQuery(unsafeSQL:)`, `sql.raw`, GRDB `execute(sql:)`, or `sqlite3_exec` | `PostgresQuery("...\(val)")`, GRDB `arguments:`, or SQLKit `bind:` |
| [`shell-text`](RULES.md#shell-text) | 🔴 Critical | Dynamic strings passed after `-c` to `Process` (`sh`/`bash`/`zsh`) or Swift `Subprocess` | Direct binary execution with `arguments = ["--", value]` |
| [`outbound-url`](RULES.md#outbound-url) | 🟠 High | Request query, path, or header input reaching `HTTPClientRequest`, `URLRequest`, or `URLSession.data(from:)` | Fixed origin (`"https://api.example.com/orders/\(id)"`) or allowlisted host |
| [`file-path`](RULES.md#file-path) | 🟠 High | Request input reaching `Data(contentsOf:)`, `FileHandle`, `String(contentsOfFile:)`, or `FileManager` paths | `lastPathComponent` or canonicalized path verified with `hasPrefix(root)` |
| [`tls-verify`](RULES.md#tls-verify) | 🔴 Critical | `certificateVerification = .none` or `URLCredential(trust:)` without `SecTrustEvaluateWithError` | `.fullVerification` and evaluated `SecTrust` |
| [`outbound-deadline`](RULES.md#outbound-deadline) | 🟠 High | `URLSession.shared`, default `URLSessionConfiguration`, or `HTTPClient.execute(req)` with no timeout | Explicit `timeoutIntervalForRequest` / `timeoutIntervalForResource` or `timeout:` |

### Layer ownership (one owner per finding)

- **Compiler (`swiftc 6.4.4`):** `-swift-version 6`, `.treatAllWarnings(as: .error)`, `ExistentialAny`, `MemberImportVisibility`, `InternalImportsByDefault`, `NonisolatedNonsendingByDefault`. Owns `Sendable`/actor data-race isolation, unused non-`@discardableResult` returns, and exhaustiveness. No custom rule duplicates compiler checks.
- **`swift format` (`604.0.0`):** Formatting only. All 43 lint rules are explicitly `false` in `swift-format.json`.
- **SwiftLint (`0.65.1`):** All 256 rules decided in [`swiftlint.yaml`](swiftlint.yaml); zero SourceKit or analyzer rules enabled in default profiles so Linux and macOS match 100%. Note that SwiftLint's `invisible_character` and `empty_xctest_method` are off because `coding-kit-swift` owns them across all tokens and Swift Testing.
- **`coding-kit-swift` (`swift-syntax 604.0.0`):** Pure AST checks with zero SourceKit dependency: 15 core rules across all profiles, 16 server rules (4 SQL rules shared with `mobile`), and 4 mobile/native-module rules. See [`analyzers/docs/README.md`](analyzers/docs/README.md).
- **Apple config checker (`scripts/check-apple-config.ts`):** Validates `Info.plist` ATS posture and `PrivacyInfo.xcprivacy` completeness for `mobile` and `native-module`.

### Optional macOS-only `swiftlint analyze`

The 5 SwiftLint analyzer rules (`capture_variable`, `explicit_self`, `typesafe_array_init`, `unused_declaration`, `unused_import`) require a compiler log from a clean Xcode or `swift build` invocation and are therefore excluded from default cross-platform verification. On macOS, teams can opt in:

```sh
swift build > build.log 2>&1
swiftlint analyze --compiler-log-path build.log --strict
```

## Change the kit

1. Edit `decisions.yaml`, `swiftlint.yaml`, `picks.yaml`, or `checks.yaml`.
2. Run `go run ./kits/swift/cmd/render` from the repository root to regenerate `profiles/`, `LINTERS.md`, and `STACK.md`.
3. When bumping SwiftLint, run `sh kits/swift/rules.sh` to refresh `testdata/rules/swiftlint.txt` and decide every added or removed rule.
4. Run `go test -count=1 ./kits/swift/...`, `swift test --package-path kits/swift/analyzers --enable-code-coverage`, and `opengrep test kits/swift/opengrep`.

## Known limits

- Linux Swift toolchains do not ship Apple platform frameworks (`UIKit`, `SwiftUI`, `Security`, `WebKit`, `os`, `AuthenticationServices`, `CryptoKit`), so `swift build` on iOS/macOS targets requires macOS + Xcode. However, `swift format`, SwiftLint syntax rules, `coding-kit-swift` (SwiftSyntax), Opengrep, `check-apple-config.ts`, and OSV-Scanner all run identically on Linux and macOS.
- The `swiftlint-static` Linux binary skips `custom_rules` because it disables SourceKit; Linux CI should run the official `ghcr.io/realm/swiftlint:0.65.1` container image so custom API bans from `picks.yaml` execute in full.
- `coding-kit-swift` uses pure `SwiftSyntax` without type resolution, matching the single-file AST design of the Rust and Python analyzers.
- Opengrep rules are intrafile pattern/taint checks; cross-module helper wrappers should keep explicit project-local rules or typed safe wrappers.
