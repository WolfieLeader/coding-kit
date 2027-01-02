import CodingKitSwift
import Testing

private func check(_ rule: String, _ code: String) -> [Report] {
  let src = SourceFile.parse(path: "Server.swift", text: code)
  return CLI.analyze(source: src, profile: .service, onlyRules: [rule])
}

@Suite("Server 16 Invariant Rules")
struct ServerRulesTests {
  @Test func codeFromInput() {
    let bad = """
      func load(name: String) {
        _ = dlopen("/srv/plugins/\\(name).so", RTLD_NOW)
        _ = Bundle(path: name)
      }
      """
    #expect(check("code-from-input", bad).count == 2)

    let good = """
      func loadSafe(name: String) {
        let allowed = ["search", "main"]
        guard allowed.contains(name) else { return }
        _ = dlopen("/srv/plugins/\\(name).so", RTLD_NOW)
      }
      func loadLiteral() {
        _ = dlopen("/srv/plugins/main.so", RTLD_NOW)
      }
      """
    #expect(check("code-from-input", good).isEmpty)
  }

  @Test func errorText() {
    let bad = """
      func fail(_ error: any Error) -> Response {
        return Response(status: .internalServerError, body: error.localizedDescription)
      }
      """
    #expect(check("error-text", bad).count == 1)

    let good = """
      func fail(_ error: any Error, logger: Logger) -> Response {
        logger.error("boom: \\(error)")
        return Response(status: .internalServerError, body: "internal server error")
      }
      func badInput(_ error: any Error) -> Response {
        return Response(status: .badRequest, body: error.localizedDescription)
      }
      """
    #expect(check("error-text", good).isEmpty)
  }

  @Test func knownOrigin() {
    let bad = """
      func cors(origin: String, request: Request) {
        if origin.hasPrefix("https://example.com") { allow() }
        if origin.hasSuffix("example.com") { allow() }
        _ = Response(headers: ["Access-Control-Allow-Origin": request.headers[.origin] ?? ""])
        _ = CORSMiddleware(allowOrigin: .all, allowCredentials: true)
      }
      """
    #expect(check("known-origin", bad).count == 4)

    let good = """
      func cors(origin: String) {
        let allowed = ["https://app.example.com"]
        if allowed.contains(origin) { allow() }
        _ = CORSMiddleware(allowOrigin: .custom("https://app.example.com"), allowCredentials: true)
      }
      """
    #expect(check("known-origin", good).isEmpty)
  }

