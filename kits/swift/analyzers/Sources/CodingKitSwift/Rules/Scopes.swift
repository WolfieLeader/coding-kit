import SwiftSyntax

/// Finds what a name stands for, and which code belongs to one handler, as far as one file tells.
enum Scopes {
  struct Binding {
    enum Origin { case local, parameter, member, global }
    let origin: Origin
    let node: Syntax
    var value: ExprSyntax?
    var type: TypeSyntax?
    var isStatic = false
    var isLet = false
    /// What a `for` loop walks over, when the name stands for one element at a time.
    var elements: ExprSyntax?
  }

  /// One write to a variable after its declaration, with what goes in.
  struct Write {
    let node: Syntax
    let target: ExprSyntax
    /// Each value as the elements of an unfolded sequence.
    let values: [[ExprSyntax]]
    /// True for `x = a`, where nothing of the old value stays.
    let replaces: Bool
    let position: AbsolutePosition

    init(node: Syntax, target: ExprSyntax, values: [[ExprSyntax]], replaces: Bool) {
      self.node = node
      self.target = target
      self.values = values
      self.replaces = replaces
      position = node.position
    }
  }

  // MARK: - Names

  /// Looks a name up from a node outwards: locals, parameters, members, then globals of the file.
  static func binding(of name: String, from node: some SyntaxProtocol) -> Binding? {
    var child = Syntax(node)
    while let parent = child.parent {
      if let found = binding(of: name, in: parent, before: child) { return found }
      child = parent
    }
    return nil
  }

  private static func binding(of name: String, in parent: Syntax, before child: Syntax) -> Binding?
  {
    if let list = parent.as(CodeBlockItemListSyntax.self) {
      let isFile = list.parent?.is(SourceFileSyntax.self) ?? false
      let found = FileIndex.of(list).declarations(of: name, in: list)
      let earlier = found.last { $0.node.position < child.position }
      // A function sees the globals that the file declares after it.
      return earlier ?? (isFile ? found.last { $0.node.position >= child.endPosition } : nil)
    }
    if let list = parent.as(ConditionElementListSyntax.self) {
      return bound(name, in: list.prefix { $0.id != child.id })
    }
    if let branch = parent.as(IfExprSyntax.self), child.id == branch.body.id {
      return bound(name, in: branch.conditions)
    }
    if let loop = parent.as(WhileStmtSyntax.self), child.id == loop.body.id {
      return bound(name, in: loop.conditions)
    }
    if let loop = parent.as(ForStmtSyntax.self), child.id == loop.body.id {
      var found = pattern(name, in: loop.pattern)
      found?.elements = loop.sequence
      return found
    }
    if let branch = parent.as(SwitchCaseSyntax.self) {
      return pattern(name, in: branch.label)
    }
    if let members = parent.as(MemberBlockItemListSyntax.self) {
      for member in members {
        if let variable = member.decl.as(VariableDeclSyntax.self),
          let found = declared(name, in: variable, origin: .member)
        {
          return found
        }
      }
    }
    return parameter(name, of: parent)
  }

  /// Looks up `self.name`, `Self.name`, or `Type.name` among the properties of the file.
  private static func member(_ name: String, of base: String, in node: some SyntaxProtocol)
    -> Binding?
  {
    let isSelf = base == "self" || base == "Self"
    guard let type = isSelf ? typeName(around: node) : base else { return nil }
    return FileIndex.of(node).members[type]?[name]
  }

  /// The type that a member belongs to, also through an extension.
  static func typeName(around node: some SyntaxProtocol) -> String? {
    SyntaxHelpers.ancestors(of: node).lazy.compactMap { parent in
      parent.as(ExtensionDeclSyntax.self)?.extendedType.trimmedDescription
        ?? parent.asProtocol((any NamedDeclSyntax).self).flatMap {
          parent.asProtocol((any DeclGroupSyntax).self) == nil ? nil : $0.name.text
        }
    }.first
  }

  /// Resolves `name`, `self.name`, and `Type.name`.
  static func resolve(_ expr: ExprSyntax, from node: some SyntaxProtocol) -> Binding? {
    let unwrapped = SyntaxHelpers.unwrapEffects(expr)
    if let reference = unwrapped.as(DeclReferenceExprSyntax.self) {
      return binding(of: reference.baseName.text, from: node)
    }
    if let access = unwrapped.as(MemberAccessExprSyntax.self),
      let base = access.base?.as(DeclReferenceExprSyntax.self),
      base.baseName.text == "self" || isTypeName(base.baseName.text)
    {
      return member(access.declName.baseName.text, of: base.baseName.text, in: node)
    }
    return nil
  }

  static func isTypeName(_ name: String) -> Bool {
    name.first?.isUppercase ?? false
  }

