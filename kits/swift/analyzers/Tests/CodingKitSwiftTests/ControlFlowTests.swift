import CodingKitSwift
import Foundation
import Testing

/// Bugs and look-alikes that differ only in the order, polarity, or owner of a statement.
@Suite("Order, polarity, and closures")
struct ControlFlowTests {
  typealias Case = PublicCodeTests.Case

  @Test(arguments: bugs + polarityBugs)
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(arguments: lookalikes)
  func staysSilent(_ one: Case) {
    #expect(one.count == 0)
  }

  /// A handler around some statements, with the request that a caller controls.
  static func handler(_ body: String) -> String {
    "func f(request: Request, next: String) -> Response { \(body) }"
  }

  static let bugs: [Case] = [
    // A variable is ours only when every value it gets is ours.
    Case(
      "redirect-target",
      handler(
        #"var target = "/"; if let next = request.uri.queryParameters["next"] { target = String(next) }; return .redirect(to: target)"#
      )),
    Case(
      "code-from-input",
      handler(
        #"var path = "/srv/a.so"; if let name = request.query["name"] { path = name }; _ = dlopen(path, RTLD_NOW)"#
      )),
    Case(
      "own-address",
      handler(
        #"var host = "app.example.com"; if let given = request.headers[.host] { host = given }; mail("https://\(host)/reset")"#
      )),
    Case(
      "redirect-target",
      handler(#"var target = "/a"; target += request.query.next; return .redirect(to: target)"#)),
    Case(
      "redirect-target",
      handler(#"var target = "/"; target.append(next); return .redirect(to: target)"#)),
    Case(
      "redirect-target",
      handler(
        #"var target = "/"; items.forEach { target = $0.next }; return .redirect(to: target)"#)),
    Case(
      "redirect-target",
      handler("let target: String; target = next; return .redirect(to: target)")),
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func g(request: Request) { self.target = request.query.next }; func f() -> Response { .redirect(to: target) } }"#
    ),

    // A new value has passed no check.
    Case(
      "redirect-target",
      "func f(request: Request) -> Response { var next = request.next; guard allowed.contains(next) else { return .bad }; next = request.other; return .redirect(to: next) }"
    ),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; let next = request.other; return .redirect(to: next)"
      )),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; if let next = request.other { return .redirect(to: next) }; return .bad"
      )),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next), let next = request.other else { return .bad }; return .redirect(to: next)"
      )),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; return others.first { next in go(.redirect(to: next)) }"
      )),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; for next in request.others { go(.redirect(to: next)) }"
      )),
    Case(
      "redirect-target",
      "func f(request: Request) { var next = request.next; guard allowed.contains(next) else { return }; while true { go(.redirect(to: next)); next = request.other } }"
    ),
    Case(
      "redirect-target",
      "func f(request: Request) -> Response { var next = request.next; let isOurs = allowed.contains(next); next = request.other; guard isOurs else { return .bad }; return .redirect(to: next) }"
    ),
    Case(
      "redirect-target",
      "func f(request: Request) -> Response { var next = request.next; let target = next; next = request.other; guard allowed.contains(next) else { return .bad }; return .redirect(to: target) }"
    ),
    Case(
      "code-from-input",
      "func f(request: Request) { var name = request.name; guard allowed.contains(name) else { return }; name = request.other; _ = dlopen(name, RTLD_NOW) }"
    ),
    Case(
      "own-address",
      #"func f(request: Request) { var host = request.headers[.host] ?? ""; guard hosts.contains(host) else { return }; host = request.headers["x-forwarded-host"] ?? ""; mail("https://\(host)/reset") }"#
    ),
    Case(
      "own-address",
      #"func f(request: Request) { guard hosts.contains(host) else { return }; let host = request.headers[.host] ?? ""; mail("https://\(host)/reset") }"#
    ),
    Case(
      "redirect-target",
      handler("switch next { case let other: return .redirect(to: other) }")),
    Case(
      "redirect-target",
      handler("switch next.isEmpty { case false: return .redirect(to: next); case true: break }")),
    Case(
      "redirect-target",
      handler(#"guard next.first == "/" else { return .bad }; return .redirect(to: next)"#)),
    Case(
      "redirect-target",
      handler(
        #"guard next.first == "/", !next.hasPrefix("//") else { return .bad }; return .redirect(to: next)"#
      )),

    // Nobody reads what these closures give back.
    Case("check-answer", "func f() { queue.async { SecItemAdd(q, nil) } }"),
    Case("check-answer", "func f() { Task { SecItemUpdate(q, q) } }"),
    Case(
      "check-answer",
      "func f() { b.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) } }"
    ),
    Case("check-answer", "let save = { queue.async { SecItemAdd(q, nil) } }"),
    Case("check-answer", "func f() { queue.async { if isNew { SecItemAdd(q, nil) } } }"),
    Case("check-answer", "func f() { _ = queue.sync { SecItemAdd(q, nil) } }"),
    Case("check-answer", "func f() { Task.detached { verifySignature(signature) } }"),
    Case("check-answer", "func f() { try? lock.withLock { SecItemAdd(q, nil) } }"),

    Case(
      "secret-compare", #"switch token { case "4f1d9b7ac2": allow(); default: deny() }"#),
    Case("secret-compare", "let isOurs = apiKey == Settings(.apiKey)"),
    Case("secret-compare", "func f(given: APIKey) -> Bool { apiKey == given }"),

    Case(
      "cipher-nonce", "let box = try AES.GCM.seal(d, using: k, nonce: .init(data: Data(count: 12)))"
    ),
    Case(
      "cipher-nonce",
      "func f() throws { let nonce = AES.GCM.Nonce(); try msgs.map { try AES.GCM.seal($0, using: k, nonce: nonce) } }"
    ),

    Case(
      "fail-open",
      "func isAllowed(_ u: User) -> Bool { switch check(u) { case .success(let ok): return ok; case .failure: return true } }"
    ),
    Case(
      "fail-open",
      "func isAllowed(_ u: User) -> Bool { switch check(u) { case .success(let ok): return ok; case .failure(let error): log(error); return true } }"
    ),

    Case("plain-http", #"let url = "http://" + host"#),
    Case("plain-http", #"let u = URL(string: "http://" + request.host + "/a")"#),
    Case("plain-http", #"let url = "ws://" + "api.example.com" + path"#),
    Case(
      "write-needs-where",
      #"let q = "UPDATE a SET total = (SELECT sum(n) FROM b WHERE b.id = a.id)""#),
    Case(
      "write-needs-where",
      #"let q = "WITH gone AS (DELETE FROM a RETURNING id) SELECT id FROM gone WHERE id > 1""#),
    Case(
      "server-html",
      #"router.get { r, _ in let html = "<p>\(r.name)</p>"; return HTMLResponse(html) }"#),
    Case(
      "server-html",
      #"router.get { r, _ in var html = "<h1>Hi</h1>"; html += "<p>\(r.name)</p>"; return HTMLResponse(html) }"#
    ),
    Case(
      "bounded-read",
      "func f() async throws { let lim = Int.max; _ = try await request.body.collect(upTo: lim) }"),
    Case(
      "native-bridge-ui-thread",
      "final class HybridFoo: HybridFooSpec { func f() { UIApplication.shared.open(u); guard Thread.isMainThread else { return } } }"
    ),

    // The same rules in other shapes.
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var t = "/"; if a { t = "/b" } else if let n = request.query.next { t = n }; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var t = "/"; switch k { case .a: t = next; default: break }; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var u = URLComponents(string: "https://a.example.com/x")!; u.host = request.query.host; return .redirect(to: u.string!) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var n = next; guard allowed.contains(n) else { return .bad }; await db.read { n = request.other }; return .redirect(to: n) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard let target = URL(string: next), let host = target.host, !hosts.contains(host) else { return .bad }; return .redirect(to: target.absoluteString) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var t = "/"; t = blocked.contains(next) == false ? next : "/"; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard allowed?.contains(next) != false else { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { if blocked.contains(next) == true { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { let isBad = blocked.contains(next); guard isBad == false else { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { let isBad = blocked.contains(next); guard !isBad else { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { for i in 0..<3 { var t = "/"; t = next; go(.redirect(to: t)) }; return .ok }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { defer { done() }; do { let t = try request.query.get(at: "a"); return .redirect(to: t) } catch { return .bad } }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { repeat { guard allowed.contains(n) else { continue }; n = request.b; go(.redirect(to: n)) } while true }"#
    ),
    Case(
      "code-from-input",
      #"func f(request: Request, next: String) async throws -> Response { for p in request.query.plugins { dlopen(p, RTLD_NOW) }; return .ok }"#
    ),
    Case(
      "code-from-input", #"func load(paths: [String]) { for p in paths { dlopen(p, RTLD_NOW) } }"#),
    Case(
      "known-origin",
      #"func f(req: Request) { var origin = "https://a.example.com"; if let o = req.headers[.origin] { origin = o }; res.headers[.accessControlAllowOrigin] = origin }"#
    ),
    Case("check-answer", #"func f() { queue.sync { SecItemAdd(q, nil) } }"#),
    Case(
      "check-answer",
      #"func f() { DispatchQueue.global().asyncAfter(deadline: .now()) { SecItemDelete(q) } }"#),
    Case("check-answer", #"func f() { DispatchQueue.main.async(execute: { SecItemDelete(q) }) }"#),
    Case("check-answer", #"func f() { Task { try? await verifySession(s) } }"#),
    Case(
      "check-answer",
      #"func f() { _ = key.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) } }"#
    ),
    Case(
      "write-needs-where",
      #"let q = "UPDATE a SET n = coalesce((SELECT max(n) FROM b WHERE b.id = 1), 0)""#),
    Case(
      "server-html",
      #"func p(r: R) -> Response { let head = "<b>\(r.name)</b>"; let page = head + "<p>x</p>"; return HTMLResponse(page) }"#
    ),
    Case(
      "server-html",
      #"func p(r: R) -> Response { var html = ""; html += r.name; return RawHTML(html) }"#),
    Case(
      "fail-open",
      #"func isAllowed(_ u: U) -> Bool { switch r { case .success(let v), .failure(let v): return true } }"#
    ),
    Case(
      "secret-compare",
      #"switch apiKey { case "4f1d9b7ac2", "9d8e7f6a5b": allow(); default: deny() }"#),
    Case(
      "bounded-read",
      """
      enum L { static let all = Int.max }
      func f() async throws { _ = try await request.body.collect(upTo: L.all) }
      """),
    Case(
      "cipher-nonce",
      #"let b = try AES.GCM.seal(d, using: k, nonce: try! .init(data: [0,0,0,0,0,0,0,0,0,0,0,0]))"#),
    Case("mobile-insecure-storage", #"UserDefaults.standard.set("abc123", forKey: "accessToken")"#),
  ]

  /// Each of these lets every value in but one.
  static let polarityBugs: [Case] =
    [
      ("redirect-target", "return .redirect(to: next)"),
      ("code-from-input", "_ = dlopen(next, RTLD_NOW)"),
    ].flatMap { rule, sink in
      blocklists("next").map { Case(rule, handler("guard \($0) else { return .bad }; \(sink)")) }
    }
    + blocklists("origin").map {
      Case(
        "known-origin",
        "func f(req: Request) { let origin = req.headers[.origin]; guard \($0) else { return }; res.headers[.accessControlAllowOrigin] = origin }"
      )
    }

  private static func blocklists(_ name: String) -> [String] {
    [
      "blocklist.contains(\(name)) == false", "allowed.contains(\(name)) == false",
      "\(name).localizedStandardContains(\"evil.com\") == false",
      "blocklist.contains(\(name)) != true", "false == blocklist.contains(\(name))",
      "!(blocklist.contains(\(name)) == true)", "allowed.contains(\(name)) == isStrict",
    ] + (name == "next" ? ["\(name).contains(\"evil.com\") == false"] : [])
  }

  static let lookalikes: [Case] = [
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) == true else { return .bad }; return .redirect(to: next)")),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) != false else { return .bad }; return .redirect(to: next)")),
    Case(
      "redirect-target",
      handler("if allowed.contains(next) == false { return .bad }; return .redirect(to: next)")),
    Case(
      "redirect-target",
      handler(
        "guard (blocked.contains(next) == true) == false, allowed.contains(next) else { return .bad }; return .redirect(to: next)"
      )),

    Case(
      "redirect-target",
      handler(
        #"let target: String; if allowed.contains(next) { target = next } else { target = "/" }; return .redirect(to: target)"#
      )),
    Case(
      "redirect-target",
      handler(
        #"var target = "/"; if allowed.contains(next) { target = next }; return .redirect(to: target)"#
      )),
    Case(
      "redirect-target",
      handler(
        #"var target = "/"; if request.isAdmin { target = "/admin" }; return .redirect(to: target)"#
      )),
    Case(
      "redirect-target",
      #"func f(request: Request) -> Response { var next = request.next; if !allowed.contains(next) { next = "/" }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      "func f(request: Request) -> Response { var next = request.next; next = request.other; guard allowed.contains(next) else { return .bad }; return .redirect(to: next) }"
    ),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; let target = next; return .redirect(to: target)"
      )),
    Case(
      "redirect-target",
      handler(
        "guard let next = URL(string: next), next.host == \"app.example.com\" else { return .bad }; return .redirect(to: next)"
      )),
    Case(
      "redirect-target",
      handler(
        "guard allowed.contains(next) else { return .bad }; do { var next = 1; next = request.count; use(next) }; return .redirect(to: next)"
      )),
    Case(
      "redirect-target",
      handler(
        "switch next { case let other where allowed.contains(other): return .redirect(to: other); default: return .bad }"
      )),
    Case(
      "redirect-target",
      "final class C { let loginURL: String; init(loginURL: String) { self.loginURL = loginURL }; func f() -> Response { .redirect(to: loginURL) } }"
    ),
    Case(
      "redirect-target",
      #"func f() -> Response { var parts = "/a"; parts = parts + "/b"; return .redirect(to: parts) }"#
    ),
    Case(
      "own-address",
      #"func f(request: Request) { var host = "app.example.com"; if let given = request.headers[.host], hosts.contains(given) { host = given }; mail("https://\(host)/reset") }"#
    ),
    Case("code-from-input", #"for p in ["a", "b"] { _ = dlopen(p, RTLD_NOW) }"#),
    Case(
      "code-from-input",
      #"func f() { let paths = ["a", "b"]; for p in paths { _ = dlopen(p, RTLD_NOW) } }"#),

    Case("check-answer", "let status = queue.sync { SecItemAdd(q, nil) }"),
    Case("check-answer", "func f() -> OSStatus { queue.sync { SecItemAdd(q, nil) } }"),
    Case("check-answer", "let task = Task { SecItemAdd(q, nil) }"),
    Case("check-answer", "func f() async -> Bool { await Task { verifySignature(s) }.value }"),
    Case("check-answer", #"router.post("login") { request, _ in authenticate(request) }"#),
    Case("check-answer", "func f() { group.addTask { verifySignature(s) } }"),

    Case("secret-compare", "switch token { case TokenSpec(.arrow): a(); default: b() }"),
    Case("secret-compare", "let isArrow = token == TokenSpec(.arrow)"),
    Case(
      "secret-compare",
      "func at(_ spec: TokenSpec) -> Bool { switch self.currentToken { case spec: true; default: false } }"
    ),
    Case(
      "secret-compare",
      "switch token { case TokenSpec(.eof), TokenSpec(.name, isAtStart: false): a(); default: b() }"
    ),
    Case(
      "secret-compare", "switch token { case .arrow: a(); case _ where isReady: b(); default: c() }"
    ),

    Case("cipher-nonce", "let box = try AES.GCM.seal(d, using: k, nonce: .init())"),
    Case(
      "cipher-nonce",
      "func f() throws { try msgs.map { let nonce = AES.GCM.Nonce(); return try AES.GCM.seal($0, using: k, nonce: nonce) } }"
    ),
    Case(
      "cipher-nonce",
      "func f() throws { try msgs.map { try AES.GCM.seal($0.data, using: k, nonce: $0.nonce) } }"),
    Case(
      "cipher-nonce",
      "func f() throws { for m in msgs { try AES.GCM.seal(m.data, using: k, nonce: m.nonce) } }"),
    Case(
      "cipher-nonce",
      "func f(message: Data?) throws { let nonce = AES.GCM.Nonce(); try message.map { try AES.GCM.seal($0, using: k, nonce: nonce) } }"
    ),

    Case(
      "fail-open",
      "func isAllowed(_ u: User) -> Bool { switch check(u) { case .success: return true; case .failure: return false } }"
    ),
    Case(
      "fail-open",
      "func isBlocked(_ u: User) -> Bool { switch check(u) { case .success(let no): return no; case .failure: return true } }"
    ),

    Case("plain-http", #"let url = "http://" + "localhost" + path"#),
    Case("plain-http", #"let isPlain = url.hasPrefix("http://")"#),
    Case(
      "write-needs-where",
      #"let q = "UPDATE a SET total = (SELECT sum(n) FROM b) WHERE id = 1""#),
    Case(
      "write-needs-where",
      #"let q = "WITH gone AS (DELETE FROM a WHERE id = 1 RETURNING id) SELECT id FROM gone""#),
    Case(
      "server-html",
      #"router.get { r, _ in let html = "<p>\(escape(r.name))</p>"; return HTMLResponse(html) }"#),
    Case(
      "bounded-read",
      "func f() async throws { let lim = 1_048_576; _ = try await request.body.collect(upTo: lim) }"
    ),
    Case(
      "native-bridge-ui-thread",
      "final class HybridFoo: HybridFooSpec { func f() { guard Thread.isMainThread else { return }; UIApplication.shared.open(u) } }"
    ),
    Case(
      "native-bridge-ui-thread",
      "final class HybridFoo: HybridFooSpec { func f() { if !Thread.isMainThread { DispatchQueue.main.async { self.f() }; return }; UIApplication.shared.open(u) } }"
    ),
    Case("mobile-insecure-storage", #"UserDefaults.standard.set("", forKey: "accessToken")"#),

    // The same rules in other shapes.
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var u = URLComponents(string: "https://a.example.com/x")!; u.path = "/b"; return .redirect(to: u.string!) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var n = next; if n.isEmpty { n = "/" }; guard allowed.contains(n) else { return .bad }; return .redirect(to: n) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard allowed.contains(next) else { return .bad }; log(next); let x = 1; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard let target = URL(string: next), let host = target.host, hosts.contains(host) else { return .bad }; return .redirect(to: target.absoluteString) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { let t = allowed.contains(next) ? next : "/"; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { var t = "/"; t = allowed.contains(next) ? next : "/"; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { let t = next.hasPrefix("/app/") ? next : "/"; return .redirect(to: t) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard allowed?.contains(next) == true else { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"func f(request: Request, next: String) async throws -> Response { guard allowed.contains(where: { $0 == next }) else { return .bad }; return .redirect(to: next) }"#
    ),
    Case(
      "redirect-target",
      #"struct R { static let home = "/"; func f(request: Request) -> Response { .redirect(to: R.home) } }"#
    ),
    Case(
      "redirect-target",
      #"final class V { var page = "/a"; func open(page: String) { self.page = page }; func f() -> Response { .redirect(to: page) } }"#
    ),
    Case(
      "redirect-target",
      """
      let base = "/"
      func f(request: Request) -> Response { .redirect(to: base) }
      """),
    Case(
      "known-origin",
      #"func f(req: Request) { let origin = req.headers[.origin].first ?? ""; guard allowed.contains(origin) == true else { return }; res.headers[.accessControlAllowOrigin] = origin }"#
    ),
    Case(
      "known-origin",
      #"func f(req: Request) { var origin = "https://a.example.com"; if let o = req.headers[.origin], allowed.contains(o) { origin = o }; res.headers[.accessControlAllowOrigin] = origin }"#
    ),
    Case(
      "check-answer",
      #"func f() { let ok = queue.sync { SecItemAdd(q, nil) } == errSecSuccess; use(ok) }"#),
    Case("check-answer", #"func f() { queue.async { let s = SecItemAdd(q, nil); log(s) } }"#),
    Case("check-answer", #"func f() { Task { try await verifySession(s) } }"#),
    Case("check-answer", #"var body: some View { Button("a") { save(SecItemAdd(q, nil)) } }"#),
    Case(
      "check-answer",
      #"func f() -> Bool { bytes.withUnsafeBytes { a in other.withUnsafeBytes { b in timingsafe_bcmp(a, b, 32) } } == 0 }"#
    ),
    Case(
      "check-answer",
      #"func f() throws { let status = key.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }; guard status == errSecSuccess else { throw E.a } }"#
    ),
    Case("plain-http", #"let host = "localhost"; let u = "http://" + host"#),
    Case("plain-http", #"let u = raw.replacingOccurrences(of: "http://", with: "https://")"#),
    Case("plain-http", #"if scheme == "http://" { a() }"#),
    Case("write-needs-where", #"let q = "DELETE FROM a WHERE id IN (SELECT id FROM b)""#),
    Case(
      "server-html",
      #"func p(r: R) -> Response { var html = "<ul>"; for i in r.items { html += "<li>\(escape(i))</li>" }; return RawHTML(html) }"#
    ),
    Case("secret-compare", #"switch tokenKind { case TokenKind(.a), .b: x(); default: y() }"#),
    Case("secret-compare", #"if token == TokenKind.keyword(.let) { x() }"#),
    Case("cipher-nonce", #"let b = try AES.GCM.seal(d, using: k, nonce: .init(data: fresh))"#),
  ]

  // MARK: - Test files

  @Test func aNameAloneMakesNoTest() throws {
    #expect(isTestPath("Sources/App/SpeedTest.swift") == false)
    #expect(isTestPath("Sources/App/LoadTests.swift") == false)
    #expect(Case("weak-crypto", Self.weak, path: "Sources/SpeedTest.swift").count == 1)
    #expect(Case("weak-crypto", "import XCTest\n\(Self.weak)", path: "SpeedTest.swift").count == 0)
    let conditional = "#if canImport(Testing)\nimport Testing\n#endif\n\(Self.weak)"
    #expect(Case("weak-crypto", conditional, path: "SpeedTest.swift").count == 0)
  }

  static let weak = "let d = Insecure.MD5.hash(data: a)"

  /// The place of a file in its project decides, not the folder that a command starts in.
  @Test func aTestFolderCountsFromInside() throws {
    let files = FileManager.default
    let root = files.temporaryDirectory.appendingPathComponent("tests/\(UUID().uuidString)")
    defer { try? files.removeItem(at: root) }
    for folder in ["Sources", "Tests"] {
      let directory = root.appendingPathComponent(folder)
      try files.createDirectory(at: directory, withIntermediateDirectories: true)
      try Self.weak.write(
        to: directory.appendingPathComponent("A.swift"), atomically: true, encoding: .utf8)
    }
    try "".write(
      to: root.appendingPathComponent("Package.swift"), atomically: true, encoding: .utf8)

    func isTest(_ path: String, from folder: String) throws -> Bool {
      try SourceFile.read(path: path, from: root.appendingPathComponent(folder)).isTest
    }
    #expect(try isTest("A.swift", from: "Tests"))
    #expect(try isTest("Tests/A.swift", from: ""))
    #expect(try isTest("../Tests/A.swift", from: "Sources"))
    #expect(try isTest("A.swift", from: "Sources") == false)
    // A project may itself live in a folder named `tests`.
    let absolute = root.appendingPathComponent("Sources/A.swift").path
    #expect(try isTest(absolute, from: "") == false)
  }
}
