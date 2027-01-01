import CodingKitSwift
import Testing

/// Code that a wide exemption once hid, and code that a rule once took for a bug. An exemption holds
/// only where the function at hand proves it, and a name or a place far away proves nothing.
@Suite("What an exemption may hide")
struct ExemptionTests {
  typealias Case = PublicCodeTests.Case

  @Test(arguments: [clock, crypto, http, server, tests, device].flatMap(\.bugs))
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(arguments: [clock, crypto, http, server, tests, device].flatMap(\.lookalikes))
  func staysSilent(_ one: Case) {
    #expect(one.count == 0)
  }

  private typealias Cases = (bugs: [Case], lookalikes: [Case])

  // MARK: - test-clock

  private static let nap = "try await Task.sleep(for: .seconds(1))"

  private static func test(_ body: String) -> Case {
    Case("test-clock", "@Test func a() async throws { \(body) }", path: PublicCodeTests.test)
  }

  private static let clock: Cases = (
    bugs: [
      // The work is done when these hold, and a signal can say so.
      test("model.load(); \(nap); #expect(model.isLoading == false); #expect(model.count == 3)"),
      test("model.load(); \(nap); #expect(!model.isLoading)"),
      test("model.load(); \(nap); XCTAssertFalse(model.isLoading)"),
      test("model.load(); \(nap); XCTAssertFalse(model.isLoading); XCTAssertEqual(model.count, 3)"),
      test("start(); \(nap); #expect(!server.isStarting); #expect(server.port == 80)"),
      // The next check waits for something that came.
      test("model.load(); \(nap); XCTAssertNil(model.error); XCTAssertEqual(model.items, [1])"),
      test("run(); \(nap); #expect(errors.isEmpty); #expect(calls.count == 2)"),
      test("run(); \(nap); #expect(errors.isEmpty); let n = calls.count; #expect(n == 2)"),
      test("let value = try await load(); \(nap); #expect(errors.isEmpty); #expect(count == 2)"),
      test("let old = a.time; \(nap); #expect(a.time == old); #expect(calls.count == 2)"),
      // The test itself filled these, or asked for the row to go.
      test("queue.add(job); \(nap); #expect(queue.isEmpty)"),
      test("await MainActor.run { queue.add(job) }; \(nap); #expect(queue.isEmpty)"),
      test("store.deleteLater(id); \(nap); #expect(store.find(id) == nil)"),
      test("store.deleteLater(id); \(nap); let row = store.find(id); #expect(row == nil)"),
      test("queue.jobs = [job]; \(nap); #expect(queue.jobs.isEmpty)"),
      test("var jobs = [job]; run { jobs.removeAll() }; \(nap); #expect(jobs.isEmpty)"),
      test("var left = 3; run { left -= 1 }; \(nap); #expect(left == 0)"),
      // Something happened since the same check, or since the old value.
      test("#expect(a.count == 1); a.add(); a.removeLater(); \(nap); #expect(a.count == 1)"),
      test("#expect(server.isUp); server.restart(); \(nap); #expect(server.isUp)"),
      test("let old = a.count; a.add(); a.removeLater(); \(nap); #expect(a.count == old)"),
      // The test waits for each of these.
      test("let t = Task { \(nap); store.save() }; await t.value; #expect(store.count == 2)"),
      test("model.load(); try await Task { \(nap) }.value; #expect(model.items.count == 1)"),
      test("Task { \(nap) }; #expect(calls.count == 2)"),
      test("queue.asyncAfter(deadline: .now() + 1) { gate.signal() }; gate.wait(); #expect(a)"),
      test(
        "try await Task.sleep(for: .microseconds(Int.random(in: 0..<9))); #expect(calls == [1])"),
      // A type that conforms to something holds the helpers of a test too.
      Case(
        "test-clock", "final class Robot: NSObject { func settle() { sleep(2) } }",
        path: PublicCodeTests.test),
      Case(
        "test-clock", "class ViewTestBase: TestBase { func settle() { sleep(2) } }",
        path: PublicCodeTests.test),
    ],
    lookalikes: [
      // No signal says that nothing came.
      test("timer.cancel(); \(nap); #expect(calls.isEmpty)"),
      test("timer.cancel(); \(nap); #expect(source.openCount == 0); #expect(calls == [])"),
      test("timer.cancel(); \(nap); XCTAssertNil(last); XCTAssertEqual(calls.count, 0)"),
      test("timer.cancel(); \(nap); let calls = try await seen(); #expect(calls.isEmpty)"),
      test(
        "var calls: [Int] = []; job.onRun = { calls.append(1) }; \(nap); #expect(calls.isEmpty)"),
      test("let a = Fake(); run(a.open); \(nap); #expect(a.calls.isEmpty)"),
      // The test had this answer before it waited.
      test("let value = try await load(); \(nap); #expect(calls.count == 0); #expect(value == 42)"),
      test("let value = try await load(); \(nap); #expect(value == 42); #expect(calls.count == 0)"),
      // Nothing stands between the old value and the wait.
      test("let old = a.time; \(nap); #expect(a.time == old)"),
      test("let old = rows(); \(nap); let new = rows(); XCTAssertEqual(new, old)"),
      test("#expect(log == [1]); \(nap); #expect(log == [1])"),
      // A sleep of no time only lets another task run.
      test("try await Task.sleep(nanoseconds: 0); #expect(calls.count == 1)"),
      test("try await Task.sleep(for: .zero); #expect(calls.count == 1)"),
      test("try await Task.sleep(for: .seconds(0)); #expect(calls.count == 1)"),
    ]
  )

