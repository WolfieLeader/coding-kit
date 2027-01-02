import SwiftSyntax

/// Tells a loop that waits for something from one that always sleeps as long.
struct PollingLoop {
  let body: CodeBlockSyntax
  private let loop: Syntax
  /// What the loop moves by itself: its own variable, and each one that its body only counts with,
  /// reads the time into, or sets to a fixed value.
  private var moved: Set<String>

  init?(_ node: Syntax) {
    guard
      let body = node.as(WhileStmtSyntax.self)?.body ?? node.as(ForStmtSyntax.self)?.body
        ?? node.as(RepeatStmtSyntax.self)?.body
    else { return nil }
    self.body = body
    loop = node
    moved = Set(node.as(ForStmtSyntax.self).map { Scopes.names(in: $0.pattern) } ?? [])

    let writes = Dictionary(grouping: Scopes.writes(in: body)) { Self.path($0.target) }
    // `i += 1; waited = i * 5` moves `waited` only once `i` is known to move.
    while true {
      let found = writes.filter { !moved.contains($0.key) && $0.value.allSatisfy(isOwn) }.keys
      if found.isEmpty { break }
      moved.formUnion(found)
    }
  }

  /// True when the condition asks for something that only code outside the loop can change.
  var waits: Bool {
    if let filter = loop.as(ForStmtSyntax.self)?.whereClause?.condition {
      // `where enabled` picks the rounds, and a wait reads `where !ready`.
      let isUnknown =
        filter.is(DeclReferenceExprSyntax.self) && Scopes.resolve(filter, from: filter) == nil
      return !isUnknown && isOutside(filter)
    }
    if let condition = loop.as(RepeatStmtSyntax.self)?.condition { return isOutside(condition) }
    return loop.as(WhileStmtSyntax.self)?.conditions.contains {
      $0.condition.as(ExprSyntax.self).map { isOutside($0) } ?? false
    } ?? false
  }

  // MARK: - Names

  private static let timeNames: Set<String> = [
    "now", "Date", "time", "timeIntervalSinceNow", "systemUptime", "uptimeNanoseconds",
    "mach_absolute_time", "mach_continuous_time", "clock_gettime", "clock_gettime_nsec_np",
    "CFAbsoluteTimeGetCurrent", "CACurrentMediaTime",
  ]