  /// The variables that a statement or a member declares for what follows it.
  static func declarations(in item: CodeBlockItemSyntax.Item, origin: Binding.Origin)
    -> [(name: String, binding: Binding)]
  {
    let names =
      item.as(VariableDeclSyntax.self)?.bindings.flatMap { names(in: $0.pattern) }
      ?? item.as(GuardStmtSyntax.self).map { names(in: $0.conditions) } ?? []
    return names.compactMap { name in
      declared(name, in: item, origin: origin).map { (name, $0) }
    }
  }

  private static func declared(
    _ name: String, in item: CodeBlockItemSyntax.Item, origin: Binding.Origin
  ) -> Binding? {
    if let variable = item.as(VariableDeclSyntax.self) {
      return declared(name, in: variable, origin: origin)
    }
    if let check = item.as(GuardStmtSyntax.self) {
      return bound(name, in: check.conditions)
    }
    return nil
  }

  private static func declared(
    _ name: String, in variable: VariableDeclSyntax, origin: Binding.Origin
  ) -> Binding? {
    for binding in variable.bindings where names(in: binding.pattern).contains(name) {
      return Binding(
        origin: origin,
        node: Syntax(binding),
        value: binding.initializer?.value,
        type: binding.typeAnnotation?.type,
        isStatic: SyntaxHelpers.hasModifier(variable.modifiers, .static, .class),
        isLet: variable.bindingSpecifier.tokenKind == .keyword(.let)
      )
    }
    return nil
  }

  private static func bound(_ name: String, in conditions: some Sequence<ConditionElementSyntax>)
    -> Binding?
  {
    for element in conditions {
      if let optional = element.condition.as(OptionalBindingConditionSyntax.self),
        names(in: optional.pattern).contains(name)
      {
        let isLet = optional.bindingSpecifier.tokenKind == .keyword(.let)
        if let value = optional.initializer?.value {
          return Binding(origin: .local, node: Syntax(optional), value: value, isLet: isLet)
        }
        // `if let name` only unwraps an outer `name`, so the search goes on to that one. `if var name`
        // copies it, and a copy of a `let` changes on its own.
        if !isLet, let outer = outer(name, of: optional), outer.isLet, outer.value != nil {
          return Binding(
            origin: .local, node: Syntax(optional), value: outer.value, type: outer.type)
        }
      }
      if let match = element.condition.as(MatchingPatternConditionSyntax.self),
        names(in: match.pattern).contains(name)
      {
        return Binding(origin: .local, node: Syntax(match), value: match.initializer.value)
      }
    }
    return nil
  }

  /// What `name` stands for outside the statement whose condition unwraps it.
  private static func outer(_ name: String, of optional: OptionalBindingConditionSyntax)
    -> Binding?
  {
    let list = SyntaxHelpers.ancestors(of: optional).first { $0.is(CodeBlockItemListSyntax.self) }
    return list.flatMap { block in
      let isGuard = SyntaxHelpers.ancestors(of: optional).prefix { $0.id != block.id }.contains {
        $0.is(GuardStmtSyntax.self)
      }
      // A `guard` can't declare a name again that its own block has.
      return isGuard ? binding(of: name, from: block) : binding(of: name, from: optional)
    }
  }

  private static func pattern(_ name: String, in node: some SyntaxProtocol) -> Binding? {
    names(in: node).contains(name) ? Binding(origin: .local, node: Syntax(node), isLet: true) : nil
  }

  static func names(in pattern: some SyntaxProtocol) -> [String] {
    SyntaxHelpers.nodes(IdentifierPatternSyntax.self, in: pattern).map(\.identifier.text)
  }

  private static func parameter(_ name: String, of node: Syntax) -> Binding? {
    let clause =
      node.as(FunctionDeclSyntax.self)?.signature.parameterClause
      ?? node.as(InitializerDeclSyntax.self)?.signature.parameterClause
      ?? node.as(SubscriptDeclSyntax.self)?.parameterClause
    if let clause {
      for parameter in clause.parameters
      where (parameter.secondName ?? parameter.firstName).text == name {
        return Binding(
          origin: .parameter, node: Syntax(parameter), type: parameter.type, isLet: true)
      }
    }
    if let closure = node.as(ClosureExprSyntax.self) {
      if case .parameterClause(let clause) = closure.signature?.parameterClause,
        let parameter = clause.parameters.first(where: {
          ($0.secondName ?? $0.firstName).text == name
        })
      {
        return Binding(
          origin: .parameter, node: Syntax(parameter), type: parameter.type, isLet: true)
      }
      if SyntaxHelpers.parameterNames(closure).contains(name)
        || (name.hasPrefix("$") && closure.signature?.parameterClause == nil)
      {
        return Binding(origin: .parameter, node: node, isLet: true)
      }
    }
    return nil
  }

  // MARK: - Writes

