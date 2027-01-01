import CodingKitSwift
import Testing

/// False reports that public Swift projects showed, each beside the bugs that look like it.
@Suite("False reports from public projects")
struct FalseReportTests {
  typealias Case = PublicCodeTests.Case

  @Test(arguments: [clockBugs, compareBugs, answerBugs, readBugs, otherBugs].flatMap(\.self))
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(
    arguments: [
      clockLookalikes, compareLookalikes, answerLookalikes, readLookalikes, otherLookalikes,
    ].flatMap(\.self))
  func staysSilent(_ one: Case) {
    #expect(one.count == 0)
  }

  // MARK: - test-clock

  private static func clock(_ body: String) -> Case {
    Case(
      "test-clock", "@Test func a() async throws { \(body); #expect(b) }",
      path: PublicCodeTests.test)
  }

  private static let nap = "try await Task.sleep(for: .milliseconds(5))"

  static let clockLookalikes: [Case] = [
    // A loop that ends when the work is done waits no longer than it must.
    clock("for _ in 0..<100 where !ready.value { \(nap) }"),
    clock("for _ in 0..<100 where jobs.value.count < count { \(nap) }"),
    clock("while !ready { \(nap) }"),
    clock("while !ready(), ContinuousClock.now < deadline { \(nap) }"),
    clock("while tries < 10 && !ready { tries += 1; \(nap) }"),
    clock("while items.count < 3 { items += try await read(); \(nap) }"),
    clock("repeat { \(nap) } while !ready"),
    clock("while !done { \(nap); if await check() { done = true } }"),
    clock("while !done { \(nap); done = await check() }"),
    // The round itself asks, and a local keeps the answer.
    clock("while !done { \(nap); let isUp = await check(); done = isUp }"),
    clock("while !done { \(nap); let isUp = await check(); if isUp { done = true } }"),
    clock("for _ in 0..<80 where still < 6 { \(nap); still = size() == last ? still + 1 : 0 }"),
    clock(
      "for _ in 0..<80 where still < 6 { \(nap); let now = try room(); still = now == last ? still + 1 : 0; last = now }"
    ),
    clock(
      "for _ in 0..<80 where still < 6 { \(nap); let same = view.size == last; still = same ? still + 1 : 0 }"
    ),
    clock("while hits < 3 { \(nap); if server.isUp { hits += 1 } }"),
    clock("while hits < 3 { \(nap); guard poll() else { continue }; hits += 1 }"),
    clock("while !done { \(nap); do { try connect(); done = true } catch {} }"),
    clock("let ready = Flag(); while !ready.value { \(nap) }"),
    clock("let isReady = { a.b }; while !isReady() { \(nap) }"),
    clock("var ready = false; load { ready = true }; while !ready { \(nap) }"),
    clock("for _ in 0..<100 where !ready { \(nap) }"),
    clock("while state.count < 3 { state.tries += 1; \(nap) }"),
    // Another task writes to what the condition looks up.
    clock("let seen = Seen(); while seen[\"a\"] == nil { \(nap) }"),
    clock("let seen = Seen(); while seen[id]?.isDone != true { \(nap) }"),
    clock("while items.count < 3 { items = items + (try await read()); \(nap) }"),

    // A stub that answers late, or never.
    clock("$0.client.wait = { _, _ in try? await Task.sleep(for: .seconds(60)) }"),
    clock(
      "$0.client.wait = { while !Task.isCancelled { try? await Task.sleep(for: .seconds(9)) } }"),
    clock("self.client.send = { _ in try? await Task.sleep(for: .milliseconds(400)) }"),
    clock("let server = MockServer { _ in \(nap); return .ok }"),
    clock("let server = Server(handler: { _ in \(nap); return .ok })"),
    clock("let slowStub = { \(nap) }"),
    clock("let a = Model(loader: { _ in try await Task.sleep(for: .seconds(60)); throw E.a })"),
    clock("let a = Model(loader: { _ in try await Task.sleep(nanoseconds: 60_000_000_000) })"),
    clock("$0.client.wait = { await withLock { try? await Task.sleep(for: .seconds(60)) } }"),

    clock("let a = makeModel(sleep: { _ in try await Task.sleep(for: .seconds(60)) })"),
    clock("let never: Handler = { _ in try? await Task.sleep(for: .seconds(3600)) }"),
    Case(
      "test-clock",
      "func make(sleep: Sleep = { _ in try await Task.sleep(for: .seconds(600)) }) -> Model { a }",
      path: PublicCodeTests.test),

    // A clock of the test itself.
    clock("try await clock.sleep(until: later)"),
    Case(
      "test-clock",
      "final class FakeClock { func wait() async throws { try await sleep(until: t) } }",
      path: PublicCodeTests.test),
    Case(
      "test-clock",
      "final class FakeClock { func sleep(_ s: Int) { now += s }; func wait() { sleep(3) } }",
      path: PublicCodeTests.test),

    // The object goes away outside the loop.
    clock("weak var held = make(); while held != nil && Date() < end { \(nap) }"),
  ]