  private static func readsTime(_ nodes: [ExprSyntax]) -> Bool {
    nodes.flatMap { SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: $0) }.contains {
      let name = $0.baseName.text
      guard timeNames.contains(name) || Names.words(name).contains("elapsed") else { return false }
      // `let now = view.height` is no time.
      guard !($0.parent?.is(MemberAccessExprSyntax.self) ?? false),
        let made = Scopes.binding(of: name, from: $0), made.isLet, let value = made.value
      else { return true }
      return readsTime([value])
    }
  }

  /// `state.count` for `self.state.count`.
  private static func path(_ expr: ExprSyntax) -> String {
    let text = expr.trimmedDescription
    return text.hasPrefix("self.") ? String(text.dropFirst("self.".count)) : text
  }

  /// The variables of an expression: `jobs` of `jobs.value`, and `self.jobs` of `self.jobs.value`.
  private static func roots(in nodes: [ExprSyntax]) -> [ExprSyntax] {
    nodes.flatMap { SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: $0) }.compactMap {
      let access = $0.parent?.as(MemberAccessExprSyntax.self)
      if access?.declName.id == $0.id { return nil }
      return $0.baseName.text == "self" ? access.map(ExprSyntax.init) : ExprSyntax($0)
    }
  }

  private func isMoved(_ root: ExprSyntax, or own: String? = nil) -> Bool {
    let known = moved.union([own].compactMap(\.self))
    // `state`, then `state.count`
    return sequence(first: root) { $0.parent?.as(MemberAccessExprSyntax.self).map(ExprSyntax.init) }
      .contains { known.contains(Self.path($0)) }
  }

  /// What a round of the loop declares under a name.
  private func local(_ root: ExprSyntax) -> Scopes.Binding? {
    Scopes.resolve(root, from: root).flatMap {
      body.position <= $0.node.position && $0.node.position < body.endPosition ? $0 : nil
    }
  }

  /// True for a value that nothing outside the loop changes. A call, a member or an item of it may
  /// still answer differently.
  private func isSettled(_ root: ExprSyntax) -> Bool {
    guard let parent = root.parent, !parent.is(MemberAccessExprSyntax.self),
      !parent.is(OptionalChainingExprSyntax.self), !Self.isCallee(root),
      parent.as(SubscriptCallExprSyntax.self)?.calledExpression.id != root.id,
      let binding = Scopes.resolve(root, from: root)
    else { return false }
    if let made = local(root) {
      return made.value.map { isOwn([$0], of: Self.path(root), counts: false) } ?? false
    }
    if binding.isLet {
      return binding.type?.as(AttributedTypeSyntax.self)?.specifiers.isEmpty ?? true
    }
    // A `weak` variable becomes `nil` by itself.
    let isWeak =
      binding.node.parent?.parent?.as(VariableDeclSyntax.self)
      .map { SyntaxHelpers.hasModifier($0.modifiers, .weak) } ?? false
    return binding.origin == .local && binding.value != nil && !isWeak
      && Scopes.writes(to: Self.path(root), binding).isEmpty
  }

  private static func isCallee(_ root: ExprSyntax) -> Bool {
    root.parent?.as(FunctionCallExprSyntax.self)?.calledExpression.id == root.id
  }

  // MARK: - Conditions

  private func isOutside(_ condition: ExprSyntax, or own: String? = nil) -> Bool {
    let elements = condition.as(SequenceExprSyntax.self).map { Array($0.elements) } ?? [condition]
    return isOutside(elements, or: own)
  }

  private func isOutside(_ elements: [ExprSyntax], or own: String?) -> Bool {
    SyntaxHelpers.split(elements, at: ["&&"]).contains { part in
      let roots = Self.roots(in: part)
      return !Self.readsTime(part) && !roots.contains { isMoved($0, or: own) }
        && roots.contains { !isSettled($0) }
    }
  }

  private func isOutside(_ conditions: ConditionElementListSyntax, or own: String) -> Bool {
    conditions.contains { $0.condition.as(ExprSyntax.self).map { isOutside($0, or: own) } ?? true }
  }

  /// True for a node that runs only when something besides the loop and `own` allows it.
  private func isGated(_ node: some SyntaxProtocol, or own: String) -> Bool {
    SyntaxHelpers.ancestors(of: node).prefix { $0.id != body.id }.contains { ancestor in
      if let branch = ancestor.as(IfExprSyntax.self) {
        return isOutside(branch.conditions, or: own)
      }
      if let check = ancestor.as(GuardStmtSyntax.self) {
        return isOutside(check.conditions, or: own)
      }
      if let attempt = ancestor.as(DoStmtSyntax.self), !attempt.catchClauses.isEmpty {
        return SyntaxHelpers.nodes(TryExprSyntax.self, in: attempt.body).contains {
          $0.position < node.position
            && !SyntaxHelpers.referencedNames(in: $0).contains("sleep")
        }
      }
      return ancestor.is(SwitchExprSyntax.self) || ancestor.is(ClosureExprSyntax.self)
        || ancestor.is(WhileStmtSyntax.self) || ancestor.is(ForStmtSyntax.self)
        || ancestor.is(RepeatStmtSyntax.self)
    }
  }

  // MARK: - Writes

  private func isOwn(_ write: Scopes.Write) -> Bool {
    let target = Self.path(write.target)
    guard write.node.is(SequenceExprSyntax.self), !isGated(write.node, or: target) else {
      return false
    }
    let isSkipped = SyntaxHelpers.nodes(ContinueStmtSyntax.self, in: body).contains {
      $0.position < write.position && isGated($0, or: target)
    }
    return !isSkipped
      && write.values.allSatisfy { isOwn($0, of: target, counts: !write.replaces) }
  }

  /// True for a value that the loop can tell in advance: a literal, the time, or a count.
  private func isOwn(_ value: [ExprSyntax], of target: String, counts: Bool) -> Bool {
    let waits = value.contains {
      !SyntaxHelpers.nodes(AwaitExprSyntax.self, in: $0).isEmpty
        || !SyntaxHelpers.nodes(TryExprSyntax.self, in: $0).isEmpty
    }
    if waits { return false }
    // `still = size == last ? still + 1 : 0`, or `isLast = i == 4`
    let elements =
      value.count == 1 ? value[0].as(SequenceExprSyntax.self).map { Array($0.elements) } : nil
    let parts = elements ?? value
    if let at = parts.firstIndex(where: { $0.is(UnresolvedTernaryExprSyntax.self) }),
      isOutside(Array(parts[..<at]), or: target)
    {
      return false
    }
    if Self.readsTime(value) { return true }

    let roots = Self.roots(in: value)
    let isCount = counts || roots.contains { Self.path($0) == target || isMoved($0, or: target) }
    let calls = value.flatMap { SyntaxHelpers.functionCalls(in: $0) }
    return calls.allSatisfy { isConversion($0) || takes(target, $0) }
      && roots.allSatisfy { root in
        // `let new = read(); count += new` counts what came in.
        Self.isCallee(root) || isMoved(root, or: target) || isSettled(root)
          || (isCount && local(root) == nil)
      }
  }

  /// `next(i)` and `i.advanced(by: 1)` give the next `i`.
  private func takes(_ target: String, _ call: FunctionCallExprSyntax) -> Bool {
    Self.roots(in: [ExprSyntax(call)]).contains { isMoved($0, or: target) }
  }

  /// `Double(step)`, `.seconds(1)`, and `Duration.seconds(1)`
  private func isConversion(_ call: FunctionCallExprSyntax) -> Bool {
    if let access = call.calledExpression.as(MemberAccessExprSyntax.self) {
      return access.base.map { $0.trimmedDescription == "Duration" } ?? true
    }
    return Scopes.isTypeName(SyntaxHelpers.calleeLeafName(call.calledExpression))
  }
}
