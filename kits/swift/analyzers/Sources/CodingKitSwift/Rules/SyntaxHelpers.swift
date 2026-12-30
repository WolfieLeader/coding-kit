import SwiftSyntax

/// Shared SwiftSyntax 604.0.0 AST helpers used across analyzer rules.
///
/// Rules compare names, labels, and literals on nodes. Source text is only for messages: a comment
/// or an unrelated word in it would change the answer.
enum SyntaxHelpers {
  /// Returns the trimmed source text of a node, for messages only.
  static func text(_ node: some SyntaxProtocol) -> String {
    node.trimmedDescription
  }

  /// Returns the leaf identifier name of a call target (`foo` for `foo()` or `x.foo()`).
  static func calleeLeafName(_ expr: ExprSyntax) -> String {
    if let decl = expr.as(DeclReferenceExprSyntax.self) {
      return decl.baseName.text
    }
    if let member = expr.as(MemberAccessExprSyntax.self) {
      return member.declName.baseName.text
    }
    if let inner = unwrapPostfix(expr) {
      return calleeLeafName(inner)
    }
    return ""
  }

  /// Returns a dotted chain for member access and references. A call adds `()`, a subscript `[]`.
  static func dottedChain(_ expr: ExprSyntax) -> String {
    if let decl = expr.as(DeclReferenceExprSyntax.self) {
      return decl.baseName.text
    }
    if let member = expr.as(MemberAccessExprSyntax.self) {
      let name = member.declName.baseName.text
      return "\(member.base.map(dottedChain) ?? "").\(name)"
    }
    if let call = expr.as(FunctionCallExprSyntax.self) {
      return "\(dottedChain(call.calledExpression))()"
    }
    if let sub = expr.as(SubscriptCallExprSyntax.self) {
      return "\(dottedChain(sub.calledExpression))[]"
    }
    if let inner = unwrapPostfix(expr) {
      return dottedChain(inner)
    }
    return ""
  }

  /// The words of every name in a dotted chain, such as `[request, body, collect]`.
  static func chainWords(_ expr: ExprSyntax) -> [String] {
    dottedChain(expr).split(whereSeparator: { ".()[]".contains($0) })
      .flatMap { Names.words(String($0)) }
  }

  private static func unwrapPostfix(_ expr: ExprSyntax) -> ExprSyntax? {
    if let generic = expr.as(GenericSpecializationExprSyntax.self) {
      return generic.expression
    }
    if let optional = expr.as(OptionalChainingExprSyntax.self) {
      return optional.expression
    }
    if let force = expr.as(ForceUnwrapExprSyntax.self) {
      return force.expression
    }
    let unwrapped = unwrapEffects(expr)
    return unwrapped.id == expr.id ? nil : unwrapped
  }

  /// Unwraps `try`, `try?`, `try!`, `await`, and single parentheses around an expression.
  static func unwrapEffects(_ expr: ExprSyntax) -> ExprSyntax {
    var current = expr
    while true {
      if let tryExpr = current.as(TryExprSyntax.self) {
        current = tryExpr.expression
      } else if let awaitExpr = current.as(AwaitExprSyntax.self) {
        current = awaitExpr.expression
      } else if let tuple = current.as(TupleExprSyntax.self),
        tuple.elements.count == 1,
        let only = tuple.elements.first,
        only.label == nil
      {
        current = only.expression
      } else {
        return current
      }
    }
  }

  // MARK: - Literals

  /// Stands for one `\(...)` in a flattened literal.
  static let hole: Character = "\u{FFFC}"

  /// The content of a string literal, with each interpolation as one ``hole``.
  static func flatten(_ literal: StringLiteralExprSyntax) -> (text: String, holes: [ExprSyntax]) {
    var text = ""
    var holes: [ExprSyntax] = []
    let isRaw = literal.openingPounds != nil
    for segment in literal.segments {
      if let plain = segment.as(StringSegmentSyntax.self) {
        text += isRaw ? plain.content.text : unescape(plain.content.text)
      } else if let interpolation = segment.as(ExpressionSegmentSyntax.self) {
        text.append(hole)
        if let first = interpolation.expressions.first {
          holes.append(first.expression)
        }
      }
    }
    return (text, holes)
  }

  private static func unescape(_ text: String) -> String {
    guard text.contains("\\") else { return text }
    var result = ""
    var isEscaped = false
    for character in text {
      if isEscaped {
        result.append(character == "n" ? "\n" : character == "t" ? "\t" : character)
        isEscaped = false
      } else if character == "\\" {
        isEscaped = true
      } else {
        result.append(character)
      }
    }
    return result
  }

  /// The text of a string literal without interpolations, or `nil` for any other expression.
  static func literalText(_ expr: ExprSyntax?) -> String? {
    guard let literal = expr.map(unwrapEffects)?.as(StringLiteralExprSyntax.self) else {
      return nil
    }
    let flat = flatten(literal)
    return flat.holes.isEmpty ? flat.text : nil
  }