  static let clockBugs: [Case] = [
    clock("for _ in 0..<5 { \(nap) }"),
    clock("for i in 0..<5 where i % 2 == 0 { \(nap) }"),
    clock("while true { \(nap) }"),
    // These loops only count, or only watch the time.
    clock("while tries < 10 { tries += 1; \(nap) }"),
    clock("while tries < limit { tries = tries + 1; \(nap) }"),
    clock("while self.tries < 10 { self.tries += 1; \(nap) }"),
    clock("while self.tries < 10 { self.tries = self.tries + 1; \(nap) }"),
    // The body itself moves on what the condition reads.
    clock("while elapsed < 2 { \(nap); elapsed = Date().timeIntervalSince(start) }"),
    clock("while passed < 2 { \(nap); passed = Date().timeIntervalSince(start) }"),
    clock("while waited < 2000 { \(nap); waited += step }"),
    clock("while waited < 2000 { \(nap); waited += config.step }"),
    clock("while waited < limit { \(nap); waited += .milliseconds(5) }"),
    clock("while waited < limit { \(nap); waited = waited + step }"),
    clock("while waited < 2000 { i += 1; waited = i * 5; \(nap) }"),
    clock("while state.tries < 5 { \(nap); state.tries += 1 }"),
    clock("while !done { \(nap); done = true }"),
    clock("while !done { i += 1; \(nap); if i == 4 { done = true } }"),
    clock("var i = 0; while i < 5 { \(nap); i = next(i) }"),
    clock("while !done { i += 1; \(nap); let isLast = i == 4; if isLast { done = true } }"),
    clock("while !done { i += 1; \(nap); let isLast = i == 4; done = isLast }"),
    clock("while left > 0 { \(nap); left = left > 5 ? left - 5 : 0 }"),
    clock("while left > 0 { \(nap); if left > 5 { left -= 5 } else { left = 0 } }"),
    clock("while !done { \(nap); let now = Date(); done = now > end }"),
    // The condition never changes.
    clock("let always = true; while always { \(nap) }"),
    clock("var always = true; while always { \(nap) }"),
    clock("for _ in 0..<5 where enabled { \(nap) }"),
    clock("let enabled = flags.isOn; for _ in 0..<5 where enabled { \(nap) }"),
    Case(
      "test-clock",
      "final class T { let isOn = true; func a() { while self.isOn { usleep(9) } } }",
      path: PublicCodeTests.test),
    Case(
      "test-clock", "func wait(slow: Bool) { for _ in 0..<5 where !slow { usleep(9) } }",
      path: PublicCodeTests.test),
    // Clocks of C, and a stopwatch.
    clock("while time(nil) < end { \(nap) }"),
    clock("while mach_absolute_time() < end { \(nap) }"),
    clock("while stopwatch.elapsed < 2 { \(nap) }"),
    clock("while stopwatch.elapsedSeconds < 2 { \(nap) }"),
    clock("while ContinuousClock.now < deadline { \(nap) }"),
    clock("while Date() < deadline { \(nap) }"),
    clock("repeat { left -= 1; \(nap) } while left > 0"),
    // The loop doesn't wait for what its closure does.
    clock("while !ready { queue.run { \(nap) } }"),
    // These closures run at once, so the test waits for them.
    clock("await confirmation { try await Task.sleep(for: .seconds(60)) }"),
    clock("try await withMockServer { _ in \(nap) }"),
    clock("measure(block: { Thread.sleep(forTimeInterval: 60) })"),
    clock("await withLimit(work: { try? await Task.sleep(for: .seconds(60)) })"),
    clock("try await Task.sleep(for: .seconds(60))"),
    clock("sleep(1)"),
    clock("usleep(1000)"),
    clock("Task { \(nap) }"),
    clock("try await group.addTask { \(nap) }"),
    clock("let a = Model(loader: { _ in \(nap) })"),
    clock("let work = { \(nap) }"),
    clock("self.work = { \(nap) }"),
    clock("await MainActor.run { \(nap) }"),
    clock("try await { \(nap) }()"),

    // The check after the wait says what came.
    clock("\(nap); #expect(calls.count == 2); #expect(errors.isEmpty)"),
    clock("\(nap); let calls = seen(); #expect(calls.isReady)"),
    clock("\(nap); XCTAssertEqual(calls.count, 1)"),
    clock("let first = watch.time; \(nap); #expect(watch.time > first)"),
    clock("let first = watch.time; \(nap); #expect(watch.time == 3)"),
    clock("#expect(calls.isEmpty); \(nap); #expect(calls == [1])"),
    clock("socket.fail(); \(nap); await client.send(edit); #expect(socket.sent.isEmpty)"),
    // These closures wait, and then check or report what came.
    clock("Task { \(nap); #expect(calls.count == 1) }"),
    clock("queue.asyncAfter(deadline: .now() + 1) { XCTAssertTrue(view.isReady) }"),
    clock("queue.asyncAfter(deadline: .now() + 1) { done.fulfill() }"),
    clock("await withCheckedContinuation { c in queue.asyncAfter(deadline: soon) { c.resume() } }"),
    Case(
      "test-clock", "struct ViewTests { func render() async throws { \(nap); view.layout() } }",
      path: PublicCodeTests.test),
  ]

