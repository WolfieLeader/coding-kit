# Swift rules

Each check of [`opengrep/request-input.yaml`](opengrep/request-input.yaml): its [severity](../README.md#severity), why it is there, what it reports, and what to write instead. [Rules of other tools](#rules-of-other-tools) (`swiftc`, `swift format`, SwiftLint, and `coding-kit-swift`) are at the end.

`go test ./kits/swift/` runs every example below against Opengrep 2.2.0 and fails unless every bad example triggers its own rule alone and every good example stays silent.

## sql-text

**Severity:** 🔴 Critical

Interpolating or concatenating values into raw SQL text lets an attacker alter query structure, read unrelated tables, or delete rows. Use `PostgresQuery` string-literal interpolation (which turns interpolations into bind parameters automatically), GRDB `SQLRequest` with `arguments:`, or Vapor SQLKit `bind:` parameters.

`.raw(value)` is also a common name for an enum case, so it counts as SQL only on a receiver such as `db` or `sqlDatabase`, in a file that imports an SQL module, or with text that starts like a query, also when a variable of the same block holds it.

Check a value after its last change. `=`, `+=`, `.append`, and `.insert` after an allowlist check make it untrusted, and a second check in the same block doesn't clear it. Give the new value a name of its own, and check that.

❌ Value interpolated into `PostgresQuery(unsafeSQL:)`:

```swift
func remove(name: String) {
  _ = PostgresQuery(unsafeSQL: "DELETE FROM users WHERE name = '\(name)'")
}
```

❌ Value concatenated into GRDB `db.execute(sql:)`:

```swift
func remove(db: Database, name: String) throws {
  try db.execute(sql: "DELETE FROM users WHERE name = '" + name + "'")
}
```

✅ Parameterized `PostgresQuery` string-literal interpolation:

```swift
func remove(name: String) {
  _ = PostgresQuery("DELETE FROM users WHERE name = \(name)")
}
```

✅ Static SQL with bound arguments in GRDB:

```swift
func remove(db: Database, name: String) throws {
  try db.execute(sql: "DELETE FROM users WHERE name = ?", arguments: [name])
}
```

## shell-text

**Severity:** 🔴 Critical

Passing a formatted or interpolated string to `sh -c` turns untrusted input into shell commands. Execute the target binary directly and pass user values as separate arguments after `--`.

❌ Dynamic script executed through `Process` and `/bin/sh -c`:

```swift
import Foundation

func list(dir: String) {
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/sh")
  proc.arguments = ["-c", "ls \(dir)"]
}
```

❌ Dynamic script executed through Swift `Subprocess` and `bash -lc`:

```swift
func list(dir: String) async throws {
  _ = try await Subprocess.run(.name("bash"), arguments: ["-lc", "ls " + dir])
}
```

✅ Direct binary execution with `--` separating arguments:

```swift
import Foundation

func list(dir: String) {
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/ls")
  proc.arguments = ["--", dir]
}
```

## outbound-url

**Severity:** 🟠 High

Letting request input choose the destination URL of an outbound HTTP client exposes internal services and cloud metadata endpoints. Keep the origin fixed in code or verify the parsed host against an allowlist first. A test calls the server that it started, so a `Tests/` folder and a file that imports `XCTest` or `Testing` are left out. A folder such as `Sources/ABTests` is checked.

❌ Request query parameter passed directly to `URLSession.data(from:)`:

```swift
import Foundation

func proxy(request: Request, session: URLSession) async throws {
  guard let target = request.uri.queryParameters["url"], let url = URL(string: target) else { return }
  _ = try await session.data(from: url)
}
```

❌ Variable interpolated into the host portion of an `HTTPClientRequest` URL:

```swift
func check(host: String) {
  let url = "https://\(host)/status"
  _ = HTTPClientRequest(url: url)
}
```

✅ Fixed origin with request input only in the path:

```swift
func fetchOrder(request: Request) {
  let id = request.uri.queryParameters["id"] ?? "0"
  let url = "https://api.example.com/orders/\(id)"
  _ = HTTPClientRequest(url: url)
}
```

✅ Host verified against a static allowlist before sending:

```swift
import Foundation

func proxy(request: Request, session: URLSession) async throws {
  let allowed = ["api.example.com"]
  guard let raw = request.uri.queryParameters["url"],
        let url = URL(string: raw),
        let host = url.host,
        allowed.contains(host) else { return }
  _ = try await session.data(from: url)
}
```

## file-path

**Severity:** 🟠 High

Passing request input directly into filesystem APIs lets `../` segments read or overwrite files outside the intended directory. Strip directory components with `lastPathComponent` or resolve symlinks and verify `hasPrefix(root)` before opening.

❌ Request query parameter joined into a filesystem URL:

```swift
import Foundation

func readUpload(request: Request) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let url = URL(fileURLWithPath: "/srv/uploads/" + name)
  return try Data(contentsOf: url)
}
```

✅ Filename stripped with `lastPathComponent` before joining:

```swift
import Foundation

func readUpload(request: Request) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let base = URL(fileURLWithPath: name).lastPathComponent
  let url = URL(fileURLWithPath: "/srv/uploads").appendingPathComponent(base)
  return try Data(contentsOf: url)
}
```

## tls-verify

**Severity:** 🔴 Critical

Disabling TLS certificate verification on `TLSConfiguration` or calling `.useCredential` with an unverified `URLCredential(trust:)` allows any network attacker to intercept or tamper with traffic.

❌ NIOSSL `TLSConfiguration` verification switched off:

```swift
func insecureConfig() -> TLSConfiguration {
  var cfg = TLSConfiguration.makeClientConfiguration()
  cfg.certificateVerification = .none
  return cfg
}
```

❌ `URLSessionDelegate` trusting a server certificate without calling `SecTrustEvaluateWithError`:

```swift
import Foundation

func acceptAny(
  challenge: URLAuthenticationChallenge,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  if let trust = challenge.protectionSpace.serverTrust {
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}
```

✅ Full TLS verification preserved:

```swift
func secureConfig() -> TLSConfiguration {
  var cfg = TLSConfiguration.makeClientConfiguration()
  cfg.certificateVerification = .fullVerification
  return cfg
}
```

✅ `SecTrustEvaluateWithError` verified before accepting the credential:

```swift
import Foundation

func acceptVerified(
  challenge: URLAuthenticationChallenge,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  guard let trust = challenge.protectionSpace.serverTrust else {
    completionHandler(.cancelAuthenticationChallenge, nil)
    return
  }
  var err: CFError?
  guard SecTrustEvaluateWithError(trust, &err) else {
    completionHandler(.cancelAuthenticationChallenge, nil)
    return
  }
  completionHandler(.useCredential, URLCredential(trust: trust))
}
```

## outbound-deadline

**Severity:** 🟠 High

`URLSession.shared` and default `URLSessionConfiguration` set a 7-day resource timeout, and `HTTPClient.execute` without a `timeout:` can hang tasks and sockets indefinitely when a remote host stalls. Always configure explicit request and resource timeouts.

❌ `URLSession.shared` used without an explicit timeout configuration:

```swift
import Foundation

func fetch(url: URL) async throws {
  _ = try await URLSession.shared.data(from: url)
}
```

❌ `HTTPClient.execute` called with no `timeout:` argument:

```swift
func fetch(httpClient: HTTPClient, req: HTTPClientRequest) async throws {
  _ = try await httpClient.execute(req)
}
```

✅ Dedicated `URLSessionConfiguration` with explicit request and resource timeouts:

```swift
import Foundation

func fetch(url: URL) async throws {
  let config = URLSessionConfiguration.ephemeral
  config.timeoutIntervalForRequest = 10
  config.timeoutIntervalForResource = 30
  let session = URLSession(configuration: config)
  _ = try await session.data(from: url)
}
```

✅ `HTTPClient.execute` called with an explicit `timeout:`:

```swift
func fetch(httpClient: HTTPClient, req: HTTPClientRequest) async throws {
  _ = try await httpClient.execute(req, timeout: .seconds(10))
}
```

## Rules of other tools

- **Compiler (`swiftc 6.4.4`):** Swift 6 data-race isolation, exhaustiveness, unused non-`@discardableResult` returns, and upcoming features (`ExistentialAny`, `MemberImportVisibility`, `InternalImportsByDefault`, `NonisolatedNonsendingByDefault`).
- **`swift format` (`604.0.0`):** Formatting only; all 43 lint rules stay off in `swift-format.json`.
- **SwiftLint (`0.65.1`):** All 256 built-in rules decided explicitly in [`swiftlint.yaml`](swiftlint.yaml) and summarized in [`LINTERS.md`](LINTERS.md).
- **`coding-kit-swift` (`swift-syntax 604.0.0`):** 35 AST rules (31 cross-language invariants + 4 mobile/native-module rules) documented in [`analyzers/docs/README.md`](analyzers/docs/README.md).
- **Apple manifest checker:** [`scripts/check-apple-config.ts`](scripts/check-apple-config.ts) checks `Info.plist` App Transport Security (`NSAllowsArbitraryLoads`, exception domains) and `PrivacyInfo.xcprivacy` completeness for `mobile` and `native-module`.
