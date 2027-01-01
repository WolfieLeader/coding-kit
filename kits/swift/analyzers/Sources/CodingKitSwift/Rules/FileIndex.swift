import SwiftSyntax

/// What the rules look up again and again in one file, collected once.
///
/// `@unchecked`, because only the call that analyzes the file reaches its index.
final class FileIndex: @unchecked Sendable {
  @TaskLocal static var current: FileIndex?

  struct Variable: Hashable {
    let node: SyntaxIdentifier
    let name: String

    init(_ binding: Scopes.Binding, _ name: String) {
      node = binding.node.id
      self.name = name
    }
  }

  /// One search for what an expression comes from, as seen from a node.
  struct Search: Hashable {
    let expr: SyntaxIdentifier
    let node: SyntaxIdentifier
    let depth: Int
  }

  /// A function or a closure of the file that a name can call.
  struct Helper {
    /// The name that the body has for each parameter.
    let names: [String]
    /// The label of each parameter, and `nil` for a closure, which has none.
    let labels: [String?]?
    let body: CodeBlockItemListSyntax

    /// Its `return` statements, without those of a closure or a function inside it.
    var returns: [ReturnStmtSyntax] {
      SyntaxHelpers.nodes(ReturnStmtSyntax.self, in: body) {
        $0.is(ClosureExprSyntax.self) || $0.is(FunctionDeclSyntax.self)
      }
    }
  }

  /// One question about what a helper proves: of which name, and by its answer or by not throwing.
  struct Question: Hashable {
    let helper: SyntaxIdentifier
    let name: String
    let answers: Bool
  }

  /// The properties of each type, by the name of the type.
  let members: [String: [String: Scopes.Binding]]
  /// Every property of the types that share a last name, such as `Login.Body` and `Device.Body`.
  private let namesakes: [String: [String: [Scopes.Binding]]]
  /// Names that stand for another type somewhere in the file: generic parameters and aliases.
  let renamed: Set<String>
  /// Every write of the file in source order, and by the name of its variable.
  private let writes: [Scopes.Write]
  private let writesByName: [String: [Scopes.Write]]
  private var writesOf: [Variable: [Scopes.Write]] = [:]
  private var declared: [SyntaxIdentifier: [String: [Scopes.Binding]]] = [:]
  /// Variables that ``Flow`` found to be ours, or not.
  var isOurs: [Variable: Bool] = [:]
  /// What ``Flow`` found that an expression comes from.
  var keys: [Search: Set<String>] = [:]
  /// What ``Flow`` found in the bodies of helpers.
  var proofs: [Question: Flow.Facts] = [:]
  var givesOwn: [SyntaxIdentifier: Bool] = [:]
  private let tree: SourceFileSyntax
  private lazy var helpers = Self.helpers(in: tree)

  init(_ tree: SourceFileSyntax) {
    self.tree = tree
    var members: [String: [String: Scopes.Binding]] = [:]
    var namesakes: [String: [String: [Scopes.Binding]]] = [:]
    for variable in SyntaxHelpers.nodes(VariableDeclSyntax.self, in: tree)
    where variable.parent?.is(MemberBlockItemSyntax.self) ?? false {
      guard let type = Scopes.typeName(around: variable) else { continue }
      for (name, binding) in Scopes.declarations(in: .decl(DeclSyntax(variable)), origin: .member) {
        namesakes[Self.lastName(type), default: [:]][name, default: []].append(binding)
        if members[type]?[name] == nil { members[type, default: [:]][name] = binding }
      }
    }
    self.members = members
    self.namesakes = namesakes
    renamed = Set(
      SyntaxHelpers.nodes(GenericParameterSyntax.self, in: tree).map(\.name.text)
        + SyntaxHelpers.nodes(TypeAliasDeclSyntax.self, in: tree).map(\.name.text)
        + SyntaxHelpers.nodes(AssociatedTypeDeclSyntax.self, in: tree).map(\.name.text))
    writes = Scopes.writes(in: tree)
    writesByName = Dictionary(grouping: writes) {
      SyntaxHelpers.calleeLeafName(Scopes.root(of: $0.target))
    }
  }

