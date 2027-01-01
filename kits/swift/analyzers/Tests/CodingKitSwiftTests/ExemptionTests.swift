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
      // A check for nothing waits for a change, or for something that may come later.
      test("enqueue(job); \(nap); #expect(queue.isEmpty)"),
      test("session.logout(); \(nap); #expect(store.token == nil)"),
      test("timer.cancel(); \(nap); #expect(calls.isEmpty)"),
      test("timer.cancel(); \(nap); #expect(source.openCount == 0); #expect(calls == [])"),
      test("timer.cancel(); \(nap); XCTAssertNil(last); XCTAssertEqual(calls.count, 0)"),
      test("timer.cancel(); \(nap); let calls = try await seen(); #expect(calls.isEmpty)"),
      test(
        "var calls: [Int] = []; job.onRun = { calls.append(1) }; \(nap); #expect(calls.isEmpty)"),
      test("let value = try await load(); \(nap); #expect(calls.count == 0); #expect(value == 42)"),
      // A type that conforms to something holds the helpers of a test too.
      Case(
        "test-clock", "final class Robot: NSObject { func settle() { sleep(2) } }",
        path: PublicCodeTests.test),
      Case(
        "test-clock", "class ViewTestBase: TestBase { func settle() { sleep(2) } }",
        path: PublicCodeTests.test),
    ],
    lookalikes: [
      // Nothing stands between the old value and the wait.
      test("let old = a.time; \(nap); #expect(a.time == old)"),
      test("let old = rows(); \(nap); let new = rows(); XCTAssertEqual(new, old)"),
      test("#expect(log == [1]); \(nap); #expect(log == [1])"),
      test("timer.cancel(); #expect(calls.isEmpty); \(nap); #expect(calls.isEmpty)"),
      // The test had this answer before it waited.
      test(
        "let value = try await load(); let old = a.time; \(nap); #expect(a.time == old); #expect(value == 42)"
      ),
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
      // The pin of a certificate, the check of an update, and a signature that others can make.
      weak("func isPinned(_ a: Data) -> Bool { Insecure.SHA1.hash(data: a).hex == pinned }"),
      weak("func isComplete(_ a: Data) -> Bool { Insecure.MD5.hash(data: a).hex == checksum }"),
      weak("let a = Insecure.MD5.hash(data: key + body).hex"),
      // The code around a hash doesn't show who trusts it.
      weak("let etag = Insecure.MD5.hash(data: body).description"),
      weak(
        "func cachePath(for url: URL) -> String { hex(Insecure.MD5.hash(data: Data(url.path.utf8))) }"
      ),
      weak("func uuid5(name: Data) { CC_SHA1(name.bytes, count, &digest) }"),
      weak(#"func f(a: String) { switch a { case "MD5": add(Insecure.MD5()); default: stop() } }"#),
      weak(
        "extension String { var md5: String { hex(Insecure.MD5.hash(data: Data(utf8))) } }\nfunc login(password: String) { send(password.md5) }"
      ),
      weak("let a = HMAC<Insecure.MD5>.authenticationCode(for: body, using: key)"),
      weak("let a = HMAC<SHA256>.authenticationCode(for: Insecure.SHA1.hash(data: b), using: key)"),
    ],
    lookalikes: [
      // No attack on SHA-1 reaches it inside an HMAC, and one-time codes ask for it.
      weak("let a = HMAC<Insecure.SHA1>.authenticationCode(for: body, using: key)"),
      weak("let a = Crypto.HMAC<Insecure.SHA1>(key: key)"),
      weak("func send(_ code: HMAC<Insecure.SHA1>.MAC) { put(code) }"),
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

      // Nothing here says that the host is this machine.
      address(#"func f(host: String) { go("http://\(host)/login") }"#),
      address(#"func f() { go("http://\(config.host)/login") }"#),
      address(#"func f() async { let reply = await find(); go("http://\(reply.host)/login") }"#),
      address(#"struct A { let host: String; func f() { go("http://\(host)/login") } }"#),
      address(#"struct A { var host = "localhost"; func f() { go("http://\(host)/login") } }"#),
      address(#"func f(host: String?) { go("http://\(host ?? "localhost")/login") }"#),
      address(#"func f() { let host = "localhost" + suffix; go("http://\(host)/login") }"#),
      address(
        #"func f() { var host = "localhost"; if isLive { host = given }; go("http://" + host) }"#),
      address(#"let a = device.map { "http://\($0):\(port)" }"#),
      address(#"func f() { go("http://\(server.address)/a") }"#),
      address(
        #"func f(_ text: String) { var a = text; if a.first == "@" { a = "app://app.example.com/" + a } else { a = "http://" + a } }"#
      ),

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
      // The file shows that the host is this machine.
      address(#"func f() { let apiHost = "localhost"; go("http://\(apiHost)/login") }"#),
      address(#"struct A { let host = "127.0.0.1"; func f() { go("http://\(host):\(port)/a") } }"#),
      address(#"func f() { let host = isIPv6 ? "[::1]" : "localhost"; go("http://" + host) }"#),
      address(
        #"enum A { case b, c; var host: String { switch self { case .b: "127.0.0.1"; case .c: "localhost" } }; func f() { go("http://\(host)/v1") } }"#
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

  /// A redirect after a helper of the same file said yes.
  private static func helper(_ declaration: String, _ call: String) -> String {
    "\(declaration)\nfunc f(req: Request) -> Response { let next = req.query.next; guard \(call) else { return .bad }; return req.redirect(to: next) }"
  }
  private static let slashes =
    #"func isLocalPath(_ a: String) -> Bool { a.hasPrefix("/") && !a.hasPrefix("//") }"#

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
      Case("redirect-target", helper(slashes, "isLocalPath(next)")),
      Case("redirect-target", helper(slashes, "isLocalPath(next) == true")),
      Case(
        "redirect-target",
        helper("func isSafeRedirect(_ a: String) -> Bool { true }", "isSafeRedirect(next)")),
      Case(
        "redirect-target",
        helper("func isValidPath(_ a: String) -> Bool { !a.isEmpty }", "isValidPath(next)")),
      Case(
        "redirect-target",
        helper(
          #"func isValidPath(_ a: String) -> Bool { if a == "/" { return true }; return a.hasPrefix("/") }"#,
          "isValidPath(next)")),
      // It checks another value than the one that the redirect gets.
      Case(
        "redirect-target",
        helper(
          "func isSafe(_ a: String, for b: String) -> Bool { allowed.contains(b) }",
          "isSafe(next, for: user)")),
      Case(
        "redirect-target",
        helper(
          #"let isLocalPath = { (a: String) in a.hasPrefix("/") && !a.hasPrefix("//") }"#,
          "isLocalPath(next)")),
      Case(
        "redirect-target",
        helper(
          #"extension String { func isLocalPath() -> Bool { hasPrefix("/") && !hasPrefix("//") } }"#,
          "next.isLocalPath()")),
      // A tab between two slashes goes away, so a helper has to refuse it too.
      Case(
        "redirect-target",
        helper(
          #"func isLocalPath(_ a: String) -> Bool { a.hasPrefix("/") && !a.hasPrefix("//") && !a.contains("\\") }"#,
          "isLocalPath(next)")),
      // A helper that throws, and one that gives back the address.
      Case(
        "redirect-target",
        #"func validate(_ a: String) throws { guard a.hasPrefix("/") else { throw Abort(.badRequest) } }; func f(req: Request) throws -> Response { let next = req.query.next; try validate(next); return req.redirect(to: next) }"#
      ),
      Case(
        "redirect-target",
        #"func isValid(_ a: String) throws -> Bool { allowed.contains(a) }; func f(req: Request) throws -> Response { let next = req.query.next; try isValid(next); return req.redirect(to: next) }"#
      ),
      Case(
        "redirect-target",
        #"func safePath(_ a: String) -> String { a.hasPrefix("/") && !a.hasPrefix("//") ? a : "/" }; func f(req: Request) -> Response { req.redirect(to: safePath(req.query.next)) }"#
      ),
      Case(
        "redirect-target",
        #"extension String { func safePath() -> String { hasPrefix("/") ? self : "/" } }; func f(req: Request) -> Response { let next = req.query.next; return req.redirect(to: next.safePath()) }"#
      ),
      Case(
        "redirect-target",
        helper(
          #"func isLocalPath(_ a: String) -> Bool { a.hasPrefix("/orders/") || a.hasPrefix("/") }"#,
          "isLocalPath(next)")),
      // This looks for anything but a backslash.
      Case(
        "redirect-target",
        helper(
          "",
          #"next.hasPrefix("/"), !next.hasPrefix("//"), !next.contains(where: { $0 != "\\" && !$0.isWhitespace })"#
        )),
      // It asks itself, and never a list.
      Case(
        "redirect-target", helper("func isSafe(_ a: String) -> Bool { isSafe(a) }", "isSafe(next)")),

      // The other rules that count a check read the helper too.
      Case(
        "code-from-input",
        "func isSafeName(_ a: String) -> Bool { !a.isEmpty }\nfunc f(req: Request) { let name = req.query.plugin; guard isSafeName(name) else { return }; dlopen(name, 1) }"
      ),
      // A helper of the project, and not the function of zlib.
      Case("bounded-read", "func f(req: Request) throws { let body = try inflate(req.packed) }"),
      Case("bounded-read", "extension Data { func f() throws -> Data { try inflate() } }"),
      Case("bounded-read", "func f(req: Request) throws { try inflate(req.packed, options) }"),
      Case("bounded-read", "func f(data: Data) throws { try inflate(data, Z_NO_FLUSH) }"),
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
      // `$0` is the first value of a closure, and no relation.
      Case(
        "write-needs-where",
        "func f(db: Database) async throws { [User.self, Post.self].asyncForEach { try await $0.query(on: db).delete() } }"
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
      Case(
        "bounded-read",
        "import zlib\nfunc f() { with(&z) { p in let a = inflate(p, Z_SYNC_FLUSH) } }"),
      Case(
        "bounded-read",
        "#if Compression\nimport CServerZlib\n#endif\nfunc f() { let a = unsafe inflate(self.stream, Z_NO_FLUSH) }"
      ),

      // The body of the helper compares with a list, or with the start of a path of ours.
      Case(
        "redirect-target",
        helper(
          "func isSafeRedirect(_ a: String) -> Bool { allowed.contains(a) }", "isSafeRedirect(next)"
        )),
      Case(
        "redirect-target",
        helper(
          #"func isLocalPath(path: String) -> Bool { path.hasPrefix("/orders/") }"#,
          "isLocalPath(path: next)")),
      Case(
        "redirect-target",
        helper(
          #"func isValidPath(_ a: String) -> Bool { guard let url = URL(string: a) else { return false }; return url.host == "app.example.com" }"#,
          "isValidPath(next)")),
      Case(
        "redirect-target",
        helper(
          #"extension String { func isLocalPath() -> Bool { hasPrefix("/orders/") } }"#,
          "next.isLocalPath()")),
      // Slashes, backslashes and the characters that a browser drops.
      Case(
        "redirect-target",
        helper(
          #"func isLocalPath(_ a: String) -> Bool { a.hasPrefix("/") && !a.hasPrefix("//") && !a.contains("\\") && a.rangeOfCharacter(from: .controlCharacters) == nil }"#,
          "isLocalPath(next)")),
      Case(
        "redirect-target",
        helper(
          "",
          #"next.hasPrefix("/"), !next.hasPrefix("//"), !next.contains(where: { $0 == "\\" || $0.isWhitespace })"#
        )),
      Case(
        "redirect-target",
        #"func validate(_ a: String) throws { guard allowed.contains(a) else { throw Abort(.badRequest) } }; func f(req: Request) throws -> Response { let next = req.query.next; try validate(next); return req.redirect(to: next) }"#
      ),
      Case(
        "redirect-target",
        #"func safePath(_ a: String) -> String { guard allowed.contains(a) else { return "/" }; return a }; func f(req: Request) -> Response { req.redirect(to: safePath(req.query.next)) }"#
      ),
      Case(
        "code-from-input",
        "func isSafeName(_ a: String) -> Bool { allowed.contains(a) }\nfunc f(req: Request) { let name = req.query.plugin; guard isSafeName(name) else { return }; dlopen(name, 1) }"
      ),
      // Its body is in another file, so only the name is there to read.
      Case("redirect-target", helper("", "isLocalPath(next)")),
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
      Case(
        "write-needs-where",
        "func f(db: Database) { users.forEach { $0.$tokens.query(on: db).delete() } }"),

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

  /// An app can open a port too, in this file or in another one.
  @Test(
    arguments: [Profile.mobile, .nativeModule],
    [
      "", "import GCDWebServer", "import Vapor", "import Network", "import UIKit", "import SwiftUI",
      "import ExpoModulesCore", "class Helper: NSObject, NSXPCListenerDelegate {}",
    ])
  func anAppCanBeAServerToo(_ profile: Profile, _ start: String) {
    let code =
      "\(start)\nstruct A { func accept(_ request: Pairing) -> Bool { request.token == pairingToken } }"
    let source = SourceFile.parse(path: "Sources/App/Pairing.swift", text: code)
    let found = CLI.analyze(source: source, profile: profile).filter { $0.rule == "secret-compare" }
    #expect(found.count == 1)
  }
}