  @Test func ownAddress() {
    let bad = """
      func resetLink(request: Request, code: String) -> String {
        return "https://\\(request.headers[.host] ?? "")/reset/\\(code)"
      }
      """
    #expect(check("own-address", bad).count == 1)
    let forwarded = bad.replacingOccurrences(of: ".host", with: #""x-forwarded-server""#)
    #expect(forwarded != bad)
    #expect(check("own-address", forwarded).count == 1)

    let good = """
      func resetLink(baseURL: String, code: String) -> String {
        return "\\(baseURL)/reset/\\(code)"
      }
      """
    #expect(check("own-address", good).isEmpty)
  }

  @Test func pooledSession() {
    let bad = """
      func run(db: DB) async throws {
        try await db.query("SET statement_timeout = 5000")
        try await db.query("LISTEN orders")
        try await db.query("SELECT pg_advisory_lock(42)")
        try await db.query("CREATE TEMP TABLE scratch (id int)")
      }
      """
    #expect(check("pooled-session", bad).count == 4)

    let good = """
      func run(tx: TX) async throws {
        try await tx.query("SET LOCAL statement_timeout = 5000")
        try await tx.query("SELECT pg_advisory_xact_lock(42)")
        try await tx.query("CREATE TEMP TABLE scratch (id int) ON COMMIT DROP")
      }
      """
    #expect(check("pooled-session", good).isEmpty)
  }

  @Test func redirectTarget() {
    let bad = """
      func finish(next: String) -> Response {
        return Response.redirect(to: next)
      }
      func finishHere(next: String) -> Response {
        // A browser reads `/\\evil.example` as `//evil.example`.
        guard next.hasPrefix("/") && !next.hasPrefix("//") else { return .bad }
        return Response.redirect(to: next)
      }
      """
    let reports = check("redirect-target", bad)
    #expect(reports.count == 2)
    // The advice has to pass the rule, and a check for one slash doesn't.
    for message in reports.map(\.message) {
      #expect(message.contains("list of your own paths") && message.contains("`/orders/`"))
      #expect(message.contains("backslash") && message.contains("control character"))
      #expect(!message.contains("leading `/`"))
    }

    let good = """
      func finishSafe(next: String) -> Response {
        guard next.hasPrefix("/orders/") else { return Response.redirect(to: "/") }
        return Response.redirect(to: next)
      }
      """
    #expect(check("redirect-target", good).isEmpty)
  }

  @Test func secretAnswer() {
    let bad = """
      struct UserResponse: Codable {
        let id: String
        let passwordHash: String
      }
      func dump(apiKey: String) -> [String: String] {
        return ["apiKey": apiKey]
      }
      """
    #expect(check("secret-answer", bad).count == 2)

    let good = """
      struct UserResponse: Codable {
        let id: String
        let displayName: String
      }
      struct UserRecord {
        let id: String
        let passwordHash: String
      }
      """
    #expect(check("secret-answer", good).isEmpty)
  }

  @Test func selectColumns() {
    let bad = """
      let q1 = "SELECT * FROM users ORDER BY id LIMIT 50"
      let q2 = "SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id"
      """
    #expect(check("select-columns", bad).count == 2)

    let good = """
      let q1 = "SELECT id, name FROM users ORDER BY id LIMIT 50"
      let q2 = "SELECT COUNT(*) FROM users"
      let q3 = "SELECT id FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id)"
      """
    #expect(check("select-columns", good).isEmpty)
  }

  @Test func serverHTML() {
    let bad = """
      func greet(name: String) -> HTMLResponse {
        _ = RawHTML(name)
        return HTMLResponse("<p>Hello \\(name)</p>")
      }
      """
    #expect(check("server-html", bad).count == 2)

    let good = """
      func greet(name: String) -> HTMLResponse {
        return HTMLResponse("<p>Hello \\(escapeHTML(name))</p>")
      }
      func plain(name: String) -> String {
        return "Hello \\(name)"
      }
      """
    #expect(check("server-html", good).isEmpty)
  }

  @Test func sessionCookie() {
    let bad = """
      let c1 = Cookie(name: "session", value: sid)
      let c2 = Cookie(name: "auth_token", value: sid, httpOnly: true)
      """
    #expect(check("session-cookie", bad).count == 2)

    let good = """
      let c1 = Cookie(name: "session", value: sid, httpOnly: true, secure: true, sameSite: .lax)
      let c2 = Cookie(name: "theme", value: "dark")
      """
    #expect(check("session-cookie", good).isEmpty)
  }

  @Test func sharedCache() {
    let bad = """
      func profile(request: Request) -> Response {
        _ = request.headers[.authorization]
        return Response(headers: [.cacheControl: "public, max-age=60"])
      }
      """
    #expect(check("shared-cache", bad).count == 1)

    let good = """
      func profile(request: Request) -> Response {
        _ = request.headers[.authorization]
        return Response(headers: [.cacheControl: "private, no-store"])
      }
      func docs() -> Response {
        return Response(headers: [.cacheControl: "public, max-age=600"])
      }
      """
    #expect(check("shared-cache", good).isEmpty)
  }

  @Test(arguments: [
    #"let s = request.headers["x-forwarded-proto"]; return Response(headers: ["Cache-Control": "public, max-age=60"], s)"#,
    #"let s = request.headers.first(name: "X-Forwarded-Scheme"); return Response(headers: ["Cache-Control": "s-maxage=60"], s)"#,
    #"let s = request.headers[.authorization]; return Response(headers: ["Surrogate-Control": "max-age=60"], s)"#,
    #"let s = request.headers[.cookie]; return Response(headers: ["Cache-Control": "public, max-age=60", "Vary": "Accept-Encoding"], s)"#,
  ])
  func sharedCacheKeepsOneVisitorsAnswer(body: String) {
    #expect(check("shared-cache", "func f(request: Request) -> Response { \(body) }").count == 1)
  }

  @Test(arguments: [
    #"let s = request.headers["x-forwarded-proto"]; return Response(headers: ["Cache-Control": "public, max-age=60", "Vary": "X-Forwarded-Proto"], s)"#,
    #"let s = request.headers[.cookie]; return Response(headers: [.cacheControl: "public, max-age=60", .vary: "Cookie"], s)"#,
    #"if request.headers["x-forwarded-proto"] == "http" { return redirect() }; return Response(headers: ["Cache-Control": "public, max-age=60"])"#,
    #"let s = request.headers[.authorization]; return Response(headers: ["Surrogate-Control": "max-age=0"], s)"#,
  ])
  func sharedCacheKeepsOneAnswerForEach(body: String) {
    #expect(check("shared-cache", "func f(request: Request) -> Response { \(body) }").isEmpty)
  }

  @Test func staleWrite() {
    let bad = """
      func debit(db: DB, id: Int, amount: Int) async throws {
        _ = try await db.query("SELECT balance FROM accounts WHERE id = $1")
        try await db.query("UPDATE accounts SET balance = $1 WHERE id = $2")
      }
      """
    #expect(check("stale-write", bad).count == 1)

    let good = """
      func debitAtomic(db: DB) async throws {
        try await db.query("UPDATE accounts SET balance = balance - $1 WHERE id = $2")
      }
      func debitLocked(db: DB) async throws {
        _ = try await db.query("SELECT balance FROM accounts WHERE id = $1 FOR UPDATE")
        try await db.query("UPDATE accounts SET balance = $1 WHERE id = $2")
      }
      func debitOptimistic(db: DB) async throws {
        _ = try await db.query("SELECT balance, version FROM accounts WHERE id = $1")
        try await db.query("UPDATE accounts SET balance = $1 WHERE id = $2 AND version = $3")
      }
      """
    #expect(check("stale-write", good).isEmpty)
  }

  @Test func stopSignal() {
    let bad = """
      func setup() {
        signal(SIGINT, handler)
        let signals: [UnixSignal] = [.sigint]
        _ = signals
      }
      """
    #expect(check("stop-signal", bad).count == 2)

    let good = """
      func setup() {
        let signals: [UnixSignal] = [.sigint, .sigterm]
        _ = signals
      }
      """
    #expect(check("stop-signal", good).isEmpty)
  }

  @Test func transactionHandle() {
    let bad = """
      func transfer(db: DB) async throws {
        try await db.withTransaction { tx in
          try await db.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
          try await tx.execute("UPDATE accounts SET balance = balance + 10 WHERE id = 2")
        }
      }
      """
    #expect(check("transaction-handle", bad).count == 1)

    let good = """
      func transfer(db: DB) async throws {
        try await db.withTransaction { tx in
          try await tx.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
        }
        try await db.execute("SELECT id FROM accounts")
      }
      func shadowed(db: DB) async throws {
        try await db.write { db in
          try await db.execute("UPDATE accounts SET balance = 0 WHERE id = 1")
        }
      }
      """
    #expect(check("transaction-handle", good).isEmpty)
  }

  @Test func websocketOrigin() {
    let bad = """
      func mount(router: Router) {
        router.webSocket("/ws") { _, _ in }
        router.webSocket("/ws2", shouldUpgrade: { _ in return true }) { _, _ in }
      }
      """
    #expect(check("websocket-origin", bad).count == 2)

    let good = """
      func mount(router: Router, allowed: Set<String>) {
        router.webSocket("/ws", shouldUpgrade: { req in
          allowed.contains(req.headers[.origin] ?? "")
        }) { _, _ in }
      }
      """
    #expect(check("websocket-origin", good).isEmpty)
  }

  @Test func writeNeedsWhere() {
    let bad = """
      func wipe(db: DB) throws {
        try db.execute("DELETE FROM users")
        try db.execute("UPDATE users SET active = false")
        try User.deleteAll(db)
      }
      """
    #expect(check("write-needs-where", bad).count == 3)

    let good = """
      func clean(db: DB, id: Int) throws {
        try db.execute("DELETE FROM users WHERE id = $1")
        try db.execute("UPDATE users SET seen = false WHERE true")
        try User.filter(id == 1).deleteAll(db)
      }
      """
    #expect(check("write-needs-where", good).isEmpty)
  }
}
