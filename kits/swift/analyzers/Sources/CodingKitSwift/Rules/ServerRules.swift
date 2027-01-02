import Foundation
import SwiftSyntax

/// Server 16 invariant rules (`service` profile; 4 SQL rules also enabled in `mobile` for GRDB/SQLite).
public enum ServerRules {
  public static let all: [Rule] = [
    Rule(
      name: "code-from-input",
      summary: "Refuses loading plugins, bundles, classes, or scripts named by request input.",
      profiles: RuleRegistry.serverOnly,
      check: checkCodeFromInput
    ),
    Rule(
      name: "error-text",
      summary: "Logs internal server errors instead of returning raw error text to clients.",
      profiles: RuleRegistry.serverOnly,
      check: checkErrorText
    ),
    Rule(
      name: "known-origin",
      summary:
        "Compares full origins against an allowlist instead of wildcard reflection or prefix checks.",
      profiles: RuleRegistry.serverOnly,
      check: checkKnownOrigin
    ),
    Rule(
      name: "own-address",
      summary: "Builds self URLs from configuration rather than untrusted Host or Origin headers.",
      profiles: RuleRegistry.serverOnly,
      check: checkOwnAddress
    ),
    Rule(
      name: "pooled-session",
      summary:
        "Refuses session-scoped SET, advisory locks, LISTEN, or temp tables on pooled connections.",
      profiles: RuleRegistry.serverOnly,
      scope: .outsideTestsAndMigrations,
      check: checkPooledSession
    ),
    Rule(
      name: "redirect-target",
      summary: "Validates redirect URLs against relative paths or allowlisted hosts.",
      profiles: RuleRegistry.serverOnly,
      check: checkRedirectTarget
    ),
    Rule(
      name: "secret-answer",
      summary: "Refuses returning passwords, password hashes, or bare secrets in HTTP responses.",
      profiles: RuleRegistry.serverOnly,
      check: checkSecretAnswer
    ),
    Rule(
      name: "select-columns",
      summary: "Refuses SELECT * queries outside COUNT(*) and EXISTS (...).",
      profiles: RuleRegistry.sqlProfiles,
      scope: .outsideTestsAndMigrations,
      check: checkSelectColumns
    ),
    Rule(
      name: "server-html",
      summary: "Requires escaping dynamic values inserted into HTML responses.",
      profiles: RuleRegistry.serverOnly,
      check: checkServerHTML
    ),
    Rule(
      name: "session-cookie",
      summary: "Requires HttpOnly, Secure, and SameSite flags on session and auth cookies.",
      profiles: RuleRegistry.serverOnly,
      check: checkSessionCookie
    ),
    Rule(
      name: "shared-cache",
      summary: "Refuses Cache-Control: public or s-maxage on authenticated responses.",
      profiles: RuleRegistry.serverOnly,
      check: checkSharedCache
    ),
    Rule(
      name: "stale-write",
      summary: "Prefers atomic SQL updates or row locks over read-modify-write balance updates.",
      profiles: RuleRegistry.sqlProfiles,
      check: checkStaleWrite
    ),
    Rule(
      name: "stop-signal",
      summary: "Handles SIGTERM wherever SIGINT is handled for graceful shutdown.",
      profiles: RuleRegistry.serverOnly,
      check: checkStopSignal
    ),
    Rule(
      name: "transaction-handle",
      summary:
        "Requires using the transaction handle instead of the outer pool inside transaction blocks.",
      profiles: RuleRegistry.sqlProfiles,
      check: checkTransactionHandle
    ),
    Rule(
      name: "websocket-origin",
      summary: "Requires validating the Origin header before upgrading WebSocket connections.",
      profiles: RuleRegistry.serverOnly,
      check: checkWebSocketOrigin
    ),
    Rule(
      name: "write-needs-where",
      summary: "Requires an explicit WHERE clause or filter on every SQL UPDATE and DELETE.",
      profiles: RuleRegistry.sqlProfiles,
      scope: .outsideTestsAndMigrations,
      check: checkWriteNeedsWhere
    ),
  ]

