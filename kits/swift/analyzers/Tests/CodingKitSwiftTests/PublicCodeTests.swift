import CodingKitSwift
import Testing

/// Shapes that public Swift code uses correctly, and the bugs that look like them.
@Suite("Shapes from public Swift code")
struct PublicCodeTests {
  struct Case: Sendable, CustomTestStringConvertible {
    let rule: String
    let path: String
    let code: String
    var testDescription: String { "\(rule) \(path): \(code.prefix(80))" }

    init(_ rule: String, _ code: String, path: String = "Sources/App/App.swift") {
      self.rule = rule
      self.path = path
      self.code = code
    }

    var count: Int {
      CLI.analyze(
        source: SourceFile.parse(path: path, text: code), profile: .all, onlyRules: [rule]
      ).count
    }
  }

  @Test(arguments: bugs)
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(arguments: lookalikes)
  func staysSilent(_ one: Case) {
    #expect(one.count == 0)
  }

  /// A rule that searches the whole file once per call takes minutes here, and the others seconds.
  @Test(arguments: [
    (test, "@Test func t_() { let a = make(_); let b = load(a); run(b); #expect(a == b) }"),
    (
      "Sources/App/Routes.swift",
      #"func r_(request: Request) -> Response { var t = "/"; if let n = request.next { t = n }; guard allowed.contains(t) else { return .bad }; return .redirect(to: t) }"#
    ),
  ])
  func aLargeFileIsFast(path: String, line: String) {
    let lines = (0..<1500).map { line.replacing("_", with: "\($0)") }
    let source = SourceFile.parse(path: path, text: lines.joined(separator: "\n"))
    let time = ContinuousClock().measure { _ = CLI.analyze(source: source, profile: .all) }
    #expect(time < .seconds(30))
  }

  static let test = "Tests/AppTests/AppTests.swift"
  static let migration = "Sources/App/Migrations/Seed.swift"

