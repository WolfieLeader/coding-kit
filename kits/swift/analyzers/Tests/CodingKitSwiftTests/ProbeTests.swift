import CodingKitSwift
import Testing

/// One snippet and the rule that must report it, or must stay silent on it.
struct Probe: Sendable, CustomTestStringConvertible {
  let rule: String
  let code: String
  var testDescription: String { "\(rule): \(code.prefix(90))" }

  init(_ rule: String, _ code: String) {
    self.rule = rule
    self.code = code
  }

  func reports() -> [Report] {
    let path =
      rule == "failable-tests" || rule == "test-clock" ? "Tests/AppTests.swift" : "App.swift"
    return CLI.analyze(
      source: SourceFile.parse(path: path, text: code), profile: .all, onlyRules: [rule])
  }
}

@Suite("Bugs each rule must report and look-alikes it must not")
struct ProbeTests {
  @Test(arguments: coreBugs + serverBugs + sqlBugs + mobileBugs)
  func reportsOnce(_ probe: Probe) {
    #expect(probe.reports().count == 1)
  }

  @Test(arguments: coreLookalikes + serverLookalikes + sqlLookalikes + mobileLookalikes)
  func staysSilent(_ probe: Probe) {
    #expect(probe.reports().isEmpty)
  }

  // MARK: - Core rules

