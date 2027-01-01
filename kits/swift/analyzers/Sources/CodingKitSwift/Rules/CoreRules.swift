import Foundation
import SwiftSyntax

/// Core 15 invariant rules enabled across all 5 Swift profiles.
public enum CoreRules {
  public static let all: [Rule] = [
    Rule(
      name: "invisible-characters",
      summary: "Refuses hidden Unicode, BiDi override, and tag characters in source.",
      profiles: RuleRegistry.allProfiles,
      scope: .always,
      check: checkInvisibleCharacters
    ),
    Rule(
      name: "check-answer",
      summary: "Requires reading the return value of security and C OSStatus checks.",
      profiles: RuleRegistry.allProfiles,
      check: checkAnswer
    ),
    Rule(
      name: "cipher-nonce",
      summary: "Requires a fresh random nonce for every AES-GCM or ChaChaPoly encryption.",
      profiles: RuleRegistry.allProfiles,
      check: checkCipherNonce
    ),
    Rule(
      name: "fail-open",
      summary: "Refuses auth, signature, or rate-limit checks that return true on failure.",
      profiles: RuleRegistry.allProfiles,
      check: checkFailOpen
    ),
    Rule(
      name: "failable-tests",
      summary: "Ensures every Swift Testing @Test and XCTest method can fail.",
      profiles: RuleRegistry.allProfiles,
      scope: .testsOnly,
      check: checkFailableTests
    ),
    Rule(
      name: "guessable-token",
      summary: "Requires a cryptographic random generator for tokens, secrets, and nonces.",
      profiles: RuleRegistry.allProfiles,
      check: checkGuessableToken
    ),
    Rule(
      name: "password-hash",
      summary: "Requires Argon2, scrypt, bcrypt, or PBKDF2 for passwords instead of fast hashes.",
      profiles: RuleRegistry.allProfiles,
      check: checkPasswordHash
    ),
    Rule(
      name: "plain-http",
      summary: "Refuses cleartext http:// and ws:// URLs to remote hosts.",
      profiles: RuleRegistry.allProfiles,
      check: checkPlainHTTP
    ),
    Rule(
      name: "safe-logs",
      summary:
        "Keeps secrets, personal data, request headers, and unredacted os.Logger secrets out of logs.",
      profiles: RuleRegistry.allProfiles,
      check: checkSafeLogs
    ),
    Rule(
      name: "secret-compare",
      summary: "Requires constant-time comparison for secrets instead of == or !=.",
      profiles: RuleRegistry.allProfiles,
      needsCaller: true,
      check: checkSecretCompare
    ),
    Rule(
      name: "telemetry-keys",
      summary: "Keeps personal data out of traces and high-cardinality IDs out of metrics.",
      profiles: RuleRegistry.allProfiles,
      scope: .always,
      check: checkTelemetryKeys
    ),
    Rule(
      name: "test-clock",
      summary: "Avoids real-time sleeps in tests; inject a clock or wait on conditions.",
      profiles: RuleRegistry.allProfiles,
      scope: .testsOnly,
      check: checkTestClock
    ),
    Rule(
      name: "token-check",
      summary: "Requires JWT signature verification and expiration claims.",
      profiles: RuleRegistry.allProfiles,
      check: checkTokenCheck
    ),
    Rule(
      name: "weak-crypto",
      summary: "Refuses broken MD5, SHA-1, DES, and RC4 cryptographic primitives.",
      profiles: RuleRegistry.allProfiles,
      check: checkWeakCrypto
    ),
    Rule(
      name: "bounded-read",
      summary: "Requires size limits when reading request bodies or decompressing untrusted data.",
      profiles: RuleRegistry.allProfiles,
      check: checkBoundedRead
    ),
  ]

  // MARK: - 1. invisible-characters

  private static func isForbiddenAlways(_ v: UInt32) -> Bool {
    if v == 0x0000 || v == 0x00AD || v == 0x034F || v == 0x061C || v == 0x115F || v == 0x1160
      || v == 0x17B4 || v == 0x17B5 || v == 0x180E || v == 0x200B || v == 0x200E || v == 0x200F
      || v == 0x3164 || v == 0xFEFF || v == 0xFFA0
    {
      return true
    }
    if (0x202A...0x202E).contains(v) || (0x2060...0x206F).contains(v)
      || (0xFFF0...0xFFFB).contains(v)
    {
      return true
    }
    if (0x1BCA0...0x1BCA3).contains(v) || (0x1D173...0x1D17A).contains(v)
      || (0xE01F0...0xE0FFF).contains(v)
    {
      return true
    }
    return false
  }

  private static func isVariationSelector(_ v: UInt32) -> Bool {
    (0xFE00...0xFE0F).contains(v) || (0xE0100...0xE01EF).contains(v)
  }

  private static func isJoiner(_ v: UInt32) -> Bool {
    v == 0x200C || v == 0x200D
  }

  private static func isLatinOrASCIIWord(_ v: UInt32) -> Bool {
    (0x30...0x39).contains(v) || (0x41...0x5A).contains(v) || (0x61...0x7A).contains(v) || v == 0x5F
  }

  /// Valid subdivision flag tag sequence (e.g. Scotland): black flag U+1F3F4 followed by `gb...` + cancel tag U+E007F.
  private static func validFlagTagRange(scalars: [UnicodeScalar], at index: Int) -> Int? {
    guard index > 0 && scalars[index - 1].value == 0x1F3F4 else { return nil }
    let validPrefixes: [[UInt32]] = [
      [0xE0067, 0xE0062, 0xE0065, 0xE006E, 0xE0067, 0xE007F],  // gbeng
      [0xE0067, 0xE0062, 0xE0073, 0xE0063, 0xE0074, 0xE007F],  // gbsct
      [0xE0067, 0xE0062, 0xE0077, 0xE006C, 0xE0073, 0xE007F],  // gbwls
    ]
    for seq in validPrefixes where index + seq.count <= scalars.count {
      let slice = scalars[index..<(index + seq.count)].map(\.value)
      if slice == seq {
        return index + seq.count
      }
    }
    return nil
  }

  private static func checkInvisibleCharacters(_ source: SourceFile) -> [Report] {
    let scalars = Array(source.text.unicodeScalars)
    var reports: [Report] = []
    var line = 1
    var col = 1
    var i = 0

    func hex(_ v: UInt32) -> String {
      let raw = String(v, radix: 16, uppercase: true)
      return "U+" + String(repeating: "0", count: max(0, 4 - raw.count)) + raw
    }

    while i < scalars.count {
      let v = scalars[i].value
      if v == 0x0A {
        line += 1
        col = 1
        i += 1
        continue
      }

      if (0xE0000...0xE00FF).contains(v) {
        if let endIdx = validFlagTagRange(scalars: scalars, at: i) {
          col += endIdx - i
          i = endIdx
          continue
        }
        reports.append(
          source.report(
            line: line,
            column: col,
            message: "hidden Unicode tag character \(hex(v)); write as a \\u{...} escape if needed"
          )
        )
        col += 1
        i += 1
        continue
      }

      if isForbiddenAlways(v) {
        reports.append(
          source.report(
            line: line,
            column: col,
            message: "hidden Unicode character \(hex(v)); write as a \\u{...} escape if needed"
          )
        )
        col += 1
        i += 1
        continue
      }

      // 2+ variation selectors (optionally separated by joiners).
      if isVariationSelector(v) {
        var j = i + 1
        while j < scalars.count && isJoiner(scalars[j].value) {
          j += 1
        }
        if j < scalars.count && isVariationSelector(scalars[j].value) {
          reports.append(
            source.report(
              line: line,
              column: col,
              message: "hidden variation selector sequence starting at \(hex(v))"
            )
          )
          while j < scalars.count
            && (isVariationSelector(scalars[j].value) || isJoiner(scalars[j].value))
          {
            j += 1
          }
          col += j - i
          i = j
          continue
        }
      }

      // Joiner rules: 4+ consecutive joiners OR joiner between ASCII/Latin word characters.
      if isJoiner(v) {
        var runEnd = i + 1
        while runEnd < scalars.count && isJoiner(scalars[runEnd].value) {
          runEnd += 1
        }
        let runLen = runEnd - i
        let prevWord = i > 0 && isLatinOrASCIIWord(scalars[i - 1].value)
        let nextWord = runEnd < scalars.count && isLatinOrASCIIWord(scalars[runEnd].value)
        if runLen >= 4 || (prevWord && nextWord) {
          reports.append(
            source.report(
              line: line,
              column: col,
              message: "hidden Unicode joiner \(hex(v)); write as a \\u{...} escape if needed"
            )
          )
          col += runLen
          i = runEnd
          continue
        }
      }

      col += 1
      i += 1
    }

    return reports
  }

  // MARK: - 2. check-answer

  /// C functions, whose unused results the compiler never reports.
  private static let statusFunctions: Set<String> = [
    "SecTrustEvaluateWithError", "SecItemAdd", "SecItemCopyMatching", "SecItemUpdate",
    "SecItemDelete", "SecRandomCopyBytes", "SecKeyVerifySignature", "CCKeyDerivationPBKDF",
    "timingsafe_bcmp",
  ]
  private static let answerNames: Set<String> = [
    "isvalidsignature", "isvalidauthenticationcode", "isvalidtoken", "validatetoken",
    "validatesignature", "checksignature", "checkpermission", "haspermission",
    "constanttimecompare", "timingsafeequal",
  ]
  /// These answer or throw, and a form also has a `validate()` that does neither.
  private static let generalNames: Set<String> = [
    "verify", "validate", "authenticate", "authorize",
  ]

  private struct SecurityCheck {
    let name: String
    /// True for a call that can only answer, so that `try` doesn't check it.
    let onlyAnswers: Bool
  }

