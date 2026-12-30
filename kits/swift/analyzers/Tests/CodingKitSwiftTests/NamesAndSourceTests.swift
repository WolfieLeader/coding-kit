import CodingKitSwift
import Foundation
import Testing

@Suite("Names, Source, Allows, and CLI")
struct NamesAndSourceTests {
  @Test func wordSplittingAndSensitiveClassifiers() {
    #expect(Names.words("userEmail") == ["user", "email"])
    #expect(Names.words("HTTPToken") == ["http", "token"])
    #expect(Names.words("x-api-key") == ["x", "api", "key"])
    #expect(Names.words("___") == ["___"])

    // Secrets
    #expect(Names.isSecret("authToken"))
    #expect(Names.isSecret("stripe_api_key"))
    #expect(Names.isSecret("clientSecret"))
    #expect(Names.isSecret("phone_number") == false)
    #expect(Names.isSecret("next_page_token") == false)
    #expect(Names.isSecret("hasSecret") == false)
    #expect(Names.isSecret("hashedToken") == false)

    // Passwords and password hashes
    #expect(Names.isPassword("userPassword"))
    #expect(Names.isPassword("passphrase"))
    #expect(Names.isPassword("reset_password") == false)
    #expect(Names.isPassword("has_password") == false)
    #expect(Names.isPasswordHash("passwordHash"))
    #expect(Names.isPasswordHash("hashed_password"))
    #expect(Names.isPasswordHash("hasPasswordHash") == false)

    // Personal and high-cardinality
    #expect(Names.isPersonal("email"))
    #expect(Names.isPersonal("phoneNumber"))
    #expect(Names.isPersonal("ip"))
    #expect(Names.isPersonal("client_ip"))
    #expect(Names.isPersonal("server_ip") == false)
    #expect(Names.isHighCardinality("user_id"))
    #expect(Names.isHighCardinality("requestId"))
    #expect(Names.isHighCardinality("status") == false)
  }

  @Test func inlineAllowDirectivesAndValidation() {
    let validCode = """
      // coding-kit: allow[plain-http] -- internal mock
      let endpoint = "http://mock.example.com/health"
      let inlineURL = "http://mock.example.com/ok" // coding-kit: allow[plain-http] -- inline reason
      """
    let validSrc = SourceFile.parse(path: "App.swift", text: validCode)
    #expect(CLI.analyze(source: validSrc, onlyRules: ["plain-http"]).isEmpty)

    let badAllows = """
      // coding-kit: allow -- missing brackets
      let a = 1
      // coding-kit: allow[no-such-rule] -- bogus
      let b = 2
      // coding-kit: allow[plain-http]
      let c = "http://evil.example.com"
      // coding-kit: allow[plain-http] -- stale exception
      let d = "https://safe.example.com"
      let ignored = "// coding-kit: allow[plain-http] -- inside string"
      """
    let badSrc = SourceFile.parse(path: "Bad.swift", text: badAllows)
    let reports = CLI.analyze(source: badSrc, onlyRules: ["plain-http"])
    let allowMsgs = reports.filter { $0.rule == "allow" }.map(\.message)
    #expect(allowMsgs.contains { $0.contains("name the rule") })
    #expect(allowMsgs.contains { $0.contains("no rule is named no-such-rule") })
    #expect(allowMsgs.contains { $0.contains("say why") })
    #expect(allowMsgs.contains { $0.contains("finds nothing here") })
  }

  @Test func testPathDetection() {
    #expect(isTestPath("Tests/AppTests/LoginTests.swift"))
    #expect(isTestPath("Sources/FooTest.swift") == false)
    #expect(isTestPath("Sources/App/Service.swift") == false)
  }

