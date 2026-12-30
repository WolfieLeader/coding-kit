import CodingKitSwift
import Testing

/// False reports that public Swift projects showed, each beside the bugs that look like it.
@Suite("False reports from public projects")
struct FalseReportTests {
  typealias Case = PublicCodeTests.Case

  @Test(arguments: [clockBugs, compareBugs, answerBugs, readBugs].flatMap(\.self))
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(
    arguments: [clockLookalikes, compareLookalikes, answerLookalikes, readLookalikes]
      .flatMap(\.self))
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
    clock("Task { \(nap) }"),
    clock("try await group.addTask { \(nap) }"),
    clock("await confirmation { try await Task.sleep(for: .seconds(60)) }"),
    clock("try await withMockServer { _ in \(nap) }"),
    clock("measure(block: { Thread.sleep(forTimeInterval: 60) })"),
    clock("let a = Model(loader: { _ in \(nap) })"),
    clock("let work = { \(nap) }"),
    clock("await withLimit(work: { try? await Task.sleep(for: .seconds(60)) })"),
    clock("try await Task.sleep(for: .seconds(60))"),
    clock("self.work = { \(nap) }"),
    clock("sleep(1)"),
    clock("usleep(1000)"),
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
    read("req.body.collect()", "XCTVapor"),
  ]

  static let readBugs: [Case] = [
    read("req.body.collect(max: nil)"),
    read("req.body.collect(max: .max)"),
    read("req.body.collect(max: Int.max)"),
    read("req.body.collect(max: .unlimited)"),
    read("req.body.collect(upTo: .max)"),
    read("request.body.collect()", "Hummingbird"),
    read("response.body.collect()", "OpenAPIRuntime"),
    read("packed.decompressed(using: .zlib)"),
  ]
}