  // MARK: - secret-compare

  static let compareLookalikes: [Case] = [
    Case(
      "secret-compare",
      """
      enum A { struct Body { let token: UUID } }
      enum B { struct Body { let token: Int } }
      func f(b: Body) -> Bool { sent.token == b.token }
      """),
    Case(
      "secret-compare",
      """
      struct Job { let token: UUID }
      struct Pool { var last: Job; func f(o: O) -> Bool { o.token == self.last.token } }
      """),
    // A number or a UUID has no prefix to guess, and `==` takes two values of one type.
    Case("secret-compare", "func f(token: UInt64) -> Bool { stageToken == token }"),
    Case("secret-compare", "func f(token: Int?) -> Bool { state.pending.token == token }"),
    Case("secret-compare", "func f(token: Foundation.UUID) -> Bool { state.token != token }"),
    Case(
      "secret-compare",
      "func f() { let token = UUID(); guard state.taskToken == token else { return } }"),
    Case(
      "secret-compare",
      "struct S { var stageToken = 0; func f() -> Bool { stageToken == tokens.token } }"),
    Case(
      "secret-compare",
      "struct S { static let token = UUID(); func f() -> Bool { a.token == S.token } }"),
    Case(
      "secret-compare",
      "struct R { let sessionToken: Int }\nfunc f(r: R) -> Bool { engine.owner() == r.sessionToken }"
    ),
    Case(
      "secret-compare",
      "struct R { let token: Int }\nfunc f() { let r = R(token: 1); if last.token == r.token { a() } }"
    ),
    Case(
      "secret-compare",
      "func f(token: UInt64) -> Bool { let mine = token; return state.token == mine }"),
    Case(
      "secret-compare",
      "func f() { let token = UInt64.random(in: 0...9); if state.token == token { a() } }"),
    Case(
      "secret-compare", "func f(token: Int, tokens: [Int]) -> Bool { tokens.contains(token) }"),
  ]

  /// Two types that share a name, where only one holds a number.
  private static let twoBodies = """
    enum Device { struct Body { let token: UUID } }
    enum Session { struct Body { let token: String } }

    """

