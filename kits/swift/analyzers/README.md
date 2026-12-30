# coding-kit-swift

Pure `SwiftSyntax` (`604.0.0`) AST analyzers for Swift 6.4+: 35 rules covering 31 cross-language invariants plus 4 mobile and React Native bridge checks. Runs identically on Linux and macOS with zero SourceKit or Xcode dependency.

## Build and run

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

## Rules

See [docs/README.md](docs/README.md) for all 35 rules and individual rule pages.
