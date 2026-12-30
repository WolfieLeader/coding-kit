import CodingKitSwift
import Foundation
import Testing

/// Bugs that differ in one small way from code that a rule already judges right.
@Suite("Close variants")
struct BypassTests {
  typealias Case = PublicCodeTests.Case

  @Test(arguments: bugs)
  func reportsOnce(_ one: Case) {
    #expect(one.count == 1)
  }

  @Test(arguments: lookalikes)
  func staysSilent(_ one: Case) {
    #expect(one.count == 0)
  }

  static let bugs: [Case] = [
    rebound, ownMembers, storedSecrets, offMain, unread, markup, refused,
  ].flatMap(\.self)

  private static func handler(_ body: String) -> String { ControlFlowTests.handler(body) }

  private static let home = #"URLComponents(string: "https://app.example.com/")"#

  /// `guard var` and `if var` make variables that later lines change.
  static let rebound: [Case] = [
    Case(
      "redirect-target",
      handler(
        #"guard var c = \#(home) else { return .bad }; c.host = request.query["host"]; return .redirect(to: c.string!)"#
      )),
    Case(
      "redirect-target",
      handler(
        #"if var c = \#(home) { c.host = request.query["host"]; return .redirect(to: c.string!) }; return .bad"#
      )),
    Case(
      "redirect-target",
      handler(
        #"while var c = \#(home) { c.host = request.query["host"]; go(.redirect(to: c.string!)) }"#
      )),
    Case(
      "redirect-target",
      handler(
        #"let c = \#(home); if var c { c.host = request.query["host"]; return .redirect(to: c.string!) }; return .bad"#
      )),
    Case(
      "redirect-target",
      handler(
        #"let c = \#(home); do { guard var c else { return .bad }; c.host = request.query["host"]; return .redirect(to: c.string!) }"#
      )),
    Case(
      "code-from-input",
      handler(
        #"guard var path = find("a.so") else { return .bad }; path = request.query["name"]; _ = dlopen(path, RTLD_NOW)"#
      )),
    Case(
      "code-from-input",
      handler(
        #"if var path = find("a.so") { path = request.query["name"]; _ = dlopen(path, RTLD_NOW) }"#
      )),
    Case(
      "own-address",
      handler(
        #"guard var host = find("app.example.com") else { return .bad }; host = request.headers[.host] ?? ""; mail("https://\(host)/reset")"#
      )),
    Case(
      "own-address",
      handler(
        #"if var host = find("app.example.com") { host = request.headers[.host] ?? ""; mail("https://\(host)/reset") }"#
      )),
    Case(
      "known-origin",
      #"func f(req: Request) { guard var origin = find("https://a.example.com") else { return }; origin = req.headers[.origin]; res.headers[.accessControlAllowOrigin] = origin }"#
    ),
    Case(
      "known-origin",
      #"func f(req: Request) { if var origin = find("https://a.example.com") { origin = req.headers[.origin]; res.headers[.accessControlAllowOrigin] = origin } }"#
    ),
  ]

