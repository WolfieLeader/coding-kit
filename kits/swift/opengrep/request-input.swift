import Foundation

// --- sql-text ---

func badSQLInterpolation(name: String) {
  // ruleid: sql-text
  _ = PostgresQuery(unsafeSQL: "DELETE FROM users WHERE name = '\(name)'")
}

func badSQLMultilineAndEscapedQuotes(name: String) throws {
  let db = Database()
  // ruleid: sql-text
  try db.execute(sql: """
    DELETE FROM "users" WHERE "name" = '\(name)'
    """)
  // ruleid: sql-text
  try db.execute(sql: "SELECT \"col\" FROM users WHERE name = '\(name)'")
  // ruleid: sql-text
  _ = try Player.fetchOne(db, sql: "SELECT id FROM players WHERE name = '\(name)'")
  // ruleid: sql-text
  _ = try db.makeStatement(sql: "DELETE FROM players WHERE name = '\(name)'")
}

func badSQLGRDB(db: Database, name: String) throws {
  // ruleid: sql-text
  try db.execute(sql: "DELETE FROM users WHERE name = '" + name + "'")
}

func badSQLKitRaw(sql: SQLDatabase, name: String, order: String) {
  // ruleid: sql-text
  _ = sql.raw("DELETE FROM users WHERE name = '\(name)'")
  // ruleid: sql-text
  _ = sql.raw("SELECT id FROM users WHERE name = \(bind: name) ORDER BY \(unsafeRaw: order)")
}

func goodSQLPostgresQuery(name: String) {
  // ok: sql-text
  _ = PostgresQuery("DELETE FROM users WHERE name = \(name)")
}

func goodSQLGRDB(db: Database, name: String) throws {
  // ok: sql-text
  try db.execute(sql: "DELETE FROM users WHERE name = ?", arguments: [name])
  // ok: sql-text
  try db.execute(literal: "DELETE FROM users WHERE name = \(name)")
}

func goodSQLKitBindAndIdent(sql: SQLDatabase, col: String, name: String) {
  // ok: sql-text
  _ = sql.raw("SELECT \(ident: col) FROM users WHERE name = \(bind: name)")
}

func goodSQLAllowlist(db: Database, order: String) throws {
  let allowed = ["id", "created_at"]
  guard allowed.contains(order) else { return }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY " + order)
}

func badSQLOneOfTwoRawAllowlisted(sql: SQLDatabase, table: String, order: String) {
  guard allowedColumns.contains(order) else { return }
  // ruleid: sql-text
  _ = sql.raw("SELECT id FROM \(unsafeRaw: table) ORDER BY \(unsafeRaw: order)")
}

// Opengrep can't tell which value a label holds, so a checked column goes in as `ident:`.
func badSQLRawAllowlisted(sql: SQLDatabase, name: String, order: String) {
  guard allowedColumns.contains(order) else { return }
  // ruleid: sql-text
  _ = sql.raw("SELECT id FROM users WHERE name = \(bind: name) ORDER BY \(unsafeRaw: order)")
  // ok: sql-text
  _ = sql.raw("SELECT id FROM users WHERE name = \(bind: name) ORDER BY \(ident: order)")
}

func badSQLRawUnrelatedGuard(sql: SQLDatabase, order: String, flags: Set<String>) {
  guard flags.contains("beta") else { return }
  // ruleid: sql-text
  _ = sql.raw("SELECT id FROM users ORDER BY \(unsafeRaw: order)")
}