  private static func securityCheck(_ expr: ExprSyntax, in source: SourceFile) -> SecurityCheck? {
    guard let call = SyntaxHelpers.unwrapEffects(expr).as(FunctionCallExprSyntax.self),
      SyntaxHelpers.closures(of: call).isEmpty
    else { return nil }
    let name = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if statusFunctions.contains(name) { return SecurityCheck(name: name, onlyAnswers: true) }

    let lower = name.lowercased()
    let words = Names.words(name)
    let isNamed =
      answerNames.contains(lower)
      || (generalNames.contains(lower) && !call.arguments.isEmpty)
      || (words.count > 1 && words[0] == "verify")
      || lower.hasPrefix("checkauth") || lower.hasPrefix("validateauth")
    guard isNamed else { return nil }
    // A function of this file that returns nothing has no answer to read.
    let declared = SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: source.tree)
      .filter { $0.name.text == name }
    if !declared.isEmpty && declared.allSatisfy({ $0.signature.returnClause == nil }) { return nil }
    return SecurityCheck(name: name, onlyAnswers: words[0] == "is" || words[0] == "has")
  }

  /// True for `try check()`, which throws its answer. `try? check()` drops it.
  private static func throwsAnswer(_ expr: ExprSyntax) -> Bool {
    if let attempt = expr.as(TryExprSyntax.self) {
      return attempt.questionOrExclamationMark?.tokenKind != .postfixQuestionMark
    }
    return expr.as(AwaitExprSyntax.self).map { throwsAnswer($0.expression) } ?? false
  }

  /// Calls that return before their closure ends, so its value goes nowhere.
  private static let laterCalls: Set<String> = ["async", "asyncAfter", "addOperation"]

  private static let groupCalls: Set<String> = ["addTask", "addTaskUnlessCancelled"]

  /// True when code reads the results of a task group, and doesn't only wait for them.
  private static func isCollected(_ call: FunctionCallExprSyntax) -> Bool {
    guard let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base,
      let group = base.as(DeclReferenceExprSyntax.self)?.baseName.text
    else { return true }
    let home = Scopes.binding(of: group, from: call)?.node.id
    let idle = groupCalls.union(["waitForAll", "cancelAll", "isCancelled", "isEmpty"])
    return SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: Scopes.handler(of: call)).contains
    {
      guard $0.baseName.text == group, Scopes.binding(of: group, from: $0)?.node.id == home,
        // A `for await _ in group` drops every result.
        $0.parent?.as(ForStmtSyntax.self)?.pattern.is(WildcardPatternSyntax.self) != true
      else { return false }
      let member = $0.parent?.as(MemberAccessExprSyntax.self)?.declName.baseName.text
      return !idle.contains(member ?? "")
    }
  }

  /// True for the action of a view, such as `Button("a") { }` or `.onAppear { }`.
  private static func isAction(_ leaf: String) -> Bool {
    Scopes.isTypeName(leaf) || Names.words(leaf).first == "on"
  }

  /// True when somebody can read what a closure gives back.
  private static func isRead(_ closure: ClosureExprSyntax, of check: String) -> Bool {
    guard
      let call = closure.parent?.as(FunctionCallExprSyntax.self)
        ?? closure.parent?.parent?.parent?.as(FunctionCallExprSyntax.self)
    else { return true }
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if laterCalls.contains(leaf) { return false }

    var outer = Syntax(call)
    while let next = outer.parent, next.is(TryExprSyntax.self) || next.is(AwaitExprSyntax.self) {
      outer = next
    }
    // `Button("a") { }.disabled(isBusy)` is one view.
    while isAction(leaf), let member = outer.parent?.as(MemberAccessExprSyntax.self),
      let next = member.parent?.as(FunctionCallExprSyntax.self)
    {
      outer = Syntax(next)
    }
    let elements = outer.parent?.as(ExprListSyntax.self).map(Array.init) ?? []
    let isDiscarded = elements.first?.is(DiscardAssignmentExprSyntax.self) ?? false
    let item = outer.parent?.as(CodeBlockItemSyntax.self)
    guard isDiscarded || item != nil else { return true }
    if SyntaxHelpers.dottedChain(call.calledExpression).hasPrefix("Task") { return false }
    // `router.post("login") { authenticate($0) }` keeps its closure, and `with...` and `sync` run it.
    guard statusFunctions.contains(check) || leaf.hasPrefix("with") || leaf == "sync" else {
      return true
    }
    if groupCalls.contains(leaf) { return isCollected(call) }
    return !isDiscarded && (item.map { isImplicitReturn($0, of: check) } ?? false)
  }

  private static func isOpaque(_ type: TypeSyntax?) -> Bool {
    type?.as(SomeOrAnyTypeSyntax.self)?.someOrAnySpecifier.tokenKind == .keyword(.some)
  }

  /// True for the only expression of a closure, function, getter, or branch that gives it back.
  private static func isImplicitReturn(_ item: CodeBlockItemSyntax, of check: String) -> Bool {
    guard let list = item.parent?.as(CodeBlockItemListSyntax.self), list.count == 1,
      let owner = list.parent
    else { return false }
    if let closure = owner.as(ClosureExprSyntax.self) { return isRead(closure, of: check) }
    // A closure in a view gives its answer to the view, and `some View` can't be one.
    if let block = owner.as(AccessorBlockSyntax.self) {
      return !isOpaque(block.parent?.as(PatternBindingSyntax.self)?.typeAnnotation?.type)
    }
    if let accessor = owner.parent?.as(AccessorDeclSyntax.self) {
      return accessor.accessorSpecifier.tokenKind == .keyword(.get)
    }
    if let function = owner.parent?.as(FunctionDeclSyntax.self) {
      let type = function.signature.returnClause?.type
      return type != nil && !isOpaque(type)
    }
    let branch =
      owner.parent?.as(IfExprSyntax.self).map(Syntax.init)
      ?? owner.as(SwitchCaseSyntax.self)?.parent?.parent
    guard var outer = branch else { return false }
    while let next = outer.parent, next.is(IfExprSyntax.self) || next.is(ExpressionStmtSyntax.self)
    {
      outer = next
    }
    return outer.parent?.as(CodeBlockItemSyntax.self).map { isImplicitReturn($0, of: check) }
      ?? true
  }

  /// True for the delete of "delete, then add": the add fails when the old item is still there.
  private static func isBeforeAdd(_ item: CodeBlockItemSyntax) -> Bool {
    guard let list = item.parent?.as(CodeBlockItemListSyntax.self) else { return false }
    return SyntaxHelpers.functionCalls(in: list).contains {
      $0.position > item.position
        && SyntaxHelpers.calleeLeafName($0.calledExpression) == "SecItemAdd"
    }
  }

  private static func returnsNothing(_ function: FunctionDeclSyntax) -> Bool {
    let type = function.signature.returnClause?.type.trimmedDescription
    return type == nil || type == "Void" || type == "()"
  }

  /// True for `server.authorize(&request)`, which only puts credentials into the request.
  ///
  /// `authenticate(token, &error)` still answers, and `try?` drops the error that says no.
  private static func signsRequest(_ expr: ExprSyntax, in source: SourceFile) -> Bool {
    guard let call = SyntaxHelpers.unwrapEffects(expr).as(FunctionCallExprSyntax.self) else {
      return false
    }
    let name = SyntaxHelpers.calleeLeafName(call.calledExpression)
    let given = call.arguments.compactMap { $0.expression.as(InOutExprSyntax.self)?.expression }
    return ["authorize", "authenticate"].contains(name) && !given.isEmpty
      && given.allSatisfy {
        ["request", "req"].contains(Names.words(SyntaxHelpers.calleeLeafName($0)).last)
      }
      && !SyntaxHelpers.nodes(TryExprSyntax.self, in: expr).contains {
        $0.questionOrExclamationMark?.tokenKind == .postfixQuestionMark
      }
      && SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: source.tree)
        .allSatisfy { $0.name.text != name || returnsNothing($0) }
  }

  private static func checkAnswer(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    func reportDiscard(_ value: ExprSyntax, at node: some SyntaxProtocol) {
      guard let check = securityCheck(value, in: source),
        check.onlyAnswers || !throwsAnswer(value)
      else { return }
      reports.append(
        source.report(
          at: node,
          message:
            "security check result from \(check.name) is discarded with `_ =`; inspect the status or boolean before proceeding"
        )
      )
    }

    for sequence in SyntaxHelpers.nodes(SequenceExprSyntax.self, in: source.tree) {
      if let (target, value) = SyntaxHelpers.assignment(sequence), value.count == 1,
        target.is(DiscardAssignmentExprSyntax.self)
      {
        reportDiscard(value[0], at: sequence)
      }
    }
    for binding in SyntaxHelpers.nodes(PatternBindingSyntax.self, in: source.tree) {
      if binding.pattern.is(WildcardPatternSyntax.self), let value = binding.initializer?.value {
        reportDiscard(value, at: binding)
      }
    }
    for item in SyntaxHelpers.nodes(CodeBlockItemSyntax.self, in: source.tree) {
      guard let value = item.item.as(ExprSyntax.self), !throwsAnswer(value),
        let check = securityCheck(value, in: source), !isImplicitReturn(item, of: check.name),
        !signsRequest(value, in: source),
        !(check.name == "SecItemDelete" && isBeforeAdd(item))
      else { continue }
      reports.append(
        source.report(
          at: value,
          message:
            "return value of security check \(check.name) is ignored; check it before continuing"
        )
      )
    }
    return reports
  }

  // MARK: - 3. cipher-nonce

  private static let byteContainers: Set<String> = ["Data", "Array", "ContiguousArray", "UInt8"]

  /// True for bytes that are the same in every run.
  private static func isFixedBytes(_ expr: ExprSyntax, depth: Int = 0) -> Bool {
    let value = SyntaxHelpers.unwrapEffects(expr)
    if SyntaxHelpers.isConstantLiteral(value) { return true }
    if let force = value.as(ForceUnwrapExprSyntax.self) { return isFixedBytes(force.expression) }
    if let member = value.as(MemberAccessExprSyntax.self), let base = member.base,
      member.declName.baseName.text == "utf8"
    {
      return isFixedBytes(base)
    }
    if let call = value.as(FunctionCallExprSyntax.self) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      let isContainer =
        byteContainers.contains(leaf) || call.calledExpression.is(ArrayExprSyntax.self)
      // `.init(data: ...)` takes its type from the argument that it fills.
      if isContainer || leaf.hasSuffix("Nonce") || leaf == "init" {
        return !call.arguments.isEmpty
          && call.arguments.allSatisfy {
            ["count", "repeating"].contains($0.label?.text)
              || isFixedBytes($0.expression, depth: depth)
          }
      }
      if leaf == "data", let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base {
        return isFixedBytes(base)
      }
      return false
    }
    guard depth < 4, let binding = Scopes.resolve(value, from: value), let given = binding.value,
      binding.isLet || !isFilled(value)
    else { return false }
    return isFixedBytes(given, depth: depth + 1)
  }

  /// True when code writes to a variable, as `SecRandomCopyBytes(kSecRandomDefault, 12, &bytes)` does.
  private static func isFilled(_ variable: ExprSyntax) -> Bool {
    let name = SyntaxHelpers.calleeLeafName(variable)
    return SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: variable.root).contains {
      reference in
      guard reference.baseName.text == name, let parent = reference.parent else { return false }
      if parent.is(InOutExprSyntax.self) { return true }
      if let target = parent.as(ExprListSyntax.self)?.parent?.as(SequenceExprSyntax.self),
        SyntaxHelpers.assignment(target)?.target.id == ExprSyntax(reference).id
      {
        return true
      }
      let member = parent.as(MemberAccessExprSyntax.self)?.declName.baseName.text ?? ""
      return member.hasPrefix("withUnsafeMutable") || member == "append"
    }
  }

  /// A nonce that a type or the file makes once serves every message.
  private static func isSharedNonce(_ expr: ExprSyntax) -> Bool {
    guard let binding = Scopes.resolve(expr, from: expr), binding.value != nil, binding.isLet else {
      return false
    }
    return binding.origin == .global || (binding.origin == .member && binding.isStatic)
  }

  private struct Seal {
    let call: FunctionCallExprSyntax
    let nonce: ExprSyntax
    let key: String
  }

  /// True when one run can reach only one of two calls: other branches, or an early return.
  private static func areExclusive(
    _ first: FunctionCallExprSyntax, _ second: FunctionCallExprSyntax
  )
    -> Bool
  {
    var child = Syntax(first)
    while let parent = child.parent {
      let holdsBoth = parent.position <= second.position && second.position < parent.endPosition
      if holdsBoth {
        if parent.is(IfExprSyntax.self) || parent.is(SwitchCaseListSyntax.self) { return true }
        guard parent.is(CodeBlockItemListSyntax.self), let item = child.as(CodeBlockItemSyntax.self)
        else { return false }
        if item.item.is(ReturnStmtSyntax.self) { return true }
        let branch = item.item.as(ExpressionStmtSyntax.self)?.expression.as(IfExprSyntax.self)
        return branch.map { Flow.exits($0.body) } ?? false
      }
      child = parent
    }
    return false
  }

  private static let eachCalls: Set<String> = [
    "map", "compactMap", "flatMap", "forEach", "reduce", "concurrentPerform",
  ]

  /// True for a loop, and for a closure that runs once per element: `messages.map { }`.
  private static func isLoop(_ node: Syntax) -> Bool {
    if node.is(ForStmtSyntax.self) || node.is(WhileStmtSyntax.self)
      || node.is(RepeatStmtSyntax.self)
    {
      return true
    }
    guard let closure = node.as(ClosureExprSyntax.self),
      let call = closure.parent?.as(FunctionCallExprSyntax.self)
        ?? closure.parent?.parent?.parent?.as(FunctionCallExprSyntax.self),
      eachCalls.contains(SyntaxHelpers.calleeLeafName(call.calledExpression))
    else { return false }
    // `map` of an optional runs once.
    let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
    return
      !(base.flatMap { Scopes.resolve($0, from: $0) }?.type?.is(OptionalTypeSyntax.self)
      ?? false)
  }

  /// True when a loop runs a call again with a nonce from before the loop.
  private static func repeats(_ seal: Seal, madeAt binding: Syntax) -> Bool {
    SyntaxHelpers.ancestors(of: seal.call).contains { loop in
      isLoop(loop)
        && !(loop.position <= binding.position && binding.position < loop.endPosition)
        && !isAssigned(seal.nonce, from: loop.position, to: loop.endPosition)
    }
  }

  private static func isAssigned(
    _ variable: ExprSyntax, from start: AbsolutePosition, to end: AbsolutePosition
  ) -> Bool {
    let chain = SyntaxHelpers.dottedChain(variable)
    return SyntaxHelpers.nodes(SequenceExprSyntax.self, in: variable.root).contains {
      start <= $0.position && $0.position < end
        && SyntaxHelpers.assignment($0).map { SyntaxHelpers.dottedChain($0.target) } == chain
    }
  }

  private static func checkCipherNonce(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    var seen: [String: [Seal]] = [:]
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      guard SyntaxHelpers.calleeLeafName(call.calledExpression) == "seal",
        let nonce = SyntaxHelpers.argument(call, "nonce")?.expression
      else { continue }
      if isFixedBytes(nonce) || isSharedNonce(nonce) {
        reports.append(
          source.report(
            at: call,
            message:
              "AEAD seal uses a fixed or constant nonce; omit `nonce:` or pass a fresh random Nonce() per encryption"
          )
        )
        continue
      }
      let name = SyntaxHelpers.dottedChain(nonce)
      guard !name.isEmpty, !name.contains("(") else { continue }
      let key = SyntaxHelpers.argument(call, "using").map {
        SyntaxHelpers.dottedChain($0.expression)
      }
      let seal = Seal(call: call, nonce: nonce, key: key ?? "")
      let root = Scopes.root(of: nonce)
      let origin = Scopes.resolve(root, from: root)?.node ?? Scopes.handler(of: call)
      let group = "\(origin.id.hashValue):\(name)"
      let isReused = seen[group, default: []].contains { earlier in
        earlier.key == seal.key && !areExclusive(earlier.call, call)
          && !isAssigned(nonce, from: earlier.call.position, to: call.position)
      }
      if isReused || repeats(seal, madeAt: origin) {
        reports.append(
          source.report(
            at: call,
            message:
              "AEAD nonce `\(name)` is reused across multiple seal calls; generate a fresh nonce for each message"
          )
        )
      }
      seen[group, default: []].append(seal)
    }
    return reports
  }

  // MARK: - 4. fail-open

  /// Words of a check where `true` keeps someone out, or asks for more.
  private static let denyWords: Set<String> = [
    "blocked", "block", "banned", "revoked", "denied", "deny", "reject", "expired", "limited",
    "unauthorized", "unauthenticated", "invalid", "missing", "requires", "require", "needs", "must",
    "exceeded", "suspicious",
  ]
  private static let allowWords: Set<String> = [
    "authorize", "authorized", "authenticate", "authenticated", "verify", "verified", "allow",
    "allowed", "allows", "permitted", "admin",
  ]
  private static let allowPairs: Set<String> = [
    "canaccess", "haspermission", "haspermissions", "hasrole", "hasaccess", "checkauth",
    "checkpermission", "checkpermissions", "checkrole", "checksignature", "checktoken", "checkrate",
    "checkaccess", "ratelimit", "validtoken", "validsignature", "validsession", "validcredentials",
  ]

  private static func isAllowCheck(_ name: String) -> Bool {
    let words = Names.words(name)
    guard denyWords.isDisjoint(with: words) else { return false }
    let pairs = zip(words, words.dropFirst()).map { $0 + $1 }
    return !allowWords.isDisjoint(with: words) || !allowPairs.isDisjoint(with: pairs)
  }

  /// The name of a function, a property, or the variable that holds a closure.
  private static func handlerName(_ handler: Syntax) -> String? {
    if let function = handler.as(FunctionDeclSyntax.self) { return function.name.text }
    let binding =
      handler.as(AccessorBlockSyntax.self)?.parent?.as(PatternBindingSyntax.self)
      ?? handler.parent?.as(InitializerClauseSyntax.self)?.parent?.as(PatternBindingSyntax.self)
    if let binding { return Scopes.names(in: binding.pattern).first }
    return handler.parent?.as(LabeledExprSyntax.self)?.label?.text
  }

  /// True inside a check that lets someone in with `true`.
  private static func isInAllowCheck(_ node: some SyntaxProtocol) -> Bool {
    for ancestor in SyntaxHelpers.ancestors(of: node) {
      guard Scopes.isHandler(ancestor) || ancestor.is(ClosureExprSyntax.self) else { continue }
      if let name = handlerName(ancestor) { return isAllowCheck(name) }
    }
    return false
  }

  private static func returnsTrue(_ statements: CodeBlockItemListSyntax) -> ReturnStmtSyntax? {
    statements.compactMap { $0.item.as(ReturnStmtSyntax.self) }
      .first { SyntaxHelpers.boolean($0.expression) == true }
  }

  private static func isErrorName(_ expr: ExprSyntax) -> Bool {
    ["error", "err", "failure"].contains(
      Names.words(SyntaxHelpers.calleeLeafName(expr)).last ?? "")
  }

  /// True when a condition holds because something failed: `err != nil`, `raw == nil`, `.failure`.
  private static func isFailure(_ element: ConditionElementSyntax, holds: Bool) -> Bool {
    if let optional = element.condition.as(OptionalBindingConditionSyntax.self) {
      let isError = Scopes.names(in: optional.pattern).contains {
        ["error", "err", "failure"].contains(Names.words($0).last ?? "")
      }
      return isError == holds
    }
    if let match = element.condition.as(MatchingPatternConditionSyntax.self) {
      return holds
        && SyntaxHelpers.referencedNames(in: match.pattern).contains { $0 == "failure" }
    }
    guard let expression = element.condition.as(ExprSyntax.self) else { return false }
    if let sequence = expression.as(SequenceExprSyntax.self) {
      return SyntaxHelpers.comparisons(in: Array(sequence.elements)).contains { comparison in
        guard let left = comparison.left.first,
          comparison.right.first?.is(NilLiteralExprSyntax.self) ?? false
        else { return false }
        let isNil = (comparison.operatorText == "==") == holds
        return isErrorName(left) != isNil
      }
    }
    return false
  }

  private static func checkFailOpen(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    func add(_ found: ReturnStmtSyntax?, _ message: String) {
      guard let found, isInAllowCheck(found) else { return }
      reports.append(source.report(at: found, message: message))
    }

    let message =
      "security check fails open by returning `true` on error/nil; fail closed with `false`"
    for clause in SyntaxHelpers.nodes(CatchClauseSyntax.self, in: source.tree) {
      add(
        returnsTrue(clause.body.statements),
        "security check fails open by returning `true` in a catch clause; return `false` or rethrow"
      )
    }
    for check in SyntaxHelpers.nodes(GuardStmtSyntax.self, in: source.tree)
    where check.conditions.contains(where: { isFailure($0, holds: false) }) {
      add(
        returnsTrue(check.body.statements),
        "security check fails open by returning `true` in guard else; fail closed with `false`")
    }
    for branch in SyntaxHelpers.nodes(IfExprSyntax.self, in: source.tree) {
      if branch.conditions.contains(where: { isFailure($0, holds: true) }) {
        add(returnsTrue(branch.body.statements), message)
      }
      if case .codeBlock(let otherwise) = branch.elseBody,
        branch.conditions.contains(where: { isFailure($0, holds: false) })
      {
        add(returnsTrue(otherwise.statements), message)
      }
    }
    for branch in SyntaxHelpers.nodes(SwitchCaseSyntax.self, in: source.tree) {
      let names = SyntaxHelpers.referencedNames(in: branch.label)
      if !Set(names).isDisjoint(with: ["failure", "error"]) {
        add(returnsTrue(branch.statements), message)
      }
    }

    // `(try? checkRole(user)) ?? true`
    for sequence in SyntaxHelpers.nodes(SequenceExprSyntax.self, in: source.tree) {
      let elements = Array(sequence.elements)
      for index in elements.indices.dropFirst().dropLast()
      where SyntaxHelpers.operatorText(elements[index]) == "??"
        && SyntaxHelpers.boolean(elements[index + 1]) == true
      {
        let tried = elements[index - 1]
        let isTried = SyntaxHelpers.nodes(TryExprSyntax.self, in: tried).contains {
          $0.questionOrExclamationMark?.tokenKind == .postfixQuestionMark
        }
        let isCheck = SyntaxHelpers.functionCalls(in: tried).contains {
          isAllowCheck(SyntaxHelpers.calleeLeafName($0.calledExpression))
        }
        if isTried && (isCheck || isInAllowCheck(sequence)) {
          reports.append(
            source.report(
              at: tried,
              message:
                "security check fails open with `?? true` when it throws; fail closed with `?? false`"
            )
          )
        }
      }
    }
    return reports
  }

  // MARK: - 5. failable-tests

  private static let assertionMacros: Set<String> = ["expect", "require"]
  /// Calls that fail a test by themselves.
  private static let failingCalls: Set<String> = [
    "XCTFail", "XCTUnwrap", "confirmation", "fulfillment", "waitForExpectations", "withKnownIssue",
    "measure",
  ]

  private static let checkingWords: Set<String> = [
    "test", "tests", "check", "checks", "verify", "validate", "benchmark",
  ]

  /// What a file tells about its own functions.
  private struct Helpers {
    /// The functions that check, also through another one.
    var checking: Set<String> = []
    /// Every function, as `name/number of parameters`.
    let declared: Set<String>
  }

  /// True for a call named for a check, whose body is in another file.
  private static func isHelperElsewhere(_ call: FunctionCallExprSyntax, helpers: Helpers) -> Bool {
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    return leaf != "XCTestExpectation"
      && !helpers.declared.contains("\(leaf)/\(call.arguments.count)")
      && !checkingWords.isDisjoint(with: SyntaxHelpers.chainWords(call.calledExpression))
  }

  /// True for a `try` whose error ends the test. A pause proves nothing about the code.
  private static func canFailTest(_ attempt: TryExprSyntax) -> Bool {
    guard attempt.questionOrExclamationMark?.tokenKind != .postfixQuestionMark else { return false }
    let isPause =
      SyntaxHelpers.unwrapEffects(ExprSyntax(attempt)).as(FunctionCallExprSyntax.self)
      .map(isRealSleep) ?? false
    let isCaught = SyntaxHelpers.ancestors(of: attempt).prefix { !$0.is(FunctionDeclSyntax.self) }
      .contains { $0.as(DoStmtSyntax.self)?.catchClauses.isEmpty == false }
    return !isPause && !isCaught
  }

  private static func isAssertion(_ node: Syntax, helpers: Helpers) -> Bool {
    if let macro = node.as(MacroExpansionExprSyntax.self) {
      return assertionMacros.contains(macro.macroName.text)
    }
    if let macro = node.as(MacroExpansionDeclSyntax.self) {
      return assertionMacros.contains(macro.macroName.text)
    }
    if node.is(ThrowStmtSyntax.self) { return true }
    if let attempt = node.as(TryExprSyntax.self) { return canFailTest(attempt) }
    guard let call = node.as(FunctionCallExprSyntax.self) else { return false }
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    return failingCalls.contains(leaf) || helpers.checking.contains(leaf)
      || leaf.hasPrefix("XCTAssert")
      || isHelperElsewhere(call, helpers: helpers)
      || SyntaxHelpers.dottedChain(call.calledExpression) == "Issue.record"
      || ["assert", "expect"].contains(Names.words(leaf).first ?? "")
      || (leaf == "wait" && SyntaxHelpers.argument(call, "for") != nil)
  }

  private static func containsAssertion(in node: some SyntaxProtocol, helpers: Helpers) -> Bool {
    SyntaxHelpers.nodes(Syntax.self, in: node).contains { isAssertion($0, helpers: helpers) }
  }

  /// True for `true`, `1 == 1`, and other conditions without anything of the code under test.
  private static func isAlwaysTrue(_ expr: ExprSyntax) -> Bool {
    let unwrapped = SyntaxHelpers.unwrapEffects(expr)
    if SyntaxHelpers.boolean(unwrapped) == true { return true }
    guard let sequence = unwrapped.as(SequenceExprSyntax.self) else { return false }
    return SyntaxHelpers.comparisons(in: Array(sequence.elements)).contains { comparison in
      ["==", "==="].contains(comparison.operatorText) && comparison.left.count == 1
        && comparison.right.count == 1 && isSameConstant(comparison.left[0], comparison.right[0])
    }
  }

  private static func isSameConstant(_ lhs: ExprSyntax, _ rhs: ExprSyntax) -> Bool {
    SyntaxHelpers.isConstantLiteral(lhs) && SyntaxHelpers.isConstantLiteral(rhs)
      && SyntaxHelpers.text(lhs) == SyntaxHelpers.text(rhs)
  }

  /// True for an assertion that compares constants.
  private static func isTautology(_ node: Syntax) -> Bool {
    if let macro = node.as(MacroExpansionExprSyntax.self) {
      guard assertionMacros.contains(macro.macroName.text), let first = macro.arguments.first else {
        return false
      }
      return first.label == nil && isAlwaysTrue(first.expression)
    }
    guard let call = node.as(FunctionCallExprSyntax.self) else { return false }
    let arguments = call.arguments.map(\.expression)
    switch SyntaxHelpers.calleeLeafName(call.calledExpression) {
    case "XCTAssertTrue", "XCTAssert": return arguments.first.map(isAlwaysTrue) ?? false
    case "XCTAssertEqual":
      return arguments.count >= 2 && isSameConstant(arguments[0], arguments[1])
    default: return false
    }
  }

  private static func isTestFunction(_ function: FunctionDeclSyntax, inTestFile: Bool) -> Bool {
    if SyntaxHelpers.hasAttribute(function.attributes, named: "Test") { return true }
    return inTestFile && function.name.text.hasPrefix("test")
      && !SyntaxHelpers.hasModifier(function.modifiers, .private, .fileprivate)
      && function.signature.parameterClause.parameters.isEmpty
      && function.signature.returnClause == nil
  }

  /// True for `@Test(.disabled())`.
  private static func isDisabled(_ function: FunctionDeclSyntax) -> Bool {
    SyntaxHelpers.attribute(function.attributes, named: "Test").map {
      SyntaxHelpers.nodes(MemberAccessExprSyntax.self, in: $0).contains {
        $0.declName.baseName.text == "disabled"
      }
    } ?? false
  }

  private static let forgottenCheck = Pattern(#"#expect\(|#require\(|XCTAssert|TODO|FIXME"#)

  /// True for a comparison whose answer no condition and no closure reads.
  private static func dropsAnswer(_ sequence: SequenceExprSyntax) -> Bool {
    SyntaxHelpers.comparisons(in: Array(sequence.elements)).contains {
      ["==", "!="].contains($0.operatorText)
    }
      && !SyntaxHelpers.ancestors(of: sequence).prefix { !$0.is(FunctionDeclSyntax.self) }.contains
      {
        $0.is(ConditionElementSyntax.self) || $0.is(ClosureExprSyntax.self)
          || $0.is(WhereClauseSyntax.self)
      }
  }

  /// True for a test that only runs code. On public code most of these show on purpose that nothing
  /// crashes, or that it compiles. What a test forgot shows in a pause where the check should be, a
  /// dropped error or comparison, a check in a comment, and an expectation that nobody waits for.
  private static func onlyRuns(_ body: CodeBlockSyntax) -> Bool {
    let nodes = SyntaxHelpers.nodes(Syntax.self, in: body)
    let isRunning = nodes.contains {
      $0.is(FunctionCallExprSyntax.self) || $0.is(MemberAccessExprSyntax.self)
        || $0.is(MacroExpansionExprSyntax.self)
    }
    let forgetsCheck = nodes.contains {
      $0.as(FunctionCallExprSyntax.self).map(isRealSleep)
        ?? $0.as(TryExprSyntax.self).map { $0.questionOrExclamationMark?.text == "?" }
        ?? $0.as(SequenceExprSyntax.self).map(dropsAnswer)
        ?? $0.as(DoStmtSyntax.self).map { !$0.catchClauses.isEmpty } ?? false
    }
    let hasExpectation = SyntaxHelpers.referencedNames(in: body).contains {
      ["expectation", "XCTestExpectation"].contains($0)
    }
    let hasNote = body.tokens(viewMode: .sourceAccurate).contains {
      forgottenCheck.matches("\($0.leadingTrivia)\($0.trailingTrivia)")
    }
    return isRunning && !forgetsCheck && !hasExpectation && !hasNote
  }

  private static func checkFailableTests(_ source: SourceFile) -> [Report] {
    let functions = SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: source.tree)
    let tests = functions.filter {
      isTestFunction($0, inTestFile: source.isTest) && !isDisabled($0)
    }
    guard !tests.isEmpty else { return [] }

    var helpers = Helpers(
      declared: Set(
        functions.map { "\($0.name.text)/\($0.signature.parameterClause.parameters.count)" }))
    while true {
      let found = functions.filter { function in
        !helpers.checking.contains(function.name.text)
          && (function.body.map { containsAssertion(in: $0, helpers: helpers) } ?? false)
      }
      if found.isEmpty { break }
      helpers.checking.formUnion(found.map(\.name.text))
    }

    return tests.flatMap { test -> [Report] in
      guard let body = test.body else { return [] }
      if body.statements.isEmpty {
        return [
          source.report(
            at: test, message: "test `\(test.name.text)` has an empty body and can never fail")
        ]
      }
      let checks = SyntaxHelpers.nodes(Syntax.self, in: body).filter {
        isAssertion($0, helpers: helpers)
      }
      if checks.isEmpty {
        if onlyRuns(body) { return [] }
        return [
          source.report(
            at: test,
            message:
              "test `\(test.name.text)` contains no `#expect`, `#require`, or `XCTAssert*` check")
        ]
      }
      // One check that can fail is enough.
      guard checks.allSatisfy(isTautology) else { return [] }
      return checks.map {
        source.report(at: $0, message: "tautological assertion comparing constants can never fail")
      }
    }
  }

  // MARK: - 6. guessable-token

  /// `Int.random(in:)` and `arc4random` draw from the system's secure generator, so they aren't here.
  private static let guessableCalls: Set<String> = [
    "rand", "random", "lrand48", "mrand48", "drand48",
  ]
  private static let guessableGenerators: Set<String> = [
    "GKRandomSource", "GKLinearCongruentialRandomSource", "GKMersenneTwisterRandomSource",
    "GKARC4RandomSource", "SplitMix64", "LinearCongruentialGenerator",
    "SeededRandomNumberGenerator",
  ]
  private static let secureGenerators: Set<String> = [
    "SystemRandomNumberGenerator", "RandomNumberGenerator",
  ]
  private static let codeWords: Set<String> = ["nonce", "salt", "otp", "totp", "csrf", "passcode"]
  private static let codePairs: Set<String> = [
    "sessionid", "resetcode", "verifycode", "verificationcode", "invitecode", "logincode",
  ]

  private static func isTokenOrSecretName(_ name: String) -> Bool {
    let words = Names.words(name)
    let pairs = zip(words, words.dropFirst()).map { $0 + $1 }
    return Names.isSecret(name) || !codeWords.isDisjoint(with: words)
      || !codePairs.isDisjoint(with: pairs)
  }

  /// The type of a generator, when this file names one that isn't the system's.
  private static func isGuessableGenerator(_ expr: ExprSyntax) -> Bool {
    let value = expr.as(InOutExprSyntax.self)?.expression ?? SyntaxHelpers.unwrapEffects(expr)
    let created = value.as(FunctionCallExprSyntax.self).map {
      SyntaxHelpers.calleeLeafName($0.calledExpression)
    }
    if let created { return guessableGenerators.contains(created) }
    guard let binding = Scopes.resolve(value, from: expr) else { return false }
    if let made = binding.value?.as(FunctionCallExprSyntax.self) {
      return !secureGenerators.contains(SyntaxHelpers.calleeLeafName(made.calledExpression))
    }
    // A generic parameter leaves the choice to the caller.
    let types = binding.type.map { SyntaxHelpers.typeNames(in: $0) } ?? []
    return types.contains { type in
      !secureGenerators.contains(type)
        && (guessableGenerators.contains(type)
          || SyntaxHelpers.nodes(InheritanceClauseSyntax.self, in: expr.root).contains { clause in
            SyntaxHelpers.typeNames(in: clause).contains("RandomNumberGenerator")
              && clause.parent?.as(StructDeclSyntax.self)?.name.text == type
          })
    }
  }

  private static func isGuessable(_ call: FunctionCallExprSyntax) -> Bool {
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    let function = chain.split(separator: ".").last.map(String.init) ?? ""
    let isPlain = chain == function || chain.hasPrefix("Darwin.") || chain.hasPrefix("Glibc.")
    if isPlain && guessableCalls.contains(function) { return true }
    if let generator = SyntaxHelpers.argument(call, "using")?.expression {
      return isGuessableGenerator(generator)
    }
    let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
    return function.hasPrefix("next") && (base.map(isGuessableGenerator) ?? false)
  }

  /// The secret that a value goes into: a variable, a label, a property, or a function that makes it.
  private static func secretName(around node: some SyntaxProtocol) -> String? {
    for ancestor in SyntaxHelpers.ancestors(of: node) {
      var names: [String] = []
      if let binding = ancestor.as(PatternBindingSyntax.self) {
        names = Scopes.names(in: binding.pattern)
      } else if let argument = ancestor.as(LabeledExprSyntax.self) {
        names = [argument.label?.text].compactMap(\.self)
      } else if let sequence = ancestor.as(SequenceExprSyntax.self),
        let target = SyntaxHelpers.assignment(sequence)?.target
      {
        names = Flow.names(target)
      } else if let function = ancestor.as(FunctionDeclSyntax.self) {
        return isTokenOrSecretName(function.name.text) ? function.name.text : nil
      }
      if let name = names.first(where: isTokenOrSecretName) { return name }
    }
    return nil
  }

  private static func checkGuessableToken(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      guard isGuessable(call), let name = secretName(around: call) else { return nil }
      return source.report(
        at: call,
        message:
          "token/secret `\(name)` comes from a guessable random generator; use SymmetricKey, SecRandomCopyBytes, or SystemRandomNumberGenerator"
      )
    }
  }

  // MARK: - 7. password-hash

  private static let fastHashes: Set<String> = [
    "SHA256", "SHA384", "SHA512", "SHA3_256", "SHA3_384", "SHA3_512", "MD5", "SHA1", "HMAC",
  ]
  private static let commonCryptoHashes: Set<String> = [
    "CC_SHA256", "CC_SHA384", "CC_SHA512", "CC_MD5", "CC_SHA1", "CCHmac",
  ]

  /// The fast hash that a call feeds: `SHA256.hash`, `HMAC<SHA256>`, or `hasher.update`.
  private static func fastHash(_ call: FunctionCallExprSyntax) -> String? {
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    if commonCryptoHashes.contains(chain) { return chain }
    guard let member = call.calledExpression.as(MemberAccessExprSyntax.self), let base = member.base
    else { return nil }
    var type = SyntaxHelpers.calleeLeafName(base)
    if member.declName.baseName.text == "update",
      let made = Scopes.resolve(base, from: call)?.value?.as(FunctionCallExprSyntax.self)
    {
      type = SyntaxHelpers.calleeLeafName(made.calledExpression)
    }
    return fastHashes.contains(type) ? chain : nil
  }

  private static func checkPasswordHash(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      guard let hash = fastHash(call),
        call.arguments.contains(where: {
          Flow.names($0.expression).contains(where: Names.isPassword)
        })
      else { return nil }
      return source.report(
        at: call,
        message:
          "hashing a password with fast hash `\(hash)`; use Argon2, scrypt, bcrypt, or PBKDF2 (CCKeyDerivationPBKDF)"
      )
    }
  }

  // MARK: - 8. plain-http

  private static let localHosts: Set<String> = ["localhost", "::1", "0.0.0.0"]
  private static let localSuffixes = [
    ".localhost", ".local", ".internal", ".svc", ".svc.cluster.local",
  ]
  /// Hosts of XML namespaces, which name a format and are never called.
  private static let namespaceHosts: Set<String> = [
    "www.w3.org", "xml.org", "ns.adobe.com", "schemas.android.com", "schemas.microsoft.com",
    "schemas.openxmlformats.org", "schemas.xmlsoap.org",
  ]
  /// The same on hosts that also have pages and files.
  private static let namespaces = [
    "purl.org/dc/", "purl.org/rss/1.0/", "search.yahoo.com/mrss", "www.apple.com/dtds/",
    "www.itunes.com/dtds/", "www.rssboard.org/media-rss",
  ]

  /// The host of `http://user@host:80/path`, or `nil` when the text has none.
  private static func host(of url: String) -> String? {
    guard let scheme = url.range(of: "://") else { return nil }
    var authority = url[scheme.upperBound...].prefix {
      !"/?#\\".contains($0) && !$0.isWhitespace
    }
    if let at = authority.lastIndex(of: "@") {
      authority = authority[authority.index(after: at)...]
    }
    if authority.hasPrefix("[") {
      return String(authority.dropFirst().prefix { $0 != "]" }).lowercased()
    }
    var host = authority.prefix { $0 != ":" }.lowercased()
    if host.hasSuffix(".") { host.removeLast() }
    return host.isEmpty ? nil : host
  }

  private static func isLoopback(_ host: String) -> Bool {
    let parts = host.split(separator: ".", omittingEmptySubsequences: false)
    return parts.count == 4 && parts[0] == "127" && parts.allSatisfy { UInt8($0) != nil }
  }

  private static func isLocal(_ host: String) -> Bool {
    localHosts.contains(host) || isLoopback(host)
      || localSuffixes.contains(where: host.hasSuffix)
  }

  /// The text of a literal with what `+` adds to a scheme that stands alone, as in
  /// `"http://" + host`, and the first value in it.
  private static func url(_ literal: StringLiteralExprSyntax) -> (text: String, first: ExprSyntax?)
  {
    let flat = SyntaxHelpers.flatten(literal)
    let text = flat.text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard text.hasSuffix("://"), let list = literal.parent?.as(ExprListSyntax.self) else {
      return (text, flat.holes.first)
    }
    let after = list.drop { $0.id != ExprSyntax(literal).id }.dropFirst()
    guard let plus = after.first, SyntaxHelpers.operatorText(plus) == "+",
      let next = after.dropFirst().first
    else { return (text, nil) }
    guard
      let known = Scopes.resolve(next, from: next)?.value?.as(StringLiteralExprSyntax.self)
        ?? next.as(StringLiteralExprSyntax.self)
    else { return (text + String(SyntaxHelpers.hole), next) }
    let added = SyntaxHelpers.flatten(known)
    return (text + added.text, added.holes.first)
  }

  /// What the elements of an expression can be: both sides of a ternary and of `??`, and the end of
  /// each branch.
  private static func choices(_ elements: some BidirectionalCollection<ExprSyntax>) -> [ExprSyntax]
  {
    if let ternary = elements.last(where: { $0.is(UnresolvedTernaryExprSyntax.self) }) {
      let first = ternary.as(UnresolvedTernaryExprSyntax.self)?.thenExpression
      let second = elements.drop { $0.id != ternary.id }.dropFirst()
      return choices([first].compactMap(\.self)) + choices(Array(second))
    }
    return elements.flatMap { element -> [ExprSyntax] in
      let value = element.as(ForceUnwrapExprSyntax.self)?.expression ?? element
      let node = SyntaxHelpers.unwrapEffects(value)
      if let sequence = node.as(SequenceExprSyntax.self) { return choices(sequence.elements) }
      if node.is(IfExprSyntax.self) || node.is(SwitchExprSyntax.self) { return ends(Syntax(node)) }
      return [node]
    }
  }

  /// The last value of every block in a node.
  private static func ends(_ node: Syntax) -> [ExprSyntax] {
    SyntaxHelpers.nodes(CodeBlockItemListSyntax.self, in: node).compactMap {
      $0.last?.item.as(ExprSyntax.self) ?? $0.last?.item.as(ReturnStmtSyntax.self)?.expression
    }.flatMap { choices([$0]) }
  }

  /// True when the file shows that a whole host is another machine, or takes it from a constant of
  /// another file. Whoever gave the host in a parameter or a setting chose the address.
  private static func isKnownRemote(_ host: [ExprSyntax], depth: Int = 0) -> Bool {
    guard depth < 5 else { return false }
    return choices(host).contains { value in
      if let literal = value.as(StringLiteralExprSyntax.self) {
        let (text, first) = url(literal)
        // A value with a scheme of its own is no host.
        let known = text.contains("://") ? nil : self.host(of: "http://\(text)")
        if known == String(SyntaxHelpers.hole), let first {
          return isKnownRemote([first], depth: depth + 1)
        }
        return known.map { !isLocal($0) } ?? false
      }
      guard let binding = Scopes.resolve(value, from: value) else {
        return Scopes.isTypeName(SyntaxHelpers.dottedChain(value))
      }
      let getter = binding.node.as(PatternBindingSyntax.self)?.accessorBlock
      let given = Scopes.values(of: SyntaxHelpers.calleeLeafName(value), binding)
      return (given + (getter.map { ends(Syntax($0)) } ?? []).map { [$0] }).contains {
        isKnownRemote($0, depth: depth + 1)
      }
    }
  }

  private static func checkPlainHTTP(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.stringLiterals(in: source.tree).compactMap { literal in
      let (text, first) = url(literal)
      let lower = text.lowercased()
      guard lower.hasPrefix("http://") || lower.hasPrefix("ws://"), let host = host(of: lower),
        !isLocal(host), !namespaceHosts.contains(host),
        !namespaces.contains(where: { lower.hasPrefix("http://\($0)") })
      else { return nil }
      if host == String(SyntaxHelpers.hole), !lower.contains("@"), let first,
        !isKnownRemote([first])
      {
        return nil
      }
      return source.report(
        at: literal,
        message:
          "cleartext `\(lower.hasPrefix("ws://") ? "ws://" : "http://")` URL to remote host; use https:// or wss://"
      )
    }
  }

  // MARK: - 9. safe-logs

  private static let logMethods: Set<String> = [
    "trace", "debug", "info", "notice", "warn", "warning", "error", "critical", "fault", "log",
  ]
  private static let loggerWords: Set<String> = ["log", "logger", "logging"]

  /// True for a log function of the project itself: `appLog("...")`, and `logError("...")`.
  private static func isOwnLog(_ call: FunctionCallExprSyntax) -> Bool {
    guard let name = call.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text else {
      return false
    }
    let words = Names.words(name)
    let isLog = words.last == "log" || (words[0] == "log" && logMethods.contains(words.last ?? ""))
    return isLog && words.count > 1
      && call.arguments.contains { $0.expression.is(StringLiteralExprSyntax.self) }
  }

  private static func isLogCall(_ call: FunctionCallExprSyntax) -> Bool {
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if leaf == "os_log" || leaf == "NSLog" || isOwnLog(call) { return true }
    guard logMethods.contains(leaf),
      let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
    else { return false }
    return !loggerWords.isDisjoint(with: SyntaxHelpers.chainWords(base))
  }

  /// True for `request.headers`, `request.body`, and `request.url` as a whole.
  private static func isWholeRequestPart(_ expr: ExprSyntax) -> Bool {
    SyntaxHelpers.nodes(MemberAccessExprSyntax.self, in: expr).contains { member in
      guard ["headers", "body", "uri", "url"].contains(member.declName.baseName.text),
        let base = member.base,
        ["request", "req"].contains(Names.words(SyntaxHelpers.calleeLeafName(base)).last ?? "")
      else { return false }
      // `request.body.count` and `request.headers[.contentType]` take one part of it.
      guard let parent = member.parent else { return true }
      return !parent.is(SubscriptCallExprSyntax.self)
        && (parent.as(MemberAccessExprSyntax.self).map {
          $0.declName.baseName.text == "description"
        } ?? true)
    }
  }

  private static func isSensitiveLogValue(_ expr: ExprSyntax) -> Bool {
    isWholeRequestPart(expr)
      || Flow.names(expr, throughCalls: true).contains {
        Names.isPersonal($0) || Names.isPasswordHash($0)
      }
  }

  private static func metadataLeaks(_ expr: ExprSyntax) -> Bool {
    guard let dictionary = expr.as(DictionaryExprSyntax.self),
      case .elements(let elements) = dictionary.content
    else { return isSensitiveLogValue(expr) }
    return elements.contains { element in
      let key = SyntaxHelpers.literalText(element.key) ?? ""
      let isKnown = Flow.names(element.value, throughCalls: true).isEmpty
      return (Names.isPersonal(key) && !isKnown) || isSensitiveLogValue(element.value)
    }
  }

  /// The first thing a log call gives away, or `nil`.
  private static func leak(_ call: FunctionCallExprSyntax, isAppleLogger: Bool) -> String? {
    let format = call.arguments.lazy.compactMap { SyntaxHelpers.literalText($0.expression) }.first
    let isFormat = SyntaxHelpers.calleeLeafName(call.calledExpression) == "os_log"
    for argument in call.arguments {
      if argument.label?.text == "metadata" {
        if metadataLeaks(argument.expression) {
          return
            "sensitive key or value logged in metadata; redact or omit secrets, personal data, and headers"
        }
        continue
      }
      guard let literal = argument.expression.as(StringLiteralExprSyntax.self) else {
        // `os_log` hides `%@` unless the format says `%{public}@`.
        let isHidden = isFormat && !(format?.contains("{public") ?? false)
        if !isHidden && isSensitiveLogValue(argument.expression) {
          return "sensitive secret, personal data, or request headers passed to logger"
        }
        continue
      }
      for segment in literal.segments {
        guard let interpolation = segment.as(ExpressionSegmentSyntax.self),
          let value = interpolation.expressions.first?.expression, isSensitiveLogValue(value)
        else { continue }
        let privacy = interpolation.expressions.first { $0.label?.text == "privacy" }?.expression
        if let privacy {
          if SyntaxHelpers.memberName(privacy) == "public" {
            return
              "os.Logger logs sensitive interpolation with `privacy: .public`; use `.private` or `.sensitive`"
          }
        } else if !isAppleLogger {
          return
            "unredacted secret, personal data, or request headers interpolated into log message"
        }
      }
    }
    return nil
  }

  private static func checkSafeLogs(_ source: SourceFile) -> [Report] {
    // os.Logger hides an interpolated string or object by default, and swift-log hides nothing.
    let isAppleLogger =
      !source.imports.isDisjoint(with: ["os", "os.log", "OSLog"])
      && !source.imports.contains("Logging")
    return SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      // `os_log` takes the message of a `Logger`. `NSLog` and a function of the project hide nothing.
      let hides =
        call.calledExpression.is(MemberAccessExprSyntax.self)
        || SyntaxHelpers.calleeLeafName(call.calledExpression) == "os_log"
      guard isLogCall(call), let message = leak(call, isAppleLogger: isAppleLogger && hides)
      else { return nil }
      return source.report(at: call, message: message)
    }
  }

  // MARK: - 10. secret-compare

  private static let confirmingWords: Set<String> = [
    "confirm", "confirmed", "confirmation", "repeat", "repeated", "again", "retype", "retyped",
    "reenter", "reentered", "verify",
  ]
  private static let secretCollections: Set<String> = [
    "keys", "tokens", "secrets", "passwords", "credentials",
  ]

  private static func secretNames(_ operands: [ExprSyntax]) -> [String] {
    operands.flatMap { operand in
      Flow.names(operand).filter {
        Names.isSecret($0) || Names.isPasswordHash($0) || isLoginCode($0)
      } + (holdsHMAC(operand) ? ["hmac"] : [])
    }
  }

  /// True for the text or the bytes of an HMAC, also under a name. The code that CryptoKit gives
  /// back compares itself in constant time.
  private static func holdsHMAC(_ operand: ExprSyntax) -> Bool {
    func isCode(_ expr: ExprSyntax) -> Bool {
      let call = SyntaxHelpers.unwrapEffects(expr).as(FunctionCallExprSyntax.self)
      return call.map { SyntaxHelpers.calleeLeafName($0.calledExpression) } == "authenticationCode"
    }
    let made = Scopes.resolve(operand, from: operand)?.value
    // `mac.count` gives nothing of the code away.
    guard let value = made ?? operand.as(FunctionCallExprSyntax.self).map(ExprSyntax.init),
      !isCode(value)
    else { return false }
    return SyntaxHelpers.functionCalls(in: value).contains { isCode(ExprSyntax($0)) }
      || SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: value).contains {
        Scopes.resolve(ExprSyntax($0), from: $0)?.value.map(isCode) ?? false
      }
  }

  private static let kindWords: Set<String> = ["kind", "spec", "syntax", "type"]

  /// True for a name declared as `TokenKind` or `TokenSpec`, which say what a token is.
  private static func isKind(_ operand: ExprSyntax) -> Bool {
    guard let type = Scopes.resolve(operand, from: operand)?.type else { return false }
    let words = SyntaxHelpers.typeNames(in: type).first.map(Names.words) ?? []
    return words.count > 1 && kindWords.contains(words.last ?? "")
  }

  /// True for what no caller has to guess: `nil`, `""`, `.comma`, `Token.comma`, `TokenKind(.comma)`,
  /// or a short word.
  private static func isPlain(_ operand: ExprSyntax, against secret: String) -> Bool {
    if operand.is(NilLiteralExprSyntax.self) || SyntaxHelpers.isImplicitMember(operand)
      || SyntaxHelpers.boolean(operand) != nil || operand.is(IntegerLiteralExprSyntax.self)
      // `case _ where isReady:` compares nothing.
      || operand.is(DiscardAssignmentExprSyntax.self) || isKind(operand)
    {
      return true
    }
    if let text = SyntaxHelpers.literalText(operand) { return text.count < 8 }
    let call = operand.as(FunctionCallExprSyntax.self)
    if let call,
      call.arguments.isEmpty
        || !call.arguments.allSatisfy({
          isPlain($0.expression, against: secret)
        })
    {
      return false
    }
    // `TokenKind(.comma)`, `TokenKind.keyword(.let)`, and `TokenKind.comma`
    let callee = call?.calledExpression
    guard let named = (callee ?? operand).as(MemberAccessExprSyntax.self)?.base ?? callee else {
      return false
    }
    let type = SyntaxHelpers.calleeLeafName(named)
    guard Scopes.isTypeName(type), let last = Names.words(type).last else { return false }
    // `TokenStore.load(.session)` gives back the secret itself, and so does `TokenStore.current`.
    return kindWords.contains(last) || (call == nil && last == Names.words(secret).last)
  }

  private static let numberTypes: Set<String> = [
    "Int", "Int8", "Int16", "Int32", "Int64", "Int128",
    "UInt", "UInt8", "UInt16", "UInt32", "UInt64", "UInt128", "UUID",
  ]

  /// True for `UInt64`, `Int?`, and `Foundation.UUID`, and not for `[UInt8]`.
  private static func isNumberType(_ type: TypeSyntax) -> Bool {
    if let optional = type.as(OptionalTypeSyntax.self) { return isNumberType(optional.wrappedType) }
    if let member = type.as(MemberTypeSyntax.self) {
      return ["Foundation", "Swift"].contains(member.baseType.trimmedDescription)
        && numberTypes.contains(member.name.text)
    }
    guard let named = type.as(IdentifierTypeSyntax.self) else { return false }
    return named.genericArgumentClause == nil && isNumberType(named.name.text, from: type)
  }

  private static func isNumberType(_ name: String, from node: some SyntaxProtocol) -> Bool {
    numberTypes.contains(name) && !FileIndex.of(node).renamed.contains(name)
  }

  /// The type of a value, when the file names one that isn't a generic parameter or an alias.
  private static func typeName(of binding: Scopes.Binding) -> String? {
    let made = binding.value?.as(FunctionCallExprSyntax.self)?.calledExpression
      .as(DeclReferenceExprSyntax.self)?.baseName.text
    let named = binding.type?.as(IdentifierTypeSyntax.self)
    guard let name = binding.type == nil ? made : named?.name.text, Scopes.isTypeName(name),
      !FileIndex.of(binding.node).renamed.contains(name)
    else { return nil }
    return name
  }

  /// Every declaration that `token`, `self.token`, or `pending.token` may stand for, or none when
  /// the file can't tell. Types that share a name, such as `Login.Body` and `Device.Body`, all count.
  private static func declarations(of expr: ExprSyntax) -> [Scopes.Binding] {
    let value = SyntaxHelpers.unwrapEffects(expr)
    let index = FileIndex.of(value)
    let around = Scopes.typeName(around: value)
    if let name = value.as(DeclReferenceExprSyntax.self)?.baseName.text {
      guard let found = Scopes.binding(of: name, from: value) else { return [] }
      switch found.origin {
      case .local, .parameter: return [found]
      case .member: return around.map { index.properties(name, of: $0) } ?? []
      // A type may have a property of this name in another file.
      case .global: return around == nil ? [found] : []
      }
    }
    guard let access = value.as(MemberAccessExprSyntax.self), let base = access.base else {
      return []
    }
    let types: [String?]
    switch base.as(DeclReferenceExprSyntax.self)?.baseName.text {
    case "self", "Self": types = [around]
    case let name? where Scopes.isTypeName(name):
      types = [index.renamed.contains(name) ? nil : name]
    default: types = declarations(of: base).map(typeName)
    }
    let found = types.map { type in
      type.map { index.properties(access.declName.baseName.text, of: $0) } ?? []
    }
    return found.contains(where: \.isEmpty) ? [] : found.flatMap(\.self)
  }

  /// True for a value that the file shows to be an integer or a `UUID`, such as a counter that tells
  /// an old task from a new one. Both compare as a whole, so the time says nothing about a prefix.
  private static func isNumber(_ operand: ExprSyntax, depth: Int = 0) -> Bool {
    let value = SyntaxHelpers.unwrapEffects(operand)
    guard depth < 4 else { return false }
    if value.is(IntegerLiteralExprSyntax.self) { return true }
    if let call = value.as(FunctionCallExprSyntax.self) {
      let callee = call.calledExpression
      // `UUID()`, or `UInt64.random(in: range)`
      let isRandom = SyntaxHelpers.memberName(callee) == "random"
      let type = isRandom ? callee.as(MemberAccessExprSyntax.self)?.base : callee
      let name = type?.as(DeclReferenceExprSyntax.self)?.baseName.text
      return name.map { isNumberType($0, from: value) } ?? false
    }
    let found = declarations(of: value)
    return !found.isEmpty
      && found.allSatisfy { binding in
        binding.type.map(isNumberType) ?? binding.value.map { isNumber($0, depth: depth + 1) }
          ?? false
      }
  }

  /// True for a new password that a form asks for twice.
  private static func isConfirmation(_ comparison: SyntaxHelpers.Comparison) -> Bool {
    let sides = [comparison.left, comparison.right].map { $0.flatMap { Flow.names($0) } }
    let words = sides.map { $0.flatMap(Names.words) }
    return words.allSatisfy { !Names.passwords.isDisjoint(with: $0) }
      && words.contains { !confirmingWords.isDisjoint(with: $0) }
  }

  /// True for `lhs.token == rhs.token` in an `==` of the type, which compares two values we hold.
  private static func isInEquals(_ node: some SyntaxProtocol) -> Bool {
    Scopes.handler(of: node).as(FunctionDeclSyntax.self)?.name.text == "=="
  }

  /// True for a set or the keys of a dictionary, which look up by hash.
  private static func isHashed(_ collection: ExprSyntax) -> Bool {
    if collection.as(MemberAccessExprSyntax.self)?.base != nil,
      SyntaxHelpers.memberName(collection) == "keys"
    {
      return true
    }
    guard let binding = Scopes.resolve(collection, from: collection) else { return false }
    let types = binding.type.map { SyntaxHelpers.typeNames(in: $0) } ?? []
    let made = binding.value?.as(FunctionCallExprSyntax.self).map {
      SyntaxHelpers.calleeLeafName($0.calledExpression)
    }
    return types.first == "Set" || made == "Set"
  }

  /// Frameworks of an app on somebody's own device, where nobody can time a comparison.
  private static let deviceFrameworks: Set<String> = [
    "SwiftUI", "UIKit", "AppKit", "WatchKit", "WidgetKit", "UserNotifications", "MediaPlayer",
    "ExpoModulesCore", "NitroModules", "React",
  ]

  private static func checkSecretCompare(_ source: SourceFile) -> [Report] {
    guard source.imports.isDisjoint(with: deviceFrameworks) || source.opensListener else {
      return []
    }
    var reports: [Report] = []
    for sequence in SyntaxHelpers.nodes(SequenceExprSyntax.self, in: source.tree) {
      for comparison in SyntaxHelpers.comparisons(in: Array(sequence.elements))
      where ["==", "!="].contains(comparison.operatorText) {
        let secrets = secretNames(comparison.left + comparison.right)
        guard let secret = secrets.first, !isConfirmation(comparison), !isInEquals(sequence),
          ![comparison.left, comparison.right].contains(where: {
            $0.count == 1
              && (isPlain(SyntaxHelpers.unwrapEffects($0[0]), against: secret) || isNumber($0[0]))
          })
        else { continue }
        reports.append(
          source.report(
            at: comparison.left[0],
            message:
              "secret compared with `\(comparison.operatorText)` (vulnerable to timing side-channels); use constant-time comparison"
          )
        )
      }
    }

    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      guard SyntaxHelpers.calleeLeafName(call.calledExpression) == "contains",
        let list = call.calledExpression.as(MemberAccessExprSyntax.self)?.base,
        secretCollections.contains(Names.words(SyntaxHelpers.calleeLeafName(list)).last ?? ""),
        let argument = call.arguments.first, argument.label == nil,
        !secretNames([argument.expression]).isEmpty, !isHashed(list),
        !isNumber(argument.expression)
      else { continue }
      reports.append(
        source.report(
          at: call,
          message:
            "secret looked up with `contains`, which stops at the first difference; compare hashes or use constant-time comparison"
        )
      )
    }

    for choice in SyntaxHelpers.nodes(SwitchExprSyntax.self, in: source.tree) {
      guard let secret = secretNames([choice.subject]).first, !isNumber(choice.subject) else {
        continue
      }
      let isCompared = SyntaxHelpers.nodes(
        ExpressionPatternSyntax.self, in: choice.cases,
        prune: {
          $0.is(CodeBlockItemListSyntax.self)
        }
      ).contains { !isPlain($0.expression, against: secret) }
      if isCompared {
        reports.append(
          source.report(
            at: choice,
            message:
              "secret compared by `switch` (vulnerable to timing side-channels); use constant-time comparison"
          )
        )
      }
    }
    return reports
  }

  // MARK: - 11. telemetry-keys

  private static let metricTypes: Set<String> = [
    "Counter", "FloatingPointCounter", "Meter", "Recorder", "Timer", "Gauge",
  ]

  /// True for the target of `=`. A read sends nothing.
  private static func isAssigned(_ access: SubscriptCallExprSyntax) -> Bool {
    for ancestor in SyntaxHelpers.ancestors(of: access) {
      if let sequence = ancestor.as(SequenceExprSyntax.self) {
        guard let target = SyntaxHelpers.assignment(sequence)?.target else { return false }
        return target.position <= access.position && access.endPosition <= target.endPosition
      }
      if ancestor.is(CodeBlockItemSyntax.self) { return false }
    }
    return false
  }

  private static func checkTelemetryKeys(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    func addAttribute(_ key: ExprSyntax?, at node: some SyntaxProtocol) {
      guard let key = SyntaxHelpers.literalText(key), Names.isPersonal(key) else { return }
      reports.append(
        source.report(
          at: node,
          message:
            "trace span attribute `\(key)` carries personal or secret data; omit PII from telemetry"
        )
      )
    }

    // `span.attributes["email"] = ...`
    for access in SyntaxHelpers.nodes(SubscriptCallExprSyntax.self, in: source.tree) {
      let words = SyntaxHelpers.chainWords(access.calledExpression)
      if words.contains("span"), words.last == "attributes", isAssigned(access) {
        addAttribute(access.arguments.first?.expression, at: access)
      }
    }

    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      if leaf == "setAttribute" || leaf == "addEvent" {
        let key = SyntaxHelpers.argument(call, "key", "name") ?? call.arguments.first
        addAttribute(key?.expression, at: call)
      }

      // `Counter(label: "requests", dimensions: [("user_id", id)])`
      guard metricTypes.contains(leaf) else { continue }
      if let dimensions = SyntaxHelpers.argument(call, "dimensions")?.expression {
        for literal in SyntaxHelpers.stringLiterals(in: dimensions) {
          let key = SyntaxHelpers.flatten(literal).text
          guard Names.isHighCardinality(key) else { continue }
          reports.append(
            source.report(
              at: literal,
              message:
                "metric dimension `\(key)` is high-cardinality or personal data; bound metric labels to small enums"
            )
          )
        }
      }
      if let label = SyntaxHelpers.argument(call, "label")?.expression
        .as(StringLiteralExprSyntax.self), SyntaxHelpers.hasInterpolation(label)
      {
        reports.append(
          source.report(
            at: label,
            message:
              "interpolated metric label creates unbounded metric series; use a static metric name"
          )
        )
      }
    }
    return reports
  }

  // MARK: - 12. test-clock

  private static let realClocks: Set<String> = ["ContinuousClock", "SuspendingClock"]

  private static func isRealSleep(_ call: FunctionCallExprSyntax) -> Bool {
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    if let clock = SyntaxHelpers.argument(call, "clock")?.expression {
      // `.continuous` is real too, and any other clock came from the test.
      return !realClocks.isDisjoint(with: SyntaxHelpers.referencedNames(in: clock))
        || SyntaxHelpers.memberName(clock) == "continuous"
    }
    let isRealClock =
      chain.hasSuffix(".sleep")
      && realClocks.contains { chain.hasPrefix("\($0)()") }
    return isRealClock || ["Task.sleep", "Thread.sleep"].contains(chain)
      || (["sleep", "usleep", "nanosleep"].contains(chain) && !isOwnMethod(call, chain))
      || chain.hasSuffix(".asyncAfter")
  }

  /// True for `sleep(until: t)` and for a `sleep` of the type around it. The one of C has no label.
  private static func isOwnMethod(_ call: FunctionCallExprSyntax, _ name: String) -> Bool {
    call.arguments.first?.label != nil
      || SyntaxHelpers.ancestors(of: call).contains {
        $0.as(MemberBlockItemListSyntax.self)?.contains {
          $0.decl.as(FunctionDeclSyntax.self)?.name.text == name
        } ?? false
      }
  }

  /// True for a sleep of no time, which only lets others run.
  private static func isNoWait(_ call: FunctionCallExprSyntax) -> Bool {
    guard let argument = call.arguments.first?.expression else { return false }
    // `.seconds(0)`, or `nanoseconds: 0`
    let count = argument.as(FunctionCallExprSyntax.self)?.arguments.first?.expression ?? argument
    return SyntaxHelpers.memberName(argument) == "zero" || count.trimmedDescription == "0"
  }

  private static let stubWords: Set<String> = ["fake", "fixture", "mock", "stub"]
  private static let handlerLabels: Set<String> = ["handler", "responder", "respond"]
  /// Labels of closures that a call runs before it returns.
  private static let runLabels: Set<String> = ["block", "body", "operation"]

  private static func isStubName(_ name: String) -> Bool {
    let words = Names.words(name)
    // `withMockServer { }` runs its closure as a part of the test.
    return !stubWords.isDisjoint(with: words) && !["run", "test", "with"].contains(words[0])
  }

  private static let secondsPerUnit: [String: Double] = [
    "seconds": 1, "minutes": 60, "forTimeInterval": 1, "nanoseconds": 1e-9,
  ]

  /// True for a sleep of a minute or more, which stands for something that never answers.
  private static func isHang(_ call: FunctionCallExprSyntax) -> Bool {
    guard let argument = call.arguments.first else { return false }
    // `.seconds(60)`, or `nanoseconds: 60_000_000_000`
    let length = argument.expression.as(FunctionCallExprSyntax.self)
    let unit =
      length.map { SyntaxHelpers.calleeLeafName($0.calledExpression) } ?? argument.label?.text
    let digits = (length?.arguments.first?.expression ?? argument.expression)
      .trimmedDescription.replacing("_", with: "")
    guard let count = Double(digits) else { return false }
    return count * (secondsPerUnit[unit ?? "seconds"] ?? 0) >= 60
  }

  /// True for a closure that a test hands over as a stub: `client.load = { }`, `MockServer { }`,
  /// and `handler: { }`. One that hangs may also be `loader: { }`, a variable, or a default argument.
  private static func isStub(_ closure: ClosureExprSyntax, hangs: Bool) -> Bool {
    guard let parent = closure.parent else { return false }
    if let elements = parent.as(ExprListSyntax.self), elements.count == 3,
      let target = elements.first?.as(MemberAccessExprSyntax.self)
    {
      // `self.work = { }` keeps a part of the test itself.
      return target.base?.trimmedDescription != "self"
    }
    if parent.is(InitializerClauseSyntax.self) {
      let binding = parent.parent?.as(PatternBindingSyntax.self)
      return hangs
        || binding.map { Scopes.names(in: $0.pattern).contains(where: isStubName) } ?? false
    }
    let label = parent.as(LabeledExprSyntax.self)?.label?.text
    guard
      let call = parent.as(FunctionCallExprSyntax.self)
        ?? parent.parent?.parent?.as(FunctionCallExprSyntax.self)
    else { return false }
    let callee = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if isStubName(callee) { return true }
    guard let label else { return false }
    return handlerLabels.contains(label)
      || (hangs && !runLabels.contains(label) && Names.words(callee)[0] != "with")
  }

  private static func isInStub(_ call: FunctionCallExprSyntax) -> Bool {
    let hangs = isHang(call)
    return SyntaxHelpers.ancestors(of: call).prefix { !$0.is(FunctionDeclSyntax.self) }.contains {
      $0.as(ClosureExprSyntax.self).map { isStub($0, hangs: hangs) } ?? false
    }
  }

  /// A statement that checks one thing.
  private struct Expectation {
    /// Both sides of an `==`, or the one value that has to hold.
    let sides: [ExprSyntax]
    /// True for `#expect(calls.isEmpty)`, `#expect(last == nil)` and their like. `!isLoading` and
    /// `isLoading == false` say that something ended, and a signal can say that too.
    let isNothing: Bool
    var text: String { sides.map(\.trimmedDescription).joined(separator: " == ") }

    init?(_ item: CodeBlockItemSyntax) {
      guard let expr = item.item.as(ExprSyntax.self).map(SyntaxHelpers.unwrapEffects) else {
        return nil
      }
      let macro = expr.as(MacroExpansionExprSyntax.self)
      let call = expr.as(FunctionCallExprSyntax.self)
      let name = call.map { SyntaxHelpers.calleeLeafName($0.calledExpression) } ?? ""
      guard
        macro.map({ assertionMacros.contains($0.macroName.text) }) ?? name.hasPrefix("XCTAssert")
      else { return nil }
      let values = (macro?.arguments ?? call?.arguments ?? []).map(\.expression)
      guard let first = values.first.map(SyntaxHelpers.unwrapEffects) else { return nil }
      let elements = first.as(SequenceExprSyntax.self).map { Array($0.elements) } ?? []
      if name == "XCTAssertEqual" {
        sides = values.prefix(2).map(SyntaxHelpers.unwrapEffects)
      } else if elements.count == 3, SyntaxHelpers.operatorText(elements[1]) == "==" {
        sides = [elements[0], elements[2]].map(SyntaxHelpers.unwrapEffects)
      } else {
        sides = [first]
      }
      isNothing =
        name == "XCTAssertNil" || sides.contains(where: CoreRules.isNothing)
        || (sides.count == 1 && name != "XCTAssertFalse"
          && SyntaxHelpers.memberName(first) == "isEmpty")
    }
  }

  /// True for `0`, `nil`, `[]`, and `""`.
  private static func isNothing(_ expr: ExprSyntax) -> Bool {
    ["0", "nil", "[]", "[:]", "\"\""].contains(expr.trimmedDescription)
  }

  /// `queue` of `queue.jobs.first(where: isOld)`, and `self.calls` of `self.calls.count`.
  private static func owner(_ expr: ExprSyntax) -> ExprSyntax {
    let root = Scopes.root(of: expr)
    if let call = root.as(FunctionCallExprSyntax.self) { return owner(call.calledExpression) }
    guard let access = root.as(MemberAccessExprSyntax.self), let base = access.base,
      base.trimmedDescription != "self"
    else { return root }
    return owner(base)
  }

  /// True when the checks after a sleep show that nothing came, or that nothing changed. No signal
  /// says so, and a test has to wait. One check for something that came needs no such wait.
  private static func showsNothing(after call: FunctionCallExprSyntax) -> Bool {
    guard
      let item = SyntaxHelpers.ancestors(of: call).lazy
        .compactMap({ $0.as(CodeBlockItemSyntax.self) }).first,
      let list = item.parent?.as(CodeBlockItemListSyntax.self)
    else { return false }

    // `let calls = seen()` looks, and a later statement checks.
    var looks: [String: ExprSyntax] = [:]
    var checks: [Expectation] = []
    for next in list.drop(while: { $0.id != item.id }).dropFirst() {
      if let binding = next.item.as(VariableDeclSyntax.self)?.bindings.first {
        looks[binding.pattern.trimmedDescription] = (binding.initializer?.value).map(
          SyntaxHelpers.unwrapEffects)
      } else if let check = Expectation(next) {
        checks.append(check)
      } else {
        break
      }
    }
    func looked(_ side: ExprSyntax) -> ExprSyntax { looks[side.trimmedDescription] ?? side }

    func isKnown(_ side: ExprSyntax) -> Bool {
      if SyntaxHelpers.isConstantLiteral(side) { return true }
      guard let name = side.as(DeclReferenceExprSyntax.self)?.baseName.text else { return false }
      return Scopes.binding(of: name, from: call).map { $0.isLet && $0.value != nil } ?? false
    }
    let before = list.prefix { $0.id != item.id }.last
    func isUnchanged(_ check: Expectation) -> Bool {
      if before.flatMap(Expectation.init)?.text == check.text { return true }
      guard let old = before?.item.as(VariableDeclSyntax.self)?.bindings.first,
        let value = old.initializer.map({ SyntaxHelpers.unwrapEffects($0.value) }),
        !SyntaxHelpers.isConstantLiteral(value), check.sides.count == 2
      else { return false }
      let texts = check.sides.map { looked($0).trimmedDescription }
      return Set(texts) == [old.pattern.trimmedDescription, value.trimmedDescription]
    }
    func isStillEmpty(_ check: Expectation) -> Bool {
      check.isNothing
        && check.sides.filter { !isNothing($0) }.allSatisfy { side in
          let owner = owner(looked(side))
          return !isKnown(side) && !isFilled(owner, before: call)
        }
    }
    return checks.contains { isUnchanged($0) || isStillEmpty($0) }
      && checks.allSatisfy { isUnchanged($0) || isStillEmpty($0) || $0.sides.allSatisfy(isKnown) }
  }

  /// True when the test itself started a value with something in it, or wrote to it or called it
  /// before a sleep: `queue.add(job)`. A closure that the test stores runs later.
  private static func isFilled(_ owner: ExprSyntax, before call: FunctionCallExprSyntax) -> Bool {
    if let value = Scopes.resolve(owner, from: call)?.value.map(SyntaxHelpers.unwrapEffects),
      !isNothing(value), !value.is(FunctionCallExprSyntax.self)
    {
      return true
    }
    guard
      let test = SyntaxHelpers.ancestors(of: call).first(where: { $0.is(FunctionDeclSyntax.self) })
    else { return false }
    let called = SyntaxHelpers.functionCalls(in: test).compactMap {
      $0.calledExpression.as(MemberAccessExprSyntax.self).map(ExprSyntax.init)
    }
    return (called + Scopes.writes(in: test).map(\.target)).contains { place in
      place.position < call.position
        && self.owner(place).trimmedDescription == owner.trimmedDescription
        && !SyntaxHelpers.ancestors(of: place).prefix { $0.id != test.id }.contains {
          $0.as(ClosureExprSyntax.self)?.parent.map {
            $0.is(InitializerClauseSyntax.self) || $0.is(ExprListSyntax.self)
          } ?? false
        }
    }
  }

  /// True in a loop that stops as soon as its condition is met, so it waits no longer than it must.
  private static func isInPollingLoop(_ call: FunctionCallExprSyntax) -> Bool {
    for ancestor in SyntaxHelpers.ancestors(of: call) {
      if ancestor.is(FunctionDeclSyntax.self) || ancestor.is(ClosureExprSyntax.self) {
        return false
      }
      guard let loop = PollingLoop(ancestor) else { continue }
      let leaves = SyntaxHelpers.nodes(
        Syntax.self, in: loop.body, prune: { $0.is(ClosureExprSyntax.self) }
      )
      .contains { $0.is(BreakStmtSyntax.self) || $0.is(ReturnStmtSyntax.self) }
      if leaves || loop.waits { return true }
    }
    return false
  }

  private static func checkTestClock(_ source: SourceFile) -> [Report] {
    guard !isIntegrationPath(source.projectPath) else { return [] }
    return SyntaxHelpers.functionCalls(in: source.tree)
      .filter {
        isRealSleep($0) && !isNoWait($0) && !isInPollingLoop($0) && !isInStub($0)
          && !showsNothing(after: $0)
      }
      .map {
        source.report(
          at: $0,
          message:
            "test waits on real wall-clock time; inject a `Clock` or await a deterministic event")
      }
  }

  // MARK: - 13. token-check

  private static let tokenWords: Set<String> = ["jwt", "key", "keys", "signer", "signers", "token"]

  /// True when the handler verifies the same token later: the claims only chose the key.
  private static func isVerifiedLater(_ call: FunctionCallExprSyntax) -> Bool {
    let tokens = Set(call.arguments.flatMap { Flow.names($0.expression) })
    return SyntaxHelpers.functionCalls(in: Scopes.handler(of: call)).contains { later in
      later.position > call.position
        && Names.words(SyntaxHelpers.calleeLeafName(later.calledExpression)).first == "verify"
        && later.arguments.contains { !tokens.isDisjoint(with: Flow.names($0.expression)) }
    }
  }

  private static func uncheckedToken(_ call: FunctionCallExprSyntax) -> String? {
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    let words = SyntaxHelpers.chainWords(call.calledExpression)
    if Names.words(SyntaxHelpers.calleeLeafName(call.calledExpression)).contains("unverified"),
      !tokenWords.isDisjoint(with: words), !isVerifiedLater(call)
    {
      return
        "JWT decoded without signature verification (`\(chain)`); verify signature and expiration first"
    }
    guard words.contains("jwt") else { return nil }
    for argument in call.arguments {
      let label = argument.label?.text.lowercased() ?? ""
      if label == "verify" || label == "verifysignature",
        SyntaxHelpers.boolean(argument.expression) == false
      {
        return "JWT signature verification disabled (`\(label): false`)"
      }
      let name =
        SyntaxHelpers.literalText(argument.expression)
        ?? SyntaxHelpers.memberName(argument.expression)
      if label == "alg" || label == "algorithm", name?.lowercased() == "none" {
        return "JWT uses insecure `none` algorithm; require a verified asymmetric or HMAC key"
      }
    }
    return nil
  }

  private struct Payload {
    var node: Syntax?
    var isDeclared = false
    var hasExpiration = false
  }

  /// Types that conform to `JWTPayload`, also through an extension, without an expiration.
  private static func endlessPayloads(_ source: SourceFile) -> [(name: String, node: Syntax)] {
    var payloads: [String: Payload] = [:]
    func add(
      _ name: String, _ node: Syntax, _ inheritance: InheritanceClauseSyntax?,
      _ block: MemberBlockSyntax, isDeclaration: Bool
    ) {
      var payload = payloads[name] ?? Payload()
      if inheritance.map({ SyntaxHelpers.typeNames(in: $0).contains("JWTPayload") }) ?? false {
        payload.node = payload.node ?? node
      }
      payload.isDeclared = payload.isDeclared || isDeclaration
      payload.hasExpiration =
        payload.hasExpiration
        || block.members.compactMap { $0.decl.as(VariableDeclSyntax.self) }.contains { variable in
          variable.bindings.contains { binding in
            let types = binding.typeAnnotation.map { SyntaxHelpers.typeNames(in: $0) } ?? []
            return types.contains("ExpirationClaim")
              || Scopes.names(in: binding.pattern).contains {
                ["exp", "expiration", "expiresAt"].contains($0)
              }
          }
        }
      payloads[name] = payload
    }
    for node in SyntaxHelpers.nodes(StructDeclSyntax.self, in: source.tree) {
      add(
        node.name.text, Syntax(node), node.inheritanceClause, node.memberBlock, isDeclaration: true)
    }
    for node in SyntaxHelpers.nodes(ClassDeclSyntax.self, in: source.tree) {
      add(
        node.name.text, Syntax(node), node.inheritanceClause, node.memberBlock, isDeclaration: true)
    }
    for node in SyntaxHelpers.nodes(ExtensionDeclSyntax.self, in: source.tree) {
      let name = SyntaxHelpers.typeNames(in: node.extendedType).first ?? ""
      add(name, Syntax(node), node.inheritanceClause, node.memberBlock, isDeclaration: false)
    }
    // Another file may declare the claims of a type that this one only extends.
    return payloads.compactMap { name, payload in
      payload.isDeclared && !payload.hasExpiration ? payload.node.map { (name, $0) } : nil
    }
  }

  private static func checkTokenCheck(_ source: SourceFile) -> [Report] {
    let calls = SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      uncheckedToken(call).map { source.report(at: call, message: $0) }
    }
    let payloads = endlessPayloads(source).map { name, node in
      source.report(
        at: node,
        message:
          "JWTPayload `\(name)` defines no expiration (`exp: ExpirationClaim`); tokens without `exp` never expire"
      )
    }
    return calls + payloads
  }

  // MARK: - 14. weak-crypto

  private static let weakHashes: Set<String> = [
    "CC_MD2", "CC_MD4", "CC_MD5", "CC_SHA1", "CC_MD5_Init", "CC_SHA1_Init", "kCCHmacAlgMD5",
  ]
  private static let weakCiphers: Set<String> = [
    "kCCAlgorithmDES", "kCCAlgorithm3DES", "kCCAlgorithmRC2", "kCCAlgorithmRC4",
  ]

  /// What a code opens: `resetCode`, `twoFactorCode`. A `statusCode` or a `zipCode` opens nothing.
  private static let loginCodes: Set<String> = [
    "2fa", "access", "activation", "auth", "authentication", "authorization", "backup", "confirm",
    "confirmation", "device", "email", "invitation", "login", "magiclink", "mfa", "oauth",
    "onetime", "otp", "pairing", "recovery", "reset", "security", "signin", "signup", "sms", "tfa",
    "totp", "twofa", "twofactor", "twostep", "verification", "verify",
  ]

  /// True for `otp`, `passcode` and `passwordResetCode`.
  private static func isLoginCode(_ name: String) -> Bool {
    let words = Names.words(name)
    guard ["code", "codes"].contains(words.last) else {
      return ["otp", "totp", "passcode"].contains(words.last)
    }
    let kind = words.dropLast()
    return kind.indices.contains { loginCodes.contains(kind[$0...].joined()) }
  }

  /// What a broken hash gives away or lets someone forge. A checksum, a cache key and a UUID of
  /// version 5 lose nothing. `no-weak-crypto` has the same words in TypeScript.
  private static let guardedWords: Set<String> = [
    "auth", "authenticate", "credential", "credentials", "csrf", "hmac", "invite", "license",
    "licensed", "nonce", "otp", "passcode", "passphrase", "passwd", "password", "pin", "pw", "pwd",
    "salt", "salted", "secret", "sign", "signature", "signed", "signer", "signing", "token",
  ]
  /// A bare `code` is source code as often, so a name beside it says what it opens.
  private static let accountWords: Set<String> = [
    "account", "email", "login", "phone", "sms", "verification",
  ]

  private static func guards(_ name: String) -> Bool {
    Names.isSecret(name) || Names.isPasswordHash(name) || isLoginCode(name)
      || name == "SymmetricKey" || !guardedWords.isDisjoint(with: Names.words(name))
  }

  /// The names in a node, and the keys: `"pin"` of `save(hash, for: "pin")`.
  private static func allNames(in node: some SyntaxProtocol) -> [String] {
    node.tokens(viewMode: .sourceAccurate).compactMap {
      switch $0.tokenKind {
      case .identifier(let name): name
      case .stringSegment(let text): text.contains(" ") ? nil : text
      default: nil
      }
    }
  }

  /// The names around a hash, or around a use of what holds one.
  private struct Surroundings {
    /// Every name in its statement and in what goes in.
    var names: [String] = []
    /// The parameters and the type of the code around it.
    var outer: [String] = []
    /// What the code that makes it is called, from the inside out.
    var makers: [String] = []
    /// The variable of its statement.
    var variable: PatternBindingSyntax?
    /// The innermost function or property that gives it back.
    var helper: Syntax?

    init(_ node: some SyntaxProtocol) {
      var isInside = true
      for ancestor in SyntaxHelpers.ancestors(of: node) {
        if isInside,
          ancestor.is(CodeBlockItemSyntax.self) || ancestor.is(MemberBlockItemSyntax.self)
            || ancestor.is(ConditionElementSyntax.self)
        {
          names += allNames(in: ancestor)
          isInside = false
        }
        if let function = ancestor.as(FunctionDeclSyntax.self) {
          isInside = false
          makers.append(function.name.text)
          outer += allNames(in: function.signature)
          if function.signature.returnClause != nil { helper = helper ?? ancestor }
        } else if let initializer = ancestor.as(InitializerDeclSyntax.self) {
          isInside = false
          outer += allNames(in: initializer.signature)
        } else if let closure = ancestor.as(ClosureExprSyntax.self) {
          outer += SyntaxHelpers.parameterNames(closure)
        } else if let binding = ancestor.as(PatternBindingSyntax.self) {
          makers += Scopes.names(in: binding.pattern)
          if binding.accessorBlock != nil
            || binding.initializer?.value.is(ClosureExprSyntax.self) ?? false
          {
            helper = helper ?? ancestor
          } else if isInside {
            variable = binding
          }
        } else if ancestor.asProtocol((any DeclGroupSyntax).self) != nil {
          outer += [Scopes.typeName(around: node)].compactMap(\.self)
          break
        }
      }
      // `let data = Data(form.password.utf8)` stands on the line before.
      var whole = Syntax(node)
      while let parent = whole.parent,
        parent.is(MemberAccessExprSyntax.self) || parent.is(FunctionCallExprSyntax.self)
      {
        whole = parent
      }
      names += Self.sources(of: whole)
    }

    /// The names in what the locals of a node were made from.
    private static func sources(of node: Syntax, depth: Int = 0) -> [String] {
      guard depth < 4 else { return [] }
      return SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: node).flatMap { name in
        guard !(name.parent?.as(MemberAccessExprSyntax.self)?.declName.id == name.id),
          let made = Scopes.binding(of: name.baseName.text, from: name), made.origin == .local,
          let value = made.value
        else { return [String]() }
        return SyntaxHelpers.referencedNames(in: value)
          + sources(of: Syntax(value), depth: depth + 1)
      }
    }

    /// Where the file uses the variable or the helper.
    func uses(in tree: SourceFileSyntax) -> [DeclReferenceExprSyntax] {
      let holders = [variable.map(Syntax.init), helper].compactMap(\.self)
      return holders.flatMap { holder in
        let function = holder.as(FunctionDeclSyntax.self)?.name.text
        let names =
          function.map { [$0] }
          ?? holder.as(PatternBindingSyntax.self).map { Scopes.names(in: $0.pattern) } ?? []
        return SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: tree).filter { use in
          guard names.contains(use.baseName.text),
            !SyntaxHelpers.ancestors(of: use).contains(where: { $0.id == holder.id })
          else { return false }
          if let made = Scopes.binding(of: use.baseName.text, from: use),
            !(use.parent?.as(MemberAccessExprSyntax.self)?.declName.id == use.id)
          {
            return made.node.id == holder.id
          }
          // `user.hash` isn't the function `hash(text)`.
          let access = use.parent?.as(MemberAccessExprSyntax.self).map(Syntax.init)
          let callee = (access ?? Syntax(use)).parent?.as(FunctionCallExprSyntax.self)
          let isCalled =
            callee?.calledExpression.id == (access ?? Syntax(use)).as(ExprSyntax.self)?.id
          return holder.id != variable.map(Syntax.init)?.id && (function == nil || isCalled)
        }
      }
    }
  }

  /// True when a name says that a hash guards something: around it, or where the file uses the
  /// variable or the helper that holds it.
  private static func isGuard(_ node: some SyntaxProtocol, in source: SourceFile) -> Bool {
    let own = Surroundings(node)
    let all = [own] + own.uses(in: source.tree).map { Surroundings($0) }
    let makers = all.flatMap(\.makers)
    let names = own.outer + makers + all.flatMap(\.names)
    // `let sessionID = ` is what the hash makes, and a `URLSession` sends something.
    return names.contains(where: guards)
      || makers.map(Names.words).contains { $0.contains("session") && !$0.contains("url") }
      || (names.contains("code")
        && names.contains { !accountWords.isDisjoint(with: Names.words($0)) })
  }

  private static func checkWeakCrypto(_ source: SourceFile) -> [Report] {
    func hash(_ node: some SyntaxProtocol, _ name: String) -> Report? {
      let isHMAC = SyntaxHelpers.ancestors(of: node).prefix { !$0.is(CodeBlockItemSyntax.self) }
        .contains {
          $0.as(GenericSpecializationExprSyntax.self)?.expression.trimmedDescription == "HMAC"
        }
      // A SHA-1 inside an HMAC isn't broken, and one-time codes and OAuth 1 ask for it.
      guard isHMAC ? name.hasSuffix("MD5") : isGuard(node, in: source) else { return nil }
      return source.report(
        at: node,
        message: "`\(name)` uses a broken hash algorithm; use SHA256, SHA512, or HMAC<SHA256>")
    }

    // `Crypto.Insecure.MD5` as a value, and as a type in `HMAC<Insecure.MD5>` or a `typealias`.
    let values = SyntaxHelpers.nodes(MemberAccessExprSyntax.self, in: source.tree).compactMap {
      member -> Report? in
      let name = member.declName.baseName.text
      let owner = member.base.map(SyntaxHelpers.calleeLeafName) ?? ""
      let isWeak =
        (owner == "Insecure" && ["MD5", "SHA1"].contains(name))
        || (owner == "CryptoAlgorithm" && ["md5", "sha1"].contains(name))
      return isWeak ? hash(member, "\(owner).\(name)") : nil
    }
    let types = SyntaxHelpers.nodes(MemberTypeSyntax.self, in: source.tree).compactMap {
      member -> Report? in
      guard ["MD5", "SHA1"].contains(member.name.text),
        SyntaxHelpers.typeNames(in: member.baseType).first == "Insecure"
      else { return nil }
      return hash(member, "Insecure.\(member.name.text)")
    }
    let functions = SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: source.tree).compactMap {
      reference -> Report? in
      let name = reference.baseName.text
      if weakHashes.contains(name) { return hash(reference, name) }
      guard weakCiphers.contains(name) else { return nil }
      return source.report(
        at: reference, message: "`\(name)` is a broken cipher; use AES.GCM or ChaChaPoly")
    }
    return values + types + functions
  }

  // MARK: - 15. bounded-read

  /// Modules of Vapor, whose `body.collect()` stops at 16 KB unless the app or the route says more.
  private static let vaporModules: Set<String> = ["Vapor", "VaporTesting", "XCTVapor"]

  /// True for `nil`, `.max`, `Int.max`, `.unlimited`, and a constant that holds one of them.
  private static func isUnbounded(_ limit: ExprSyntax, depth: Int = 0) -> Bool {
    if limit.is(NilLiteralExprSyntax.self)
      || ["max", "unlimited"].contains(SyntaxHelpers.memberName(limit))
    {
      return true
    }
    guard depth < 4, let value = Scopes.resolve(limit, from: limit)?.value else { return false }
    return isUnbounded(value, depth: depth + 1)
  }

  private static func checkBoundedRead(_ source: SourceFile) -> [Report] {
    SyntaxHelpers.functionCalls(in: source.tree).compactMap { call in
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)

      if leaf == "collect", SyntaxHelpers.chainWords(call.calledExpression).contains("body") {
        guard let limit = SyntaxHelpers.argument(call, "upTo", "max")?.expression else {
          if !source.imports.isDisjoint(with: vaporModules) { return nil }
          return source.report(
            at: call,
            message:
              "HTTP request body collected with no size limit; pass an explicit `upTo:` byte cap")
        }
        guard isUnbounded(limit) else { return nil }
        return source.report(
          at: call,
          message:
            "HTTP request body collected with unbounded limit `\(SyntaxHelpers.text(limit))`; pass an explicit byte cap"
        )
      }

      guard ["decompressed", "decompress", "gunzip", "gunzipped", "inflate"].contains(leaf) else {
        return nil
      }
      // `inflate(&stream, Z_NO_FLUSH)` of zlib fills the buffer that the caller gives it.
      let flush = call.arguments.last?.expression.as(DeclReferenceExprSyntax.self)?.baseName.text
      if leaf == "inflate", call.arguments.count == 2, flush?.hasPrefix("Z_") ?? false {
        return nil
      }
      let hasLimit = call.arguments.contains { argument in
        let words = Names.words(argument.label?.text ?? "")
        return words.contains("max") || words.contains("limit") || words == ["up", "to"]
      }
      if hasLimit { return nil }
      return source.report(
        at: call,
        message:
          "decompression call `\(leaf)` has no output size limit; enforce a maximum unpacked byte count"
      )
    }
  }
}