  /// What an object holds isn't ours only because it sits under `self`.
  static let ownMembers: [Case] = [
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func f(request: Request) -> Response { self.target = request.query.next; return .redirect(to: self.target) } }"#
    ),
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func g(request: Request) { target = request.query.next }; func f() -> Response { .redirect(to: self.target) } }"#
    ),
    // The class stands in another file.
    Case(
      "redirect-target",
      "extension C { func f(request: Request) -> Response { self.target = request.query.next; return .redirect(to: self.target) } }"
    ),
    Case(
      "redirect-target",
      #"enum State { static var target = "/" }; func f(request: Request) -> Response { State.target = request.query.next; return .redirect(to: State.target) }"#
    ),
    Case(
      "code-from-input",
      #"final class C { var path = "/a.so"; func f(request: Request) { self.path = request.query.name; _ = dlopen(self.path, RTLD_NOW) } }"#
    ),
  ]

  /// A store hands out the real secret, whatever its name shares with it.
  static let storedSecrets: [Case] = [
    Case("secret-compare", "let ok = token == TokenStore.load(.session)"),
    Case("secret-compare", "let ok = apiKey == APIKeyStore.load(.production)"),
    Case("secret-compare", #"let ok = password == PasswordStore.read("admin")"#),
    Case("secret-compare", "let ok = secret == SecretStore.get(.webhook)"),
    Case("secret-compare", "let ok = token == TokenStore(.session)"),
    Case("secret-compare", "let ok = token == TokenStore.current"),
  ]

  /// A check of the thread says nothing about a closure that runs on another one.
  static let offMain: [Case] = [
    "DispatchQueue.global().async { UIApplication.shared.open(u) }",
    "DispatchQueue.global(qos: .utility).asyncAfter(deadline: t) { UIApplication.shared.open(u) }",
    "URLSession.shared.dataTask(with: u) { _, _, _ in UIApplication.shared.open(u) }.resume()",
    "Task.detached { UIApplication.shared.open(u) }",
    "if isReady { queue.async { UIApplication.shared.open(u) } }",
  ].flatMap(afterThreadChecks)

  private static func afterThreadChecks(_ closure: String) -> [Case] {
    let bodies: [String] = [
      "guard Thread.isMainThread else { return }; \(closure)",
      "if Thread.isMainThread { \(closure) }",
      "DispatchQueue.main.async { \(closure) }",
    ]
    return bodies.map {
      Case(
        "native-bridge-ui-thread", "final class HybridFoo: HybridFooSpec { func f() { \($0) } }")
    }
  }

  /// Nobody reads what the closure of a view or a task gives back.
  static let unread: [Case] = [
    Case("check-answer", #"var body: some View { Button("Save") { SecItemAdd(q, nil) } }"#),
    Case(
      "check-answer",
      #"var body: some View { VStack { Button("Save") { SecItemAdd(q, nil) }.disabled(isBusy) } }"#),
    Case(
      "check-answer",
      #"func save() -> some View { Button(action: { SecItemAdd(q, nil) }) { Text("a") } }"#),
    Case(
      "check-answer",
      #"var body: some View { Text("a").onAppear { SecItemAdd(q, nil) }.padding() }"#),
    Case(
      "check-answer",
      "func f() async { await withTaskGroup(of: OSStatus.self) { group in group.addTask { SecItemAdd(q, nil) }; await group.waitForAll() } }"
    ),
    Case(
      "check-answer",
      "func f() async { await withTaskGroup(of: OSStatus.self) { group in group.addTask { SecItemAdd(q, nil) }; for await _ in group {} } }"
    ),
  ]

  static let markup: [Case] = [
    Case(
      "server-html",
      #"func p(name: String) -> Response { var body = "<p>"; body += name; body += "</p>"; return HTMLResponse(body) }"#
    ),
    Case(
      "server-html",
      #"func p(user: User) -> Response { var body = "<p>"; body = body + user.name; return HTMLResponse(body) }"#
    ),
    Case(
      "server-html",
      #"func p(name: String?) -> Response { var body = "<p>"; body += name ?? ""; return HTMLResponse(body) }"#
    ),
  ]

  static let lookalikes: [Case] = [
    Case(
      "redirect-target",
      handler(
        #"guard var c = \#(home) else { return .bad }; c.path = "/b"; return .redirect(to: c.string!)"#
      )),
    Case(
      "redirect-target",
      handler(
        "guard var n = request.query.next else { return .bad }; guard allowed.contains(n) else { return .bad }; return .redirect(to: n)"
      )),
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func f() -> Response { self.target = "/b"; return .redirect(to: self.target) } }"#
    ),
    // Two types may use one name.
    Case(
      "redirect-target",
      #"final class A { var target = "/"; func f() -> Response { .redirect(to: self.target) } }; final class B { var target = "/"; func f(request: Request) { self.target = request.query.next } }"#
    ),
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func f(request: Request) -> Response { self.target = request.query.next; guard allowed.contains(self.target) else { return .bad }; return .redirect(to: self.target) } }"#
    ),
    Case(
      "redirect-target",
      #"final class C { var target = "/"; func g(request: Request) { guard let n = request.query.next, allowed.contains(n) else { return }; self.target = n }; func f() -> Response { .redirect(to: self.target) } }"#
    ),

    // Each way gives a value of ours.
    Case(
      "redirect-target",
      handler(#"let path = if isAdmin { "/admin" } else { "/" }; return .redirect(to: path)"#)),
    Case(
      "redirect-target",
      handler(
        #"let path = switch role { case .admin: "/admin"; case .user: "/"; default: "/b" }; return .redirect(to: path)"#
      )),
    Case(
      "redirect-target",
      handler(
        #"let path = if allowed.contains(next) { next } else { "/" }; return .redirect(to: path)"#)),
    Case(
      "redirect-target",
      handler(#"return .redirect(to: allowed.first(where: { $0 == next }) ?? "/")"#)),
    Case(
      "redirect-target",
      handler(
        "switch allowed.contains(next) { case true: return .redirect(to: next); case false: return .bad }"
      )),
    Case(
      "redirect-target",
      handler(
        "switch allowed.contains(next) { case false: return .bad; default: return .redirect(to: next) }"
      )),

    Case("secret-compare", "let ok = token == TokenSpec(.arrow)"),
    Case("secret-compare", "let ok = token == TokenKind.keyword(.let)"),
    Case("secret-compare", "let ok = token == TokenKind.comma"),

    Case(
      "native-bridge-ui-thread",
      "final class HybridFoo: HybridFooSpec { func f() { guard Thread.isMainThread else { return }; items.forEach { root.addSubview($0) } } }"
    ),
    Case(
      "native-bridge-ui-thread",
      "final class HybridFoo: HybridFooSpec { func f() { guard Thread.isMainThread else { return }; DispatchQueue.global().async { load(); DispatchQueue.main.async { UIApplication.shared.open(u) } } } }"
    ),

    Case(
      "check-answer",
      "func f() async { await withTaskGroup(of: OSStatus.self) { group in group.addTask { SecItemAdd(q, nil) }; for await status in group { check(status) } } }"
    ),
    Case(
      "check-answer",
      "func f() async { await withTaskGroup(of: OSStatus.self) { group in group.addTask { SecItemAdd(q, nil) }; check(await group.next()) } }"
    ),
    Case(
      "check-answer",
      "func f() -> Result<OSStatus, Error> { Result { SecItemAdd(q, nil) } }"),

    Case(
      "server-html",
      #"func p(name: String) -> Response { var body = "<p>"; body += escape(name); return HTMLResponse(body, status: code) }"#
    ),
    Case(
      "server-html",
      #"func p(items: [Item]) -> Response { var body = "<ul>"; for i in items { body += row(i) }; return HTMLResponse(body) }"#
    ),
  ]

  /// The same mistake on the way where a check failed, or in a value that isn't ours.
  static let refused: [Case] = [
    Case(
      "redirect-target",
      handler(
        "switch allowed.contains(next) { case true: return .ok; case false: return .redirect(to: next) }"
      )),
    Case(
      "redirect-target",
      handler(
        "switch blocked.contains(next) { case true: return .bad; default: return .redirect(to: next) }"
      )),
    Case(
      "redirect-target",
      handler(#"let path = if isAdmin { "/admin" } else { next }; return .redirect(to: path)"#)),
    Case(
      "redirect-target",
      handler(
        #"let path = switch role { case .admin: "/admin"; default: next }; return .redirect(to: path)"#
      )),
    Case(
      "redirect-target",
      handler(#"return .redirect(to: request.links.first(where: { $0 == next }) ?? "/")"#)),
  ]

  // MARK: - Speed

  /// Long chains of locals, where a search without memory grows with every line.
  static let chains: [String] = [
    (2..<82).map { "let v\($0) = v\($0 - 1) + v\($0 - 2)" }.joined(separator: "\n"),
    (2..<9).map { line in
      "let v\(line) = " + Array(repeating: "v\(line - 1)", count: 12).joined(separator: " + ")
    }.joined(separator: "\n"),
  ]

  /// How long one analysis takes on a thread with the stack of a command's main thread.
  private static func time(of lines: String) async -> Duration {
    let last = lines.split(separator: "\n").last?.split(separator: " ")[1] ?? ""
    let code = """
      func f(request: Request, v0: String, v1: String) -> Response {
      \(lines)
      return .redirect(to: \(last))
      }
      """
    return await withCheckedContinuation { continuation in
      let thread = Thread {
        let time = ContinuousClock().measure {
          #expect(Case("redirect-target", code).count == 1)
        }
        continuation.resume(returning: time)
      }
      thread.stackSize = 8 << 20
      thread.start()
    }
  }

  @Test(.timeLimit(.minutes(1)), arguments: chains)
  func aChainIsFast(_ lines: String) async {
    // The fastest of three, because other tests share the machine.
    var fastest = Duration.seconds(60)
    for _ in 0..<3 { fastest = min(fastest, await Self.time(of: lines)) }
    #expect(fastest < .milliseconds(500))
  }

  @Test(.timeLimit(.minutes(1)))
  func aLongChainFitsTheStack() async {
    let lines = (2..<1002).map { "let v\($0) = v\($0 - 1) + v\($0 - 2)" }
    _ = await Self.time(of: lines.joined(separator: "\n"))
  }
}
