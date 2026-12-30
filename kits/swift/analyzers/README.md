# coding-kit-swift

Pure `SwiftSyntax` (`604.0.0`) AST analyzers for Swift 6.4+: 35 rules covering 31 cross-language invariants plus 4 mobile and React Native bridge checks. Runs identically on Linux and macOS with zero SourceKit or Xcode dependency.

## Install and run

Download it from the [GitHub Release](https://github.com/WolfieLeader/coding-kit/releases?q=coding-kit-swift), and check it. It needs no Swift toolchain:

```sh
gh release download kits/swift/analyzers/v0.6.0 --repo WolfieLeader/coding-kit --dir tools
(cd tools && shasum -a 256 --check SHA256SUMS)
tar -xzf tools/coding-kit-swift-*-macos-arm64.tar.gz -C tools coding-kit-swift   # or linux-x86_64
tools/coding-kit-swift --profile service .
```

The macOS program needs macOS 14 or later on Apple silicon. The Linux one needs x86-64 with glibc 2.38 and `libstdc++`, as Ubuntu 24.04 and Debian 13 have. On anything else, build it from a commit:

```sh
swift build -c release --package-path kits/swift/analyzers
kits/swift/analyzers/.build/release/coding-kit-swift --profile service .
```

## CLI options

```text
usage: coding-kit-swift [--profile PROFILE] [--rule RULE]... [--allow RULE[:PATH]]... [--json] [--list-rules] [PATH]...
```

- `--profile`: `service` (default), `mobile`, `native-module`, `library`, `cli`, or `all`.
- `--rule`: run only the named rule (repeatable; overrides profile selection).
- `--allow RULE[:PATH]`: suppress a rule globally or for a specific file.
- `--json`: emit findings as a JSON array (`file`, `line`, `column`, `rule`, `message`).
- `--list-rules`: list all 35 rules and exit `0`.
- `--version` / `--help`: print version or usage and exit `0`.

Exit codes match the Rust and Python kits: `0` clean, `1` findings, `2` usage, read, or parse error.

## Inline exceptions

Suppress a single finding with a reason on the same line or the line immediately above:

```swift
// coding-kit: allow[plain-http] -- internal development mock endpoint
let url = "http://mock.example.com/health"
```

Missing rule names, unknown rule names, missing reasons, and stale exceptions are reported under rule `allow`. An exception is stale only when its rule ran and found nothing there, so one profile doesn't refuse the exceptions of another.

## Release

A maintainer releases it with [`release-swift.yml`](../../../.github/workflows/release-swift.yml), at the `version` in `CLI.swift` and with the notes of [CHANGELOG.md](CHANGELOG.md). The tag is `kits/swift/analyzers/vX.Y.Z`.

## Rules

See [docs/README.md](docs/README.md) for all 35 rules and individual rule pages.