  static let compareBugs: [Case] = [
    Case("secret-compare", twoBodies + "func f(b: Body) -> Bool { sent.token == b.token }"),
    Case(
      "secret-compare",
      twoBodies + "func f() -> Bool { let b = Body(token: t); return sent.token == b.token }"),
    Case(
      "secret-compare",
      twoBodies + "extension Session.Body { func f(o: O) -> Bool { o.token == self.token } }"),
    Case(
      "secret-compare",
      twoBodies + "extension Session.Body { func f(o: O) -> Bool { o.token == token } }"),
    Case(
      "secret-compare",
      """
      enum Device { struct Body { let token: UUID } }
      enum Session { struct Body { let token: String; func f(o: O) -> Bool { o.token == self.token } } }
      """),
    Case(
      "secret-compare",
      """
      enum A { struct Body { let held: R }; struct R { let token: UUID } }
      enum B { struct Body { let held: Q; func f(o: O) -> Bool { o.token == self.held.token } } }
      struct Q { let token: String }
      """),
    Case(
      "secret-compare",
      "struct R { let token: Int }\nfunc f<R: HasToken>(r: R) -> Bool { sent.token == r.token }"),
    Case(
      "secret-compare",
      "struct R { let token: Int }\nstruct Box<R: HasToken> { func f(r: R) -> Bool { sent.token == r.token } }"
    ),
    Case(
      "secret-compare",
      "struct R { let token: Int }\nenum N { typealias R = Login; static func f(r: R) -> Bool { sent.token == r.token } }"
    ),
    Case(
      "secret-compare",
      "enum N { typealias UUID = String; static func f(token: UUID) -> Bool { sent.token == token } }"
    ),
    Case(
      "secret-compare",
      "let token = 1\nextension Login { func f(o: O) -> Bool { o.token == token } }"),
    Case("secret-compare", "func f(token: String) -> Bool { stored.token == token }"),
    Case("secret-compare", "func f(token: Data) -> Bool { stored.token == token }"),
    Case("secret-compare", "func f(token: [UInt8]) -> Bool { stored.token == token }"),
    Case("secret-compare", "func f(token: Array<UInt8>) -> Bool { stored.token == token }"),
    Case("secret-compare", "func f(token: ArraySlice<UInt8>?) -> Bool { stored.token == token }"),
    Case("secret-compare", "func f(token: Token<Int>) -> Bool { stored.token == token }"),
    Case(
      "secret-compare",
      "func f() -> Bool { let token = UUID().uuidString; return sent.token == token }"),
    Case(
      "secret-compare",
      "func f() -> Bool { let token = String(Int(1)); return sent.token == token }"),
    Case(
      "secret-compare",
      "func f(id: UUID) -> Bool { let token = id.uuidString; return sent.token == token }"),
    // The number belongs to another type, or to an outer variable of the same name.
    Case(
      "secret-compare",
      "struct R { let token: Int }\nfunc f(s: Stored) -> Bool { sent.token == s.token }"),
    Case(
      "secret-compare", "let token = 1\nfunc f(token: String) -> Bool { stored.token == token }"),
    Case(
      "secret-compare",
      "func f(token: Int, apiKey: String) -> Bool { token == 1 || sent == apiKey }"),
  ]

  // MARK: - check-answer

  static let answerLookalikes: [Case] = [
    // This puts the credentials into the request, and has no answer.
    Case("check-answer", "func f() { server.authorize(&request); send(request) }"),
    Case(
      "check-answer",
      "func f() async { await server?.authorize(&request, scope: s); send(request) }"),
    Case("check-answer", "func f() { signer.authenticate(request: &request) }"),
    Case("check-answer", "func f() { signer.authorize(&urlRequest) }"),
    Case("check-answer", "func f() { signer.authorize(&self.req) }"),
    Case("check-answer", "func f() throws { try signer.authorize(&request) }"),
    Case(
      "check-answer",
      "func authorize(_ r: inout URLRequest) -> Void {}\nfunc f() { authorize(&request) }"),
  ]