  /// True when a string literal contains at least one `\(...)` interpolation segment.
  static func hasInterpolation(_ literal: StringLiteralExprSyntax) -> Bool {
    literal.segments.contains { $0.is(ExpressionSegmentSyntax.self) }
  }

  static func boolean(_ expr: ExprSyntax?) -> Bool? {
    guard let literal = expr.map(unwrapEffects)?.as(BooleanLiteralExprSyntax.self) else {
      return nil
    }
    return literal.literal.tokenKind == .keyword(.true)
  }

  /// True when an expression is a compile-time constant literal (`true`, `1`, `"a"`, `nil`, `[0]`).
  static func isConstantLiteral(_ expr: ExprSyntax) -> Bool {
    let unwrapped = unwrapEffects(expr)
    if unwrapped.is(BooleanLiteralExprSyntax.self)
      || unwrapped.is(IntegerLiteralExprSyntax.self)
      || unwrapped.is(FloatLiteralExprSyntax.self)
      || unwrapped.is(NilLiteralExprSyntax.self)
    {
      return true
    }
    if let str = unwrapped.as(StringLiteralExprSyntax.self) {
      return !hasInterpolation(str)
    }
    if let prefix = unwrapped.as(PrefixOperatorExprSyntax.self) {
      return isConstantLiteral(prefix.expression)
    }
    if let array = unwrapped.as(ArrayExprSyntax.self) {
      return array.elements.allSatisfy { isConstantLiteral($0.expression) }
    }
    return false
  }

  /// The name of an implicit or typed member such as `.lax` or `SameSite.lax`.
  static func memberName(_ expr: ExprSyntax?) -> String? {
    expr.map(unwrapEffects)?.as(MemberAccessExprSyntax.self)?.declName.baseName.text
  }

  /// True for a member without a base, such as `.password`.
  static func isImplicitMember(_ expr: ExprSyntax) -> Bool {
    let unwrapped = unwrapEffects(expr)
    if let call = unwrapped.as(FunctionCallExprSyntax.self) {
      return isImplicitMember(call.calledExpression)
    }
    return unwrapped.as(MemberAccessExprSyntax.self).map { $0.base == nil } ?? false
  }

  // MARK: - Operators

  struct Comparison {
    let left: [ExprSyntax]
    let operatorText: String
    let right: [ExprSyntax]
  }

  private static let comparisonOperators: Set<String> = [
    "==", "!=", "===", "!==", "<", ">", "<=", ">=", "~=",
  ]

  static func operatorText(_ expr: ExprSyntax) -> String? {
    if expr.is(AssignmentExprSyntax.self) { return "=" }
    if expr.is(UnresolvedTernaryExprSyntax.self) { return "?:" }
    if expr.is(UnresolvedIsExprSyntax.self) { return "is" }
    return expr.as(BinaryOperatorExprSyntax.self)?.operator.text
  }

  /// True for `+=` and its like.
  static func isCompoundAssignment(_ expr: ExprSyntax) -> Bool {
    guard let text = expr.as(BinaryOperatorExprSyntax.self)?.operator.text else { return false }
    return text.count > 1 && text.hasSuffix("=") && !comparisonOperators.contains(text)
  }

  /// Splits an unfolded sequence at the named operators, which must bind loosest in it.
  static func split(_ elements: [ExprSyntax], at operators: Set<String>) -> [[ExprSyntax]] {
    elements.split(
      omittingEmptySubsequences: true,
      whereSeparator: { operatorText($0).map(operators.contains) ?? false }
    ).map(Array.init)
  }

  /// The comparisons of an unfolded sequence: `a ?? b == c && d == e` holds two.
  static func comparisons(in elements: [ExprSyntax]) -> [Comparison] {
    split(elements, at: ["&&", "||", "=", "?:"]).compactMap { part in
      guard
        let at = part.firstIndex(where: {
          operatorText($0).map(comparisonOperators.contains) ?? false
        }), at > 0, at + 1 < part.count, let text = operatorText(part[at])
      else { return nil }
      return Comparison(
        left: Array(part[..<at]), operatorText: text, right: Array(part[(at + 1)...]))
    }
  }

  /// True when the value of an expression can only be a `Bool`.
  static func isBoolean(_ expr: ExprSyntax) -> Bool {
    let unwrapped = unwrapEffects(expr)
    if let prefix = unwrapped.as(PrefixOperatorExprSyntax.self) {
      return prefix.operator.text == "!"
    }
    if let sequence = unwrapped.as(SequenceExprSyntax.self) {
      let operators = sequence.elements.compactMap(operatorText)
      return !operators.contains("?:")
        && operators.contains {
          comparisonOperators.contains($0) || ["&&", "||", "is"].contains($0)
        }
    }
    return unwrapped.is(BooleanLiteralExprSyntax.self)
  }