  private static func helpers(in tree: SourceFileSyntax) -> [String: [Helper]] {
    let functions = SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: tree).compactMap { function in
      function.body.map { body in
        let parameters = function.signature.parameterClause.parameters
        return (
          function.name.text,
          Helper(
            names: parameters.map { ($0.secondName ?? $0.firstName).text },
            labels: parameters.map { $0.firstName.text == "_" ? nil : $0.firstName.text },
            body: body.statements)
        )
      }
    }
    let closures = SyntaxHelpers.nodes(PatternBindingSyntax.self, in: tree).compactMap { binding in
      binding.initializer?.value.as(ClosureExprSyntax.self).map { closure in
        let names = SyntaxHelpers.parameterNames(closure)
        return (
          binding.pattern.trimmedDescription,
          Helper(names: names.isEmpty ? ["$0"] : names, labels: nil, body: closure.statements)
        )
      }
    }
    return Dictionary(grouping: functions + closures, by: \.0).mapValues { $0.map(\.1) }
  }

  /// The helpers that a call can mean, each with the name of the parameter of each argument.
  func helpers(for call: FunctionCallExprSyntax) -> [Helper] {
    helpers[SyntaxHelpers.calleeLeafName(call.calledExpression), default: []].compactMap { helper in
      guard let labels = helper.labels else { return helper }
      var rest = Array(zip(labels, helper.names))[...]
      var names: [String] = []
      for argument in call.arguments {
        // A parameter with a default value can be missing from the call.
        rest = rest.drop { $0.0 != argument.label?.text }
        guard let parameter = rest.popFirst() else { return nil }
        names.append(parameter.1)
      }
      return Helper(names: names, labels: labels, body: helper.body)
    }
  }

  /// `Body` for `Login.Body<Int>`.
  private static func lastName(_ type: String) -> String {
    let plain = type.prefix { $0 != "<" }
    return plain.split(separator: ".").last.map(String.init) ?? type
  }

  /// Every declaration of a property on the types of one name.
  func properties(_ name: String, of type: String) -> [Scopes.Binding] {
    namesakes[Self.lastName(type)]?[name] ?? []
  }

  /// The index of the file that is being analyzed, or a new one for a node of any other tree.
  static func of(_ node: some SyntaxProtocol) -> FileIndex {
    if let current { return current }
    return FileIndex(node.root.as(SourceFileSyntax.self) ?? SourceFileSyntax(statements: []))
  }

  /// What the statements of one block declare under a name, in source order.
  func declarations(of name: String, in list: CodeBlockItemListSyntax) -> [Scopes.Binding] {
    if let known = declared[list.id] { return known[name] ?? [] }
    let isFile = list.parent?.is(SourceFileSyntax.self) ?? false
    var found: [String: [Scopes.Binding]] = [:]
    for item in list {
      for (name, binding) in Scopes.declarations(in: item.item, origin: isFile ? .global : .local) {
        found[name, default: []].append(binding)
      }
    }
    declared[list.id] = found
    return found[name] ?? []
  }

  /// The writes inside a node, in source order.
  func writes(in node: Syntax) -> some BidirectionalCollection<Scopes.Write> {
    writes[index(of: node.position)..<index(of: node.endPosition)]
  }

  /// The place of the first write that doesn't come before a position.
  private func index(of position: AbsolutePosition) -> Int {
    var range = 0..<writes.count
    while !range.isEmpty {
      let middle = (range.lowerBound + range.upperBound) / 2
      range =
        writes[middle].position < position
        ? (middle + 1)..<range.upperBound : range.lowerBound..<middle
    }
    return range.lowerBound
  }

  /// The writes to a variable that another file declares.
  func writesElsewhere(to name: String) -> [Scopes.Write] {
    writesByName[name, default: []].filter {
      let root = Scopes.root(of: $0.target)
      return Scopes.resolve(root, from: root) == nil
    }
  }

  func writes(to name: String, _ binding: Scopes.Binding) -> [Scopes.Write] {
    guard let all = writesByName[name] else { return [] }
    let variable = Variable(binding, name)
    if let known = writesOf[variable] { return known }
    // Most files use a few names in every function, so the place decides before the search does.
    let isLocal = binding.origin == .local
    let block =
      SyntaxHelpers.ancestors(of: binding.node).first {
        isLocal && $0.is(CodeBlockItemListSyntax.self)
      } ?? binding.node.root
    let range = block.position..<block.endPosition
    let found = all.filter { write in
      guard range.contains(write.position) else { return false }
      let root = Scopes.root(of: write.target)
      return Scopes.resolve(root, from: root)?.node.id == binding.node.id
    }
    writesOf[variable] = found
    return found
  }
}