  static let answerBugs: [Case] = [
    Case("check-answer", "func f() { server.authorize(user); send(request) }"),
    Case("check-answer", "func f() { _ = server.authorize(&request) }"),
    // The file shows that this one answers.
    Case(
      "check-answer",
      """
      @discardableResult func authenticate(_ r: inout ClientRequest) -> Bool { false }
      func f() { authenticate(&request); send(request) }
      """),
    // `try?` drops the error that says no.
    Case("check-answer", "func f() { try? signer.authorize(&request); send(request) }"),
    Case(
      "check-answer", "func f() async { await (try? signer.authorize(&request)); send(request) }"),
    // Only a request takes credentials. Anything else that comes back is an answer.
    Case("check-answer", "func f() { authenticate(error: &error); go() }"),
    Case("check-answer", "func f() { authenticate(&request, error: &error); go() }"),
    Case("check-answer", "func f() { authorize(&state); go() }"),
    Case("check-answer", "func f() { authorize(&reason); go() }"),
    Case("check-answer", "func f() { verify(&session); go() }"),
    Case("check-answer", "func f() { verify(&request); go() }"),
    Case("check-answer", "func f() { validate(&context); go() }"),
    // The `inout` of these takes the reason or the item, and the answer is still lost.
    Case("check-answer", "func f() { SecTrustEvaluateWithError(trust, &error); go() }"),
    Case("check-answer", "func f() { SecItemCopyMatching(q, &item); go() }"),
    Case("check-answer", "func f() { SecRandomCopyBytes(kSecRandomDefault, 32, &bytes); go() }"),
    Case("check-answer", "func f() { verify(signature, &error); go() }"),
    Case("check-answer", "func f() { validateToken(&token); go() }"),
    Case("check-answer", "func f() { isValidSignature(&context); go() }"),
  ]

  // MARK: - bounded-read

  private static func read(_ call: String, _ module: String = "Vapor") -> Case {
    Case(
      "bounded-read",
      "import \(module)\nfunc f(req: Request) async throws { _ = try await \(call) }")
  }

  static let readLookalikes: [Case] = [
    // Vapor stops at 16 KB, or at the size that the route names.
    read("req.body.collect()"),
    read("req.body.collect().get()"),
    read("req.body.collect(max: 1 << 20)"),
    read("req.body.collect(max: .default)"),
  ]

  static let readBugs: [Case] = [
    read("req.body.collect(max: nil)"),
    read("req.body.collect(max: .max)"),
    read("req.body.collect(max: Int.max)"),
    read("req.body.collect(max: .unlimited)"),
    read("req.body.collect(upTo: .max)"),
    read("request.body.collect(upTo: .max)", "Hummingbird"),
    read("packed.decompressed(using: .zlib)"),
    read("packed.inflate()"),
  ]

  // MARK: - The other rules