  // MARK: - weak-crypto

  private static func weak(_ code: String) -> Case { Case("weak-crypto", code) }

  private static let crypto: Cases = (
    bugs: [
      weak("let a = Insecure.SHA1.hash(data: Data(pin.utf8))"),
      weak("let a = Insecure.SHA1.hash(data: Data(pwd.utf8))"),
      weak("let a = Insecure.MD5.hash(data: Data(nonce.utf8))"),
      weak("let a = Insecure.MD5.hash(data: Data(activationCode.utf8))"),
      weak("let a = Insecure.MD5.hash(data: Data(confirmationCode.utf8))"),
      weak("let a = Insecure.MD5.hash(data: Data(backupCode.utf8))"),
      weak("let invite = Insecure.MD5.hash(data: Data(seed.utf8))"),
      weak("let csrf = Insecure.MD5.hash(data: Data(seed.utf8))"),
      weak("let session = Insecure.MD5.hash(data: Data(seed.utf8))"),
      weak(
        "func make() -> String { let sessionID = Insecure.MD5.hash(data: seed); return hex(sessionID) }"
      ),
      weak(
        "func f(email: String, code: String) { save(Insecure.MD5.hash(data: Data(code.utf8))) }"),
      weak("func save(pin: String) { let a = Insecure.SHA1.hash(data: Data(pin.utf8)); put(a) }"),
      weak(
        "func hash(_ a: String, salt: String) -> Digest { Insecure.SHA1.hash(data: Data((salt + a).utf8)) }"
      ),
      weak("func isLicensed(_ a: Data) -> Bool { Insecure.MD5.hash(data: a) == wanted }"),
      weak(
        "func lock(_ a: Data) { let key = SymmetricKey(data: Insecure.MD5.hash(data: a)); seal(key) }"
      ),

      // The line before says what goes in.
      weak(
        "func f(form: Form) { let a = Data(form.password.utf8); let b = Insecure.MD5.hash(data: a); find(b) }"
      ),
      weak(
        "func f(form: Form) { let password = form.text; let a = Data(password.utf8); send(Insecure.MD5.hash(data: a)) }"
      ),
      weak(
        "func f(form: Form) { var a = Insecure.MD5(); a.update(data: Data(form.password.utf8)); send(a.finalize()) }"
      ),
      weak(
        "func f(all: [Form]) { let b = all.map { one in let a = Data(one.password.utf8); return Insecure.MD5.hash(data: a) } }"
      ),
      // The code around it has the name.
      weak(
        "struct User { init(name: String, password: String) { let a = Data(password.utf8); digest = Insecure.MD5.hash(data: a) } }"
      ),
      weak(
        "struct Call { var signature: String { let a = Insecure.MD5.hash(data: body); return hex(a) } }"
      ),
      weak(
        "let sign: (Data) -> String = { body in let a = Insecure.MD5.hash(data: body); return hex(a) }"
      ),

      // The helper has a plain name, and the file hashes a password with it.
      weak(
        "extension String { var md5: String { hex(Insecure.MD5.hash(data: Data(utf8))) } }\nfunc login(password: String) { send(password.md5) }"
      ),
      weak(
        "func md5(_ a: String) -> String { hex(Insecure.MD5.hash(data: Data(a.utf8))) }\nfunc add(password: String) { save(md5(password)) }"
      ),
      weak(
        "enum Hash { static func md5(_ a: Data) -> String { hex(Insecure.MD5.hash(data: a)) } }\nfunc add(password: String) { save(Hash.md5(Data(password.utf8))) }"
      ),
      weak(
        "extension String { func sha1() -> String { var out = a; Data(utf8).withUnsafeBytes { _ = CC_SHA1($0.baseAddress, 9, &out) }; return hex(out) } }\nfunc check(_ password: String) -> Bool { user.hash == password.sha1() }"
      ),
      weak(
        "func md5(_ a: Data) -> String { hex(Insecure.MD5.hash(data: a)) }\nfunc add(form: Form) { let a = Data(form.password.utf8); save(md5(a)) }"
      ),
    ],
    lookalikes: [
      weak(
        "func isComplete(_ file: Data, md5: String) -> Bool { Insecure.MD5.hash(data: file).description == md5 }"
      ),
      weak("let etag = Insecure.MD5.hash(data: body).description"),
      weak(
        "func cachePath(for url: URL) -> String { hex(Insecure.MD5.hash(data: Data(url.path.utf8))) }"
      ),
      weak("func imageIdentity(_ image: Data) -> String { hex(Insecure.MD5.hash(data: image)) }"),
      weak("let a = Insecure.MD5.hash(data: Data(presetCode.utf8))"),
      // `URLSession` is no session of a user.
      weak(
        "func put(_ a: Data, session: URLSession) { session.send(a, md5: Insecure.MD5.hash(data: a)) }"
      ),
      // The helper hashes an address, and another line has the password.
      weak(
        "func md5(_ a: String) -> String { hex(Insecure.MD5.hash(data: Data(a.utf8))) }\nfunc add(password: String, url: URL) { check(password); save(md5(url.path)) }"
      ),
    ]
  )