  static let bugs: [Case] = [
    Case("secret-compare", "import Vapor\nfunc f(apiKey: String) -> Bool { apiKey == stored }"),
    Case("invisible-characters", "let a = \"x\u{202E}\"", path: test),
    Case("telemetry-keys", #"span.attributes["email"] = user.email"#, path: test),
    Case("telemetry-keys", #"span.attributes["email"]? = user.email"#),
    Case("check-answer", "func f() { SecItemDelete(query); done() }"),
    Case(
      "check-answer",
      "func f() -> OSStatus { let added = SecItemAdd(q, nil); SecItemDelete(query); return added }"),
    Case(
      "redirect-target", #"func f(req: Request) { return req.redirect(to: "\(req.query.host)/a") }"#
    ),
    Case(
      "redirect-target",
      #"func f(req: Request) { return req.redirect(to: "\(base)\(req.query.next)") }"#),
    Case(
      "redirect-target",
      #"func f(req: Request) { return req.redirect(to: "https://\(req.query.host)/a?b=1") }"#),
    Case("redirect-target", "func f(ctx: Context, next: String) { ctx.redirect(next) }"),
    Case(
      "transaction-handle",
      #"try db.inTransaction { tx in try db.execute(sql: "DELETE FROM a WHERE id = 1") }"#),
    Case(
      "transaction-handle", #"try db.write { try db.execute(sql: "SELECT 1"); try $0.commit() }"#),
    Case("mobile-keychain-accessibility", "let q = [kSecAttrAccessible: kSecAttrAccessibleAlways]"),
    Case(
      "native-bridge-ui-thread",
      #"final class M: Module { func definition() -> ModuleDefinition { AsyncFunction("a") { UIApplication.shared.isIdleTimerDisabled = true } } }"#
    ),
    Case(
      "write-needs-where", "func revert() async throws { try await User.query(on: db).delete() }"),
    Case("select-columns", #"let q = "SELECT * FROM users""#),
    Case(
      "test-clock",
      "@Test func a() async throws { try await Task.sleep(for: .seconds(1)); #expect(b) }",
      path: test),
    Case(
      "failable-tests",
      "@Test func a() async throws { open(); try await Task.sleep(for: .seconds(1)) }", path: test),
    Case(
      "failable-tests", "@Test func a() { do { try run() } catch { print(error) } }", path: test),
    Case("failable-tests", "@Test func a() { _ = try? run() }", path: test),
    Case("failable-tests", "@Test func a() { run(); XCTAssertTrue(true) }", path: test),
    Case("code-from-input", "func f(req: Request) -> Bundle? { Bundle(url: req.query.plugin) }"),
    Case("failable-tests", "@Test func a() { let b = 1 + 1; _ = b }", path: test),
  ]

  static let lookalikes: [Case] = [
    // Tests compare, log, and delete known data on purpose.
    Case("secret-compare", #"#expect(cookie.token == "abcdef1234")"#, path: test),
    Case("write-needs-where", #"XCTAssertEqual(lastSQLQuery, "DELETE FROM persons")"#, path: test),
    Case("token-check", "let p = try await keys.unverified(token, as: P.self)", path: test),
    Case("weak-crypto", "let d = Insecure.MD5.hash(data: a)", path: test),

    // A migration reads and writes whole tables.
    Case("write-needs-where", "try await User.query(on: db).delete()", path: migration),
    Case(
      "write-needs-where",
      "struct Seed: AsyncMigration { func revert(on db: any Database) async throws { try await User.query(on: db).delete() } }"
    ),
    Case(
      "write-needs-where",
      #"migrator.registerMigration("v2") { db in try db.execute(sql: "UPDATE player SET score = 0") }"#
    ),
    Case(
      "select-columns",
      #"migrator.registerMigration("v2") { db in try db.execute(sql: "INSERT INTO b SELECT * FROM a") }"#
    ),

    // Nobody times a comparison inside an app on a phone.
    Case("secret-compare", "import SwiftUI\nlet isCurrent = account.token == selected.token"),
    Case(
      "secret-compare",
      "import ExpoModulesCore\nguard artworkLoadToken == loadToken else { return }"),

    Case("telemetry-keys", #"let address = span.attributes["email"]?.description"#),
    Case(
      "check-answer",
      "func f() throws { SecItemDelete(q); let status = SecItemAdd(q, nil); try check(status) }"),
    Case(
      "redirect-target", "switch action { case .redirect(let path): follow(path); default: break }"),
    Case("redirect-target", "return .redirect(executor, handler, head, newURL)"),
    Case(
      "redirect-target",
      #"func f(request: Request) { return .redirect(to: "\(self.to)?from=\(request.uri)") }"#),
    Case(
      "redirect-target",
      #"func f(req: Request) { return req.redirect(to: "\(base)/orders/\(req.query.id)") }"#),
    Case(
      "redirect-target",
      #"func f(req: Request) { return req.redirect(to: "https://example.com?from=\(req.url)") }"#),

    // GRDB's `inTransaction` hands no handle over: `db` is the connection that runs it.
    Case(
      "transaction-handle",
      #"try db.inTransaction { try db.execute(sql: "SELECT 1"); return .commit }"#),

    Case(
      "mobile-keychain-accessibility",
      "switch raw { case String(kSecAttrAccessibleAlways): self = .legacy; default: return nil }"),
    // UIKit marks `UIPasteboard` as `NS_SWIFT_SENDABLE`, and not as `NS_SWIFT_UI_ACTOR`.
    Case(
      "native-bridge-ui-thread",
      #"final class M: Module { func definition() -> ModuleDefinition { AsyncFunction("a") { UIPasteboard.general.string } } }"#
    ),

    Case(
      "test-clock",
      "@Test func a() async throws { try await Task.sleep(for: .seconds(1)); #expect(b) }",
      path: "Tests/IntegrationTests/QueueTests.swift"),

    // A test that throws shows that the code doesn't, and another file may hold the check.
    Case("failable-tests", "@Test func a() throws { try parse(text) }", path: test),
    Case(
      "failable-tests",
      "final class T: XCTestCase { func testA() { testA_part() }\n private func testA_part() { XCTAssertEqual(a, b) } }",
      path: test),
    Case("failable-tests", "@Test func a() { NativeChecks.schemas() }", path: test),
    // A test that only runs code shows that nothing crashes, or that it compiles.
    Case("failable-tests", "@Test func a() { module.emit(event: 1) }", path: test),
    Case("failable-tests", "@Test func a() { let b: Pet = .cat(name: 1); _ = b }", path: test),
    Case("failable-tests", "@Test func a() { _ = Session.shared }", path: test),
    Case("failable-tests", "func helper() { run() }\n@Test func a() { helper() }", path: test),
    Case("failable-tests", "@Test func a() { verifyRoundTrip(value) }", path: test),
    Case("failable-tests", "@Test(.disabled(\"flaky\")) func a() { run() }", path: test),
    Case(
      "failable-tests",
      "@Test func a() { do { try run(); XCTAssertTrue(true) } catch { XCTFail() } }", path: test),

    // A resource of a bundle is signed with the app.
    Case(
      "code-from-input",
      #"func f(name: String, box: Bundle) -> Bundle? { guard let url = box.url(forResource: name, withExtension: "bundle") else { return nil }; return Bundle(url: url) }"#
    ),
  ]
}