  /// `url` for `url.host`, and `self.items` for `self.items[0]`.
  static func root(of target: ExprSyntax) -> ExprSyntax {
    var current = SyntaxHelpers.unwrapEffects(target)
    while true {
      let inner: ExprSyntax?
      if let access = current.as(MemberAccessExprSyntax.self) {
        let base = access.base?.as(DeclReferenceExprSyntax.self)?.baseName.text ?? ""
        inner = base == "self" || isTypeName(base) ? nil : access.base
      } else {
        inner =
          current.as(SubscriptCallExprSyntax.self)?.calledExpression
          ?? current.as(OptionalChainingExprSyntax.self)?.expression
          ?? current.as(ForceUnwrapExprSyntax.self)?.expression
      }
      guard let inner else { return current }
      current = SyntaxHelpers.unwrapEffects(inner)
    }
  }

  private static let growing: Set<String> = ["append", "insert", "replaceSubrange"]

  /// The writes in a node: `x = a`, `x += a`, `x.host = a`, `x.append(a)`, and `fill(&x, a)`.
  static func writes(in node: some SyntaxProtocol) -> [Write] {
    let assigned = SyntaxHelpers.nodes(SequenceExprSyntax.self, in: node).compactMap {
      sequence -> Write? in
      let elements = Array(sequence.elements)
      guard elements.count >= 3 else { return nil }
      let replaces = elements[1].is(AssignmentExprSyntax.self)
      guard replaces || SyntaxHelpers.isCompoundAssignment(elements[1]) else { return nil }
      return Write(
        node: Syntax(sequence), target: elements[0], values: [Array(elements[2...])],
        replaces: replaces)
    }
    let called = SyntaxHelpers.nodes(FunctionCallExprSyntax.self, in: node).flatMap {
      call -> [Write] in
      let filled = call.arguments.compactMap { $0.expression.as(InOutExprSyntax.self)?.expression }
      let given = call.arguments.map(\.expression).filter { !$0.is(InOutExprSyntax.self) }
      let grown =
        growing.contains(SyntaxHelpers.calleeLeafName(call.calledExpression))
        ? [call.calledExpression.as(MemberAccessExprSyntax.self)?.base].compactMap(\.self) : []
      return (filled + grown).map {
        Write(node: Syntax(call), target: $0, values: given.map { [$0] }, replaces: false)
      }
    }
    return (assigned + called).sorted { $0.position < $1.position }
  }

  /// The writes to one variable, wherever it can be reached.
  static func writes(to name: String, _ binding: Binding) -> [Write] {
    let isFixed = binding.isLet && (binding.value != nil || binding.elements != nil)
    guard binding.origin != .parameter, !isFixed else { return [] }
    return FileIndex.of(binding.node).writes(to: name, binding)
  }

  /// Every value that a variable gets: the first one, and each one written later.
  static func values(of name: String, _ binding: Binding) -> [[ExprSyntax]] {
    [binding.value].compactMap { $0.map { [$0] } }
      + writes(to: name, binding).flatMap(\.values)
  }

  // MARK: - Handlers

  private static let routeCalls: Set<String> = [
    "get", "post", "put", "patch", "delete", "head", "options", "on", "group", "webSocket",
  ]

  /// True for a function, initializer, or accessor, and for a closure that is a handler of its own.
  ///
  /// A closure inside a call, such as `db.read { }`, is part of the code around it. One given to a
  /// route such as `router.get("a") { }`, or stored under a name, runs alone.
  static func isHandler(_ node: Syntax) -> Bool {
    if node.is(FunctionDeclSyntax.self) || node.is(InitializerDeclSyntax.self)
      || node.is(AccessorDeclSyntax.self) || node.is(AccessorBlockSyntax.self)
      || node.is(DeinitializerDeclSyntax.self) || node.is(SubscriptDeclSyntax.self)
    {
      return true
    }
    guard node.is(ClosureExprSyntax.self), let parent = node.parent else { return false }
    if parent.is(InitializerClauseSyntax.self) { return true }
    let call =
      parent.as(FunctionCallExprSyntax.self)
      ?? parent.parent?.parent?.as(FunctionCallExprSyntax.self)
    return call.map { routeCalls.contains(SyntaxHelpers.calleeLeafName($0.calledExpression)) }
      ?? false
  }

  /// The innermost handler around a node, or the whole file for top-level code.
  static func handler(of node: some SyntaxProtocol) -> Syntax {
    SyntaxHelpers.ancestors(of: node).first(where: isHandler) ?? Syntax(node.root)
  }

  /// Collects nodes that run as part of one handler, without the handlers nested in it.
  static func nodes<Node: SyntaxProtocol>(_ type: Node.Type, ofHandler handler: Syntax) -> [Node] {
    SyntaxHelpers.nodes(type, in: handler, prune: isHandler)
  }
}
