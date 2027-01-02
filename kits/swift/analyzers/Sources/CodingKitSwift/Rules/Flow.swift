import SwiftSyntax

/// Answers what an expression passes on, and whether the code checked it first.
enum Flow {
  // MARK: - Which names an expression passes on

  /// Members that give the same data back in another form.
  private static let sameData: Set<String> = [
    "utf8", "utf16", "unicodeScalars", "data", "bytes", "rawValue", "value", "wrappedValue",
    "stringValue", "description", "debugDescription", "first", "last", "absoluteString",
  ]
  private static let conversions: Set<String> = [
    "String", "Substring", "Data", "NSString", "NSData", "Array", "ContiguousArray", "Optional",
    "string", "stringConvertible", "array", "data", "lowercased", "uppercased",
    "trimmingCharacters", "base64EncodedString", "base64EncodedData", "hexEncodedString", "joined",
    "prefix", "suffix", "dropFirst", "dropLast", "replacingOccurrences", "appending", "URL", "URI",
  ]
  /// A call named with one of these answers about its input and doesn't give it back.
  private static let hidingWords: Set<String> = [
    "mask", "masked", "redact", "redacted", "hash", "hashed", "hmac", "digest", "fingerprint",
    "sha256", "sha384", "sha512", "encrypt", "encrypted", "seal", "obfuscate", "anonymize",
    "anonymized", "scrub", "sanitize", "count", "length", "is", "has", "validate", "verify",
    "check",
    "derive", "pbkdf2", "argon2", "bcrypt", "scrypt",
  ]
  private static let keyLabels: Set<String> = ["name", "forKey", "key", "named", "at"]
  private static let lookups: Set<String> = ["first", "get", "value", "field", "header"]

  /// The names whose values an expression gives back: `["email"]` for `Data(user.email.utf8)`,
  /// `["x-api-key"]` for `headers["x-api-key"]`, and none for `token.count` or `mask(token)`.
  ///
  /// `throughCalls` also follows the arguments of a call that the name doesn't explain.
  static func names(_ expr: ExprSyntax, throughCalls: Bool = false) -> [String] {
    func follow(_ inner: ExprSyntax) -> [String] { names(inner, throughCalls: throughCalls) }

    let node = SyntaxHelpers.unwrapEffects(expr)
    if let reference = node.as(DeclReferenceExprSyntax.self) {
      return [reference.baseName.text]
    }
    if let member = node.as(MemberAccessExprSyntax.self) {
      guard let base = member.base else { return [] }
      let name = member.declName.baseName.text
      return sameData.contains(name) ? follow(base) : [name]
    }
    if let optional = node.as(OptionalChainingExprSyntax.self) {
      return follow(optional.expression)
    }
    if let force = node.as(ForceUnwrapExprSyntax.self) { return follow(force.expression) }
    if let inout_ = node.as(InOutExprSyntax.self) { return follow(inout_.expression) }
    if let sub = node.as(SubscriptCallExprSyntax.self) {
      let keys = sub.arguments.compactMap(keyName)
      return keys.isEmpty ? follow(sub.calledExpression) : keys
    }
    if let call = node.as(FunctionCallExprSyntax.self) {
      return names(ofCall: call, throughCalls: throughCalls)
    }
    if let literal = node.as(StringLiteralExprSyntax.self) {
      return SyntaxHelpers.flatten(literal).holes.flatMap(follow)
    }
    if let sequence = node.as(SequenceExprSyntax.self) {
      if SyntaxHelpers.isBoolean(node) { return [] }
      let elements = Array(sequence.elements)
      guard let at = elements.firstIndex(where: { $0.is(UnresolvedTernaryExprSyntax.self) }) else {
        return elements.flatMap(follow)
      }
      let then = elements[at].as(UnresolvedTernaryExprSyntax.self).map { [$0.thenExpression] } ?? []
      return (then + elements[(at + 1)...]).flatMap(follow)
    }
    if let array = node.as(ArrayExprSyntax.self) {
      return array.elements.flatMap { follow($0.expression) }
    }
    if let dictionary = node.as(DictionaryExprSyntax.self),
      case .elements(let elements) = dictionary.content
    {
      return elements.flatMap { follow($0.value) }
    }
    return []
  }

  private static func names(ofCall call: FunctionCallExprSyntax, throughCalls: Bool) -> [String] {
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if conversions.contains(leaf) {
      let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
      return ([base].compactMap(\.self) + call.arguments.map(\.expression)).flatMap {
        names($0, throughCalls: throughCalls)
      }
    }
    let keys = call.arguments.filter {
      $0.label.map { keyLabels.contains($0.text) } ?? lookups.contains(leaf)
    }.compactMap(keyName)
    if !keys.isEmpty { return keys }
    guard throughCalls, !hides(call) else { return [] }
    return call.arguments.flatMap { names($0.expression, throughCalls: true) }
  }

  static func hides(_ call: FunctionCallExprSyntax) -> Bool {
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    return !hidingWords.isDisjoint(with: Names.words(leaf))
  }

  /// The key of `headers["x-api-key"]`, `headers[.authorization]`, or `first(name: "origin")`.
  private static func keyName(_ argument: LabeledExprSyntax) -> String? {
    SyntaxHelpers.literalText(argument.expression)
      ?? (SyntaxHelpers.isImplicitMember(argument.expression)
        ? SyntaxHelpers.memberName(argument.expression) : nil)
  }

  // MARK: - Request parts

  private static let requestWords: Set<String> = [
    "request", "req", "response", "context", "ctx", "input", "query", "params", "parameters",
  ]
  private static let settingWords: Set<String> = [
    "config", "configuration", "settings", "environment", "env", "constants",
  ]