  /// The target and the value of an assignment such as `self.token = make()`.
  static func assignment(_ sequence: SequenceExprSyntax) -> (
    target: ExprSyntax, value: [ExprSyntax]
  )? {
    let elements = Array(sequence.elements)
    guard elements.count >= 3, elements[1].is(AssignmentExprSyntax.self) else { return nil }
    return (elements[0], Array(elements[2...]))
  }

  // MARK: - Declarations and calls

  /// Returns the attribute `@<name>`, also when a module qualifies it.
  static func attribute(_ attrs: AttributeListSyntax, named name: String) -> AttributeSyntax? {
    for element in attrs {
      if let attr = element.as(AttributeSyntax.self),
        typeNames(in: attr.attributeName).first == name
      {
        return attr
      }
    }
    return nil
  }

  static func hasAttribute(_ attrs: AttributeListSyntax, named name: String) -> Bool {
    attribute(attrs, named: name) != nil
  }

  static func hasModifier(_ modifiers: DeclModifierListSyntax, _ names: Keyword...) -> Bool {
    modifiers.contains { modifier in names.contains { modifier.name.tokenKind == .keyword($0) } }
  }

  /// Every type named in a subtree, without modules, generics, comments, or default values.
  static func typeNames(in node: some SyntaxProtocol) -> [String] {
    nodes(TypeSyntax.self, in: node).compactMap {
      $0.as(IdentifierTypeSyntax.self)?.name.text ?? $0.as(MemberTypeSyntax.self)?.name.text
    }
  }

  static func argument(_ call: FunctionCallExprSyntax, _ labels: String...) -> LabeledExprSyntax? {
    call.arguments.first { labels.contains($0.label?.text ?? "") }
  }

  /// The closures a call gets, trailing or as arguments.
  static func closures(of call: FunctionCallExprSyntax) -> [ClosureExprSyntax] {
    call.arguments.compactMap { $0.expression.as(ClosureExprSyntax.self) }
      + [call.trailingClosure].compactMap(\.self)
      + call.additionalTrailingClosures.map(\.closure)
  }

  /// True inside the pattern of a `case`.
  static func isInPattern(_ node: some SyntaxProtocol) -> Bool {
    for ancestor in ancestors(of: node) {
      if ancestor.is(ExpressionPatternSyntax.self) { return true }
      if ancestor.is(CodeBlockItemSyntax.self) { return false }
    }
    return false
  }

  static func parameterNames(_ closure: ClosureExprSyntax) -> [String] {
    switch closure.signature?.parameterClause {
    case .simpleInput(let list): list.map(\.name.text)
    case .parameterClause(let clause):
      clause.parameters.map { ($0.secondName ?? $0.firstName).text }
    case nil: []
    }
  }

  // MARK: - Collectors

  private final class Collector<Node: SyntaxProtocol>: SyntaxAnyVisitor {
    var found: [Node] = []
    let prune: (Syntax) -> Bool
    let root: SyntaxIdentifier

    init(root: SyntaxIdentifier, prune: @escaping (Syntax) -> Bool) {
      self.root = root
      self.prune = prune
      super.init(viewMode: .sourceAccurate)
    }

    override func visitAny(_ node: Syntax) -> SyntaxVisitorContinueKind {
      if node.id != root && prune(node) { return .skipChildren }
      if let match = node.as(Node.self) { found.append(match) }
      return .visitChildren
    }
  }

  /// Collects every node of one type in source order, without entering what `prune` accepts.
  static func nodes<Node: SyntaxProtocol>(
    _ type: Node.Type, in node: some SyntaxProtocol,
    prune: @escaping (Syntax) -> Bool = { _ in false }
  ) -> [Node] {
    let collector = Collector<Node>(root: node.id, prune: prune)
    collector.walk(node)
    return collector.found
  }

  /// Collects all identifier references and member access names inside a subtree.
  static func referencedNames(in node: some SyntaxProtocol) -> [String] {
    nodes(DeclReferenceExprSyntax.self, in: node).map(\.baseName.text)
  }

  /// Collects all function calls inside a subtree.
  static func functionCalls(in node: some SyntaxProtocol) -> [FunctionCallExprSyntax] {
    nodes(FunctionCallExprSyntax.self, in: node)
  }

  /// Collects all string literals inside a subtree.
  static func stringLiterals(in node: some SyntaxProtocol) -> [StringLiteralExprSyntax] {
    nodes(StringLiteralExprSyntax.self, in: node)
  }

  static func ancestors(of node: some SyntaxProtocol) -> some Sequence<Syntax> {
    sequence(first: Syntax(node), next: \.parent).dropFirst()
  }
}