  static let coreBugs: [Probe] = [
    Probe("check-answer", "func f() { try? verifySignature(sig) }"),
    Probe("check-answer", "func f() { SecItemDelete(query) }"),
    Probe("check-answer", "init(sig: Data) { _ = verifySignature(sig) }"),
    Probe("check-answer", "let f = { (s: Data) in log(s); verifySignature(s) }"),
    Probe("check-answer", "func f() { if ready { SecItemAdd(q, nil) } }"),

    Probe(
      "cipher-nonce",
      "let seal = { (d: Data) in try AES.GCM.seal(d, using: k, nonce: AES.GCM.Nonce(data: Data(repeating: 0, count: 12))) }"
    ),
    Probe(
      "cipher-nonce",
      "init(d: Data) throws { box = try ChaChaPoly.seal(d, using: k, nonce: ChaChaPoly.Nonce(data: [0, 0, 0])) }"
    ),
    Probe(
      "cipher-nonce",
      "var box: Data { get throws { try AES.GCM.seal(d, using: k, nonce: AES.GCM.Nonce(data: Data(count: 12))).combined! } }"
    ),
    Probe(
      "cipher-nonce",
      "let shared = AES.GCM.Nonce()\nfunc f(d: Data) throws { try AES.GCM.seal(d, using: k, nonce: shared) }"
    ),
    Probe(
      "cipher-nonce",
      "func f(all: [Data]) throws { let n = AES.GCM.Nonce(); for d in all { _ = try AES.GCM.seal(d, using: k, nonce: n) } }"
    ),

    Probe(
      "fail-open", "var isAuthorized: Bool { do { return try lookup() } catch { return true } }"),
    Probe(
      "fail-open",
      "let canAccess: (User) -> Bool = { u in do { return try lookup(u) } catch { return true } }"),
    Probe("fail-open", "init(u: User) { allowed = (try? checkRole(u)) ?? true }"),
    Probe(
      "fail-open",
      "router.get { r in guard (try? await verifyToken(r)) ?? true else { throw Abort(.unauthorized) } }"
    ),
    Probe(
      "fail-open",
      "func hasPermission(u: String) -> Bool { if let error = check(u) { return true }; return false }"
    ),
    Probe(
      "fail-open",
      "func isAllowed(u: String) -> Bool { if case .failure = check(u) { return true }; return false }"
    ),

    Probe(
      "failable-tests",
      "@Test func a() { let e = expectation(description: \"never awaited\"); _ = e }"),
    Probe("failable-tests", "@Test func a() { /* #expect(true) */ run() }"),

    Probe("guessable-token", "let apiKey = String(drand48())"),
    Probe("guessable-token", "let otpCode = Int(rand())"),
    Probe("guessable-token", "init() { self.sessionToken = String(rand()) }"),
    Probe("guessable-token", "var csrfToken: String { String(rand()) }"),
    Probe(
      "guessable-token",
      "func f(g: inout SplitMix64) { let resetToken = Int.random(in: 0...9, using: &g) }"),

    Probe(
      "password-hash",
      "func f(password: String) { var h = SHA256(); h.update(data: Data(password.utf8)) }"),
    Probe(
      "password-hash",
      "func f(password: String) { _ = Crypto.SHA512.hash(data: password.data(using: .utf8)!) }"),

    Probe("plain-http", #"let u = "http://localhost@evil.com/""#),
    Probe("plain-http", #"let u = "http://evil.com?x=http://localhost""#),
    Probe("plain-http", #"let u = "WS://evil.com#localhost""#),
    Probe("plain-http", #"let u = "http://127.evil.com/""#),
    Probe("plain-http", #"let u = "http://[2001:db8::1]:8080/""#),

    Probe("safe-logs", #"func f(password: String) { logger.info("p=\(password.lowercased())") }"#),
    Probe("safe-logs", #"func f(t: String) { logger.info("p=\(unmask(authToken))") }"#),
    Probe(
      "safe-logs", #"func f(r: Request) { logger.info("a=\(r.headers["authorization"] ?? "")") }"#),
    Probe("safe-logs", #"func f(req: Request) { logger.info("a=\(req.body)") }"#),
    Probe("safe-logs", #"func f(email: String) { NSLog("%@", email) }"#),
    Probe("safe-logs", "import os\nfunc f(email: String) { os_log(\"%{public}@\", email) }"),

    Probe("secret-compare", "let ok = headers.first(name: \"x-api-key\") == expected"),
    Probe("secret-compare", "init(apiKey: String) { ok = apiKey == stored }"),
    Probe(
      "secret-compare",
      "func f(password: String, config: Config) -> Bool { password != config.password }"),
    Probe("secret-compare", "func f(apiKey: String) -> Bool { headers[\"k\"] ?? \"\" == apiKey }"),
    Probe(
      "secret-compare",
      "func f(apiKey: String) -> Bool { switch apiKey { case Config.stored: return true; default: return false } }"
    ),
    Probe("secret-compare", "func f(token: String) -> Bool { store.validTokens.contains(token) }"),

    Probe(
      "test-clock",
      "@Test func a() async throws { try await ContinuousClock().sleep(for: .seconds(1)) }"),
    Probe(
      "test-clock",
      "@Test func a() async throws { while true { /* return */ try await Task.sleep(for: .seconds(1)) } }"
    ),

    Probe("token-check", "struct P { let sub: String }\nextension P: JWTPayload {}"),
    Probe(
      "token-check", "struct P: Sendable, JWTPayload { let sub: String /* exp: ExpirationClaim */ }"
    ),
    Probe("token-check", #"let h = JWTHeader(alg: "None")"#),

    Probe("weak-crypto", "let a = kCCAlgorithm3DES"),
    Probe("weak-crypto", "func f(h: Insecure.SHA1) {}"),
    Probe("weak-crypto", "CC_SHA1_Init(&ctx)"),

    Probe("bounded-read", "let b = try await req.body.collect(max: nil)"),
  ]

  static let coreLookalikes: [Probe] = [
    Probe("check-answer", "var ok: Bool { verifySignature(sig) }"),
    Probe(
      "check-answer",
      "func f() -> Bool { if ready { verifySignature(a) } else { verifySignature(b) } }"),
    Probe("check-answer", "func f() { Task { try await verifyToken(t) } }"),
    Probe("check-answer", "func f() { form.validate() }"),
    Probe("check-answer", "func f() { verifyToken(t) { ok in handle(ok) } }"),
    Probe("check-answer", "func verifyLayout(_ v: Int) { print(v) }\nfunc f() { verifyLayout(1) }"),
    Probe("check-answer", "func f() async throws { _ = try await req.jwt.verify(as: P.self) }"),

    Probe(
      "cipher-nonce",
      "func f(a: Data, b: Data) throws { let n = AES.GCM.Nonce(); if x { return try AES.GCM.seal(a, using: k, nonce: n) }; return try AES.GCM.seal(b, using: k, nonce: n) }"
    ),
    Probe(
      "cipher-nonce",
      "func f(a: Data) throws { switch m { case .a: _ = try AES.GCM.seal(a, using: k, nonce: n); default: _ = try AES.GCM.seal(b, using: k, nonce: n) } }"
    ),
    Probe(
      "cipher-nonce",
      "func f(a: Data) throws { var n = AES.GCM.Nonce(); _ = try AES.GCM.seal(a, using: k, nonce: n); n = AES.GCM.Nonce(); _ = try AES.GCM.seal(a, using: k, nonce: n) }"
    ),
    Probe(
      "cipher-nonce",
      "func f(a: Data) throws { var b = Data(count: 12); _ = b.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 12, $0.baseAddress!) == 0 }; _ = try AES.GCM.seal(a, using: k, nonce: AES.GCM.Nonce(data: b)) }"
    ),
    Probe(
      "cipher-nonce",
      "func f(a: Data) throws { _ = try AES.GCM.seal(a, using: k1, nonce: n); _ = try AES.GCM.seal(a, using: k2, nonce: n) }"
    ),

    Probe(
      "fail-open",
      "func checkAuth(err: Error?) -> Bool { if err == nil { return true }; return false }"),
    Probe("fail-open", "func isTokenExpired() -> Bool { (try? lookupExpiry()) ?? true }"),
    Probe(
      "fail-open",
      "func requiresAuthentication() -> Bool { do { return try lookup() } catch { return true } }"),
    Probe(
      "fail-open",
      "func isRateLimited() -> Bool { do { return try lookup() } catch { return true } }"),
    Probe(
      "fail-open", "func swallow() -> Bool { do { return try lookup() } catch { return true } }"),
    Probe("fail-open", "let on = settings.allowsNotifications ?? true"),

    Probe("failable-tests", "@Test func a() { withKnownIssue { try run() } }"),
    Probe(
      "failable-tests",
      "func check(_ x: Int) { #expect(x == 1) }\nfunc both(_ x: Int) { check(x) }\n@Test func a() { both(1) }"
    ),
    Probe(
      "failable-tests", "final class T: XCTestCase { func testClient() -> Client { Client() } }"),

    Probe("guessable-token", "let sessionToken = (0..<32).map { _ in UInt8.random(in: 0...255) }"),
    Probe(
      "guessable-token",
      "func f<G: RandomNumberGenerator>(g: inout G) { let resetToken = Int.random(in: 0...9, using: &g) }"
    ),
    Probe("guessable-token", "let hotpink = rand()"),

    Probe(
      "password-hash",
      "func f(password: String) { _ = SHA256.hash(data: scrypt(password, salt: s)) }"),
    Probe(
      "password-hash",
      "func f(password: String) { _ = SHA256.hash(data: Data(fileName.utf8)) /* password */ }"),

    Probe("plain-http", #"let u = "http://localhost:\(port)/health""#),
    Probe("plain-http", #"let u = "http://\(name).default.svc.cluster.local/""#),
    Probe("plain-http", #"let u = "http://LOCALHOST""#),
    Probe("plain-http", #"let ok = u.hasPrefix("http://")"#),
    Probe("plain-http", #"let ns = "http://schemas.android.com/apk/res/android""#),

    Probe(
      "safe-logs",
      #"func f(password: String) { logger.info("n=\(password.count) ok=\(password == stored)") }"#),
    Probe(
      "safe-logs",
      #"func f(r: Request) { logger.info("t=\(r.headers["content-type"] ?? "") p=\(r.uri.path)") }"#
    ),
    Probe("safe-logs", #"func f(r: Request) { logger.info("size=\(r.body.count)") }"#),
    Probe("safe-logs", #"logger.info("login", metadata: ["password": "[redacted]"])"#),
    Probe("safe-logs", #"dialog.info("email=\(email)")"#),
    Probe("safe-logs", "import OSLog\nfunc f(r: Request) { log.debug(\"\\(r.headers)\") }"),

    Probe("secret-compare", "let same = form.password == form.passwordConfirm"),
    Probe("secret-compare", "let t = token == Token.comma"),
    Probe("secret-compare", #"let t = token == "let""#),
    Probe("secret-compare", "let t = token.count == 32"),
    Probe(
      "secret-compare",
      "func f(token: Kind) { switch token { case .comma: a(); case .dot: b(); default: c() } }"),
    Probe(
      "secret-compare",
      "struct S { static func == (lhs: S, rhs: S) -> Bool { lhs.token == rhs.token } }"),
    Probe(
      "secret-compare",
      "func f(validTokens: Set<String>, token: String) -> Bool { validTokens.contains(token) }"),
    Probe("secret-compare", "let hit = stopWords.contains(token)"),

    Probe("telemetry-keys", #"let wide = spanWidth.attributesText["email"]"#),
    Probe("test-clock", "@Test func a() async { let b = Bed(); b.sleep() }"),
    Probe(
      "test-clock",
      "@Test func a() async throws { try await Task.sleep(for: .seconds(1), clock: testClock) }"),

    Probe("token-check", "struct P { let exp: ExpirationClaim }\nextension P: JWTPayload {}"),
    Probe("token-check", "extension P: JWTPayload {}"),
    Probe(
      "token-check",
      "func f(t: String) async throws { let raw = try keys.unverified(t, as: P.self); let k = key(raw.iss); _ = try await k.verify(t, as: P.self) }"
    ),

    Probe("weak-crypto", "let note = Legacy.MD5"),
    Probe("weak-crypto", "// Insecure.MD5\nlet x = 1"),
    Probe("bounded-read", "let n = somebody.collect()"),
  ]

  // MARK: - Server rules

  static let serverBugs: [Probe] = [
    Probe(
      "code-from-input",
      #"router.get("p") { request, _ in dlopen("/srv/\(request.name).so", RTLD_NOW) }"#),
    Probe("code-from-input", "init(name: String) { handle = dlopen(name, RTLD_NOW) }"),
    Probe(
      "code-from-input",
      "func f(name: String, tag: String) { guard tags.contains(tag) else { return }; _ = dlopen(name, RTLD_NOW) }"
    ),
    Probe(
      "code-from-input",
      "func f(name: String) { if name.contains(\"main\") { _ = dlopen(name, RTLD_NOW) } }"),

    Probe("error-text", #"let r = Response(status: .init(code: 503), body: "\(error)")"#),
    Probe("error-text", #"let r = Abort(.internalServerError, reason: String(describing: error))"#),
    Probe(
      "error-text",
      #"func f(err: Error) { let text = "failed: \(err)"; send(Response(status: .badGateway, body: text)) }"#
    ),

    Probe(
      "known-origin",
      "let c = CORSMiddleware.Configuration(allowedOrigin: .originBased, allowedMethods: [.GET], allowCredentials: true)"
    ),
    Probe(
      "known-origin", #"let c = CORSMiddleware(allowOrigin: .custom("*"), allowCredentials:true)"#),
    Probe(
      "known-origin",
      "func f(req: Request) { let origin = req.headers[.origin]; res.headers[.accessControlAllowOrigin] = origin }"
    ),

    Probe(
      "own-address",
      #"func f(req: Request) { let host = req.headers.first(name: "X-Forwarded-Host") ?? ""; mail("https://\(host)/reset") }"#
    ),

    Probe(
      "redirect-target",
      #"router.get("go") { request, _ in Response.redirect(to: request.uri.queryParameters["next"] ?? "/") }"#
    ),
    Probe(
      "redirect-target", "var response: Response { Response.redirect(to: self.request.query.next) }"
    ),
    Probe(
      "redirect-target",
      "func f(next: String, tag: String) -> Response { guard tags.contains(tag) else { return .bad }; return req.redirect(to: next) }"
    ),
    Probe(
      "redirect-target",
      "func f(next: String) -> Response { /* allowedHosts */ return req.redirect(to: next) }"),
    Probe(
      "redirect-target",
      #"func f(next: String) -> Response { guard next.hasPrefix("/") else { return .bad }; return req.redirect(to: next) }"#
    ),

    Probe(
      "redirect-target",
      #"func f(next: String) -> Response { .redirect(to: allowed.contains(next) ? "/" : next) }"#),

    Probe("secret-answer", "struct User: Content { let id: UUID; let passwordHash: String }"),
    Probe("secret-answer", "final class Account: Model, Content { var passwordHash: String }"),
    Probe(
      "secret-answer",
      "struct TokenResponse: Codable { let accessToken: String; let password: String }"),
    Probe("secret-answer", #"router.get { r, _ in Response(json: ["password_hash": user.hash]) }"#),

    Probe("server-html", #"let p = HTMLResponse("<p>\(unescapedName)</p>")"#),
    Probe(
      "server-html",
      #"router.get { r, _ in Response(headers: [.contentType: "text/html"], body: "<p>\(r.name)</p>") }"#
    ),

    Probe(
      "session-cookie",
      #"let c = Cookie(name: "session", value: v, httpOnly: true, sameSite: .lax /* secure: true */)"#
    ),
    Probe(
      "session-cookie",
      #"let c = Cookie(name: "sid", value: v, httpOnly: true, secure: false, sameSite: .lax)"#),

    Probe(
      "shared-cache",
      #"router.get("me") { request, _ in let u = request.auth.require(User.self); return Response(headers: [.cacheControl: "public, max-age=60"], body: u) }"#
    ),
    Probe(
      "shared-cache",
      #"var response: Response { let u = currentUser; return Response(headers: ["cache-control": "s-maxage=60"], body: u) }"#
    ),

    Probe("stop-signal", "// SIGTERM is someone else's job\nsignal(SIGINT, stop)"),

    Probe(
      "websocket-origin",
      #"router.webSocket("/ws", shouldUpgrade: { r in /* TODO: check origin */ .upgrade([:]) }) { _, _ in }"#
    ),
    Probe(
      "websocket-origin",
      #"router.webSocket("/ws") { inbound, _ in for try await originalMessage in inbound { log(originalMessage) } }"#
    ),
    Probe(
      "websocket-origin",
      "func up(_ r: Request) -> Bool { true }\nrouter.webSocket(\"/ws\", shouldUpgrade: up) { _, _ in }"
    ),
  ]

  static let serverLookalikes: [Probe] = [
    Probe(
      "code-from-input",
      #"func f(name: String) { let libs = ["a": "/srv/a.so"]; guard let path = libs[name] else { return }; _ = dlopen(path, RTLD_NOW) }"#
    ),
    Probe(
      "code-from-input",
      #"func f(name: String) { switch name { case "a": _ = dlopen("/srv/\(name).so", RTLD_NOW); default: break } }"#
    ),
    Probe("code-from-input", #"let path = "/srv/a.so"; let h = dlopen(path, RTLD_NOW)"#),
    Probe(
      "code-from-input",
      "func f(name: String) { if !allowed.contains(name) { return }; _ = dlopen(name, RTLD_NOW) }"),

    Probe(
      "error-text",
      #"let r = Response(status: .ok, headers: [.cacheControl: "max-age=1500"], body: "\(error)")"#),
    Probe(
      "error-text", #"let r = Response(status: .internalServerError, body: config.description)"#),

    Probe("known-origin", #"let ok = originalURL.hasPrefix("https://example.com")"#),
    Probe("known-origin", #"let ok = allowedOrigins.contains("https://example.com")"#),
    Probe(
      "known-origin",
      "func f(req: Request) { let origin = req.headers[.origin]; guard allowed.contains(origin) else { return }; res.headers[.accessControlAllowOrigin] = origin }"
    ),
    Probe(
      "known-origin",
      "let c = CORSMiddleware(allowOrigin: .all, allowCredentials: false) // allowCredentials: true"
    ),

    Probe("own-address", #"let u = "https://api.example.com/?host=\(req.headers[.host] ?? "")""#),
    Probe(
      "own-address",
      #"func f(req: Request) { let host = req.headers[.host] ?? ""; guard hosts.contains(host) else { return }; mail("https://\(host)/reset") }"#
    ),

    Probe("redirect-target", #"func f(id: Int) -> Response { req.redirect(to: "/orders/\(id)") }"#),
    Probe(
      "redirect-target",
      #"func f(next: String) -> Response { let page = next == "orders" ? "/orders" : "/"; return req.redirect(to: page) }"#
    ),
    Probe(
      "redirect-target",
      #"router.get { r, _ in guard let u = URL(string: r.next), u.host == "app.example.com" else { return .bad }; return .redirect(to: u.absoluteString) }"#
    ),
    Probe(
      "redirect-target",
      "func f(next: String) throws -> Response { let t = try validatedRedirect(next); return req.redirect(to: t) }"
    ),
    Probe(
      "redirect-target",
      #"func f(next: String) -> Response { allowed.contains(next) ? .redirect(to: next) : .bad }"#),
    Probe(
      "redirect-target",
      #"func f(next: String) -> Response { let ok = allowed.contains(next); return .redirect(to: ok ? next : "/") }"#
    ),
    Probe(
      "redirect-target",
      "struct C { let loginURL: String; func f() -> Response { req.redirect(to: loginURL) } }"),

    Probe(
      "secret-answer",
      "struct TokenResponse: Codable { let accessToken: String; let refreshToken: String }"),
    Probe(
      "secret-answer", "struct LoginRequest: Content { let email: String; let password: String }"),
    Probe("secret-answer", "struct CreateUserInput: Content { let password: String }"),
    Probe("secret-answer", "struct SignupDTO: Codable { let password: String }"),
    Probe(
      "secret-answer",
      "struct User: Content { let passwordHash: String; enum CodingKeys: String, CodingKey { case id } }"
    ),
    Probe(
      "secret-answer", #"func headers() -> [String: String] { return ["authorization": token] }"#),

    Probe("server-html", #"let p = HTMLResponse("<p>\(escapedName) \(items.count)</p>")"#),
    Probe("server-html", #"let p = HTMLResponse("<p>\(name.htmlEscaped())</p>")"#),

    Probe(
      "session-cookie",
      #"let c = Cookie(name:"session",value:v,httpOnly:true,secure:true,sameSite:.lax)"#),
    Probe("session-cookie", #"let c = Cookie(name: "author", value: v)"#),
    Probe("session-cookie", #"let c = Cookie(name: "session", value: "")"#),

    Probe(
      "shared-cache",
      #"func f() async throws { let d = try await URLSession.shared.data(from: u); return Response(headers: [.cacheControl: "public, max-age=60"], body: d) }"#
    ),
    Probe(
      "shared-cache",
      #"func boot() { router.get("me") { r, _ in r.auth.user }; router.get("logo") { r, _ in Response(headers: [.cacheControl: "public, max-age=60"]) } }"#
    ),

    Probe("stop-signal", "signal(SIGINT, stop); signal(SIGTERM, stop)"),
    Probe("stop-signal", "kill(child, SIGINT)"),

    Probe("websocket-origin", #"router.webSocket("/ws", shouldUpgrade: checkOrigin) { _, _ in }"#),
    Probe(
      "websocket-origin",
      "func up(_ r: Request) -> Bool { allowed.contains(r.headers[.origin]!) }\nrouter.webSocket(\"/ws\", shouldUpgrade: up) { _, _ in }"
    ),
  ]

  // MARK: - SQL rules

  static let sqlBugs: [Probe] = [
    Probe("pooled-session", #"try await db.query("set statement_timeout = 0")"#),
    Probe("pooled-session", #"try await db.query("SET search_path TO app")"#),
    Probe("pooled-session", #"try await db.query("SELECT 1; SET ROLE admin")"#),
    Probe("pooled-session", #"try await db.query("SELECT set_config('app.tenant', $1, false)")"#),

    Probe("select-columns", #"let q = "INSERT INTO users (name) VALUES ($1) RETURNING *""#),
    Probe("select-columns", #"let q = "SELECT * FROM \(table)""#),

    Probe(
      "stale-write",
      #"router.post("spend") { r, _ in let b = try await db.query("SELECT a.balance FROM accounts a WHERE id = 1"); try await db.query("UPDATE accounts SET balance = \(b - 1) WHERE id = 1") }"#
    ),
    Probe(
      "stale-write",
      #"init() { q("SELECT stock FROM items WHERE id = $1"); q("UPDATE public.items AS i SET stock = $1 WHERE id = $2") }"#
    ),

    Probe(
      "transaction-handle", "try await req.db.transaction { db in try await user.save(on: req.db) }"
    ),
    Probe(
      "transaction-handle",
      #"try await self.db.transaction { db in try await self.db.query("SELECT 1") }"#),
    Probe(
      "transaction-handle",
      "try await self.db.transaction { tx in try await User.query(on: db).first() }"),

    Probe("write-needs-where", #"let q = "UPDATE public.users SET active = false""#),
    Probe("write-needs-where", #"let q = "UPDATE \"users\" SET active = false""#),
    Probe("write-needs-where", ##"let q = #"UPDATE "app"."users" SET "active" = false"#"##),
    Probe("write-needs-where", #"let q = "UPDATE users AS u SET active = false""#),
    Probe("write-needs-where", #"let q = "UPDATE users u SET active = false""#),
    Probe("write-needs-where", #"let q = "DELETE FROM \(table)""#),
    Probe("write-needs-where", #"let q = "DELETE FROM users -- WHERE id = 1""#),
    Probe("write-needs-where", #"try db.execute(sql: "delete from users")"#),
    Probe("write-needs-where", #"let q = "DELETE FROM a WHERE id = 1; DELETE FROM b""#),
    Probe("write-needs-where", "try await User.query(on: db).delete()"),
  ]

  static let sqlLookalikes: [Probe] = [
    Probe("pooled-session", #"let t = "Set your password""#),
    Probe("pooled-session", #"let t = Text("Set volume to maximum")"#),
    Probe("pooled-session", #"logger.info("Listen on port 8080")"#),
    Probe("pooled-session", #"let t = "Prepare for launch""#),
    Probe(
      "pooled-session", "let q = \"\"\"\n  UPDATE users\n  SET name = $1 WHERE id = $2\n  \"\"\""),
    Probe(
      "pooled-session", #"q("INSERT INTO notes (body) VALUES ($1)").bind("SET app.tenant = 'a'")"#),

    Probe("select-columns", #"let t = "Select a * from the list""#),

    Probe(
      "stale-write",
      #"func f() { q("SELECT id, name FROM accounts WHERE id = $1"); q("UPDATE accounts SET name = $1 WHERE id = $2") }"#
    ),
    Probe(
      "stale-write",
      #"func f() { q("SELECT count(*) FROM items"); q("UPDATE items SET count = $1 WHERE id = $2") }"#
    ),
    Probe(
      "stale-write",
      #"func boot() { router.get("a") { r, _ in q("SELECT stock FROM items WHERE id = $1") }; router.put("a") { r, _ in q("UPDATE items SET stock = $1 WHERE id = $2") } }"#
    ),

    Probe(
      "transaction-handle", "try await req.db.transaction { db in try await user.save(on: db) }"),
    Probe(
      "transaction-handle",
      "try await db.transaction { tx in try await addUser(tx, retry: db.size) }"),
    Probe(
      "transaction-handle", "try await pool.withTransaction { tx in try await helper(pool, tx) }"),

    Probe("write-needs-where", #"Button("Delete from favorites") { remove() }"#),
    Probe("write-needs-where", #"let t = "Update your profile and set a photo""#),
    Probe("write-needs-where", "try keychain.deleteAll()"),
    Probe("write-needs-where", "try User.filter(ids).deleteAll(db)"),
    Probe("write-needs-where", "try User.deleteAll(db, ids: ids)"),
    Probe("write-needs-where", #"let q = "DELETE FROM users " + "WHERE id = $1""#),
    Probe(
      "write-needs-where",
      #"let q = "INSERT INTO a VALUES (1) ON CONFLICT (id) DO UPDATE SET n = excluded.n""#),
    Probe("write-needs-where", "try await User.query(on: db).filter(\\.$id == id).delete()"),
  ]

  // MARK: - Mobile and native-module rules

  private static func nitro(_ body: String) -> String {
    "final class HybridFoo: HybridFooSpec { \(body) }"
  }

  private static func expo(_ body: String) -> String {
    "public class FooModule: Module { public func definition() -> ModuleDefinition { \(body) } }"
  }

  static let mobileBugs: [Probe] = [
    Probe("mobile-insecure-storage", "UserDefaults.standard.set(v, forKey: Keys.accessToken)"),
    Probe(
      "mobile-insecure-storage", "UserDefaults.standard.set(v, forKey: Keys.accessToken.rawValue)"),
    Probe(
      "mobile-insecure-storage",
      #"func f() { let ud = UserDefaults.standard; ud.set(accessToken, forKey: "a") }"#),
    Probe(
      "mobile-insecure-storage",
      #"class A { let store = UserDefaults(suiteName: "g")!; func f() { store.set(v, forKey: "accessToken") } }"#
    ),
    Probe(
      "mobile-insecure-storage", #"func f(ud: UserDefaults) { ud.set(v, forKey: "password") }"#),
    Probe(
      "mobile-insecure-storage",
      #"let key = "refresh_token"; UserDefaults.standard.set(v, forKey: key)"#),
    Probe(
      "mobile-insecure-storage", "struct V { @AppStorage(Keys.accessToken) var a: String = \"\" }"),
    Probe(
      "mobile-insecure-storage", #"struct V { @SceneStorage("accessToken") var a: String = "" }"#),

    Probe(
      "mobile-keychain-accessibility", #"let k = Keychain(service: "a").accessibility(.always)"#),
    Probe("mobile-keychain-accessibility", "let a: KeychainAccessibility = .alwaysThisDeviceOnly"),
    Probe("mobile-keychain-accessibility", "keychain.set(v, withAccessibility: .always)"),

    Probe(
      "native-bridge-sync-blocking",
      "extension HybridFoo: HybridFooSpec { func f() -> Data { try! Data(contentsOf: u) } }"),
    Probe("native-bridge-sync-blocking", nitro("var blob: Data { try! Data(contentsOf: u) }")),
    Probe(
      "native-bridge-sync-blocking",
      nitro("var blob: Data { get { sem.wait(); return d } set { d = newValue } }")),
    Probe(
      "native-bridge-sync-blocking",
      nitro("func f() -> Data { load() }; private func load() -> Data { try! Data(contentsOf: u) }")
    ),
    Probe("native-bridge-sync-blocking", expo(#"Property("blob") { try Data(contentsOf: u) }"#)),
    Probe(
      "native-bridge-sync-blocking", expo(#"Constants { ["a": try! String(contentsOfFile: p)] }"#)),
    Probe("native-bridge-sync-blocking", expo(#"Property("blob").get { sem.wait() }"#)),
    Probe(
      "native-bridge-sync-blocking",
      "@objc(Foo) class Foo: NSObject { @objc static func requiresMainQueueSetup() -> Bool { false }\n@objc func f() { Thread.sleep(forTimeInterval: 1) } }"
    ),

    Probe(
      "native-bridge-ui-thread",
      "extension HybridFoo: HybridFooSpec { func f() { UIApplication.shared.open(u) } }"),
    Probe(
      "native-bridge-ui-thread",
      nitro("var top: Double { UIApplication.shared.keyWindow!.safeAreaInsets.top }")),
    Probe(
      "native-bridge-ui-thread",
      expo(#"Property("top") { UIApplication.shared.keyWindow!.safeAreaInsets.top }"#)),
    Probe("native-bridge-ui-thread", expo(#"Constants { ["w": UIScreen.main.bounds.width] }"#)),
    Probe(
      "native-bridge-ui-thread",
      nitro("func show() { doShow() }; private func doShow() { view.addSubview(UIView()) }")),
    Probe(
      "native-bridge-ui-thread",
      nitro("func show() { /* DispatchQueue.main.async */ UIApplication.shared.open(u) }")),
  ]

  static let mobileLookalikes: [Probe] = [
    Probe("mobile-insecure-storage", #"UserDefaults.standard.set(nil, forKey: "accessToken")"#),
    Probe(
      "mobile-insecure-storage", #"UserDefaults.standard.set(token != nil, forKey: "signedIn")"#),
    Probe("mobile-insecure-storage", #"UserDefaults.standard.set(true, forKey: "showPassword")"#),
    Probe("mobile-insecure-storage", #"struct V { @AppStorage("showPassword") var show = false }"#),
    Probe(
      "mobile-insecure-storage",
      #"struct V { @AppStorage("theme") var theme = "a" /* accessToken */ }"#),
    Probe("mobile-insecure-storage", #"func f() { cache.set(accessToken, forKey: "a") }"#),

    Probe("mobile-keychain-accessibility", "List {}.scrollIndicators(.always)"),
    Probe("mobile-keychain-accessibility", "keychainList.refresh(policy: .always)"),

    Probe(
      "native-bridge-sync-blocking",
      nitro("func f() { DispatchQueue.global().async { _ = try? Data(contentsOf: u) } }")),
    Probe(
      "native-bridge-sync-blocking", nitro("func f() { Task { _ = try? Data(contentsOf: u) } }")),
    Probe(
      "native-bridge-sync-blocking",
      "class VC: UIViewController { @objc func tapped() { _ = try? Data(contentsOf: u) } }"),
    Probe("native-bridge-sync-blocking", nitro("private func unused() { sem.wait() }")),
    Probe("native-bridge-sync-blocking", expo(#"AsyncFunction("a") { try Data(contentsOf: u) }"#)),

    Probe(
      "native-bridge-ui-thread",
      nitro(
        "func f() { DispatchQueue.main.asyncAfter(deadline: .now()) { UIApplication.shared.open(u) } }"
      )),
    Probe(
      "native-bridge-ui-thread",
      nitro("func f() { Task.detached { @MainActor in UIApplication.shared.open(u) } }")),
    Probe(
      "native-bridge-ui-thread",
      nitro("func f() { MainActor.assumeIsolated { UIApplication.shared.open(u) } }")),
    Probe(
      "native-bridge-ui-thread",
      nitro("func f() { RCTExecuteOnMainQueue { UIApplication.shared.open(u) } }")),
    Probe(
      "native-bridge-ui-thread",
      nitro("func f() { OperationQueue.main.addOperation { UIApplication.shared.open(u) } }")),
    Probe(
      "native-bridge-ui-thread",
      nitro(
        "func f() { DispatchQueue.main.async { self.go() } }; private func go() { UIApplication.shared.open(u) }"
      )),
    Probe(
      "native-bridge-ui-thread",
      nitro(
        "func f() async { await go() }; @MainActor private func go() { UIApplication.shared.open(u) }"
      )),
    Probe(
      "native-bridge-ui-thread",
      expo(#"AsyncFunction("a") { @MainActor in UIApplication.shared.open(u) }"#)),
    Probe(
      "native-bridge-ui-thread",
      "class VC: UIViewController { @objc func tapped() { view.addSubview(UIView()) } }"),
  ]
}