  static func isFromRequest(_ expr: ExprSyntax) -> Bool {
    !requestWords.isDisjoint(with: SyntaxHelpers.chainWords(expr))
  }

  /// True when an expression reads the named header, directly or through a local that no check cleared.
  static func readsHeader(_ expr: ExprSyntax, named wanted: Set<String>) -> Bool {
    var seen: Set<Variable> = []
    return readsHeader(expr, named: wanted, seen: &seen)
  }

  /// True for `headers["x-api-key"]` or `headers.first(name: "origin")` itself.
  static func isHeaderRead(_ expr: ExprSyntax, named wanted: Set<String>) -> Bool {
    let arguments =
      expr.as(SubscriptCallExprSyntax.self).map { ($0.calledExpression, $0.arguments) }
      ?? expr.as(FunctionCallExprSyntax.self).map { ($0.calledExpression, $0.arguments) }
    guard let (target, keys) = arguments,
      SyntaxHelpers.chainWords(target).contains("headers")
    else { return false }
    return keys.compactMap(keyName).contains { wanted.contains($0.lowercased()) }
  }

  private static func readsHeader(
    _ expr: ExprSyntax, named wanted: Set<String>, seen: inout Set<Variable>
  ) -> Bool {
    let reads = SyntaxHelpers.nodes(ExprSyntax.self, in: expr).contains {
      isHeaderRead($0, named: wanted)
    }
    if reads { return true }
    for reference in SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: expr) {
      let name = reference.baseName.text
      guard let binding = Scopes.binding(of: name, from: reference),
        seen.insert(Variable(binding, name)).inserted
      else { continue }
      for value in Scopes.values(of: name, binding).joined()
      where readsHeader(value, named: wanted, seen: &seen) && !isChecked(value, before: value) {
        return true
      }
    }
    return false
  }

  // MARK: - Our own values

  private typealias Variable = FileIndex.Variable

  /// What one question about ownership found out so far.
  private struct Ownership {
    /// True when a value also counts once a check let it through.
    let countsChecks: Bool
    /// A variable that is still open counts as ours, so that `x = x + "a"` adds nothing.
    var known: [Variable: Bool] = [:]
    /// How many variables the search follows right now. A longer chain would exhaust the stack.
    var depth = 0
    static let deepest = 200
  }

  /// True when the file or its settings decide a value, or a check clears each part that a caller
  /// decides at the place where it comes in.
  static func isOwn(_ expr: ExprSyntax, from node: some SyntaxProtocol) -> Bool {
    var state = Ownership(countsChecks: true)
    return isOwn(expr, from: Syntax(node), &state)
  }

  /// True when no caller decides any part, whatever a check says.
  private static func isOursAlone(_ elements: [ExprSyntax]) -> Bool {
    guard let first = elements.first else { return true }
    let index = FileIndex.of(first)
    var state = Ownership(countsChecks: false, known: index.isOurs)
    let isOurs = isOwn(elements, &state)
    // An answer `true` may rest on a variable that turned out not to be ours.
    index.isOurs =
      isOurs ? state.known : state.known.filter { !$0.value || index.isOurs[$0.key] == true }
    return isOurs
  }

  private static func isOwn(_ expr: ExprSyntax, from node: Syntax, _ state: inout Ownership) -> Bool
  {
    func own(_ inner: ExprSyntax) -> Bool { isOwn(inner, from: node, &state) }

    let value = SyntaxHelpers.unwrapEffects(expr)
    if SyntaxHelpers.isConstantLiteral(value) { return true }
    if let reference = value.as(DeclReferenceExprSyntax.self) {
      let name = reference.baseName.text
      if Scopes.isTypeName(name) || name == "self" { return true }
      return isOwnName(name, Scopes.binding(of: name, from: node), from: node, &state)
    }
    if let member = value.as(MemberAccessExprSyntax.self) {
      guard let base = member.base else { return true }
      let name = member.declName.baseName.text
      if let holder = base.as(DeclReferenceExprSyntax.self)?.baseName.text,
        holder == "self" || Scopes.isTypeName(holder)
      {
        return isOwnName(name, Scopes.resolve(value, from: node), from: node, &state)
      }
      return requestWords.isDisjoint(with: Names.words(name)) && own(base)
    }
    if let optional = value.as(OptionalChainingExprSyntax.self) { return own(optional.expression) }
    if let force = value.as(ForceUnwrapExprSyntax.self) { return own(force.expression) }
    if let sub = value.as(SubscriptCallExprSyntax.self) { return own(sub.calledExpression) }
    if let call = value.as(FunctionCallExprSyntax.self) {
      // `bundle.url(forResource:)` finds a file that is signed with the app.
      if SyntaxHelpers.argument(call, "forResource") != nil { return true }
      let depth = state.depth
      if isTrusting(call),
        FileIndex.of(call).helpers(for: call).allSatisfy({ givesOwn($0, depth: depth) })
      {
        return true
      }
      let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
      // `allowed.first(where: { $0 == next })` gives back one of ours, whatever the closure reads.
      let picks = picking.contains(SyntaxHelpers.calleeLeafName(call.calledExpression))
      return (base.map(own) ?? true)
        && call.arguments.allSatisfy {
          (picks && $0.expression.is(ClosureExprSyntax.self)) || own($0.expression)
        }
    }
    if let results = results(of: value) {
      return results.allSatisfy { isOwn([$0], &state) }
    }
    if let literal = value.as(StringLiteralExprSyntax.self) {
      return SyntaxHelpers.flatten(literal).holes.allSatisfy(own)
    }
    if let array = value.as(ArrayExprSyntax.self) {
      return array.elements.allSatisfy { own($0.expression) }
    }
    if let dictionary = value.as(DictionaryExprSyntax.self) {
      guard case .elements(let elements) = dictionary.content else { return true }
      return elements.allSatisfy { own($0.value) }
    }
    if let sequence = value.as(SequenceExprSyntax.self) {
      return isOwn(Array(sequence.elements), &state)
    }
    return false
  }

  /// Methods that give back elements of their own collection.
  private static let picking: Set<String> = [
    "first", "last", "min", "max", "filter", "sorted", "prefix", "drop",
  ]

  /// What the branches of an `if` or `switch` expression give back. One that throws gives nothing.
  private static func results(of expr: ExprSyntax) -> [ExprSyntax]? {
    var blocks: [CodeBlockItemListSyntax] = []
    if let branch = expr.as(IfExprSyntax.self) {
      blocks.append(branch.body.statements)
      switch branch.elseBody {
      case .codeBlock(let block): blocks.append(block.statements)
      case .ifExpr(let next):
        return results(of: branch.body.statements) + (results(of: ExprSyntax(next)) ?? [])
      case nil: break
      }
    } else if let choice = expr.as(SwitchExprSyntax.self) {
      blocks = choice.cases.compactMap { $0.as(SwitchCaseSyntax.self)?.statements }
    } else {
      return nil
    }
    return blocks.flatMap(results(of:))
  }

  private static func results(of block: CodeBlockItemListSyntax) -> [ExprSyntax] {
    guard let item = block.last?.item,
      let value = item.as(ExprSyntax.self) ?? item.as(ExpressionStmtSyntax.self)?.expression
    else { return [] }
    return results(of: value) ?? [value]
  }

  /// True for a name whose every value is ours. The variable of another file still gets the values
  /// that this one writes.
  private static func isOwnName(
    _ name: String, _ binding: Scopes.Binding?, from node: Syntax, _ state: inout Ownership
  ) -> Bool {
    let words = Names.words(name)
    if !settingWords.isDisjoint(with: words) { return true }
    if let binding { return isOwnVariable(name, binding, &state) }
    return requestWords.isDisjoint(with: words)
      && !FileIndex.of(node).writesElsewhere(to: name).contains {
        $0.values.joined().contains { readsRequest($0) }
      }
  }

  /// Looks at each part of an unfolded sequence, or at the only one.
  private static func isOwn(_ elements: [ExprSyntax], _ state: inout Ownership) -> Bool {
    func passes(_ part: ExprSyntax) -> Bool {
      isOwn(part, from: Syntax(part), &state)
        || (state.countsChecks && isChecked(part, before: part))
    }
    let ternary = elements.firstIndex { $0.is(UnresolvedTernaryExprSyntax.self) }
    return elements.enumerated().allSatisfy { index, part in
      if let ternary = part.as(UnresolvedTernaryExprSyntax.self) {
        return passes(ternary.thenExpression)
      }
      return SyntaxHelpers.operatorText(part) != nil || part.is(TypeExprSyntax.self)
        || part.is(UnresolvedAsExprSyntax.self) || index < ternary ?? 0 || passes(part)
    }
  }

  /// True when every value that a variable gets is ours, and not only the first one.
  private static func isOwnVariable(
    _ name: String, _ binding: Scopes.Binding, _ state: inout Ownership
  ) -> Bool {
    let variable = Variable(binding, name)
    if let known = state.known[variable] { return known }
    guard state.depth < Ownership.deepest else { return false }
    state.depth += 1
    defer { state.depth -= 1 }
    state.known[variable] = true
    let isOwned: Bool
    if binding.origin == .member {
      // Whoever makes the object sets it up, and only a request that it reads later is a caller.
      let countsChecks = state.countsChecks
      let isSetUp =
        binding.value.map { isOwn([$0], &state) }
        ?? requestWords.isDisjoint(with: Names.words(name))
      isOwned =
        isSetUp
        && !Scopes.writes(to: name, binding).contains { write in
          !Scopes.handler(of: write.node).is(InitializerDeclSyntax.self)
            && write.values.joined().contains {
              readsRequest($0) && !(countsChecks && isChecked($0, before: $0))
            }
        }
    } else if let elements = binding.elements {
      isOwned = isOwn([elements], &state)
    } else {
      let values = Scopes.values(of: name, binding)
      isOwned = !values.isEmpty && values.allSatisfy { isOwn($0, &state) }
    }
    state.known[variable] = isOwned
    return isOwned
  }

  private static func readsRequest(_ expr: ExprSyntax, depth: Int = 0) -> Bool {
    SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: expr).contains { reference in
      let name = reference.baseName.text
      if !requestWords.isDisjoint(with: Names.words(name)) { return true }
      guard depth < 4, let value = Scopes.binding(of: name, from: reference)?.value else {
        return false
      }
      return readsRequest(value, depth: depth + 1)
    }
  }

  // MARK: - Checks

  private static let trustWords: Set<String> = [
    "allowed", "safe", "valid", "validate", "validated", "trusted", "known", "local", "permitted",
    "allowlisted",
  ]

  private static func isTrusting(_ call: FunctionCallExprSyntax) -> Bool {
    let words = Names.words(SyntaxHelpers.calleeLeafName(call.calledExpression))
    return !trustWords.isDisjoint(with: words)
  }

  /// What a condition proves about a value on the path to the code after it.
  struct Facts: OptionSet {
    let rawValue: Int
    static let startsWithSlash = Facts(rawValue: 1)
    static let noDoubleSlash = Facts(rawValue: 2)
    static let noBackslash = Facts(rawValue: 4)
    static let noControls = Facts(rawValue: 8)
    /// A path needs all four to stay on this site: a browser reads `/\evil.example` as
    /// `//evil.example`, and drops a tab between two slashes. A value from a list of ours has them.
    static let allowed: Facts = [.startsWithSlash, .noDoubleSlash, .noBackslash, .noControls]

    var isEnough: Bool { contains(.allowed) }
  }

  /// True when code that runs before `sink` compared `value` with a list or a value of ours.
  ///
  /// Walks back from the sink. `subject` holds the names that stand for the value at each step: a
  /// write or a declaration that the walk passes takes its name out, and with it every older check.
  static func isChecked(_ value: ExprSyntax, before sink: some SyntaxProtocol) -> Bool {
    facts(about: keys(value, from: Syntax(sink)), before: Syntax(sink)).isEnough
  }

  private static func facts(about names: Set<String>, before sink: Syntax) -> Facts {
    var subject = names
    var facts: Facts = []
    var child = sink

    while !subject.isEmpty, let parent = child.parent {
      if let list = parent.as(CodeBlockItemListSyntax.self) {
        // What a file runs says nothing about a call of its functions.
        let isDeclared = child.as(CodeBlockItemSyntax.self)?.item.is(DeclSyntax.self) ?? false
        if isDeclared, list.parent?.is(SourceFileSyntax.self) ?? false { return facts }
        for item in list.prefix(while: { $0.id != child.id }).reversed() {
          stepBack(over: item, &subject, &facts)
        }
      } else if let list = parent.as(ConditionElementListSyntax.self) {
        facts.formUnion(proven(by: Array(list.prefix { $0.id != child.id }), &subject))
      } else if let branch = parent.as(IfExprSyntax.self), child.id != branch.conditions.id {
        if child.id == branch.body.id {
          facts.formUnion(proven(by: Array(branch.conditions), &subject))
        } else {
          facts.formUnion(refuted(branch.conditions, about: subject))
        }
      } else if let branch = parent.as(SwitchCaseSyntax.self) {
        facts.formUnion(answered(by: branch, about: subject))
        facts.formUnion(proven(by: branch, &subject))
      } else if parent.is(UnresolvedTernaryExprSyntax.self),
        let sequence = parent.parent?.parent?.as(SequenceExprSyntax.self)
      {
        // `allowed.contains(next) ? next : "/"`
        let before = sequence.elements.prefix { $0.id != parent.as(ExprSyntax.self)?.id }
        if let condition = SyntaxHelpers.split(Array(before), at: ["="]).last {
          facts.formUnion(factsOf(condition, holds: true, about: subject))
        }
      } else {
        enter(parent, from: child, &subject, &facts)
      }
      if facts.isEnough { return facts }
      child = parent
    }
    return facts
  }

  // MARK: - Helpers of the file

  /// What a call named for a check proves when it answers `true`, or when it doesn't throw.
  ///
  /// A helper of the file counts as if its body stood at the call. When the body is in another file,
  /// only the name is there to read.
  private static func trusted(
    _ call: FunctionCallExprSyntax, answers: Bool, about subject: Set<String>
  ) -> Facts {
    let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
    let given = call.arguments.map(\.expression) + [base].compactMap(\.self)
    guard isTrusting(call), given.contains(where: { isSubject($0, subject) }) else { return [] }
    return FileIndex.of(call).helpers(for: call).reduce(.allowed) { facts, helper in
      var names = zip(helper.names, call.arguments).filter { isSubject($1.expression, subject) }
        .map(\.0)
      if let base, isSubject(base, subject) { names.append("self") }
      return facts.intersection(
        names.reduce([]) { $0.union(proof(of: helper, answers: answers, about: $1)) })
    }
  }

  /// What the body of a helper proves about one of its names, on every way to its answer.
  private static func proof(of helper: FileIndex.Helper, answers: Bool, about name: String) -> Facts
  {
    let index = FileIndex.of(helper.body)
    let question = FileIndex.Question(helper: helper.body.id, name: name, answers: answers)
    if let known = index.proofs[question] { return known }
    // A helper that asks itself proves nothing by that.
    index.proofs[question] = []

    var ways: [Facts]
    if answers {
      ways = results(of: helper).filter { SyntaxHelpers.boolean($0) != false }.map {
        facts(about: [name], before: Syntax($0))
          .union(factsOf($0, holds: true, about: [name]))
      }
    } else {
      // Whoever ignores the answer only knows that nothing was thrown.
      ways = helper.returns.map { facts(about: [name], before: Syntax($0)) }
      var subject: Set = [name]
      var atEnd: Facts = []
      for item in helper.body.reversed() { stepBack(over: item, &subject, &atEnd) }
      if !(helper.body.last?.item.is(ReturnStmtSyntax.self) ?? false) { ways.append(atEnd) }
    }
    let proven: Facts = ways.isEmpty ? [] : ways.reduce(.allowed) { $0.intersection($1) }
    index.proofs[question] = proven
    return proven
  }

  /// True when a helper gives back only values of ours, and values that it checked.
  private static func givesOwn(_ helper: FileIndex.Helper, depth: Int) -> Bool {
    let index = FileIndex.of(helper.body)
    if let known = index.givesOwn[helper.body.id] { return known }
    index.givesOwn[helper.body.id] = false
    guard depth < Ownership.deepest else { return false }
    var state = Ownership(countsChecks: true, depth: depth + 1)
    let results = results(of: helper)
    let isOwned =
      !results.isEmpty
      && results.allSatisfy { result in
        // The `self` of `extension String` is the value before the dot.
        let text = SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: result).first {
          $0.baseName.tokenKind == .keyword(.self)
            && !($0.parent?.is(MemberAccessExprSyntax.self) ?? false)
        }.map(ExprSyntax.init)
        return isOwn([result], &state) && text.map { isChecked($0, before: $0) } ?? true
      }
    index.givesOwn[helper.body.id] = isOwned
    return isOwned
  }

  /// Everything that a helper gives back.
  private static func results(of helper: FileIndex.Helper) -> [ExprSyntax] {
    helper.returns.compactMap(\.expression).flatMap { results(of: $0) ?? [$0] }
      + (helper.body.count == 1 ? results(of: helper.body) : [])
  }

  /// Leaves the body of a loop, a closure, or a function, whose names mean nothing outside.
  private static func enter(
    _ parent: Syntax, from child: Syntax, _ subject: inout Set<String>, _ facts: inout Facts
  ) {
    if let loop = parent.as(ForStmtSyntax.self), child.id == loop.body.id {
      subject.subtract(Scopes.names(in: loop.pattern))
    } else if let loop = parent.as(WhileStmtSyntax.self), child.id == loop.body.id {
      facts.formUnion(proven(by: Array(loop.conditions), &subject))
    } else if let closure = parent.as(ClosureExprSyntax.self) {
      subject.subtract(SyntaxHelpers.parameterNames(closure))
      if closure.signature?.parameterClause == nil { subject = subject.filter { $0.first != "$" } }
    } else if let function = parent.as(FunctionDeclSyntax.self) {
      subject.subtract(
        function.signature.parameterClause.parameters.map {
          ($0.secondName ?? $0.firstName).text
        })
    }
    // A write at the end of a loop comes before the next round.
    if parent.is(ForStmtSyntax.self) || parent.is(WhileStmtSyntax.self)
      || parent.is(RepeatStmtSyntax.self)
    {
      forgetWrites(in: parent, &subject)
    }
  }

  private static func stepBack(
    over item: CodeBlockItemSyntax, _ subject: inout Set<String>, _ facts: inout Facts
  ) {
    if let check = item.item.as(GuardStmtSyntax.self) {
      facts.formUnion(proven(by: Array(check.conditions), &subject))
    } else if let variable = item.item.as(VariableDeclSyntax.self) {
      for binding in variable.bindings.reversed() {
        rename(Scopes.names(in: binding.pattern), to: binding.initializer?.value, &subject)
      }
    } else if !item.item.is(DeclSyntax.self) {
      // A function or a type that the code declares runs nothing here.
      forgetWrites(in: Syntax(item), &subject)
      facts.formUnion(factsAfter(item, about: subject))
    }
  }

  /// Before `let target = next`, a check of `next` is one of `target`.
  private static func rename(
    _ names: [String], to value: ExprSyntax?, _ subject: inout Set<String>
  ) {
    guard !subject.isDisjoint(with: names) else { return }
    subject.subtract(names)
    if let value { subject.formUnion(keys(value, from: Syntax(value))) }
  }

  /// Takes out each name that gets a value of a caller in a node, except on a way that leaves.
  private static func forgetWrites(in node: Syntax, _ subject: inout Set<String>) {
    for write in FileIndex.of(node).writes(in: node).reversed() {
      let leaves = SyntaxHelpers.ancestors(of: write.node).prefix { $0.id != node.id }.contains {
        let last = $0.as(CodeBlockSyntax.self)?.statements.last?.item
        return last?.is(ReturnStmtSyntax.self) ?? false || last?.is(ThrowStmtSyntax.self) ?? false
      }
      if leaves { continue }
      let path = keyText(write.target)
      let root = Scopes.root(of: write.target)
      let hit = subject.filter {
        $0 == keyText(root) || $0 == path || $0.hasPrefix("\(path).") || path.hasPrefix("\($0).")
      }
      // A variable of the node itself only shares the name.
      let home = Scopes.resolve(root, from: root)?.node.position
      let isInside = home.map { node.position <= $0 && $0 < node.endPosition } ?? false
      if hit.isEmpty || isInside || write.values.allSatisfy(isOursAlone) { continue }
      subject.subtract(hit)
      if write.replaces, write.node.parent?.parent?.id == node.id {
        subject.formUnion(write.values.joined().flatMap { keys($0, from: Syntax($0)) })
      }
    }
  }

  private static func factsAfter(_ item: CodeBlockItemSyntax, about subject: Set<String>) -> Facts {
    let expression =
      item.item.as(ExpressionStmtSyntax.self)?.expression ?? item.item.as(ExprSyntax.self)
    if let branch = expression?.as(IfExprSyntax.self),
      exits(branch.body) || replaces(branch.body, subject)
    {
      return refuted(branch.conditions, about: subject)
    }
    if let attempt = expression?.as(TryExprSyntax.self), attempt.questionOrExclamationMark == nil,
      let call = SyntaxHelpers.unwrapEffects(attempt.expression).as(FunctionCallExprSyntax.self)
    {
      return trusted(call, answers: false, about: subject)
    }
    return []
  }

  /// True for `{ next = "/" }`, which ends with a value of ours.
  private static func replaces(_ block: CodeBlockSyntax, _ subject: Set<String>) -> Bool {
    guard let last = block.statements.last?.item.as(ExprSyntax.self)?.as(SequenceExprSyntax.self),
      let (target, value) = SyntaxHelpers.assignment(last)
    else { return false }
    return subject.contains(keyText(target)) && isOursAlone(value)
  }

  /// True when a block always leaves the code around it.
  static func exits(_ block: CodeBlockSyntax) -> Bool {
    guard let last = block.statements.last?.item else { return false }
    return last.is(ReturnStmtSyntax.self) || last.is(ThrowStmtSyntax.self)
      || last.is(ContinueStmtSyntax.self) || last.is(BreakStmtSyntax.self)
  }

  /// What conditions prove where all of them hold, from the last one back.
  private static func proven(
    by conditions: [ConditionElementSyntax], _ subject: inout Set<String>
  ) -> Facts {
    var facts: Facts = []
    for element in conditions.reversed() {
      if let expression = element.condition.as(ExprSyntax.self) {
        facts.formUnion(factsOf(expression, holds: true, about: subject))
      } else if let optional = element.condition.as(OptionalBindingConditionSyntax.self),
        let value = optional.initializer?.value
      {
        rename(Scopes.names(in: optional.pattern), to: value, &subject)
      } else if let match = element.condition.as(MatchingPatternConditionSyntax.self) {
        rename(Scopes.names(in: match.pattern), to: match.initializer.value, &subject)
      }
    }
    return facts
  }

  /// What `case true:` proves in `switch allowed.contains(next)`, and `default:` after `case false:`.
  private static func answered(by branch: SwitchCaseSyntax, about subject: Set<String>) -> Facts {
    func literal(_ one: SwitchCaseSyntax) -> Bool? {
      guard let items = one.label.as(SwitchCaseLabelSyntax.self)?.caseItems, items.count == 1,
        let pattern = items.first?.pattern.as(ExpressionPatternSyntax.self),
        items.first?.whereClause == nil
      else { return nil }
      return SyntaxHelpers.boolean(pattern.expression)
    }
    guard let list = branch.parent?.as(SwitchCaseListSyntax.self),
      let choice = list.parent?.as(SwitchExprSyntax.self)
    else { return [] }
    let isDefault = branch.label.is(SwitchDefaultLabelSyntax.self)
    let others = list.compactMap { $0.as(SwitchCaseSyntax.self).flatMap(literal) }
    guard let holds = isDefault ? others.first.map({ !$0 }) : literal(branch) else { return [] }
    return factsOf(choice.subject, holds: holds, about: subject)
  }

  /// What a case proves: `case "a", "b":` names every value, and `case let other:` none.
  private static func proven(by branch: SwitchCaseSyntax, _ subject: inout Set<String>) -> Facts {
    guard let label = branch.label.as(SwitchCaseLabelSyntax.self),
      let choice = branch.parent?.parent?.as(SwitchExprSyntax.self)
    else { return [] }
    var facts: Facts = []
    if label.caseItems.count == 1, let condition = label.caseItems.first?.whereClause?.condition {
      facts = factsOf(condition, holds: true, about: subject)
    }
    rename(Scopes.names(in: label), to: choice.subject, &subject)
    let namesValues = label.caseItems.allSatisfy { item in
      item.pattern.is(ExpressionPatternSyntax.self) && Scopes.names(in: item.pattern).isEmpty
        && SyntaxHelpers.nodes(DiscardAssignmentExprSyntax.self, in: item.pattern).isEmpty
    }
    if namesValues, !answers(choice.subject), isSubject(choice.subject, subject) {
      facts.insert(.allowed)
    }
    return facts
  }

  /// What conditions prove where they don't hold. One of several may have failed.
  private static func refuted(
    _ conditions: ConditionElementListSyntax, about subject: Set<String>
  ) -> Facts {
    guard conditions.count == 1, let only = conditions.first?.condition.as(ExprSyntax.self) else {
      return []
    }
    return factsOf(only, holds: false, about: subject)
  }

  private static func factsOf(_ expr: ExprSyntax, holds: Bool, about subject: Set<String>) -> Facts
  {
    let node = SyntaxHelpers.unwrapEffects(expr)
    if let not = node.as(PrefixOperatorExprSyntax.self), not.operator.text == "!" {
      return factsOf(not.expression, holds: !holds, about: subject)
    }
    if let sequence = node.as(SequenceExprSyntax.self) {
      return factsOf(Array(sequence.elements), holds: holds, about: subject)
    }
    if let call = node.as(FunctionCallExprSyntax.self) {
      return factsOf(call, holds: holds, about: subject)
    }
    // `let isOurs = allowed.contains(next)`, when `next` still is what it was there.
    if node.is(DeclReferenceExprSyntax.self), let binding = Scopes.resolve(node, from: expr),
      let value = binding.value, !value.is(DeclReferenceExprSyntax.self),
      Scopes.writes(to: SyntaxHelpers.calleeLeafName(node), binding).isEmpty,
      subject.allSatisfy({ isSame($0, at: Syntax(value), and: Syntax(expr)) })
    {
      return factsOf(value, holds: holds, about: subject)
    }
    return []
  }

  private static func factsOf(_ elements: [ExprSyntax], holds: Bool, about subject: Set<String>)
    -> Facts
  {
    // Either side of a ternary can be the answer.
    if elements.contains(where: { $0.is(UnresolvedTernaryExprSyntax.self) }) { return [] }
    for (operatorText, isUnion) in [("||", !holds), ("&&", holds)] {
      let parts = SyntaxHelpers.split(elements, at: [operatorText])
      guard parts.count > 1 else { continue }
      let each = parts.map { factsOf($0, holds: holds, about: subject) }
      return isUnion
        ? each.reduce([]) { $0.union($1) }
        : each.dropFirst().reduce(each[0]) { $0.intersection($1) }
    }
    if elements.count == 1 { return factsOf(elements[0], holds: holds, about: subject) }
    guard let comparison = SyntaxHelpers.comparisons(in: elements).first,
      ["==", "!="].contains(comparison.operatorText),
      let left = comparison.left.first, let right = comparison.right.first
    else { return [] }
    let isEqual = (comparison.operatorText == "==") == holds
    for (sides, other) in [(comparison.left, right), (comparison.right, left)] {
      // `blocked.contains(next) == false` says the same as `!blocked.contains(next)`.
      if let literal = SyntaxHelpers.boolean(other) {
        // `list?.contains(next) != false` also holds for a missing list.
        let mayBeNil = sides.contains {
          !SyntaxHelpers.nodes(OptionalChainingExprSyntax.self, in: $0).isEmpty
        }
        if !isEqual && mayBeNil { return [] }
        return factsOf(sides, holds: literal == isEqual, about: subject)
      }
    }
    for (side, other) in [(left, right), (right, left)] {
      if other.is(NilLiteralExprSyntax.self) {
        // `routes[name] != nil` is a lookup in a list of ours.
        if !isEqual,
          let lookup = SyntaxHelpers.unwrapEffects(side).as(SubscriptCallExprSyntax.self),
          let key = lookup.arguments.first?.expression, isSubject(key, subject)
        {
          return .allowed
        }
        if isEqual, let search = SyntaxHelpers.unwrapEffects(side).as(FunctionCallExprSyntax.self),
          SyntaxHelpers.calleeLeafName(search.calledExpression) == "rangeOfCharacter",
          isAbout(search, subject)
        {
          return refused(by: search)
        }
      } else if isEqual, let part = firstCharacter(of: side, comparedWith: other) {
        if part.text == "/", isSubject(part.base, subject) { return .startsWithSlash }
      } else if isEqual, !answers(side), isSubject(side, subject), isOursAlone([other]) {
        return .allowed
      }
    }
    return []
  }

  private static let answerWords: Set<String> = ["contains", "has", "is", "satisfy"]

  /// True for a call that says something about its input, and doesn't give it back.
  private static func answers(_ expr: ExprSyntax) -> Bool {
    SyntaxHelpers.unwrapEffects(expr).as(FunctionCallExprSyntax.self).map {
      let leaf = SyntaxHelpers.calleeLeafName($0.calledExpression)
      return !answerWords.isDisjoint(with: Names.words(leaf))
    } ?? false
  }

  /// `next` and `"/"` for `next.first == "/"` and `next.prefix(1) == "/"`, which prove one character.
  private static func firstCharacter(of side: ExprSyntax, comparedWith other: ExprSyntax)
    -> (base: ExprSyntax, text: String)?
  {
    let node = SyntaxHelpers.unwrapEffects(side)
    let callee = node.as(FunctionCallExprSyntax.self)?.calledExpression ?? node
    guard let member = callee.as(MemberAccessExprSyntax.self), let base = member.base,
      ["first", "prefix"].contains(member.declName.baseName.text),
      let text = SyntaxHelpers.literalText(other), text.count == 1
    else { return nil }
    return (base, text)
  }

  private static func factsOf(
    _ call: FunctionCallExprSyntax, holds: Bool, about subject: Set<String>
  ) -> Facts {
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    let argument = call.arguments.first?.expression

    if leaf == "hasPrefix", isAbout(call, subject), let prefix = SyntaxHelpers.literalText(argument)
    {
      if prefix == "//" { return holds ? [] : .noDoubleSlash }
      if prefix == "/\\" { return holds ? [] : .noBackslash }
      guard holds else { return [] }
      if prefix == "/" { return .startsWithSlash }
      let path = prefix.split(separator: "/", omittingEmptySubsequences: false)
      // `/app/` or `https://example.com/`: the host is ours, and a slash ends it.
      let isPath =
        prefix.hasPrefix("/") && prefix.count > 1
        && !["/", "\\"].contains(prefix.dropFirst().first)
      return isPath || (path.count > 3 && path[1].isEmpty && !path[2].isEmpty) ? .allowed : []
    }
    if leaf == "contains", isAbout(call, subject) { return holds ? [] : refused(by: call) }
    guard holds else { return [] }
    if leaf == "contains" {
      if let argument, isSubject(argument, subject) { return .allowed }
      let mentions = SyntaxHelpers.closures(of: call).contains { closure in
        !subject.isDisjoint(with: SyntaxHelpers.referencedNames(in: closure))
      }
      return mentions ? .allowed : []
    }
    return trusted(call, answers: true, about: subject)
  }

  /// True for a method of the value itself, which an extension calls without `self`.
  private static func isAbout(_ call: FunctionCallExprSyntax, _ subject: Set<String>) -> Bool {
    let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base
    return base.map { isSubject($0, subject) } ?? subject.contains("self")
  }

  /// What a text lacks when a search for characters in it found none: `!next.contains("\\")`.
  private static func refused(by search: FunctionCallExprSyntax) -> Facts {
    let parts =
      [Syntax(search.arguments)] + [search.trailingClosure.map(Syntax.init)].compactMap(\.self)
    let names = parts.flatMap { SyntaxHelpers.referencedNames(in: $0) }
    let operators = parts.flatMap { SyntaxHelpers.nodes(BinaryOperatorExprSyntax.self, in: $0) }
    // `{ !$0.isWhitespace }` and `.controlCharacters.inverted` look for the opposite.
    guard operators.allSatisfy({ ["==", "||"].contains($0.operator.text) }),
      parts.allSatisfy({ SyntaxHelpers.nodes(PrefixOperatorExprSyntax.self, in: $0).isEmpty }),
      !names.contains("inverted"), !names.contains("subtracting")
    else { return [] }
    let texts = parts.flatMap { SyntaxHelpers.stringLiterals(in: $0) }.map {
      (
        text: SyntaxHelpers.flatten($0).text,
        isSet: $0.parent?.as(LabeledExprSyntax.self)?.label?.text == "charactersIn"
      )
    }
    var facts: Facts = []
    if texts.contains(where: {
      $0.isSet ? $0.text.contains("\\") : ["\\", "/\\"].contains($0.text)
    }) {
      facts.insert(.noBackslash)
    }
    if !controls.isDisjoint(with: names) { facts.insert(.noControls) }
    return facts
  }

  /// Each of these holds a tab and a line break.
  private static let controls: Set<String> = [
    "controlCharacters", "isWhitespace", "whitespacesAndNewlines",
  ]

  /// True for the value itself or for its host. `next.count` and `url.scheme` prove nothing.
  private static func isSubject(_ expr: ExprSyntax, _ subject: Set<String>) -> Bool {
    var node = SyntaxHelpers.unwrapEffects(expr)
    if let sequence = node.as(SequenceExprSyntax.self), let first = sequence.elements.first {
      node = SyntaxHelpers.unwrapEffects(first)
    }
    if let call = node.as(FunctionCallExprSyntax.self),
      SyntaxHelpers.calleeLeafName(call.calledExpression) == "host"
    {
      node = call.calledExpression
    }
    if let member = node.as(MemberAccessExprSyntax.self), let base = member.base,
      member.declName.baseName.text == "host" || sameData.contains(member.declName.baseName.text)
    {
      return isSubject(base, subject)
    }
    if let optional = node.as(OptionalChainingExprSyntax.self) {
      return isSubject(optional.expression, subject)
    }
    if node.is(MemberAccessExprSyntax.self), !isFromRequest(node) {
      return subject.contains(SyntaxHelpers.dottedChain(node))
    }
    return !keys(node, from: Syntax(expr)).isDisjoint(with: subject)
  }

  /// Names what a value comes from: its locals and parameters, and each part of the request it reads.
  private static func keys(_ expr: ExprSyntax, from node: Syntax, depth: Int = 0) -> Set<String> {
    guard depth < 6 else { return [] }
    // A walk back passes the same lines for every value after them.
    let index = FileIndex.of(expr)
    let search = FileIndex.Search(expr: expr.id, node: node.id, depth: depth)
    if let known = index.keys[search] { return known }
    let found = findKeys(expr, from: node, depth: depth)
    index.keys[search] = found
    return found
  }

  private static func findKeys(_ expr: ExprSyntax, from node: Syntax, depth: Int) -> Set<String> {
    var found: Set<String> = []
    var followed: Set<String> = []
    for reference in SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: expr) {
      if let access = reference.parent?.as(MemberAccessExprSyntax.self),
        access.declName.id == reference.id
      {
        continue
      }
      let name = reference.baseName.text
      if Scopes.isTypeName(name) { continue }
      let chain = wholeChain(of: ExprSyntax(reference), within: Syntax(expr))
      if name == "self" || isFromRequest(chain) {
        // Two fields of one request are two values, so the whole chain is the name.
        found.insert(keyText(chain))
        continue
      }
      guard followed.insert(name).inserted else { continue }
      found.insert(name)
      guard let binding = Scopes.binding(of: name, from: node) else { continue }
      // A check of the source counts when it is the only one that a caller decides.
      let foreign = Scopes.values(of: name, binding).filter { !isOursAlone($0) }
      guard foreign.count == 1 else { continue }
      for value in foreign[0] {
        found.formUnion(
          keys(value, from: Syntax(value), depth: depth + 1).filter {
            isSame($0, at: Syntax(value), and: node)
          })
      }
    }
    return found
  }

  /// True when a name stands for one variable at two places, with no new value of a caller since.
  private static func isSame(_ name: String, at earlier: Syntax, and later: Syntax) -> Bool {
    guard let binding = Scopes.binding(of: name, from: earlier) else { return true }
    return !Scopes.writes(to: name, binding).contains {
      earlier.position < $0.position && !$0.values.allSatisfy(isOursAlone)
    } && Scopes.binding(of: name, from: later)?.node.id == binding.node.id
  }

  private static func keyText(_ expr: ExprSyntax) -> String {
    expr.tokens(viewMode: .sourceAccurate).map(\.text).joined()
  }

  private static func wholeChain(of expr: ExprSyntax, within root: Syntax) -> ExprSyntax {
    var current = expr
    while current.id != root.id, let parent = current.parent {
      let isBase =
        parent.as(MemberAccessExprSyntax.self)?.base?.id == current.id
        || parent.as(SubscriptCallExprSyntax.self)?.calledExpression.id == current.id
        || parent.is(OptionalChainingExprSyntax.self) || parent.is(ForceUnwrapExprSyntax.self)
      guard isBase, let next = parent.as(ExprSyntax.self) else { break }
      if let member = next.as(MemberAccessExprSyntax.self),
        member.declName.baseName.text == "host"
          || sameData.contains(member.declName.baseName.text)
          || member.parent?.as(FunctionCallExprSyntax.self)?.calledExpression.id == member.id
      {
        break
      }
      current = next
    }
    return current
  }
}
