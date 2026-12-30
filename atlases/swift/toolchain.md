# Swift toolchain

Facts as of 2026-12-30. Snapshot basis and method: [README.md](README.md).

## Versions

| Tool | Version (date) | License | Stars |
| --- | --- | --- | ---: |
| [Swift](https://github.com/swiftlang/swift/releases) | 6.4.4 (2026-12-16) | Apache-2.0 | 70,761 |
| [SwiftPM](https://github.com/swiftlang/swift-package-manager) | 6.4.4, ships with Swift | Apache-2.0 | 10,272 |
| [swift-format](https://github.com/swiftlang/swift-format/releases) | 604.0.0 (2026-09-16) | Apache-2.0 | 2,973 |
| [SwiftSyntax](https://github.com/swiftlang/swift-syntax/releases) | 604.0.0 (2026-09-15) | Apache-2.0 | 3,729 |
| [SwiftLint](https://github.com/realm/SwiftLint/releases) | 0.65.1 (2026-08-21) | MIT | 19,834 |
| [SwiftFormat](https://github.com/swiftformat/SwiftFormat/releases) | 0.64.8 (2026-12-06) | MIT | 8,980 |
| [Swift Testing](https://github.com/swiftlang/swift-testing) | 6.4.4, ships with Swift | Apache-2.0 | 2,182 |
| [Swift Argument Parser](https://github.com/apple/swift-argument-parser/releases) | 1.8.2 (2026-06-04) | Apache-2.0 | 3,825 |

- Swift 6.4.0 was released on 2026-09-15.
- `swift-format` (Apple) and SwiftFormat (community) are separate projects. The second one moved from `nicklockwood/SwiftFormat` to `swiftformat/SwiftFormat`.

## New in Swift 6.4

From the [release post](https://www.swift.org/blog/swift-6.4-released/):

- Swift Build is the default build system of SwiftPM on Linux, macOS and Windows.
- `@diagnose` sets the behavior of a compiler warning in the source ([SE-0522](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0522-source-warning-control.md)).
- `withTaskCancellationShield` runs a closure that the cancellation of its task doesn't reach (SE-0504), and a `defer` block may `await` (SE-0493).
- SwiftPM writes a software bill of materials in SPDX or CycloneDX (SE-0509).
- The `Subprocess` package reached 1.0.

## Language modes and data races

Run, Apple Swift 6.4.4, one sample per row:

| Code | Swift 5 mode | Swift 5 mode, `-strict-concurrency=complete` | Swift 6 mode |
| --- | --- | --- | --- |
| Global `var` with no isolation | silent | warning | error, `#MutableGlobalVariable` |
| Non-`Sendable` object sent to `Task.detached`, then used | silent | not run | error, `#RegionIsolation::SendingRisksDataRace` |
| `@MainActor` method called from synchronous nonisolated code | error | not run | error |
| `nonisolated(unsafe)` global, `@unchecked Sendable` class | not run | not run | silent |

- Run: a package with a mutable global builds under `// swift-tools-version: 5.10`, and fails under `6.0`, because tools version 6.0 selects the Swift 6 mode.
- The compiler explains its groups, such as `#MutableGlobalVariable`, on [docs.swift.org](https://docs.swift.org/compiler/documentation/diagnostics/).
- [SE-0466](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0466-control-default-actor-isolation.md) (Swift 6.2) lets a module isolate its declarations to the main actor by default: `-default-isolation MainActor`.
- [SE-0461](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0461-async-function-isolation.md) (Swift 6.2) adds the upcoming feature `NonisolatedNonsendingByDefault`: a nonisolated `async` function runs on its caller's actor. `@concurrent` moves one off that actor.
- [SE-0443](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0443-warning-control-flags.md) (Swift 6.1) added `-Werror <group>`, which makes the warnings of one group errors, and `-Wwarning <group>`, which keeps them warnings.

## SwiftPM

- `Package.resolved` has `originHash`, `pins` (each with a location, a `revision` and a `version`) and `version`, which is 3. Run, SwiftPM 6.4.4.
- `--force-resolved-versions` fails when `Package.resolved` is out of date. `--disable-automatic-resolution` and `--only-use-versions-from-resolved-file` are its other names. Read in `swift build --help`.
- Package traits ([SE-0450](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0450-swiftpm-package-traits.md), Swift 6.1) are named switches in `Package.swift` for optional code and dependencies. `--traits`, `--enable-all-traits` and `--disable-default-traits` select them.
- `Package.swift` has seven kinds of target: `.target`, `.executableTarget`, `.testTarget`, `.macro`, `.plugin`, `.systemLibrary` and `.binaryTarget` ([source](https://github.com/swiftlang/swift-package-manager/blob/swift-6.4.4-RELEASE/Sources/Runtimes/PackageDescription/Target.swift)).
- The [Static Linux SDK](https://www.swift.org/documentation/articles/static-linux-getting-started.html) builds fully static executables on musl. It needs the open-source toolchain, not Xcode's.

## `swift format`

- It has shipped in the toolchain since Swift 6 and Xcode 16 ([README](https://github.com/swiftlang/swift-format/blob/604.0.0/README.md)). Run: `swift format --version` printed 6.4.4 on macOS and in the Linux image.
- `swift format lint --strict` makes each finding an error.
- 12 of its 43 rules are off by default. They include `NeverForceUnwrap`, `NeverUseForceTry` and `NeverUseImplicitlyUnwrappedOptionals`.

## SwiftLint

| Kind | Rules |
| --- | ---: |
| idiomatic | 79 |
| style | 79 |
| lint | 74 |
| performance | 14 |
| metrics | 10 |

- On by default: `force_cast`, `force_try`, `legacy_random`, `class_delegate_protocol`. Opt-in: `force_unwrapping`, `weak_delegate`, `unowned_variable_capture`, `unhandled_throwing_task`, `async_without_await`.
- 12 rules use SourceKit: the 5 analyzer rules, `indentation_width`, `literal_expression_end_indentation`, `multiline_function_chains`, `multiline_parameters_brackets`, `statement_position` and the two `vertical_whitespace_*_braces` rules.
- `swiftlint analyze` reads the log of a clean build through `--compiler-log-path` ([README](https://github.com/realm/SwiftLint/blob/0.65.1/README.md#analyze)).

What the Linux builds did, run:

| Build | Result |
| --- | --- |
| `swiftlint-static` | Runs with no toolchain and no network. It skips `custom_rules` and `statement_position`, because "SourceKit access is prohibited". |
| `swiftlint` (dynamic) in `debian:trixie-slim` | Fails: `libcurl.so.4` is missing. |
| `swiftlint` (dynamic) in `swift:6.4.4` | Fails: `libxml2.so.2` is missing. |
| `ghcr.io/realm/swiftlint:0.65.1` image | Runs `custom_rules`. |

SHA-256 of the 0.65.1 release files, computed from the downloads:

| File | SHA-256 |
| --- | --- |
| `swiftlint_linux_amd64.zip` | `caeed6f4a679c35539ffaf124f6c4ab4a8416917f7d8796279dc52b74026059d` |
| `swiftlint_linux_arm64.zip` | `9ffa52f478e6d8eb485d37d14715ffac90abc81c58f3370d598bf75be05605f8` |
| `portable_swiftlint.zip` (macOS) | `c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0` |

## SwiftSyntax

- It parses Swift source into a tree. It resolves no types and no overloads ([README](https://github.com/swiftlang/swift-syntax/blob/604.0.0/README.md)).
- Its major version follows the compiler: 509 is Swift 5.9, 604 is Swift 6.4.
- Run: one small command-line tool with a `SyntaxVisitor` that reports `try!` built and gave the same finding on macOS and in the `swift:6.4.4` Linux image. The release build took 118 s on macOS, and the debug build took 20 s on Linux.

## Opengrep and OSV-Scanner

- Opengrep 2.2.0 lists Swift among its languages. Run: a taint rule followed a string into interpolated SQL inside one function, and through a helper function in the same file with `--taint-intrafile`.
- Run: it parsed typed throws, `~Copyable`, `@concurrent`, `InlineArray` and macros with no parse error.
- OSV-Scanner 2.8.1 reads `Package.resolved`. Run: it reported 2 advisories for Vapor 4.84.0 and 8 for `swift-nio-http2` 1.19.0.