  @Test func cliCommandsFlagsAndExitCodes() throws {
    // Help, version, list-rules
    let help = CLI.run(["--help"])
    #expect(help.exitCode == 0)
    #expect(help.stdout.contains("coding-kit-swift"))

    let ver = CLI.run(["--version"])
    #expect(ver.exitCode == 0)
    #expect(ver.stdout.contains(CLI.version))

    let list = CLI.run(["--list-rules"])
    #expect(list.exitCode == 0)
    #expect(list.stdout.split(separator: "\n").count == 35)

    // Invalid invocations exit 2
    #expect(CLI.run(["--unknown"]).exitCode == 2)
    #expect(CLI.run(["--profile"]).exitCode == 2)
    #expect(CLI.run(["--profile=bogus"]).exitCode == 2)
    #expect(CLI.run(["--rule"]).exitCode == 2)
    #expect(CLI.run(["--rule=not-a-rule"]).exitCode == 2)
    #expect(CLI.run(["--allow"]).exitCode == 2)
    #expect(CLI.run(["--allow=not-a-rule"]).exitCode == 2)
    #expect(CLI.run(["/nonexistent/path/to/nowhere.swift"]).exitCode == 2)

    // Real temporary workspace tests (clean, finding, JSON, --allow, --rule, empty dir)
    let tmp = FileManager.default.temporaryDirectory
      .appendingPathComponent("coding-kit-swift-cli-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tmp) }

    // Empty dir exits 2
    #expect(CLI.run([tmp.path]).exitCode == 2)

    let cleanFile = tmp.appendingPathComponent("Clean.swift")
    try "let url = \"https://api.example.com\"\n".write(
      to: cleanFile, atomically: true, encoding: .utf8)
    let cleanRes = CLI.run(["--profile", "service", cleanFile.path])
    #expect(cleanRes.exitCode == 0)
    #expect(cleanRes.stdout.isEmpty)

    let badFile = tmp.appendingPathComponent("Bad.swift")
    try "\u{FEFF}let url = \"http://api.example.com/pay\"\n".write(
      to: badFile, atomically: true, encoding: .utf8)

    let textRes = CLI.run(["--profile=service", "--", badFile.path])
    #expect(textRes.exitCode == 1)
    #expect(textRes.stdout.contains("plain-http"))

    let jsonRes = CLI.run(["--json", "--rule", "plain-http", tmp.path])
    #expect(jsonRes.exitCode == 1)
    #expect(jsonRes.stdout.contains("\"rule\" : \"plain-http\""))

    let allowedRes = CLI.run([
      "--allow", "plain-http:\(badFile.path)", "--rule=plain-http", badFile.path,
    ])
    #expect(allowedRes.exitCode == 0)

    let allowedGlobal = CLI.run(["--allow=plain-http", "--rule", "plain-http", badFile.path])
    #expect(allowedGlobal.exitCode == 0)

    // Non-UTF8 file exits 2
    let binFile = tmp.appendingPathComponent("Broken.swift")
    try Data([0xFF, 0xFE, 0x00, 0x80]).write(to: binFile)
    #expect(CLI.run([binFile.path]).exitCode == 2)

    // Item #11: empty path in `--allow rule:` must fail with exit 2 (not disable rule globally!)
    #expect(CLI.run(["--allow", "weak-crypto:", cleanFile.path]).exitCode == 2)
    #expect(CLI.run(["--allow=weak-crypto:", cleanFile.path]).exitCode == 2)

    // Item #11: valid allow for a server rule must NOT be flagged stale under narrower --profile library or --rule
    let serverAllowCode = """
      // coding-kit: allow[select-columns] -- intentional wildcard for admin export
      let q = "SELECT * FROM audit_log"
      """
    let serverAllowSrc = SourceFile.parse(path: "Export.swift", text: serverAllowCode)
    #expect(CLI.analyze(source: serverAllowSrc, profile: .service).isEmpty)
    #expect(CLI.analyze(source: serverAllowSrc, profile: .library).isEmpty)
    #expect(
      CLI.analyze(source: serverAllowSrc, profile: .service, onlyRules: ["plain-http"]).isEmpty)

    // Item #11: symlink loop inside directory must NOT hang or duplicate files
    let symDir = FileManager.default.temporaryDirectory
      .appendingPathComponent("coding-kit-swift-sym-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: symDir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: symDir) }
    try "let ok = 1\n".write(
      to: symDir.appendingPathComponent("One.swift"), atomically: true, encoding: .utf8)
    try FileManager.default.createSymbolicLink(
      atPath: symDir.appendingPathComponent("loop").path,
      withDestinationPath: symDir.path
    )
    let discovered = try discoverSwiftFiles(targets: [symDir.path])
    #expect(discovered.count == 1)
  }
}