  // MARK: - plain-http

  private static func address(_ code: String) -> Case { Case("plain-http", code) }

  private static let http: Cases = (
    bugs: [
      // The file shows the host.
      address(#"let apiHost = "api.example.com"; func f() { go("http://\(apiHost)/login") }"#),
      address(#"func f() { let apiHost = "api.example.com"; go("http://\(apiHost)/login") }"#),
      address(
        #"func f() { let host = isUp ? "api.example.com" : "localhost"; go("http://\(host)/a") }"#),
      address(#"func f() { let host = given ?? "api.example.com"; go("http://\(host)/a") }"#),
      address(#"func f() { go("http://\(given ?? "api.example.com")/a") }"#),
      address(
        #"func f() { var host = given; if host.isEmpty { host = "api.example.com" }; go("http://\(host)/a") }"#
      ),
      address(
        #"struct A { let host = "api.example.com"; func f() { go("http://\(host)/login") } }"#),
      address(
        #"struct A { let host = "api.example.com"; func f() { go("http://\(self.host)/login") } }"#),
      address(
        #"struct A { static let host = "api.example.com"; func f() { go("http://\(Self.host)/login") } }"#
      ),
      address(
        #"struct A { static let host = "api.example.com"; func f() { go("http://\(A.host)/login") } }"#
      ),
      address(
        #"enum A { case b, c; var host: String { switch self { case .b: "api.example.com"; case .c: "localhost" } }; func f() { go("http://\(host)/v1") } }"#
      ),
      address(
        #"let baseHost = "api.example.com"; func f() { go("http://" + baseHost + "/login") }"#),
      // A constant of another file is the program's own choice.
      address(#"func f() { go("http://\(Config.apiHost)/login") }"#),
      address(#"func f() { go("ws://\(Constants.chatHost)/chat") }"#),
      address(#"func f() { go("http://\(ProcessInfo.processInfo.environment["API_HOST"]!)/a") }"#),
      address(#"func f() { go("http://\(user):\(password)@\(host)/a") }"#),

      // These load what the address names.
      address(
        #"func f() { config.placeholderImageURL = URL(string: "http://cdn.example.com/p.png") }"#),
      address(
        #"func f() { avatar.load(placeholderURL: URL(string: "http://cdn.example.com/p.png")) }"#),
      address(
        #"struct NamespaceClient { func f() { get("http://k8s.example.com/api/v1/namespaces") } }"#),
      address(#"enum XMLNamespace { static let a = "http://media.example.com/rss/" }"#),
      address(#"let a = TextField("Server", text: $a, prompt: Text("http://media.example.com"))"#),
      address(#"let a = "http://purl.org/a.zip""#),
      address(#"let a = "http://www.itunes.com/a.zip""#),
    ],
    lookalikes: [
      // Whoever gave the host chose the address.
      address(#"func f(host: String) { go("http://\(host)/login") }"#),
      address(#"struct A { let host: String; func f() { go("http://\(host)/login") } }"#),
      address(#"let a = device.map { "http://\($0):\(port)" }"#),
      address(#"func f() { go("http://\(server.address)/a") }"#),
      address(#"func f() { let apiHost = "localhost"; go("http://\(apiHost)/login") }"#),
      address(
        #"func f(_ text: String) { var a = text; if a.first == "@" { a = "app://app.example.com/" + a } else { a = "http://" + a } }"#
      ),
      // The names of formats, which nobody loads.
      address(
        #"let a = ["http://purl.org/dc/elements/1.1/", "http://purl.org/rss/1.0/modules/content/"]"#
      ),
      address(#"let a = ["http://search.yahoo.com/mrss/", "http://www.rssboard.org/media-rss"]"#),
      address(#"let a = "http://www.itunes.com/dtds/podcast-1.0.dtd""#),
    ]
  )

  // MARK: - Servers

  private static func redirect(_ target: String) -> Case {
    Case("redirect-target", "func f(req: Request) -> Response { req.redirect(to: \(target)) }")
  }

  private static func check(_ call: String) -> Case {
    Case("check-answer", "func f(req: Request) { req.\(call); go() }")
  }

  private static func session(_ body: String) -> Case {
    Case("session-cookie", "func f(app: Application) { \(body) }")
  }

  private static func allows(_ signature: String) -> Case {
    Case(
      "fail-open",
      "func \(signature) -> Bool { do { return try match(rules) } catch { return true } }")
  }

  private static let server: Cases = (
    bugs: [
      allows("allowsDeletion(by user: User)"),
      allows("allowsLogin(for user: User)"),
      allows("allowsRequest(from ip: String)"),
      allows("allowsAction(_ action: Action, by user: User)"),
      check("verifyPermissions()"),
      check("verifyAccess()"),
      check("verifyOwner()"),
      check("verifyCSRF()"),
      // The name of a type says nothing about what it gives back.
      redirect("CallbackURL.from(req.query.next)"),
      redirect("RedirectURL.decode(req.query.next)"),
      redirect("MagicLink.target(req.query.next)"),
      redirect("DeepLink.parse(req.query.next)"),
      // A browser reads `/\evil.example` as `//evil.example`.
      Case(
        "redirect-target",
        #"func f(req: Request) -> Response { let next = req.query.next; guard next.hasPrefix("/\\") else { return .bad }; return req.redirect(to: next) }"#
      ),
      // A helper of the project, and not the function of zlib.
      Case("bounded-read", "func f(req: Request) throws { let body = try inflate(req.packed) }"),
      Case("bounded-read", "extension Data { func f() throws -> Data { try inflate() } }"),
      Case("bounded-read", "func f(req: Request) throws { try inflate(req.packed, options) }"),
      Case(
        "bounded-read",
        "import Hummingbird\nfunc f(request: Request) async throws { try await request.body.collect() }"
      ),
      Case("secret-answer", "struct PostDTO: Content { let title: String; let editToken: String }"),
      Case("secret-answer", "struct FormResponse: Content { let csrfSecret: String }"),
      Case(
        "secret-compare",
        "func f(a: Data, k: Key) -> Bool { Data(HMAC<SHA256>.authenticationCode(for: a, using: k)).base64EncodedString() == header }"
      ),
      session(
        "app.sessions.configuration.cookieFactory = { id in var a = HTTPCookies.Value(string: id.string); a.isSecure = true; return a }"
      ),
      Case(
        "session-cookie",
        "func make() -> SessionsConfiguration { .init(cookieName: \"app\") { HTTPCookies.Value(string: $0.string, isSecure: false) } }"
      ),
      session(
        "config.cookies = SessionsConfiguration(cookieName: \"app\") { .init(string: $0.string) }"),
      session(
        "var a = Cookie(name: \"session\", value: id); a.secure = false; a.httpOnly = true; a.sameSite = .lax"
      ),
    ],
    lookalikes: [
      Case("bounded-read", "func f() { let a = inflate(&stream, Z_NO_FLUSH) }"),
      Case("bounded-read", "func f() { let a = inflate(&self.stream, Z_FINISH) }"),
      Case("bounded-read", "func f() { with(&z) { p in let a = inflate(p, Z_SYNC_FLUSH) } }"),
      Case(
        "bounded-read",
        "import Vapor\nfunc f(req: Request) async throws { try await req.body.collect() }"),
      Case("secret-answer", "struct FormResponse: Content { let csrfToken: String }"),

      // Flags that are all set, in one place or line by line.
      session(
        "app.sessions.configuration = .init(cookieName: \"app\") { id in .init(string: id.string, expires: .init(timeIntervalSinceNow: 86_400), isSecure: true, isHTTPOnly: true, sameSite: .lax) }"
      ),
      session(
        "app.sessions.configuration.cookieFactory = { id in var a = HTTPCookies.Value(string: id.string); a.isSecure = true; a.isHTTPOnly = true; a.sameSite = .lax; return a }"
      ),
      session(
        "var a = Cookie(name: \"session\", value: id); a.secure = true; a.httpOnly = true; a.sameSite = .lax"
      ),
      // A cookie for the language is no session.
      session(
        "let a = LanguageMiddleware(cookieName: \"lang\") { HTTPCookies.Value(string: $0) }"),
      session("let a = ThemeMiddleware(cookieName: \"theme\") { .init(string: $0) }"),

      // The default privacy of both hides a string.
      Case("safe-logs", #"import os; func f() { os_log("login with \(token)") }"#),
      Case("safe-logs", #"import os; func f() { os_log(.info, "mail to \(email)") }"#),

      // A relation only reaches the rows of its owner.
      Case(
        "write-needs-where",
        "func f(db: Database) { user.$posts.query(on: db).set(\\.$isOld, to: true).update() }"),
      Case("write-needs-where", "func f(db: Database) { user.$tokens.query(on: db).delete() }"),

      // A function between the error and the answer chooses the text.
      Case(
        "error-text",
        "func f() -> Response { do { return try g() } catch { let text = publicMessage(for: error); return Response(status: .internalServerError, body: .init(string: text)) } }"
      ),
      Case(
        "error-text",
        "func f() -> Response { do { return try g() } catch { let text = error.localizedDescription; return Response(status: .internalServerError, body: .init(string: redact(text))) } }"
      ),
    ]
  )

  // MARK: - failable-tests

  private static func failable(_ body: String) -> Case {
    Case("failable-tests", "@Test func a() { \(body) }", path: PublicCodeTests.test)
  }

  private static let tests: Cases = (
    bugs: [
      failable("let sum = add(2, 2)\n  // #expect(sum == 4)\n"),
      failable("let sum = add(2, 2); print(sum) /* XCTAssertEqual(sum, 4) */"),
      failable("let sum = add(2, 2)\n  // TODO: check the sum\n"),
      failable("let sum = add(2, 2); _ = sum == 4"),
      failable("let isRight = add(2, 2) == 4; log(isRight)"),
      failable("let done = expectation(description: \"loads\"); client.load { done.fulfill() }"),
      failable("let done = XCTestExpectation(); client.load { done.fulfill() }"),
    ],
    lookalikes: [
      failable(
        "let done = expectation(description: \"a\"); load { done.fulfill() }; wait(for: [done])"),
      failable("let b: any Pet = .cat(name: 1); _ = b // it compiles"),
      failable("module.emit(event: 1)"),
      failable("items.removeAll { $0 == 1 }"),
      failable("if size == 1 { module.emit(event: 1) }"),
    ]
  )

  // MARK: - Apps

  private static let device: Cases = (
    bugs: [
      // The function gives the value to a query.
      Case(
        "mobile-keychain-accessibility",
        "struct A { var accessibility: String { KeychainAccessible.always.rawValue } }"),
      Case(
        "mobile-keychain-accessibility",
        "struct A { func access() -> String { Accessibility.always.rawValue } }"),
      Case(
        "mobile-keychain-accessibility",
        "let access = lazily { KeychainAccessible.always.rawValue }"),
    ],
    lookalikes: [
      // This one gives JavaScript a constant, and sets no item.
      Case(
        "mobile-keychain-accessibility",
        #"Constant("ALWAYS") { KeychainAccessible.always.rawValue }"#)
    ]
  )

  /// Nobody can time a comparison on the device of its owner, unless the app opens a listener.
  @Test(arguments: [Profile.mobile, .nativeModule])
  func anAppThatListensComparesInConstantTime(_ profile: Profile) {
    func count(_ code: String, _ profile: Profile) -> Int {
      let source = SourceFile.parse(path: "Sources/App/Pairing.swift", text: code)
      return CLI.analyze(source: source, profile: profile).filter { $0.rule == "secret-compare" }
        .count
    }
    let check = "func accept(_ request: Pairing) -> Bool { request.token == pairingToken }"
    #expect(count("struct A { \(check) }", profile) == 0)
    #expect(count("struct A { \(check) }", .library) == 1)
    #expect(count("struct A { let listener: NWListener; \(check) }", profile) == 1)
    #expect(count("import UIKit\nstruct A { let listener: NWListener; \(check) }", profile) == 1)
  }
}