func badSQLBlocklist(db: Database, order: String) throws {
  guard !blockedColumns.contains(order) else { throw QueryError.unknownColumn }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLBlocklistEqualsFalse(db: Database, order: String) throws {
  guard blockedColumns.contains(order) == false else { throw QueryError.unknownColumn }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLRefusedBranch(db: Database, order: String) throws {
  if !allowedColumns.contains(order) {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLRefusedElse(db: Database, order: String) throws {
  if allowedColumns.contains(order) {
    log("known")
  } else {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func goodSQLAllowedBranch(db: Database, order: String) throws {
  if allowedColumns.contains(order) {
    // ok: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  } else {
    log(order)
  }
}

func badSQLSometimesLeaves(db: Database, order: String) throws {
  if !allowedColumns.contains(order) {
    if isDebug { return }
  }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLReassigned(db: Database, raw: String) throws {
  var order = raw
  guard allowedColumns.contains(order) else { return }
  order = raw
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func goodSQLReassignedBeforeCheck(db: Database, raw: String) throws {
  var order = raw
  order = raw.lowercased()
  guard allowedColumns.contains(order) else { return }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLShadowed(db: Database, order: String, raw: String) throws {
  guard allowedColumns.contains(order) else { return }
  let order = raw
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLUnrelatedGuard(db: Database, name: String, flags: Set<String>) throws {
  guard flags.contains("beta") else { return }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users WHERE name = '\(name)'")
}

func badSQLAllowlistWithoutExit(db: Database, order: String) throws {
  if !allowedColumns.contains(order) { log(order) }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLOnlyOneAllowlisted(db: Database, name: String, order: String) throws {
  guard allowedColumns.contains(order) else { return }
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users WHERE name = '\(name)' ORDER BY \(order)")
}

func badSQLInsideRefusal(db: Database, order: String) throws {
  if !allowedOrders.contains(order) {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
    return
  }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLInsideGuard(db: Database, order: String) throws {
  guard allowedOrders.contains(order) else {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
    return
  }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLInsideLongGuard(db: Database, order: String) throws {
  guard isReady, allowedOrders.contains(order) else {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
    return
  }
  guard allowedOrders.contains(order), isReady else {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
    return
  }
}

func goodSQLRefusalWithElse(db: Database, order: String) throws {
  if !allowedOrders.contains(order) {
    return
  } else {
    // ok: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLGrown(db: Database, name: String, raw: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order += raw
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLGrownInBranch(db: Database, name: String, raw: String) throws {
  var order = name
  if allowedOrders.contains(order) {
    order += raw
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func goodSQLAllowlistInterpolated(db: Database, order: String) throws {
  if !allowedColumns.contains(order) { throw QueryError.unknownColumn }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func goodSQLLaterInGuard(db: Database, order: String) throws {
  guard allowedOrders.contains(order),
    // ok: sql-text
    let rows = try? db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  else { return }
  guard isReady, allowedOrders.contains(order), let limit = max,
    // ok: sql-text
    let more = try? db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  else { return }
}

func badSQLLaterInGuard(db: Database, order: String, other: String) throws {
  guard allowedOrders.contains(order),
    // ruleid: sql-text
    let rows = try? db.execute(sql: "SELECT \(other) FROM users ORDER BY \(order)")
  else {
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
    return
  }
}

func badSQLEarlierInGuard(db: Database, order: String) throws {
  // ruleid: sql-text
  guard let rows = try? db.execute(sql: "SELECT id FROM users ORDER BY \(order)"),
    allowedOrders.contains(order)
  else { return }
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLBlocklistInGuard(db: Database, order: String) throws {
  guard !blockedOrders.contains(order),
    // ruleid: sql-text
    let rows = try? db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  else { return }
}

func badSQLGrownInElse(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) {
    return
  } else {
    order += raw
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLReplacedInElse(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) {
    return
  } else {
    order = raw
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func goodSQLFixedSuffix(db: Database, name: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order += " DESC"
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLAppended(db: Database, name: String, raw: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order.append(raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLAppendedInLongGuard(db: Database, name: String, raw: String) throws {
  var order = name
  guard isReady, allowedOrders.contains(order) else { return }
  order.append(raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLAppendedAfterRefusal(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) { return }
  order.append(raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLAppendedInBranch(db: Database, name: String, raw: String) throws {
  var order = name
  if allowedOrders.contains(order) {
    order.append(raw)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLAppendedInElse(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) {
    return
  } else {
    order.append(raw)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func goodSQLAppendedFixed(db: Database, name: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order.append(" DESC")
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func goodSQLAppendedElsewhere(db: Database, order: String, raw: String) throws {
  guard allowedOrders.contains(order) else { return }
  names.append(raw)
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLRawReceivers(req: Request, sqlDatabase: SQLDatabase, userDB: SQLDatabase, name: String) {
  // ruleid: sql-text
  _ = (req.db as! SQLDatabase).raw("DELETE FROM users WHERE name = '\(name)'")
  let text = "DELETE FROM users WHERE name = '" + name + "'"
  // ruleid: sql-text
  _ = sqlDatabase.raw(SQLQueryString(text))
  // ruleid: sql-text
  _ = userDB.raw("\(name)")
  // ruleid: sql-text
  _ = req.db.sql().raw("\(name)")
  // ruleid: sql-text
  _ = tx.raw("\(name)")
  // The text alone shows that this is SQL.
  // ruleid: sql-text
  _ = runner.raw("SELECT id FROM users WHERE name = '\(name)'")
}

// `.raw` is also a common name for an enum case that keeps a value as it came.
func goodSQLRawCase(name: String, lines: [String], data: Data) {
  // ok: sql-text
  let line: Line = .raw("\(name)")
  // ok: sql-text
  parsed[0] = .raw(lines[0] + name)
  // ok: sql-text
  let other = Line.raw("- \(name)")
  // ok: sql-text
  let third = MermaidRepair.Line.raw(name + lines[0])
  // ok: sql-text
  let text = printer.raw("<b>\(name)</b>")
}

func badSQLContentsInGuard(db: Database, name: String, raw: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order.append(contentsOf: raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLContentsInLongGuard(db: Database, name: String, raw: String) throws {
  var order = name
  guard isReady, allowedOrders.contains(order) else { return }
  order.append(contentsOf: raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLContentsInRefusal(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) { return }
  order.append(contentsOf: raw)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLContentsInBranch(db: Database, name: String, raw: String) throws {
  var order = name
  if allowedOrders.contains(order) {
    order.append(contentsOf: raw)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLContentsInElse(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) {
    return
  } else {
    order.append(contentsOf: raw)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLInsertedContentsInGuard(db: Database, name: String, raw: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order.insert(contentsOf: raw, at: order.startIndex)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLInsertedContentsInLongGuard(db: Database, name: String, raw: String) throws {
  var order = name
  guard isReady, allowedOrders.contains(order) else { return }
  order.insert(contentsOf: raw, at: order.startIndex)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLInsertedContentsInRefusal(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) { return }
  order.insert(contentsOf: raw, at: order.startIndex)
  // ruleid: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

func badSQLInsertedContentsInBranch(db: Database, name: String, raw: String) throws {
  var order = name
  if allowedOrders.contains(order) {
    order.insert(contentsOf: raw, at: order.startIndex)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func badSQLInsertedContentsInElse(db: Database, name: String, raw: String) throws {
  var order = name
  if !allowedOrders.contains(order) {
    return
  } else {
    order.insert(contentsOf: raw, at: order.startIndex)
    // ruleid: sql-text
    try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
  }
}

func goodSQLContentsFixed(db: Database, name: String) throws {
  var order = name
  guard allowedOrders.contains(order) else { return }
  order.append(contentsOf: " DESC")
  // ok: sql-text
  try db.execute(sql: "SELECT id FROM users ORDER BY \(order)")
}

// The text shows SQL where neither the receiver nor an import does.
func badSQLRawText(runner: Runner, store: Store, name: String) {
  let query = "SELECT id FROM users WHERE name = '\(name)'"
  // ruleid: sql-text
  _ = runner.raw(query)
  let typed: String = "SELECT id FROM users WHERE name = '\(name)'"
  // ruleid: sql-text
  _ = runner.raw(typed)
  // ruleid: sql-text
  _ = runner.raw(SQLQueryString(query))
  var built = "SELECT id FROM users"
  built += " WHERE name = '\(name)'"
  // ruleid: sql-text
  _ = runner.raw(built)
  // ruleid: sql-text
  _ = runner.raw("select id from users where name = '\(name)'")
  // ruleid: sql-text
  _ = store.raw(SQLQueryString("SELECT id FROM users WHERE name = '\(name)'"))
  // ruleid: sql-text
  _ = store.raw("(SELECT id FROM users WHERE name = '\(name)')")
  // ruleid: sql-text
  _ = store.raw("/* users */ SELECT id FROM users WHERE name = '\(name)'")
  // ruleid: sql-text
  _ = store.raw("""
    select id from users where name = '\(name)'
    """)
}

func badSQLRawStatements(store: Store, name: String) {
  // ruleid: sql-text
  _ = store.raw("REPLACE INTO users VALUES ('\(name)')")
  // ruleid: sql-text
  _ = store.raw("TRUNCATE \(name)")
  // ruleid: sql-text
  _ = store.raw("CALL remove('\(name)')")
  // ruleid: sql-text
  _ = store.raw("EXPLAIN SELECT id FROM \(name)")
  // ruleid: sql-text
  _ = store.raw("MERGE INTO \(name) USING a")
  // ruleid: sql-text
  _ = store.raw("GRANT ALL ON \(name) TO b")
  // ruleid: sql-text
  _ = store.raw("REVOKE ALL ON \(name) FROM b")
  // ruleid: sql-text
  _ = store.raw("SET role = '\(name)'")
  // ruleid: sql-text
  _ = store.raw("PRAGMA table_info(\(name))")
  // ruleid: sql-text
  _ = store.raw("BEGIN; DELETE FROM \(name)")
}

func goodSQLRawVariable(printer: Printer, name: String) {
  let line = "<b>\(name)</b>"
  // ok: sql-text
  _ = printer.raw(line)
  // ok: sql-text
  let kept: Line = .raw("select \(name) from the list")
}

// --- shell-text ---

func badShellProcess(dir: String) {
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/sh")
  // ruleid: shell-text
  proc.arguments = ["-c", "ls \(dir)"]
}

func badShellArgsBeforeURL(dir: String) {
  let proc = Process()
  // ruleid: shell-text
  proc.arguments = ["-c", "ls \(dir)"]
  proc.executableURL = URL(fileURLWithPath: "/bin/sh")
}

func badShellProcessRunAndEnv(dir: String) throws {
  // ruleid: shell-text
  _ = try Process.run(URL(fileURLWithPath: "/bin/sh"), arguments: ["-c", "ls \(dir)"])
  let envProc = Process()
  envProc.executableURL = URL(fileURLWithPath: "/usr/bin/env")
  // ruleid: shell-text
  envProc.arguments = ["sh", "-c", "ls \(dir)"]
  // ruleid: shell-text
  _ = system("ls \(dir)")
  // ruleid: shell-text
  _ = popen("ls \(dir)", "r")
}

func badSubprocessShell(dir: String) async throws {
  // ruleid: shell-text
  _ = try await Subprocess.run(.name("bash"), arguments: ["-lc", "ls " + dir])
}

func goodProcessDirect(dir: String) {
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/ls")
  // ok: shell-text
  proc.arguments = ["--", dir]
}

func goodSubprocessDirect(dir: String) async throws {
  // ok: shell-text
  _ = try await Subprocess.run(.name("ls"), arguments: ["--", dir])
}

func badShellScriptParameter(script: String) {
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/sh")
  // ruleid: shell-text
  proc.arguments = ["-c", script]
  // ruleid: shell-text
  _ = system(script)
}

func goodShellFixedScript(dir: String) {
  let script = "ls -- \"$1\""
  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/bin/sh")
  // ok: shell-text
  proc.arguments = ["-c", script, "sh", dir]
}

// --- outbound-url ---

func badSSRFQuery(request: Request, session: URLSession) async throws {
  guard let target = request.uri.queryParameters["url"], let url = URL(string: target) else { return }
  // ruleid: outbound-url
  _ = try await session.data(from: url)
}

func badSSRFUnrelatedGuardContains(request: Request, flags: Set<String>, session: URLSession) async throws {
  guard flags.contains("beta") else { return }
  guard let target = request.uri.queryParameters["url"], let url = URL(string: target) else { return }
  // ruleid: outbound-url
  _ = try await session.data(from: url)
}

func badSSRFVaporDecodeAndTypedQuery(req: Request) async throws {
  let body = try req.content.decode(WebhookInput.self)
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: body.url))
  if let dest = req.query[String.self, at: "target"] {
    // ruleid: outbound-url
    _ = try await req.client.get(URI(string: dest))
  }
}

func badSSRFHostInterpolation(host: String) {
  let url = "https://\(host)/status"
  // ruleid: outbound-url
  _ = HTTPClientRequest(url: url)
}

func goodSSRFEnumRegion(region: Region) {
  let url = "https://\(region.rawValue).api.example.com/status"
  // ok: outbound-url
  _ = HTTPClientRequest(url: url)
}

func goodSSRFLocalPort(port: Int) {
  let url = "http://localhost:\(port)/status"
  // ok: outbound-url
  _ = HTTPClientRequest(url: url)
}

func goodSSRFAllowlist(request: Request, session: URLSession) async throws {
  let allowed = ["api.example.com"]
  guard let raw = request.uri.queryParameters["url"],
        let url = URL(string: raw),
        let host = url.host,
        allowed.contains(host) else { return }
  // ok: outbound-url
  _ = try await session.data(from: url)
}

func goodSSRFFixedOrigin(request: Request) {
  let id = request.uri.queryParameters["id"] ?? "0"
  let url = "https://api.example.com/orders/\(id)"
  // ok: outbound-url
  _ = HTTPClientRequest(url: url)
}

func badSSRFAllowlistWithoutExit(req: Request) async throws {
  let target = try req.query.get(String.self, at: "url")
  if !allowedURLs.contains(target) { log(target) }
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: target))
}

func badSSRFHostBesideEnum(host: String, region: Region) {
  let url = "https://\(host).\(region.rawValue)/status"
  // ruleid: outbound-url
  _ = HTTPClientRequest(url: url)
}

func goodSSRFAllowlistOnly(req: Request) async throws {
  let target = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(target) else { throw Abort(.badRequest) }
  // ok: outbound-url
  _ = try await req.client.get(URI(string: target))
}

func badSSRFBlocklist(req: Request) async throws {
  let target = try req.query.get(String.self, at: "url")
  guard !blockedURLs.contains(target) else { throw Abort(.badRequest) }
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: target))
}

func badSSRFBlockedHost(request: Request, session: URLSession) async throws {
  guard let raw = request.uri.queryParameters["url"],
        let url = URL(string: raw),
        let host = url.host,
        !blockedHosts.contains(host) else { return }
  // ruleid: outbound-url
  _ = try await session.data(from: url)
}

func badSSRFBlockedHostInterpolated(host: String) {
  guard !blockedHosts.contains(host) else { return }
  let url = "https://\(host)/status"
  // ruleid: outbound-url
  _ = HTTPClientRequest(url: url)
}

func badSSRFRefusedBranches(req: Request) async throws {
  let target = try req.query.get(String.self, at: "url")
  if !allowedURLs.contains(target) {
    // ruleid: outbound-url
    _ = try await req.client.get(URI(string: target))
  }
  if allowedURLs.contains(target) {
    // ok: outbound-url
    _ = try await req.client.get(URI(string: target))
  } else {
    log(target)
  }
  if allowedURLs.contains(target) {
    log("known")
  } else {
    // ruleid: outbound-url
    _ = try await req.client.get(URI(string: target))
  }
}

func badSSRFSometimesLeaves(req: Request) async throws {
  let target = try req.query.get(String.self, at: "url")
  if !allowedURLs.contains(target) {
    if isDebug { return }
  }
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: target))
}

func badSSRFReassigned(req: Request) async throws {
  var target = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(target) else { return }
  target = try req.query.get(String.self, at: "other")
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: target))
}

func badSSRFInsideRefusal(req: Request) async throws {
  let url = req.query["url"]
  if !allowedURLs.contains(url) {
    // ruleid: outbound-url
    _ = try await req.client.get(url)
    return
  }
  // ok: outbound-url
  _ = try await req.client.get(url)
}

func badSSRFInsideGuard(req: Request) async throws {
  let url = req.query["url"]
  guard allowedURLs.contains(url) else {
    // ruleid: outbound-url
    _ = try await req.client.get(url)
    return
  }
  // ok: outbound-url
  _ = try await req.client.get(url)
}

func badSSRFInsideHostGuard(req: Request) async throws {
  let url = req.query["url"]
  guard let host = url.host, allowedHosts.contains(host) else {
    // ruleid: outbound-url
    _ = try await req.client.get(url)
    return
  }
  // ok: outbound-url
  _ = try await req.client.get(url)
}

func goodSSRFRefusalWithElse(req: Request) async throws {
  let url = req.query["url"]
  if !allowedURLs.contains(url) {
    return
  } else {
    // ok: outbound-url
    _ = try await req.client.get(url)
  }
}

func badSSRFGrown(req: Request) async throws {
  var url = req.query["url"]
  guard allowedURLs.contains(url) else { return }
  url += req.query["path"]
  // ruleid: outbound-url
  _ = try await req.client.get(url)
}

func goodSSRFAllowlistedHost(host: String) {
  guard allowedHosts.contains(host) else { return }
  let url = "https://\(host)/status"
  // ok: outbound-url
  _ = HTTPClientRequest(url: url)
}

func goodSSRFLaterInGuard(req: Request, host: String) async throws {
  guard allowedHosts.contains(host),
    // ok: outbound-url
    let resp = try? await req.client.get("https://\(host)/status")
  else { return }
  let url = req.query["url"]
  guard allowedURLs.contains(url),
    // ok: outbound-url
    let page = try? await req.client.get(url)
  else { return }
}

func goodSSRFLaterInHostGuard(req: Request) async throws {
  let url = req.query["url"]
  guard let host = url.host, allowedHosts.contains(host),
    // ok: outbound-url
    let page = try? await req.client.get(url)
  else { return }
}

func badSSRFLaterInGuard(req: Request, host: String, other: String) async throws {
  guard allowedHosts.contains(host),
    // ruleid: outbound-url
    let resp = try? await req.client.get("https://\(other)/\(host)")
  else {
    // ruleid: outbound-url
    _ = try await req.client.get("https://\(host)/status")
    return
  }
}

func badSSRFEarlierInGuard(req: Request) async throws {
  let url = req.query["url"]
  // ruleid: outbound-url
  guard let page = try? await req.client.get(url), allowedURLs.contains(url) else { return }
}

func goodSSRFHostInElse(req: Request, host: String) async throws {
  if !allowedHosts.contains(host) {
    throw Abort(.forbidden)
  } else {
    // ok: outbound-url
    _ = try await req.client.get("https://\(host)/status")
    // ok: outbound-url
    _ = HTTPClientRequest(url: URL(string: "https://\(host)/status"))
  }
}

// Without a slash after the host, the path of a caller still changes it: `a.example.com` + `.evil.com`.
func badSSRFHostAndTextInElse(req: Request, host: String, other: String) async throws {
  if !allowedHosts.contains(host) {
    throw Abort(.forbidden)
  } else {
    // ruleid: outbound-url
    _ = try await req.client.get("https://\(host)\(req.query["path"])")
    // ruleid: outbound-url
    _ = try await req.client.get("https://\(other)/status")
  }
}

func badSSRFGrownInElse(req: Request) async throws {
  var url = req.query["url"]
  if !allowedURLs.contains(url) {
    return
  } else {
    url += req.query["path"]
    // ruleid: outbound-url
    _ = try await req.client.get(url)
  }
}

func badSSRFReplacedInElse(req: Request) async throws {
  var url = req.query["url"]
  if !allowedURLs.contains(url) {
    return
  } else {
    url = req.query["other"]
    // ruleid: outbound-url
    _ = try await req.client.get(url)
  }
}

func goodSSRFFixedSuffix(req: Request) async throws {
  var url = req.query["url"]
  guard allowedURLs.contains(url) else { return }
  url += "?a=1"
  // ok: outbound-url
  _ = try await req.client.get(url)
}

func goodSSRFFixedSuffixInElse(req: Request) async throws {
  var url = req.query["url"]
  if !allowedURLs.contains(url) {
    return
  } else {
    url += "?a=1"
    // ok: outbound-url
    _ = try await req.client.get(url)
  }
}

func badSSRFInterpolatedSuffix(req: Request, raw: String) async throws {
  var url = req.query["url"]
  guard allowedURLs.contains(url) else { return }
  url += "/\(raw)"
  // ruleid: outbound-url
  _ = try await req.client.get(url)
}

func badSSRFFixedThenRawSuffix(req: Request, raw: String) async throws {
  var url = req.query["url"]
  guard allowedURLs.contains(url) else { return }
  url += "?a=1"
  url += raw
  // ruleid: outbound-url
  _ = try await req.client.get(url)
}

func badSSRFAppended(req: Request, raw: String) async throws {
  var url = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(url) else { return }
  url.append(raw)
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: url))
}

func badSSRFAppendedInElse(req: Request, raw: String) async throws {
  var url = try req.query.get(String.self, at: "url")
  if !allowedURLs.contains(url) {
    return
  } else {
    url.append(raw)
    // ruleid: outbound-url
    _ = try await req.client.get(URI(string: url))
  }
}

func goodSSRFAppendedFixed(req: Request) async throws {
  var url = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(url) else { return }
  url.append("/status")
  // ok: outbound-url
  _ = try await req.client.get(URI(string: url))
}

func badSSRFContents(req: Request, raw: String) async throws {
  var url = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(url) else { return }
  url.append(contentsOf: raw)
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: url))
}

func badSSRFInsertedContents(req: Request, raw: String) async throws {
  var url = try req.query.get(String.self, at: "url")
  guard allowedURLs.contains(url) else { return }
  url.insert(contentsOf: raw, at: url.startIndex)
  // ruleid: outbound-url
  _ = try await req.client.get(URI(string: url))
}

// --- file-path ---

func badPathTraversal(request: Request, data: Data) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let url = URL(fileURLWithPath: "/srv/uploads/" + name)
  // ruleid: file-path
  try data.write(to: url)
  // ruleid: file-path
  try FileManager.default.moveItem(at: url, to: URL(fileURLWithPath: "/tmp/out"))
  // ruleid: file-path
  _ = request.fileio.streamFile(at: "/srv/uploads/" + name)
  // ruleid: file-path
  return try Data(contentsOf: url)
}

func badPathPrefixWithoutTrailingSlash(request: Request) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let resolved = URL(fileURLWithPath: "/srv/" + name).resolvingSymlinksInPath().standardizedFileURL
  guard resolved.path.hasPrefix("/srv") else { return Data() }
  // ruleid: file-path
  return try Data(contentsOf: resolved)
}

func goodPathLastComponent(request: Request) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let base = URL(fileURLWithPath: name).lastPathComponent
  let url = URL(fileURLWithPath: "/srv/uploads").appendingPathComponent(base)
  // ok: file-path
  return try Data(contentsOf: url)
}

func goodPathCanonicalPrefixWithSlash(request: Request) throws -> Data {
  let name = request.uri.queryParameters["file"] ?? ""
  let resolved = URL(fileURLWithPath: "/srv/uploads/" + name).resolvingSymlinksInPath().standardizedFileURL
  guard resolved.path.hasPrefix("/srv/uploads/") else { return Data() }
  // ok: file-path
  return try Data(contentsOf: resolved)
}

func badPathMoveDestination(req: Request) throws {
  let name = try req.parameters.require("file")
  // ruleid: file-path
  try FileManager.default.moveItem(atPath: "/tmp/upload", toPath: "/srv/" + name)
  // ruleid: file-path
  try FileManager.default.copyItem(at: upload, to: URL(fileURLWithPath: "/srv/" + name))
}

// --- tls-verify ---

func badTLSConfig() -> TLSConfiguration {
  var cfg = TLSConfiguration.makeClientConfiguration()
  // ruleid: tls-verify
  cfg.certificateVerification = .none
  // ruleid: tls-verify
  cfg.certificateVerification = .noHostnameVerification
  return cfg
}

func badURLCredentialTrust(
  challenge: URLAuthenticationChallenge,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  if let trust = challenge.protectionSpace.serverTrust {
    // ruleid: tls-verify
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}

func badURLCredentialLocalAndAsync(
  challenge: URLAuthenticationChallenge
) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
  if let trust = challenge.protectionSpace.serverTrust {
    // ruleid: tls-verify
    let cred = URLCredential(trust: trust)
    return (.useCredential, cred)
  }
  return (.performDefaultHandling, nil)
}

func goodTLSConfig() -> TLSConfiguration {
  var cfg = TLSConfiguration.makeClientConfiguration()
  // ok: tls-verify
  cfg.certificateVerification = .fullVerification
  return cfg
}

func goodURLCredentialTrust(
  challenge: URLAuthenticationChallenge,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  guard let trust = challenge.protectionSpace.serverTrust else {
    completionHandler(.cancelAuthenticationChallenge, nil)
    return
  }
  var err: CFError?
  guard SecTrustEvaluateWithError(trust, &err) else {
    completionHandler(.cancelAuthenticationChallenge, nil)
    return
  }
  // ok: tls-verify
  completionHandler(.useCredential, URLCredential(trust: trust))
}

func goodURLCredentialIfLetCompound(
  challenge: URLAuthenticationChallenge,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  if let trust = challenge.protectionSpace.serverTrust, SecTrustEvaluateWithError(trust, nil) {
    // ok: tls-verify
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
}

func badURLCredentialCheckWithoutExit(trust: SecTrust) -> URLCredential {
  if !SecTrustEvaluateWithError(trust, nil) { log("untrusted") }
  // ruleid: tls-verify
  return URLCredential(trust: trust)
}

func goodURLCredentialCheckWithExit(trust: SecTrust) -> URLCredential? {
  if !SecTrustEvaluateWithError(trust, nil) { return nil }
  // ok: tls-verify
  return URLCredential(trust: trust)
}

func badURLCredentialRefusedElse(trust: SecTrust) -> URLCredential? {
  if SecTrustEvaluateWithError(trust, nil) {
    log("trusted")
  } else {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  return nil
}

func goodURLCredentialWithElse(trust: SecTrust) -> URLCredential? {
  if SecTrustEvaluateWithError(trust, nil) {
    // ok: tls-verify
    return URLCredential(trust: trust)
  } else {
    return nil
  }
}

func badURLCredentialSometimesLeaves(trust: SecTrust) -> URLCredential? {
  if !SecTrustEvaluateWithError(trust, nil) {
    if isStrict { return nil }
  }
  // ruleid: tls-verify
  return URLCredential(trust: trust)
}

func badURLCredentialNegatedGuard(trust: SecTrust) -> URLCredential? {
  guard !SecTrustEvaluateWithError(trust, nil) else { return nil }
  // ruleid: tls-verify
  return URLCredential(trust: trust)
}

func badURLCredentialInsideRefusal(
  trust: SecTrust,
  completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
) {
  if !SecTrustEvaluateWithError(trust, nil) {
    // ruleid: tls-verify
    completionHandler(.useCredential, URLCredential(trust: trust))
    return
  }
  // ok: tls-verify
  completionHandler(.useCredential, URLCredential(trust: trust))
}

func badURLCredentialInsideGuard(trust: SecTrust) -> URLCredential? {
  guard SecTrustEvaluateWithError(trust, nil) else {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  // ok: tls-verify
  return URLCredential(trust: trust)
}

func badURLCredentialInsideLongGuard(trust: SecTrust) -> URLCredential? {
  guard isReady, SecTrustEvaluateWithError(trust, nil) else {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  return nil
}

func badURLCredentialNested(trust: SecTrust) -> URLCredential? {
  if !SecTrustEvaluateWithError(trust, nil) {
    if isDebug {
      // ruleid: tls-verify
      return URLCredential(trust: trust)
    }
    return nil
  }
  return nil
}

func goodURLCredentialRefusalWithElse(trust: SecTrust) -> URLCredential? {
  if !SecTrustEvaluateWithError(trust, nil) {
    return nil
  } else {
    // ok: tls-verify
    return URLCredential(trust: trust)
  }
}

func badURLCredentialLongConditionElse(trust: SecTrust) -> URLCredential? {
  if isReady, SecTrustEvaluateWithError(trust, nil) {
    log("trusted")
  } else {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  return nil
}

func badURLCredentialElseIf(trust: SecTrust) -> URLCredential? {
  if SecTrustEvaluateWithError(trust, nil) {
    log("trusted")
  } else if isDebug {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  return nil
}

func badURLCredentialLastElse(trust: SecTrust) -> URLCredential? {
  if SecTrustEvaluateWithError(trust, nil) {
    log("trusted")
  } else if isStrict {
    return nil
  } else {
    // ruleid: tls-verify
    return URLCredential(trust: trust)
  }
  return nil
}

func goodURLCredentialCheckFirst(trust: SecTrust) -> URLCredential? {
  if SecTrustEvaluateWithError(trust, nil), isReady {
    // ok: tls-verify
    return URLCredential(trust: trust)
  }
  guard SecTrustEvaluateWithError(trust, nil), isStrict else { return nil }
  // ok: tls-verify
  return URLCredential(trust: trust)
}

// --- outbound-deadline ---

func badTimeoutOnAnotherRequest(url: URL, mine: URLRequest) async throws {
  var other = URLRequest(url: url)
  other.timeoutInterval = 10
  // ruleid: outbound-deadline
  _ = try await URLSession.shared.data(from: url)
  // ruleid: outbound-deadline
  _ = try await URLSession.shared.data(for: mine)
  // ok: outbound-deadline
  _ = try await URLSession.shared.data(for: other, delegate: nil)
}

func badSharedSession(url: URL) async throws {
  // ruleid: outbound-deadline
  _ = try await URLSession.shared.data(from: url)
}

func badDefaultSession() -> URLSession {
  // ruleid: outbound-deadline
  return URLSession(configuration: .default)
}

func badDefaultConfigUntimed() -> URLSession {
  let config = URLSessionConfiguration.default
  // ruleid: outbound-deadline
  return URLSession(configuration: config)
}

func badHTTPClientExecuteAndGet(httpClient: HTTPClient, req: HTTPClientRequest) async throws {
  // ruleid: outbound-deadline
  _ = try await httpClient.execute(req)
  // ruleid: outbound-deadline
  _ = try await httpClient.get(url: "https://api.example.com/health")
}

func goodConfiguredSession(url: URL) async throws {
  let config = URLSessionConfiguration.ephemeral
  config.timeoutIntervalForRequest = 10
  config.timeoutIntervalForResource = 30
  // ok: outbound-deadline
  let session = URLSession(configuration: config)
  _ = try await session.data(from: url)
}

func goodRequestWithExplicitTimeout(url: URL) async throws {
  var req = URLRequest(url: url)
  req.timeoutInterval = 10
  // ok: outbound-deadline
  _ = try await URLSession.shared.data(for: req)
}

func goodHTTPClientExecute(httpClient: HTTPClient, req: HTTPClientRequest) async throws {
  // ok: outbound-deadline
  _ = try await httpClient.execute(req, timeout: .seconds(10))
  // ok: outbound-deadline
  _ = try await httpClient.get(url: "https://api.example.com/health", deadline: .now() + .seconds(10))
}

func badExplicitDefaultConfiguration(url: URL) async throws {
  // ruleid: outbound-deadline
  _ = URLSession(configuration: URLSessionConfiguration.default)
  // ruleid: outbound-deadline
  _ = try await URLSession.shared.bytes(from: url)
}

func goodInlineRequestTimeout(url: URL) async throws {
  // ok: outbound-deadline
  _ = try await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 10))
}