  static let otherLookalikes: [Case] = [
    // A checksum, a cache key, and the hash that a format or the caller asks for.
    Case("weak-crypto", "let key = Insecure.MD5.hash(data: Data(url.utf8))"),
    Case("weak-crypto", "func uuid5(name: Data) { CC_SHA1(name.bytes, count, &digest) }"),
    Case("weak-crypto", #"func f(a: String) { switch a { case "MD5": add(Insecure.MD5()) } }"#),
    // A SHA-1 inside an HMAC isn't broken, and one-time codes and OAuth 1 ask for it.
    Case("weak-crypto", "let code = HMAC<Insecure.SHA1>.authenticationCode(for: a, using: key)"),
    Case(
      "weak-crypto", "func digest(_ kind: Kind) -> Digest { kind == .old ? CC_MD5 : CC_SHA256 }"),

    // Whoever set the host chose the address, such as a server on the same network.
    Case("plain-http", #"let u = "http://\(host):\(port)""#),
    Case("plain-http", #"if !text.contains("://") { text = "http://" + text }"#),
    // These write to no log.
    Case("safe-logs", "let bits = log2(token.count) + naturalLog(token.count)"),
    Case("safe-logs", #"let a = catalog("\(user.email)")"#),

    // The code that CryptoKit gives back compares itself in constant time.
    Case(
      "secret-compare",
      "func f(a: Data, k: Key) -> Bool { let mac = HMAC<SHA256>.authenticationCode(for: a, using: k); return mac == sent }"
    ),
    // A code that opens nothing.
    Case("secret-compare", "let same = statusCode == other || timeCode == other"),

    // The session of Vapor, with every flag.
    vaporSession(
      " = .init(cookieName: \"app\") { .init(string: $0.string, isSecure: true, isHTTPOnly: true, sameSite: .lax) }"
    ),

    Case(
      "write-needs-where",
      "func f(db: Database) { User.query(on: db).filter(\\.$id == id).set(\\.$isOn, to: false).update() }"
    ),
    Case("write-needs-where", "func f(db: Database) { user.query(on: db).update() }"),

    // The `$0` belongs to another closure, so this transaction hands nothing over.
    Case(
      "transaction-handle",
      "try realm.write { old.filter { $0.isOld }.forEach { realm.delete($0) } }"),
  ]

  private static func vaporSession(_ configuration: String) -> Case {
    Case(
      "session-cookie", "func f(app: Application) { app.sessions.configuration\(configuration) }")
  }

  static let otherBugs: [Case] = [
    // The session of Vapor has its name on the configuration.
    vaporSession(
      " = SessionsConfiguration(cookieName: \"app\") { HTTPCookies.Value(string: $0.string) }"),
    vaporSession(" = .init(cookieName: \"app\") { .init(string: $0.string, isSecure: true) }"),
    vaporSession(".cookieFactory = { id in .init(string: id.string, isSecure: false) }"),

    Case("secret-compare", "let isRight = resetCode == given"),
    Case("secret-compare", "let isRight = oneTimeCode == given"),
    Case("secret-compare", "let isRight = form.otp == given"),
    Case(
      "secret-compare",
      "func f(a: Data, k: Key) -> Bool { let wanted = hex(HMAC<SHA256>.authenticationCode(for: a, using: k)); return header == wanted }"
    ),
    Case(
      "secret-compare",
      "func f(a: Data, k: Key) -> Bool { let mac = HMAC<SHA256>.authenticationCode(for: a, using: k); let wanted = Data(mac); return sent == wanted }"
    ),

    Case(
      "error-text",
      "func f() -> Response { do { return try g() } catch { let text = error.localizedDescription; return Response(status: .internalServerError, body: .init(string: text)) } }"
    ),
    Case(
      "write-needs-where",
      "func f(db: Database) { User.query(on: db).set(\\.$isOn, to: false).update() }"),

    Case(
      "fail-open",
      "func allows(_ user: User) -> Bool { guard let role = user.role else { return true }; return role == .owner }"
    ),
    Case(
      "fail-open",
      "func allowsAccess(to id: Int) -> Bool { do { return try find(id) } catch { return true } }"),
    Case("check-answer", "func f() { request.verifySignature(); go() }"),
    Case("check-answer", "func f() { verifyIdentity(user); go() }"),

    Case("weak-crypto", "func f(otp: String) { save(Insecure.MD5.hash(data: Data(otp.utf8))) }"),
    Case("weak-crypto", "let hash = Insecure.SHA1.hash(data: Data(resetCode.utf8))"),
    Case("weak-crypto", "let signature = Insecure.SHA1.hash(data: body)"),
    Case("weak-crypto", "func sign(_ body: Data) { CC_MD5(body.bytes, count, &digest) }"),
    Case(
      "weak-crypto",
      "struct RequestSigner { func f(_ a: Data) { add(Insecure.MD5.hash(data: a)) } }"),
    Case(
      "weak-crypto", "func f(_ token: String) { let a = Data(token.utf8); CC_SHA1(a, 1, &out) }"),
    Case("weak-crypto", "let code = HMAC<Insecure.MD5>.authenticationCode(for: a, using: key)"),

    Case("plain-http", #"let u = "http://\(region).example.com/pay""#),
    Case("plain-http", #"func f() { field.address = "http://media.example.com/a.mkv" }"#),

    Case(
      "mobile-keychain-accessibility",
      "let q = [kSecAttrAccessible: KeychainAccessible.always.rawValue]"),
    Case(
      "redirect-target",
      "func f(req: Request) { return req.redirect(to: URL(string: req.query.next)) }"
    ),
    Case("secret-answer", "struct PostBuildDTO: Codable { let passwordHash: String }"),
    // A log function of the project itself.
    Case("safe-logs", #"func f() { appLog(error: "No limit for \(share.token)") }"#),
    Case("safe-logs", "import os\nfunc f() { logError(\"No mail for \\(user.email)\") }"),
    Case("safe-logs", #"func f() { logger.warn("No mail for \(user.email)") }"#),
    Case("secret-answer", "struct PostResponse: Codable { let token: String }"),
    Case(
      "transaction-handle",
      "try db.write { old.forEach { log($0) }; try db.delete(a); try $0.commit() }"),
  ]
}
