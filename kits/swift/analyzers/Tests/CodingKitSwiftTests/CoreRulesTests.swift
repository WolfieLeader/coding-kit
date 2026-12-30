import CodingKitSwift
import Testing

private func check(_ rule: String, _ code: String, path: String = "Main.swift") -> [Report] {
  let src = SourceFile.parse(path: path, text: code)
  return CLI.analyze(source: src, profile: .all, onlyRules: [rule])
}

@Suite("Core 15 Invariant Rules")
struct CoreRulesTests {
  @Test func invisibleCharacters() {
    // Construct invisible characters dynamically so this test file contains zero raw hidden Unicode.
    let zwsp = String(UnicodeScalar(0x200B)!)
    let rlo = String(UnicodeScalar(0x202E)!)
    let filler = String(UnicodeScalar(0x3164)!)
    let music = String(UnicodeScalar(0x1D173)!)
    let tagA = String(UnicodeScalar(0xE0061)!)
    let zwnj = String(UnicodeScalar(0x200C)!)
    let zwj = String(UnicodeScalar(0x200D)!)
    let vs1 = String(UnicodeScalar(0xE0148)!)
    let vs2 = String(UnicodeScalar(0xE0165)!)

    #expect(check("invisible-characters", "let r = \"admin\(zwsp)\"").count == 1)
    #expect(check("invisible-characters", "let r = \"user\(rlo) // admin\"").count == 1)
    #expect(check("invisible-characters", "let n = \"a\(filler)b\"").count == 1)
    #expect(check("invisible-characters", "let n = \"a\(music)b\"").count == 1)
    #expect(check("invisible-characters", "let n = \"a\(tagA)b\"").count == 1)
    #expect(check("invisible-characters", "let n = \"ad\(zwnj)min\"").count == 1)
    #expect(check("invisible-characters", "let n = \"ok\(zwnj)\(zwj)\(zwnj)\(zwnj)\"").count == 1)
    #expect(check("invisible-characters", "let n = \"ok\(vs1)\(zwj)\(vs2)\"").count == 1)

    // Good: escaped Unicode, valid Scotland flag sequence, valid emoji ZWJ, Persian ZWNJ
    #expect(check("invisible-characters", #"let r = "admin\u{200B}""#).isEmpty)
    let scotland = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}"
    #expect(check("invisible-characters", "let flag = \"\(scotland)\"").isEmpty)
    let family = "\u{1F469}\(zwj)\u{1F4BB}"
    #expect(check("invisible-characters", "let emoji = \"\(family)\"").isEmpty)
    let persian = "\u{0645}\u{06CC}\(zwnj)\u{062E}\u{0648}\u{0627}\u{0647}\u{0645}"
    #expect(check("invisible-characters", "let word = \"\(persian)\"").isEmpty)
  }

  @Test func checkAnswer() {
    let bad = """
      func run(trust: SecTrust, sig: Data, key: P256.Signing.PublicKey, mac: Data, msg: Data, sym: SymmetricKey) {
        _ = verifySignature(sig)
        let _ = SecItemAdd(q, nil)
        _ = key.isValidSignature(sig, for: msg)
        _ = HMAC<SHA256>.isValidAuthenticationCode(mac, authenticating: msg, using: sym)
        SecTrustEvaluateWithError(trust, nil)
      }
      """
    #expect(check("check-answer", bad).count == 5)

    let good = """
      func ok(_ t: String) -> Bool { verifySignature(t) }
      func filterTokens(_ tokens: [String]) -> [String] {
        tokens.filter { verifyToken($0) }
      }
      func validateReq(_ req: Request) async throws {
        try CreateUser.validate(content: req)
        try await req.jwt.verify(as: SessionPayload.self)
      }
      func run(trust: SecTrust, sig: Data) -> Bool {
        guard verifySignature(sig) else { return false }
        return SecTrustEvaluateWithError(trust, nil)
      }
      """
    #expect(check("check-answer", good).isEmpty)
  }

  @Test func cipherNonce() {
    let badStatic = """
      struct Box {
        static let fixedNonce = try! AES.GCM.Nonce(data: Data(repeating: 0, count: 12))
        func encrypt(_ data: Data, key: SymmetricKey) throws {
          _ = try AES.GCM.seal(data, using: key, nonce: fixedNonce)
          _ = try AES.GCM.seal(data, using: key, nonce: Self.fixedNonce)
        }
        var sealedClosure: (Data, SymmetricKey) throws -> Void {
          { data, key in
            _ = try AES.GCM.seal(data, using: key, nonce: Self.fixedNonce)
          }
        }
      }
      """
    #expect(check("cipher-nonce", badStatic).count == 3)

    let badReuse = """
      func encryptBoth(_ a: Data, _ b: Data, key: SymmetricKey) throws {
        let nonce = AES.GCM.Nonce()
        _ = try AES.GCM.seal(a, using: key, nonce: nonce)
        _ = try AES.GCM.seal(b, using: key, nonce: nonce)
      }
      """
    #expect(check("cipher-nonce", badReuse).count == 1)

    let good = """
      func encrypt(_ a: Data, key: SymmetricKey, flag: Bool) throws {
        _ = try AES.GCM.seal(a, using: key)
        _ = try AES.GCM.seal(a, using: key, nonce: AES.GCM.Nonce())
        let n = AES.GCM.Nonce()
        if flag {
          _ = try AES.GCM.seal(a, using: key, nonce: n)
        } else {
          _ = try AES.GCM.seal(a, using: key, nonce: n)
        }
      }
      """
    #expect(check("cipher-nonce", good).isEmpty)
  }

  @Test func failOpen() {
    let bad = """
      func hasPermission(user: String) -> Bool {
        do {
          return try lookup(user)
        } catch {
          return true
        }
      }
      func verifyToken(_ raw: String?) -> Bool {
        guard let raw else { return true }
        return !raw.isEmpty
      }
      func checkAuth(_ err: Error?) -> Bool {
        if err != nil { return true }
        return false
      }
      func coalescedCheck(_ u: String) -> Bool {
        return (try? checkRole(u)) ?? true
      }
      """
    #expect(check("fail-open", bad).count == 4)

    let good = """
      func hasPermission(user: String, preferredRole: String) -> Bool {
        if preferredRole == "admin" { return true }
        do {
          return try lookup(user)
        } catch {
          return false
        }
      }
      func isBlocked(user: String) -> Bool {
        do { return try lookupBlocked(user) }
        catch { return true }
      }
      """
    #expect(check("fail-open", good).isEmpty)
  }

  @Test func failableTests() {
    let bad = """
      import Testing
      import XCTest

      @Test func emptyTest() {}

      @Test func noChecks() {
        let x = 1 + 1
        _ = x
      }

      @Test func alwaysTrue() {
        #expect(true)
        #expect(1 == 1)
      }

      final class OldTests: XCTestCase {
        func testNoAssert() {
          _ = 42
        }
        func testTautology() {
          XCTAssertTrue(true)
          XCTAssertEqual("a", "a")
        }
      }
      """
    #expect(check("failable-tests", bad, path: "Tests/AppTests.swift").count == 7)

    let good = """
      import Testing
      import XCTest

      func assertValid(_ x: Int) {
        #expect(x > 0)
      }

      @Test func realCheck() {
        let value = compute()
        #expect(value == 42)
      }

      @Test func usesHelper() {
        assertValid(compute())
      }

      @Test func usesConfirmation() async {
        await confirmation { done in done() }
      }

      final class AsyncOldTests: XCTestCase {
        func testFulfillment() async {
          let exp = expectation(description: "done")
          await fulfillment(of: [exp], timeout: 1)
        }
        func testSnapshot() {
          assertSnapshot(of: view, as: .image)
        }
      }
      """
    #expect(check("failable-tests", good, path: "Tests/AppTests.swift").isEmpty)
  }

  @Test func guessableToken() {
    let bad = """
      var seeded = SplitMix64(seed: 1)
      let resetToken = String(Int.random(in: 100000...999999, using: &seeded))
      func makeSessionToken() -> Int {
        return Int(rand())
      }
      """
    #expect(check("guessable-token", bad).count == 2)

    let good = """
      var sysRng = SystemRandomNumberGenerator()
      let resetToken = UInt8.random(in: 0...255)
      let apiKey = UInt64.random(in: 0...UInt64.max, using: &sysRng)
      let rootPath = String(Int.random(in: 1...9))
      let spotPrice = Double.random(in: 1...9)
      let notPlayed = Bool.random()
      let jitterMs = Int.random(in: 10...50)
      """
    #expect(check("guessable-token", good).isEmpty)
  }

  @Test func passwordHash() {
    let bad = """
      func hash(_ userPassword: String, key: SymmetricKey) {
        _ = SHA256.hash(data: Data(userPassword.utf8))
        _ = HMAC<SHA256>.authenticationCode(for: Data(userPassword.utf8), using: key)
      }
      """
    #expect(check("password-hash", bad).count == 2)

    let good = """
      func hashToken(_ token: String) {
        _ = SHA256.hash(data: Data(token.utf8))
      }
      func hashPassword(_ password: String) {
        _ = derivePBKDF2(password)
      }
      """
    #expect(check("password-hash", good).isEmpty)
  }

  @Test func plainHTTP() {
    let bad = """
      let a = "http://payments.example.com/charge"
      let b = "ws://stream.example.com/live"
      let c = "http://localhost.evil.com/pay"
      let d = "http://127.0.0.1.evil.com/pay"
      let e = "http://localhost@evil.com/pay"
      let f = "http://schemas.evil.com/pay"
      let g = "http://\\(host)/pay"
      """
    #expect(check("plain-http", bad).count == 7)

    let good = """
      let a = "https://payments.example.com/charge"
      let b = "http://localhost:8080/health"
      let c = "http://127.0.0.1:9000/status"
      let d = "http://[::1]:8080/health"
      let e = "http://billing.default.svc.cluster.local/health"
      let f = "http://www.apple.com/DTDs/PropertyList-1.0.dtd"
      let g = "http://www.w3.org/2000/svg"
      """
    #expect(check("plain-http", good).isEmpty)
  }

  @Test func safeLogs() {
    let badSwiftLog = """
      import Logging
      func handle(logger: Logger, authToken: String, request: Request) {
        logger.info("token=\\(authToken)")
        logger.info("req", metadata: ["password": .string(authToken)])
        logger.debug("headers=\\(request.headers)")
      }
      """
    #expect(check("safe-logs", badSwiftLog).count == 3)

    let badOSLog = """
      import os
      func handle(logger: Logger, authToken: String) {
        logger.info("token=\\(authToken, privacy: .public)")
      }
      """
    #expect(check("safe-logs", badOSLog).count == 1)

    let goodOSLog = """
      import os
      func handle(logger: Logger, authToken: String, email: String, user: User) {
        logger.info("token=\\(authToken)")
        logger.info("token=\\(authToken, privacy: .private)")
        logger.info("weight=\\(user.bodyWeight)")
        logger.info("email=\\(mask(email), privacy: .public)")
      }
      """
    #expect(check("safe-logs", goodOSLog).isEmpty)
  }

  @Test func secretCompare() {
    let bad = """
      func check(apiKey: String, expected: String, providedToken: String, headers: [String: String], validKeys: [String]) -> Bool {
        if apiKey == expected { return true }
        if Data(providedToken.utf8) == Data(expected.utf8) { return true }
        if headers["x-api-key"] == expected { return true }
        if validKeys.contains(apiKey) { return true }
        switch apiKey {
        case expected: return true
        default: break
        }
        return providedToken != expected
      }
      """
    #expect(check("secret-compare", bad).count == 6)

    let good = """
      func check(apiKey: String?, expected: String, focusedField: Field, token: TokenKind, password: String, confirmPassword: String) -> Bool {
        if focusedField == .password { return false }
        if token == .comma { return false }
        if password == confirmPassword { return true }
        guard let apiKey, apiKey != "" else { return false }
        return constantTimeEqual(apiKey, expected)
      }
      """
    #expect(check("secret-compare", good).isEmpty)
  }

  @Test func telemetryKeys() {
    let bad = """
      func record(span: Span, email: String, userID: String) {
        span.attributes["email"] = email
        span.setAttribute(key: "phone", value: "555-0100")
        let _ = Counter(label: "requests", dimensions: [("user_id", userID)])
        let _ = Counter(label: "requests.\\(userID)")
      }
      """
    #expect(check("telemetry-keys", bad).count == 4)

    let good = """
      func record(span: Span, userID: String) {
        span.attributes["user_id"] = userID
        let _ = Counter(label: "requests", dimensions: [("status", "ok")])
      }
      """
    #expect(check("telemetry-keys", good).isEmpty)
  }

  @Test func testClock() {
    let bad = """
      import Testing
      @Test func slow() async throws {
        try await Task.sleep(for: .seconds(1))
        Thread.sleep(forTimeInterval: 0.5)
        #expect(true == false)
      }
      """
    #expect(check("test-clock", bad, path: "Tests/ClockTests.swift").count == 2)

    let good = """
      import Testing
      @Test func fast(clock: TestClock) async throws {
        try await clock.sleep(for: .seconds(1))
        while !ready {
          try await Task.sleep(for: .milliseconds(5))
          if ready { break }
        }
        #expect(ready)
      }
      """
    #expect(check("test-clock", good, path: "Tests/ClockTests.swift").isEmpty)
    // Production files are ignored by test-clock
    #expect(
      check(
        "test-clock", "func retry() async throws { try await Task.sleep(for: .seconds(1)) }",
        path: "Sources/Retry.swift"
      ).isEmpty)
  }

  @Test func tokenCheck() {
    let bad = """
      struct SessionPayload: JWTPayload {
        let sub: String
        var expectedRole: String
      }
      final class ClassPayload: JWTPayload {
        let sub: String = ""
      }
      func parse(_ token: String, keys: JWTKeyCollection, jwt: JWTKit) throws {
        _ = try jwt.unverified(token, as: SessionPayload.self)
        _ = try keys.unverified(token, as: SessionPayload.self)
        _ = try jwt.decode(token, verify: false)
        _ = try jwt.sign(payload, alg: "none")
      }
      """
    #expect(check("token-check", bad).count == 6)

    let good = """
      struct SessionPayload: JWTPayload {
        let sub: String
        let exp: ExpirationClaim
      }
      func parse(_ token: String, jwt: JWTKit) throws {
        _ = try jwt.verify(token, as: SessionPayload.self)
      }
      """
    #expect(check("token-check", good).isEmpty)
  }

  @Test func weakCrypto() {
    let bad = """
      typealias LegacyHash = Insecure.MD5
      func sign(_ data: Data, key: SymmetricKey) {
        _ = Crypto.Insecure.MD5.hash(data: data)
        _ = Insecure.SHA1.hash(data: data)
        _ = HMAC<Insecure.MD5>.authenticationCode(for: data, using: key)
        _ = kCCAlgorithmDES
        CC_MD5(nil, 0, nil)
      }
      """
    #expect(check("weak-crypto", bad).count == 6)

    let good = """
      func sign(_ data: Data, key: SymmetricKey) {
        _ = SHA256.hash(data: data)
        _ = HMAC<SHA256>.authenticationCode(for: data, using: key)
      }
      """
    #expect(check("weak-crypto", good).isEmpty)
  }

  @Test func boundedRead() {
    let bad = """
      func upload(request: Request, packed: Data) async throws {
        _ = try await request.body.collect(upTo: .max)
        _ = try await request.body.collect()
        _ = try packed.decompressed(using: .zlib)
      }
      """
    #expect(check("bounded-read", bad).count == 3)

    let good = """
      func upload(request: Request, packed: Data) async throws {
        _ = try await request.body.collect(upTo: 1_048_576)
        _ = try decompress(packed, maxOutputLength: 1_048_576)
      }
      """
    #expect(check("bounded-read", good).isEmpty)
  }
}