  /// Reports every call that `sink` accepts when its argument is neither ours nor checked.
  private static func uncheckedCalls(
    in source: SourceFile, sink: (FunctionCallExprSyntax) -> (value: ExprSyntax, message: String)?
  ) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      guard let (value, message) = sink(call), !Flow.isOwn(value, from: call),
        !Flow.isChecked(value, before: call)
      else { return nil }
      return source.report(at: call, message: message)
    }
  }

  // MARK: - 1. code-from-input

  private static func checkCodeFromInput(_ source: SourceFile) -> [Report] {
    uncheckedCalls(in: source) { call in
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      let isBundle = leaf == "Bundle" && SyntaxHelpers.argument(call, "path", "url") != nil
      guard isBundle || ["dlopen", "NSClassFromString", "evaluateScript"].contains(leaf),
        let value = call.arguments.first?.expression
      else { return nil }
      return (
        value,
        "dynamic code/plugin load `\(isBundle ? "Bundle(path:)" : leaf)` takes a non-literal input without an allowlist check"
      )
    }
  }

  // MARK: - 2. error-text

  private static let serverErrors: Set<String> = [
    "internalServerError", "notImplemented", "badGateway", "serviceUnavailable", "gatewayTimeout",
  ]

  private static func isServerError(_ status: ExprSyntax) -> Bool {
    if SyntaxHelpers.memberName(status).map(serverErrors.contains) ?? false { return true }
    return SyntaxHelpers.nodes(IntegerLiteralExprSyntax.self, in: status).contains {
      Int($0.literal.text).map((500...599).contains) ?? false
    }
  }

  private static func isErrorName(_ name: String) -> Bool {
    ["error", "err", "failure"].contains(Names.words(name).last ?? "")
  }

  private static func holdsErrorText(_ expr: ExprSyntax, depth: Int = 0) -> Bool {
    let isRead = SyntaxHelpers.nodes(MemberAccessExprSyntax.self, in: expr).contains { member in
      let name = member.declName.baseName.text
      let isError = member.base.map { isErrorName(SyntaxHelpers.calleeLeafName($0)) } ?? false
      return name == "localizedDescription"
        || (isError && ["description", "debugDescription"].contains(name))
    }
    if isRead || Flow.names(expr).contains(where: isErrorName) { return true }
    let conversions = SyntaxHelpers.functionCalls(in: expr).filter {
      SyntaxHelpers.argument($0, "describing", "reflecting") != nil
    }
    if conversions.contains(where: {
      $0.arguments.contains { Flow.names($0.expression).contains(where: isErrorName) }
    }) {
      return true
    }
    guard depth < 3 else { return false }
    // `.init(string: message)`. A function in between, such as `redact(message)`, chooses the text.
    if let call = expr.as(FunctionCallExprSyntax.self) {
      let name = SyntaxHelpers.calleeLeafName(call.calledExpression)
      return (name == "init" || Scopes.isTypeName(name))
        && call.arguments.contains { holdsErrorText($0.expression, depth: depth + 1) }
    }
    return Scopes.resolve(expr, from: expr)?.value.map { holdsErrorText($0, depth: depth + 1) }
      ?? false
  }

  private static func checkErrorText(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard ["Response", "HTTPError", "HTTPResponse", "Abort"].contains(leaf),
        let status = SyntaxHelpers.argument(call, "status", "statusCode", "code")
          ?? call.arguments.first,
        isServerError(status.expression),
        call.arguments.contains(where: {
          $0.id != status.id && holdsErrorText($0.expression)
        })
      else { return nil }
      return source.report(
        at: call,
        message:
          "internal server error response exposes raw error text; log the error and return a fixed message"
      )
    }
  }

  // MARK: - 3. known-origin

  /// True for a check on one origin that a look-alike domain passes.
  private static func isPartialOriginCheck(_ call: FunctionCallExprSyntax, _ leaf: String) -> Bool {
    guard let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base,
      Flow.names(base).contains(where: { Names.words($0).last == "origin" }),
      let text = SyntaxHelpers.literalText(call.arguments.first?.expression)
    else { return false }
    switch leaf {
    case "hasPrefix": return text.lowercased().hasPrefix("http")
    case "hasSuffix": return !text.hasPrefix(".")
    default: return leaf == "contains"
    }
  }

  private static func isAllowOriginHeader(_ expr: ExprSyntax) -> Bool {
    SyntaxHelpers.literalText(expr)?.lowercased() == "access-control-allow-origin"
      || SyntaxHelpers.memberName(expr) == "accessControlAllowOrigin"
  }

  /// The values that a file gives to `Access-Control-Allow-Origin`.
  private static func allowedOriginValues(in source: SourceFile) -> [ExprSyntax] {
    let elements = SyntaxHelpers.nodes(DictionaryElementSyntax.self, in: source.tree)
      .filter { isAllowOriginHeader($0.key) }.map(\.value)
    let assigned = SyntaxHelpers.nodes(SequenceExprSyntax.self, in: source.tree).compactMap {
      sequence -> ExprSyntax? in
      guard let (target, value) = SyntaxHelpers.assignment(sequence),
        let key = target.as(SubscriptCallExprSyntax.self)?.arguments.first?.expression,
        isAllowOriginHeader(key)
      else { return nil }
      return value.first
    }
    let added = SyntaxHelpers.functionCalls(in: source.tree).compactMap { call -> ExprSyntax? in
      guard let name = SyntaxHelpers.argument(call, "name")?.expression, isAllowOriginHeader(name)
      else { return nil }
      return SyntaxHelpers.argument(call, "value")?.expression
    }
    return elements + assigned + added
  }

  private static func checkKnownOrigin(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      if isPartialOriginCheck(call, leaf) {
        reports.append(
          source.report(
            at: call,
            message:
              "partial origin check `\(leaf)` accepts attacker look-alike domains; compare the full origin against a static allowlist"
          )
        )
      }

      if let origin = SyntaxHelpers.argument(call, "allowOrigin", "allowedOrigin")?.expression,
        SyntaxHelpers.boolean(SyntaxHelpers.argument(call, "allowCredentials")?.expression) == true
      {
        let isWildcard = SyntaxHelpers.stringLiterals(in: origin).contains {
          SyntaxHelpers.flatten($0).text == "*"
        }
        if isWildcard || ["all", "originBased"].contains(SyntaxHelpers.memberName(origin) ?? "") {
          reports.append(
            source.report(
              at: call,
              message:
                "CORS allows arbitrary origins with credentials enabled; configure an explicit allowlist of trusted origins"
            )
          )
        }
      }
    }

    for value in allowedOriginValues(in: source)
    where Flow.readsHeader(value, named: ["origin"])
      && !Flow.isChecked(value, before: value)
    {
      reports.append(
        source.report(
          at: value,
          message:
            "CORS header reflects request Origin without verifying it against a fixed allowlist"
        )
      )
    }
    return reports
  }

  // MARK: - 4. own-address

  private static func checkOwnAddress(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.stringLiterals(in: source.tree).compactMap { literal in
      let flat = SyntaxHelpers.flatten(literal)
      guard !flat.holes.isEmpty, let scheme = flat.text.range(of: "://") else { return nil }
      let before = flat.text[..<scheme.lowerBound].filter { $0 == SyntaxHelpers.hole }.count
      let host = flat.text[scheme.upperBound...].prefix { !"/?#".contains($0) }
      let count = host.filter { $0 == SyntaxHelpers.hole }.count
      let isRequestHost = flat.holes[before...].prefix(count).contains { hole in
        Flow.readsHeader(hole, named: Names.hostHeaders.union(["origin"]))
          && !Flow.isChecked(hole, before: literal)
      }
      guard isRequestHost else { return nil }
      return source.report(
        at: literal,
        message:
          "self URL built from untrusted request Host/Origin header; use a configured base URL"
      )
    }
  }

  // MARK: - 5. pooled-session

  private static let sessionStatements: [(Pattern, String)] = [
    (
      Pattern(
        #"^SET\s+(?!LOCAL\b|TRANSACTION\b|CONSTRAINTS\b)(?:SESSION\s+)?(?:(?:ROLE|AUTHORIZATION)\s+\S+\s*$|TIME\s+ZONE\b|[a-z_][\w.]*\s*(?:=|TO\b))"#
      ),
      "session-scoped `SET` mutates pooled connection state; use `SET LOCAL` inside a transaction"
    ),
    (
      Pattern(#"^LISTEN\s+(?:"[^"]+"|\w+)\s*$"#),
      "connection-scoped `LISTEN` leaks across pooled connections; use a dedicated connection"
    ),
    (
      Pattern(#"^PREPARE\s+\w+\s*(?:\([^)]*\))?\s*AS\b"#),
      "connection-scoped `PREPARE` leaks across pooled connections; use a dedicated connection"
    ),
    (
      Pattern(#"\bpg_(?:try_)?advisory_lock(?:_shared)?\s*\("#),
      "session-level advisory lock persists on pooled connections; use pg_advisory_xact_lock"
    ),
    (
      Pattern(#"\bset_config\s*\([^)]*,\s*false\s*\)"#),
      "`set_config(..., false)` outlives the request on a pooled connection; pass `true` inside a transaction"
    ),
    (
      Pattern(
        #"^CREATE\s+(?:(?:LOCAL|GLOBAL)\s+)?TEMP(?:ORARY)?\s+TABLE\b(?![\s\S]*\bON\s+COMMIT\s+DROP\b)"#
      ),
      "TEMP TABLE leaks across pooled connections; use ON COMMIT DROP inside a transaction"
    ),
  ]

  private static func checkPooledSession(_ source: SourceFile) -> [Report] {
    SQLText.all(in: source).compactMap { sql in
      for (pattern, message) in sessionStatements
      where sql.statements.contains(where: { statement in
        guard let match = pattern.firstMatch(in: statement)?.groups[0] else { return false }
        return match.contains("(") || sql.isSQL(match)
      }) {
        return source.report(at: sql.node, message: message)
      }
      return nil
    }
  }

  // MARK: - 6. redirect-target

  private static func checkRedirectTarget(_ source: SourceFile) -> [Report] {
    uncheckedCalls(in: source) { call in
      let isOnly = call.arguments.count == 1 && call.arguments.first?.label == nil
      guard SyntaxHelpers.calleeLeafName(call.calledExpression) == "redirect",
        // `case .redirect(let path)` reads an enum.
        !SyntaxHelpers.isInPattern(call),
        let target = (SyntaxHelpers.argument(call, "to") ?? (isOnly ? call.arguments.first : nil))?
          .expression,
        !isFixedAddress(target)
      else { return nil }
      return (
        target,
        "redirect target `\(SyntaxHelpers.text(target))` is unvalidated; compare it with a list of your own paths, or with a fixed start such as `/orders/`. A check for slashes lets a backslash (`/\\evil.example`) or a control character through"
      )
    }
  }

  private static let fixedAddress = Pattern(
    #"^(?:/[^/\\\#(SyntaxHelpers.hole)]|https?://[^/\\\#(SyntaxHelpers.hole)]+/)"#)

  /// True for `"/orders/\(id)"` and `"\(baseURL)/orders/\(id)"`, where the value can't change the host.
  private static func isFixedAddress(_ expr: ExprSyntax) -> Bool {
    guard let literal = SyntaxHelpers.unwrapEffects(expr).as(StringLiteralExprSyntax.self) else {
      return false
    }
    let flat = SyntaxHelpers.flatten(literal)
    if fixedAddress.matches(flat.text) { return true }
    let start = flat.text.range(of: "://")?.upperBound ?? flat.text.startIndex
    let host = flat.text[start...].prefix { !"/?#".contains($0) }
    let holes = flat.text[..<host.endIndex].filter { $0 == SyntaxHelpers.hole }.count
    return !host.isEmpty && host.endIndex < flat.text.endIndex
      && flat.holes.prefix(holes).allSatisfy { Flow.isOwn($0, from: literal) }
  }

  // MARK: - 7. secret-answer

  /// Words of a type that a caller sends, or that hands a new token to its owner.
  private static let requestTypeWords: Set<String> = [
    "request", "input", "create", "update", "login", "signin", "signup", "sign", "register",
    "registration", "credentials", "form", "command", "body", "reset", "change", "jwt", "claims",
  ]
  private static let grantingTypeWords: Set<String> = [
    "token", "tokens", "auth", "session", "login", "refresh", "csrf",
  ]
  private static let encodableTypes: Set<String> = [
    "Encodable", "Codable", "ResponseEncodable", "ResponseCodable", "Content",
    "AsyncResponseEncodable",
  ]

  /// True for a password, its hash, or a key. A token has an owner, who may get a new one.
  private static func isSecretAnswer(_ name: String, tokensToo: Bool) -> Bool {
    if Names.isPassword(name) || Names.isPasswordHash(name) { return true }
    let words = Names.words(name)
    // A page has to read its CSRF token, to send it back.
    return Names.isSecret(name)
      && (words.last != "token" || (tokensToo && !words.contains("csrf")))
  }

  private static func answersWithSecret(
    _ source: SourceFile, _ name: String, _ inheritance: InheritanceClauseSyntax?,
    _ block: MemberBlockSyntax
  ) -> [Report] {
    let words = Names.words(name)
    let types = Set(inheritance.map { SyntaxHelpers.typeNames(in: $0) } ?? [])
    let isAnswer =
      ["response", "dto", "payload", "output"].contains(words.last ?? "")
      && !types.isDisjoint(with: encodableTypes)
    // A type that Vapor or Hummingbird can return, whatever its name.
    let isContent = !types.isDisjoint(with: ["Content", "ResponseEncodable", "ResponseCodable"])
    guard isAnswer || isContent, !types.contains("JWTPayload"),
      requestTypeWords.isDisjoint(with: words) || words.last == "response"
    else { return [] }

    let codingKeys = SyntaxHelpers.nodes(EnumDeclSyntax.self, in: block)
      .first { $0.name.text == "CodingKeys" }
      .map { SyntaxHelpers.nodes(EnumCaseElementSyntax.self, in: $0).map(\.name.text) }
    return block.members.compactMap { $0.decl.as(VariableDeclSyntax.self) }
      .filter { !SyntaxHelpers.hasModifier($0.modifiers, .static) }
      .flatMap { variable in
        variable.bindings.filter { $0.accessorBlock == nil }.flatMap {
          Scopes.names(in: $0.pattern)
        }
        .filter { property in
          guard codingKeys?.contains(property) ?? true else { return false }
          return isAnswer
            ? isSecretAnswer(
              property, tokensToo: grantingTypeWords.isDisjoint(with: words))
            : Names.isPasswordHash(property)
        }
        .map { property in
          source.report(
            at: variable,
            message:
              "response DTO `\(name)` serializes sensitive field `\(property)`; omit passwords, hashes, and secrets from responses"
          )
        }
      }
  }

  /// True for a dictionary that a function returns, or that a response call takes.
  private static func isAnswer(_ dictionary: DictionaryExprSyntax) -> Bool {
    for ancestor in SyntaxHelpers.ancestors(of: dictionary) {
      if ancestor.is(ReturnStmtSyntax.self) { return true }
      if let call = ancestor.as(FunctionCallExprSyntax.self) {
        let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
        return leaf.lowercased() == "json" || Names.words(leaf).contains("response")
      }
      if ancestor.is(CodeBlockItemSyntax.self) { return false }
    }
    return false
  }

  private static func checkSecretAnswer(_ source: SourceFile) -> [Report] {
    let structs = SyntaxHelpers.nodes(StructDeclSyntax.self, in: source.tree).flatMap {
      answersWithSecret(source, $0.name.text, $0.inheritanceClause, $0.memberBlock)
    }
    let classes = SyntaxHelpers.nodes(ClassDeclSyntax.self, in: source.tree).flatMap {
      answersWithSecret(source, $0.name.text, $0.inheritanceClause, $0.memberBlock)
    }
    // `["authorization": token]` is a header that we send, not an answer.
    let headerKeys: Set<String> = ["authorization", "bearer", "cookie", "setcookie"]
    let elements = SyntaxHelpers.nodes(DictionaryExprSyntax.self, in: source.tree)
      .filter(isAnswer)
      .flatMap { dictionary -> [DictionaryElementSyntax] in
        if case .elements(let elements) = dictionary.content { return Array(elements) }
        return []
      }
      .compactMap { element -> Report? in
        guard let key = SyntaxHelpers.literalText(element.key),
          !headerKeys.contains(Names.words(key).joined()),
          isSecretAnswer(key, tokensToo: false), !SyntaxHelpers.isConstantLiteral(element.value)
        else { return nil }
        return source.report(
          at: element,
          message:
            "HTTP response payload includes sensitive key `\(key)`; never return passwords, hashes, or secrets"
        )
      }
    return structs + classes + elements
  }

  /// True in a `Migration` type and in `registerMigration { }`, which change a whole table.
  private static func isInMigration(_ node: some SyntaxProtocol) -> Bool {
    SyntaxHelpers.ancestors(of: node).contains { ancestor in
      if let call = ancestor.as(FunctionCallExprSyntax.self) {
        return SyntaxHelpers.calleeLeafName(call.calledExpression) == "registerMigration"
      }
      let inheritance =
        ancestor.as(StructDeclSyntax.self)?.inheritanceClause
        ?? ancestor.as(ClassDeclSyntax.self)?.inheritanceClause
        ?? ancestor.as(ExtensionDeclSyntax.self)?.inheritanceClause
      return inheritance.map { SyntaxHelpers.typeNames(in: $0) }?.contains {
        $0.hasSuffix("Migration")
      } ?? false
    }
  }

  // MARK: - 8. select-columns

  private static let existsQuestion = Pattern(#"\bEXISTS\s*\(\s*SELECT\s+(?:\w+\.)?\*"#)
  private static let everyColumn = Pattern(
    #"\bSELECT\s+(?:DISTINCT\s+)?(?:[^;]*?,\s*)?(?:"?\w+"?\.)?\*\s*(?:,|FROM\b)|\bRETURNING\s+\*"#)

  private static func checkSelectColumns(_ source: SourceFile) -> [Report] {
    SQLText.all(in: source).compactMap { sql in
      let isWildcard = sql.statements.contains { statement in
        let bare = existsQuestion.replacing(in: statement, with: "EXISTS (SELECT 1")
        return sql.isSQL(everyColumn.firstMatch(in: bare)?.groups[0])
      }
      guard isWildcard, !isInMigration(sql.node) else { return nil }
      return source.report(
        at: sql.node,
        message: "SQL query uses `SELECT *`; name the required columns explicitly"
      )
    }
  }

  // MARK: - 9. server-html

  private static let escapingWords: Set<String> = [
    "escape", "escaped", "escaping", "sanitize", "sanitized",
  ]

  /// True for a value that can't bring markup: escaped, ours, or the size of something.
  private static func isSafeInHTML(_ expr: ExprSyntax) -> Bool {
    var seen: Set<SyntaxIdentifier> = []
    return isSafeInHTML(expr, &seen)
  }

  private static func isSafeInHTML(_ expr: ExprSyntax, _ seen: inout Set<SyntaxIdentifier>) -> Bool
  {
    let value = SyntaxHelpers.unwrapEffects(expr)
    let callee = value.as(FunctionCallExprSyntax.self)?.calledExpression ?? value
    let leaf = SyntaxHelpers.calleeLeafName(callee)
    if !escapingWords.isDisjoint(with: Names.words(leaf)) || ["count", "isEmpty"].contains(leaf)
      || SyntaxHelpers.isConstantLiteral(value)
    {
      return true
    }
    if let literal = value.as(StringLiteralExprSyntax.self) {
      return SyntaxHelpers.flatten(literal).holes.allSatisfy { isSafeInHTML($0, &seen) }
    }
    if let sequence = value.as(SequenceExprSyntax.self) {
      return sequence.elements.allSatisfy {
        SyntaxHelpers.operatorText($0) == "+" || isSafeInHTML($0, &seen)
      }
    }
    guard let binding = Scopes.resolve(value, from: value) else { return false }
    let values = Scopes.values(of: leaf, binding).joined()
    guard !values.isEmpty else { return false }
    guard seen.insert(binding.node.id).inserted else { return true }
    return values.allSatisfy { SyntaxHelpers.operatorText($0) == "+" || isSafeInHTML($0, &seen) }
  }

  /// The literals of an expression, and of the locals that it names.
  private static func literals(
    of expr: some SyntaxProtocol, _ seen: inout Set<SyntaxIdentifier>
  ) -> [StringLiteralExprSyntax] {
    let isOther = { (node: Syntax) in
      node.is(ClosureExprSyntax.self) || node.is(StringLiteralExprSyntax.self)
    }
    var found = SyntaxHelpers.nodes(
      StringLiteralExprSyntax.self, in: expr, prune: { $0.is(ClosureExprSyntax.self) })
    for reference in SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: expr, prune: isOther) {
      let name = reference.baseName.text
      guard let binding = Scopes.binding(of: name, from: reference), binding.origin == .local,
        seen.insert(binding.node.id).inserted
      else { continue }
      for value in Scopes.values(of: name, binding).joined() {
        found += literals(of: value, &seen)
      }
    }
    return found
  }

  /// The values that `+` joins to a page, also through the locals that hold it. A call may well
  /// make safe markup, so only plain names count.
  private static func joined(
    to parts: [ExprSyntax], _ seen: inout Set<SyntaxIdentifier>
  ) -> [ExprSyntax] {
    let operators = parts.compactMap(SyntaxHelpers.operatorText)
    guard operators.allSatisfy(["+", "??"].contains),
      !parts.contains(where: { $0.is(UnresolvedTernaryExprSyntax.self) })
    else { return [] }
    var found: [ExprSyntax] = []
    for part in parts where SyntaxHelpers.operatorText(part) == nil {
      let value = SyntaxHelpers.unwrapEffects(part)
      if let sequence = value.as(SequenceExprSyntax.self) {
        found += joined(to: Array(sequence.elements), &seen)
      } else if let reference = value.as(DeclReferenceExprSyntax.self) {
        let name = reference.baseName.text
        let binding = Scopes.binding(of: name, from: reference)
        let values = binding.map { Scopes.values(of: name, $0) } ?? []
        if let binding, binding.origin == .local, !values.isEmpty {
          guard seen.insert(binding.node.id).inserted else { continue }
          for value in values { found += joined(to: value, &seen) }
        } else {
          found.append(value)
        }
      } else if value.is(MemberAccessExprSyntax.self) || value.is(SubscriptCallExprSyntax.self) {
        found.append(value)
      }
    }
    return found
  }

  private static func isMarkup(_ literal: StringLiteralExprSyntax) -> Bool {
    let text = SyntaxHelpers.flatten(literal).text
    return text.contains("<") && text.contains(">")
  }

  private static func checkServerHTML(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)

      if ["RawHTML", "UnsafeHTML", "rawHTML"].contains(leaf) {
        if let first = call.arguments.first?.expression, !isSafeInHTML(first) {
          reports.append(
            source.report(
              at: call,
              message:
                "unescaped dynamic value wrapped in `\(leaf)`; escape user input before rendering HTML"
            )
          )
        }
        continue
      }

      var seen: Set<SyntaxIdentifier> = []
      let literals = call.arguments.flatMap { literals(of: $0, &seen) }
      let isHTML =
        leaf == "HTMLResponse"
        || literals.contains {
          SyntaxHelpers.flatten($0).text.lowercased().hasPrefix("text/html")
        }
      guard isHTML else { continue }
      for argument in call.arguments {
        var seenLiterals: Set<SyntaxIdentifier> = []
        var seenValues: Set<SyntaxIdentifier> = []
        guard Self.literals(of: argument.expression, &seenLiterals).contains(where: isMarkup) else {
          continue
        }
        for value in joined(to: [argument.expression], &seenValues) where !isSafeInHTML(value) {
          reports.append(
            source.report(
              at: value,
              message: "dynamic value joined to an HTML response; escape it before adding it"
            )
          )
        }
      }
      for literal in literals {
        if isMarkup(literal),
          !SyntaxHelpers.flatten(literal).holes.allSatisfy({ isSafeInHTML($0) })
        {
          reports.append(
            source.report(
              at: literal,
              message:
                "dynamic value interpolated directly into HTML response; escape values before embedding in markup"
            )
          )
        }
      }
    }
    return reports
  }

  // MARK: - 10. session-cookie

  private static let authCookieWords: Set<String> = [
    "session", "sess", "auth", "token", "sid", "jwt", "csrf", "refresh",
  ]

  /// The name of a cookie: its `name:`, or the key it is stored under.
  private static func cookieNames(_ call: FunctionCallExprSyntax) -> [String] {
    var names: [String] = []
    if let name = SyntaxHelpers.argument(call, "name")?.expression {
      names = [SyntaxHelpers.literalText(name)].compactMap(\.self) + Flow.names(name)
    }
    if let element = call.parent?.as(DictionaryElementSyntax.self) {
      names += [SyntaxHelpers.literalText(element.key)].compactMap(\.self)
    }
    if let sequence = call.parent?.parent?.as(SequenceExprSyntax.self),
      let (target, _) = SyntaxHelpers.assignment(sequence)
    {
      names += Flow.names(target)
    }
    return names
      + (SyntaxHelpers.argument(call, "value", "string").map { Flow.names($0.expression) } ?? [])
  }

  /// True for the cookie that the configuration of Vapor's sessions makes, in its `cookieFactory` or
  /// in `SessionsConfiguration(cookieName:) { }`. The name of the session is on the configuration.
  private static func isVaporSession(_ cookie: FunctionCallExprSyntax) -> Bool {
    guard
      let closure = SyntaxHelpers.ancestors(of: cookie).first(where: {
        $0.is(ClosureExprSyntax.self)
      })
    else { return false }
    let call = closure.parent?.as(FunctionCallExprSyntax.self)
    if let call, SyntaxHelpers.argument(call, "cookieName") == nil { return false }
    let type = call.map { SyntaxHelpers.calleeLeafName($0.calledExpression) }
    if type == "SessionsConfiguration" { return true }
    let owner = Syntax(call) ?? Syntax(closure)
    if let sequence = owner.parent?.parent?.as(SequenceExprSyntax.self),
      let (target, _) = SyntaxHelpers.assignment(sequence)
    {
      return SyntaxHelpers.dottedChain(target)
        .hasSuffix(call == nil ? "cookieFactory" : "sessions.configuration")
    }
    // `.init(cookieName:) { }` takes its type from the function that returns it.
    let maker = SyntaxHelpers.ancestors(of: owner).lazy.compactMap {
      $0.as(FunctionDeclSyntax.self)?.signature.returnClause
    }.first
    return type == "init"
      && maker.map { SyntaxHelpers.typeNames(in: $0).contains("SessionsConfiguration") } ?? false
  }

  /// What a later line writes to a flag of a cookie: `cookie.isSecure = true`.
  private static func laterFlag(_ cookie: FunctionCallExprSyntax, _ labels: Set<String>)
    -> ExprSyntax?
  {
    guard let variable = cookie.parent?.parent?.as(PatternBindingSyntax.self),
      let name = Scopes.names(in: variable.pattern).first
    else { return nil }
    let binding = Scopes.Binding(origin: .local, node: Syntax(variable))
    return Scopes.writes(to: name, binding).last {
      labels.contains(SyntaxHelpers.memberName($0.target)?.lowercased() ?? "")
    }?.values.first?.first
  }

  private static func checkSessionCookie(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      let chain = SyntaxHelpers.dottedChain(call.calledExpression)
      let isVaporSession = isVaporSession(call)
      guard
        chain == "Cookie" || chain.hasSuffix(".Cookie") || chain.hasSuffix("HTTPCookies.Value")
          || (isVaporSession && SyntaxHelpers.calleeLeafName(call.calledExpression) == "init"
            && SyntaxHelpers.argument(call, "string") != nil)
      else { return nil }
      let words = isVaporSession ? ["session"] : cookieNames(call).flatMap(Names.words)
      let value = SyntaxHelpers.argument(call, "value", "string")?.expression
      // An empty value takes the cookie away.
      guard !authCookieWords.isDisjoint(with: words), SyntaxHelpers.literalText(value) != ""
      else { return nil }

      func isOff(_ labels: Set<String>) -> Bool {
        let argument = call.arguments.first { labels.contains($0.label?.text.lowercased() ?? "") }
        guard let value = laterFlag(call, labels) ?? argument?.expression else { return true }
        return SyntaxHelpers.boolean(value) == false || value.is(NilLiteralExprSyntax.self)
      }
      var missing: [String] = []
      // A page has to read its CSRF cookie to send it back.
      if isOff(["httponly", "ishttponly"]) && !words.contains("csrf") {
        missing.append("httpOnly: true")
      }
      if isOff(["secure", "issecure"]) { missing.append("secure: true") }
      if isOff(["samesite"]) { missing.append("sameSite") }
      guard !missing.isEmpty else { return nil }
      return source.report(
        at: call, message: "session/auth cookie is missing \(missing.joined(separator: ", "))")
    }
  }

  // MARK: - 11. shared-cache

  /// The shared directive of `public, max-age=60` or `s-maxage=60`.
  private static func isSharedDirective(_ text: String, header: [String]) -> Bool {
    let parts = text.lowercased().split(separator: ",").map {
      $0.trimmingCharacters(in: .whitespaces)
    }
    if parts.contains("private") || parts.contains("no-store") { return false }
    let isShared =
      parts.contains("public")
      || parts.contains { $0.hasPrefix("s-maxage=") && $0 != "s-maxage=0" }
    if !Names.cacheHeaders.isDisjoint(with: header) {
      return isShared || parts.contains { $0.hasPrefix("max-age=") && $0 != "max-age=0" }
    }
    let isCacheHeader = header.flatMap(Names.words).contains("cache")
    return isShared
      && (isCacheHeader || parts.contains { $0.contains("max-age=") || $0.contains("s-maxage=") })
  }

  /// The names of the header that a literal is the value of, in lower case when the name is a text.
  private static func header(of literal: StringLiteralExprSyntax) -> [String] {
    for ancestor in SyntaxHelpers.ancestors(of: literal) {
      let names: [ExprSyntax]
      if let element = ancestor.as(DictionaryElementSyntax.self) {
        names = [element.key]
      } else if let call = ancestor.as(FunctionCallExprSyntax.self) {
        names = [SyntaxHelpers.argument(call, "name")?.expression].compactMap(\.self)
      } else if let sequence = ancestor.as(SequenceExprSyntax.self),
        let target = SyntaxHelpers.assignment(sequence)?.target
      {
        names = [target]
      } else if ancestor.is(CodeBlockItemSyntax.self) {
        return []
      } else {
        continue
      }
      return names.flatMap {
        [SyntaxHelpers.literalText($0)?.lowercased(), SyntaxHelpers.memberName($0)]
          .compactMap(\.self) + Flow.names($0)
      }
    }
    return []
  }

  /// True when `Vary` tells the cache what this answer was made from.
  private static func isVaried(_ handler: Syntax) -> Bool {
    Scopes.nodes(StringLiteralExprSyntax.self, ofHandler: handler).contains { literal in
      let names = SyntaxHelpers.flatten(literal).text.lowercased().split(separator: ",").map {
        $0.trimmingCharacters(in: .whitespaces)
      }
      return !Names.varyingHeaders.union(["*"]).isDisjoint(with: names)
        && header(of: literal).contains { $0.lowercased() == "vary" }
    }
  }

  /// True when an answer is made from how a proxy was reached, which it writes into its own links.
  private static func readsProxied(_ handler: Syntax) -> Bool {
    let proxied = Names.varyingHeaders.subtracting(["authorization", "cookie"])
    let reads =
      Scopes.nodes(SubscriptCallExprSyntax.self, ofHandler: handler).map { ExprSyntax($0) }
      + Scopes.nodes(FunctionCallExprSyntax.self, ofHandler: handler).map { ExprSyntax($0) }
    return reads.contains { read in
      // `if scheme == "http" { return redirect }` leaves, and what follows is the same for all.
      Flow.isHeaderRead(read, named: proxied)
        && !SyntaxHelpers.ancestors(of: read).contains { $0.is(ConditionElementSyntax.self) }
    }
  }

  /// True when a handler reads who the caller is.
  private static func readsCaller(_ handler: Syntax) -> Bool {
    let names =
      Scopes.nodes(DeclReferenceExprSyntax.self, ofHandler: handler).map(\.baseName.text)
      + Scopes.nodes(SubscriptCallExprSyntax.self, ofHandler: handler).flatMap {
        Flow.names(ExprSyntax($0))
      }
      + Scopes.nodes(IdentifierPatternSyntax.self, ofHandler: handler).map(\.identifier.text)
    return names.contains { name in
      let words = Names.words(name)
      if words == ["auth"] || words == ["bearer"] { return true }
      let last = words.suffix(2).joined()
      return words.contains("authorization") || words.contains("cookie")
        || words.contains("cookies")
        || (words.last == "session" && !words.contains("url"))
        || ["currentuser", "authuser", "authenticateduser"].contains(last)
    }
  }

  private static func checkSharedCache(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.stringLiterals(in: source.tree).compactMap { literal in
      let text = SyntaxHelpers.flatten(literal).text
      let handler = Scopes.handler(of: literal)
      guard isSharedDirective(text, header: header(of: literal)),
        readsCaller(handler) || readsProxied(handler), !isVaried(handler)
      else { return nil }
      return source.report(
        at: literal,
        message:
          "authenticated handler sets shared cache directive `\(text.lowercased())`; use `private, no-store`"
      )
    }
  }

  // MARK: - 12. stale-write

  private static let counterWords: Set<String> = [
    "balance", "credits", "stock", "quantity", "count", "points", "quota",
  ]
  private static let read = Pattern(#"\bSELECT\s+([\s\S]+?)\s+FROM\s+(\#(SQLText.name))"#)
  private static let write = Pattern(
    #"\bUPDATE\s+(?:ONLY\s+)?(\#(SQLText.name))(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$"#
  )
  private static let rowLock = Pattern(#"\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b"#)

  /// The counters among the columns that a query names. `count(*)` is a call, not a column.
  private static func counters(_ columns: [Substring]) -> Set<String> {
    let names = columns.map { SQLText.lastPart(String($0).trimmingCharacters(in: .whitespaces)) }
    return Set(
      names.filter { name in
        name.allSatisfy { $0.isLetter || $0.isNumber || $0 == "_" }
          && !counterWords.isDisjoint(with: Names.words(name))
      })
  }

  private static func mentions(_ column: String, _ text: String) -> Bool {
    text.lowercased().split(whereSeparator: { !($0.isLetter || $0.isNumber || $0 == "_") })
      .contains(Substring(column))
  }

  private static func checkStaleWrite(_ source: SourceFile) -> [Report] {
    let queries = SQLText.all(in: source).map { (sql: $0, handler: Scopes.handler(of: $0.node).id) }
    var reports: [Report] = []
    for (sql, handler) in queries {
      let earlier = queries.filter {
        $0.handler == handler && $0.sql.node.position < sql.node.position
      }
      .flatMap(\.sql.statements)
      if earlier.contains(where: rowLock.matches) { continue }
      for statement in sql.statements {
        guard let found = write.firstMatch(in: statement)?.groups, sql.isSQL(found[0]) else {
          continue
        }
        let table = SQLText.lastPart(found[1] ?? "")
        let selected = earlier.compactMap { read.firstMatch(in: $0)?.groups }
          .filter { SQLText.lastPart($0[2] ?? "") == table }
          .map { counters(($0[1] ?? "").split(separator: ",")) }
          .reduce(into: Set<String>()) { $0.formUnion($1) }
        let filter = found[3] ?? ""
        let stale = (found[2] ?? "").split(separator: ",").compactMap { assignment -> String? in
          let sides = assignment.split(separator: "=", maxSplits: 1)
          guard sides.count == 2, let column = counters([sides[0]]).first,
            selected.contains(column),
            !mentions(column, String(sides[1])), !mentions(column, filter),
            !mentions("version", filter)
          else { return nil }
          return column
        }.first
        if let stale {
          reports.append(
            source.report(
              at: sql.node,
              message:
                "read-modify-write on `\(stale)` without `FOR UPDATE` or optimistic `WHERE` guard; update atomically in SQL (`SET \(stale) = \(stale) - ...`)"
            )
          )
        }
      }
    }
    return reports
  }

  // MARK: - 13. stop-signal

  private static func checkStopSignal(_ source: SourceFile) -> [Report] {
    // `kill(child, SIGINT)` sends a signal and handles none.
    let signals = SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: source.tree).filter {
      let call = $0.parent?.parent?.parent?.as(FunctionCallExprSyntax.self)
      let leaf = call.map { SyntaxHelpers.calleeLeafName($0.calledExpression) } ?? ""
      return !["kill", "killpg", "raise", "send"].contains(leaf)
    }
    if signals.contains(where: { ["SIGTERM", "sigterm"].contains($0.baseName.text) }) { return [] }
    return signals.filter { ["SIGINT", "sigint"].contains($0.baseName.text) }.map {
      source.report(
        at: $0, message: "handles SIGINT without SIGTERM; orchestrators send SIGTERM on shutdown")
    }
  }

  // MARK: - 14. transaction-handle

  private static let txCallNames: Set<String> = [
    "withTransaction", "transaction", "inTransaction", "write", "writeInTransaction",
  ]
  private static let queryMethods: Set<String> = [
    "query", "execute", "raw", "fetchAll", "fetchOne", "run", "save", "delete", "update", "insert",
  ]
  private static let handleLabels: Set<String> = ["", "on", "in", "using", "db", "database"]

  private static func withoutSelf(_ chain: String) -> String {
    chain.hasPrefix("self.") ? String(chain.dropFirst("self.".count)) : chain
  }

  private static func checkTransactionHandle(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard txCallNames.contains(leaf),
        let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base,
        let closure = SyntaxHelpers.closures(of: call).first
      else { continue }
      let outer = SyntaxHelpers.dottedChain(base)
      let handles = Set(SyntaxHelpers.parameterNames(closure))
      // GRDB's `db.inTransaction { }` hands nothing over: `db` runs the transaction.
      // A `$0` of a closure inside it is another one.
      let own = SyntaxHelpers.nodes(
        DeclReferenceExprSyntax.self, in: closure.statements,
        prune: { $0.is(ClosureExprSyntax.self) })
      if closure.signature?.parameterClause == nil,
        !own.contains(where: { $0.baseName.text == "$0" })
      {
        continue
      }

      /// `db` inside `{ db in }` is the transaction, and `self.db` still is the outer handle.
      func isOuter(_ expr: ExprSyntax) -> Bool {
        let chain = SyntaxHelpers.dottedChain(expr)
        let root = chain.split(separator: ".").first.map(String.init) ?? ""
        return !handles.contains(root) && withoutSelf(chain) == withoutSelf(outer)
      }

      for inner in SyntaxHelpers.functionCalls(in: closure.statements) {
        let method = SyntaxHelpers.calleeLeafName(inner.calledExpression)
        let target = inner.calledExpression.as(MemberAccessExprSyntax.self)?.base
        let runsQuery = queryMethods.contains(method) && (target.map(isOuter) ?? false)
        // A helper that gets both handles may know which one to use.
        let getsTransaction = inner.arguments.contains {
          handles.contains(SyntaxHelpers.dottedChain($0.expression))
        }
        let passesHandle =
          !getsTransaction
          && inner.arguments.contains {
            handleLabels.contains($0.label?.text ?? "") && isOuter($0.expression)
          }
        if runsQuery || passesHandle {
          reports.append(
            source.report(
              at: inner,
              message:
                "query inside `\(leaf)` runs on outer handle `\(outer)` instead of the transaction handle"
            )
          )
        }
      }
    }
    return reports
  }

  // MARK: - 15. websocket-origin

  /// True when code reads an origin or calls something named for it.
  private static func mentionsOrigin(_ node: some SyntaxProtocol) -> Bool {
    let names =
      SyntaxHelpers.referencedNames(in: node)
      + SyntaxHelpers.nodes(ExprSyntax.self, in: node).flatMap { part in
        part.is(SubscriptCallExprSyntax.self) || part.is(FunctionCallExprSyntax.self)
          ? Flow.names(part) : []
      }
    return names.contains { name in
      let words = Names.words(name)
      return words.contains("origin") || words.contains("origins")
    }
  }

  private static func checkWebSocketOrigin(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard
        ["webSocket", "addWebSocket", "upgradeWebSocket", "NIOWebSocketServerUpgrader"]
          .contains(leaf), !mentionsOrigin(call)
      else { return nil }
      // Vapor upgrades inside a handler, which can check the origin first.
      let checks = SyntaxHelpers.nodes(GuardStmtSyntax.self, in: Scopes.handler(of: call))
      if checks.contains(where: { $0.position < call.position && mentionsOrigin($0.conditions) }) {
        return nil
      }
      // `shouldUpgrade: accept` is checked in the body of `accept`.
      if let check = SyntaxHelpers.argument(call, "shouldUpgrade")?.expression,
        !check.is(ClosureExprSyntax.self)
      {
        let name = SyntaxHelpers.calleeLeafName(check)
        let bodies = SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: source.tree)
          .filter { $0.name.text == name }.compactMap(\.body)
        if bodies.isEmpty || bodies.contains(where: mentionsOrigin) { return nil }
      }
      return source.report(
        at: call,
        message:
          "WebSocket upgrade `\(leaf)` does not validate the Origin header against allowed origins"
      )
    }
  }

  // MARK: - 16. write-needs-where

  private static let deleteRows = Pattern(#"\bDELETE\s+FROM\s+(?:ONLY\s+)?\#(SQLText.name)"#)
  private static let updateRows = Pattern(
    #"\bUPDATE\s+(?:OR\s+\w+\s+)?(?:ONLY\s+)?\#(SQLText.name)(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\s+\#(SQLText.name)\s*="#
  )
  private static let whereClause = Pattern(#"\bWHERE\b"#)
  private static let filterCalls: Set<String> = ["filter", "where", "matching", "having", "limit"]
  private static let handleWords: Set<String> = [
    "db", "database", "tx", "transaction", "conn", "connection",
  ]

  private static func checkWriteNeedsWhere(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []

    for sql in SQLText.all(in: source) {
      for statement in sql.statements {
        for (verb, pattern) in [("DELETE", deleteRows), ("UPDATE", updateRows)] {
          guard let match = pattern.firstMatch(in: statement), sql.isSQL(match.groups[0]),
            !whereClause.matches(SQLText.sameLevel(match.rest)), !isInMigration(sql.node)
          else { continue }
          reports.append(
            source.report(
              at: sql.node,
              message:
                "SQL `\(verb)` has no `WHERE` clause and affects every row; add `WHERE` (or explicit `WHERE true`)"
            )
          )
        }
      }
    }

    // GRDB `User.deleteAll(db)`, and Fluent `User.query(on: db).delete()` and `.set(...).update()`.
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard ["deleteAll", "delete", "update"].contains(leaf),
        let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
      else { continue }
      let calls = SyntaxHelpers.functionCalls(in: base)
      let steps = calls.map { SyntaxHelpers.calleeLeafName($0.calledExpression) }
      // `user.$posts.query(on: db)` only reaches the rows of its owner. `$0` is any value.
      let isRelation = calls.contains {
        let owner =
          SyntaxHelpers.dottedChain($0.calledExpression).split(separator: ".").dropLast()
          .last ?? ""
        return owner.hasPrefix("$") && !(owner.dropFirst().first?.isNumber ?? true)
      }
      let takesOnlyHandle =
        call.arguments.count == 1
        && call.arguments.allSatisfy {
          $0.label == nil && !handleWords.isDisjoint(with: SyntaxHelpers.chainWords($0.expression))
        }
      let isUnfiltered =
        leaf == "deleteAll"
        ? takesOnlyHandle
          && Scopes.isTypeName(SyntaxHelpers.dottedChain(base))
        : steps.contains("query") && (leaf == "delete" || steps.contains("set"))
      if isUnfiltered && !isRelation && filterCalls.isDisjoint(with: steps) && !isInMigration(call)
      {
        reports.append(
          source.report(
            at: call,
            message:
              "`\(leaf)` \(leaf == "update" ? "changes" : "removes") every row without a filter; scope with `.filter(...)` first"
          )
        )
      }
    }
    return reports
  }
}
