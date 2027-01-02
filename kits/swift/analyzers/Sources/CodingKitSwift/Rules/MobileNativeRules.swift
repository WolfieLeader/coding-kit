import SwiftSyntax

/// Mobile and React Native bridge rules (`mobile` and `native-module` profiles).
public enum MobileNativeRules {
  public static let all: [Rule] = [
    Rule(
      name: "mobile-insecure-storage",
      summary:
        "Refuses storing secrets, tokens, or passwords in UserDefaults, @AppStorage, or @SceneStorage.",
      profiles: RuleRegistry.appleMobileProfiles,
      check: checkMobileInsecureStorage
    ),
    Rule(
      name: "mobile-keychain-accessibility",
      summary: "Refuses deprecated kSecAttrAccessibleAlways* Keychain accessibility levels.",
      profiles: RuleRegistry.appleMobileProfiles,
      check: checkKeychainAccessibility
    ),
    Rule(
      name: "native-bridge-sync-blocking",
      summary:
        "Refuses blocking I/O, semaphores, or DispatchQueue.main.sync in synchronous native bridge methods.",
      profiles: RuleRegistry.nativeBridgeOnly,
      check: checkNativeBridgeSyncBlocking
    ),
    Rule(
      name: "native-bridge-ui-thread",
      summary:
        "Requires @MainActor or main-queue dispatch for UIKit/AppKit mutations inside native bridge methods.",
      profiles: RuleRegistry.nativeBridgeOnly,
      check: checkNativeBridgeUIThread
    ),
  ]

  // MARK: - 1. mobile-insecure-storage

  private static func isUserDefaults(_ expr: ExprSyntax, depth: Int = 0) -> Bool {
    let words = SyntaxHelpers.chainWords(expr)
    if words.last == "defaults" || words.starts(with: ["user", "defaults"]) { return true }
    guard depth < 4, let binding = Scopes.resolve(expr, from: expr) else { return false }
    if let type = binding.type, SyntaxHelpers.typeNames(in: type).contains("UserDefaults") {
      return true
    }
    return binding.value.map { isUserDefaults($0, depth: depth + 1) } ?? false
  }

  /// `accessToken` names a secret, and `showPassword` names a switch in the settings.
  private static func isStoredSecret(_ name: String) -> Bool {
    let first = Names.words(name).first ?? ""
    return !Names.acts.contains(first) && (Names.isSecret(name) || Names.isPassword(name))
  }

  /// The secret that a storage key names: `"accessToken"`, `Keys.accessToken`, or a constant.
  private static func secretKey(_ expr: ExprSyntax) -> String? {
    var names = Flow.names(expr)
    if let member = SyntaxHelpers.memberName(expr), names.isEmpty { names.append(member) }
    if let text = SyntaxHelpers.literalText(expr) { names.append(text) }
    if let text = SyntaxHelpers.literalText(Scopes.resolve(expr, from: expr)?.value) {
      names.append(text)
    }
    return names.first(where: isStoredSecret)
  }

  private static func checkMobileInsecureStorage(_ source: SourceFile) -> [Report] {
    var reports: [Report] = []
    for call in SyntaxHelpers.functionCalls(in: source.tree) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard leaf == "set" || leaf == "setValue",
        let base = call.calledExpression.as(MemberAccessExprSyntax.self)?.base,
        isUserDefaults(base),
        let value = call.arguments.first?.expression,
        // `nil` and `""` take the old value away.
        !value.is(NilLiteralExprSyntax.self), SyntaxHelpers.literalText(value) != "",
        !SyntaxHelpers.isBoolean(value),
        value.as(FunctionCallExprSyntax.self).map(Flow.hides) != true
      else { continue }
      let key = SyntaxHelpers.argument(call, "forKey", "forKeyPath")?.expression
      let secret =
        key.flatMap(secretKey) ?? Flow.names(value, throughCalls: true).first(where: isStoredSecret)
      if let secret {
        reports.append(
          source.report(
            at: call,
            message:
              "storing sensitive value `\(secret)` in UserDefaults (unencrypted plist on disk); store credentials in Keychain with SecItemAdd"
          )
        )
      }
    }

    for variable in SyntaxHelpers.nodes(VariableDeclSyntax.self, in: source.tree) {
      guard
        let (wrapper, attribute) = ["AppStorage", "SceneStorage"].lazy.compactMap({ name in
          SyntaxHelpers.attribute(variable.attributes, named: name).map { (name, $0) }
        }).first
      else { continue }
      let isSwitch = variable.bindings.contains { binding in
        binding.typeAnnotation.map { SyntaxHelpers.typeNames(in: $0.type) == ["Bool"] } ?? false
          || SyntaxHelpers.boolean(binding.initializer?.value) != nil
      }
      if isSwitch { continue }
      var secret: String?
      if case .argumentList(let arguments) = attribute.arguments {
        secret = arguments.first.flatMap { secretKey($0.expression) }
      }
      secret =
        secret
        ?? variable.bindings.flatMap { Scopes.names(in: $0.pattern) }.first(where: isStoredSecret)
      if let secret {
        reports.append(
          source.report(
            at: variable,
            message:
              "@\(wrapper) persists `\(secret)` unencrypted on disk; move secrets to Keychain"
          )
        )
      }
    }
    return reports
  }

  // MARK: - 2. mobile-keychain-accessibility

  private static let bannedKeychainConstants: Set<String> = [
    "kSecAttrAccessibleAlways",
    "kSecAttrAccessibleAlwaysThisDeviceOnly",
  ]

  /// True when a label, a type, or the call around `.always` says that it sets Keychain access.
  private static func setsKeychainAccess(_ member: MemberAccessExprSyntax) -> Bool {
    // `Constant("ALWAYS") { Accessible.always.rawValue }` of Expo gives JavaScript a value.
    if let raw = member.parent?.as(MemberAccessExprSyntax.self),
      raw.declName.baseName.text == "rawValue",
      let closure = raw.parent?.parent?.parent?.as(ClosureExprSyntax.self),
      closure.statements.count == 1,
      closure.parent?.as(FunctionCallExprSyntax.self)?.calledExpression.trimmedDescription
        == "Constant"
    {
      return false
    }
    func isAccess(_ words: [String]) -> Bool {
      words.contains("accessible") || words.contains("accessibility")
    }
    if let base = member.base { return isAccess(SyntaxHelpers.chainWords(base)) }
    for ancestor in SyntaxHelpers.ancestors(of: member) {
      if let argument = ancestor.as(LabeledExprSyntax.self),
        isAccess(Names.words(argument.label?.text ?? ""))
      {
        return true
      }
      if let call = ancestor.as(FunctionCallExprSyntax.self) {
        return isAccess(Names.words(SyntaxHelpers.calleeLeafName(call.calledExpression)))
      }
      if let binding = ancestor.as(PatternBindingSyntax.self) {
        let names =
          Scopes.names(in: binding.pattern)
          + (binding.typeAnnotation.map { SyntaxHelpers.typeNames(in: $0) } ?? [])
        return names.contains { isAccess(Names.words($0)) }
      }
      if let sequence = ancestor.as(SequenceExprSyntax.self),
        let (target, _) = SyntaxHelpers.assignment(sequence)
      {
        return isAccess(SyntaxHelpers.chainWords(target))
      }
      if ancestor.is(CodeBlockItemSyntax.self) { return false }
    }
    return false
  }

  private static func checkKeychainAccessibility(_ source: SourceFile) -> [Report] {
    let constants = SyntaxHelpers.nodes(DeclReferenceExprSyntax.self, in: source.tree)
      // `case String(kSecAttrAccessibleAlways):` reads an old item and sets nothing.
      .filter {
        bannedKeychainConstants.contains($0.baseName.text) && !SyntaxHelpers.isInPattern($0)
      }
      .map {
        source.report(
          at: $0,
          message:
            "`\($0.baseName.text)` is deprecated and leaves Keychain items readable while locked; use kSecAttrAccessibleWhenUnlockedThisDeviceOnly or kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly"
        )
      }
    let members = SyntaxHelpers.nodes(MemberAccessExprSyntax.self, in: source.tree)
      .filter {
        ["always", "alwaysThisDeviceOnly"].contains($0.declName.baseName.text)
          && setsKeychainAccess($0)
      }
      .map {
        source.report(
          at: $0,
          message:
            "Keychain accessibility `.\($0.declName.baseName.text)` leaves items readable before first unlock; use `.whenUnlockedThisDeviceOnly` or `.afterFirstUnlockThisDeviceOnly`"
        )
      }
    return constants + members
  }

  // MARK: - Bridge entry points

  private enum Framework { case expo, nitro, react }

  /// Code that JavaScript calls.
  private struct Entry {
    let name: String
    let body: Syntax
    /// True when the JS thread waits for it.
    let isSync: Bool
    /// True when the framework already runs it on the main thread.
    let isOnMain: Bool
    let isExpo: Bool
  }

  private static func framework(
    _ inheritance: InheritanceClauseSyntax?, _ attributes: AttributeListSyntax,
    importsReact: Bool
  ) -> Framework? {
    let types = inheritance.map { SyntaxHelpers.typeNames(in: $0) } ?? []
    if types.contains("Module") || SyntaxHelpers.hasAttribute(attributes, named: "ExpoModule") {
      return .expo
    }
    if types.contains(where: { $0.hasPrefix("Hybrid") }) { return .nitro }
    let reactTypes: Set<String> = [
      "RCTBridgeModule", "RCTTurboModule", "RCTEventEmitter", "RCTViewManager",
    ]
    if !reactTypes.isDisjoint(with: types) { return .react }
    // A module that an Objective-C file exports has only `@objc(Name)` here.
    let isNamed = SyntaxHelpers.attribute(attributes, named: "objc")?.arguments != nil
    return isNamed && types.contains("NSObject") && importsReact ? .react : nil
  }

  private struct Members {
    var framework: Framework?
    var isMainActor = false
    var items: [MemberBlockItemSyntax] = []
  }

  /// Groups the members of each type with those of its extensions.
  private static func types(in source: SourceFile) -> [String: Members] {
    var found: [String: Members] = [:]
    func add(
      _ name: String, _ inheritance: InheritanceClauseSyntax?, _ attributes: AttributeListSyntax,
      _ block: MemberBlockSyntax
    ) {
      let isExported =
        source.imports.contains("React")
        || SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: block).contains {
          $0.name.text == "requiresMainQueueSetup"
        }
      var type = found[name] ?? Members()
      type.framework =
        type.framework ?? framework(inheritance, attributes, importsReact: isExported)
      type.isMainActor =
        type.isMainActor || SyntaxHelpers.hasAttribute(attributes, named: "MainActor")
      type.items += block.members
      found[name] = type
    }
    for node in SyntaxHelpers.nodes(ClassDeclSyntax.self, in: source.tree) {
      add(node.name.text, node.inheritanceClause, node.attributes, node.memberBlock)
    }
    for node in SyntaxHelpers.nodes(ExtensionDeclSyntax.self, in: source.tree) {
      let name = SyntaxHelpers.typeNames(in: node.extendedType).first ?? ""
      add(name, node.inheritanceClause, node.attributes, node.memberBlock)
    }
    return found
  }

  private static func entries(in source: SourceFile) -> [Entry] {
    types(in: source).values.flatMap { type -> [Entry] in
      guard let framework = type.framework else { return [] }
      let runsOnMain = type.isMainActor || type.items.contains(where: isMainMethodQueue)
      return type.items.flatMap { item -> [Entry] in
        if let function = item.decl.as(FunctionDeclSyntax.self) {
          return entry(function, framework, runsOnMain).map { [$0] } ?? []
        }
        guard let variable = item.decl.as(VariableDeclSyntax.self) else { return [] }
        if framework == .expo { return expoEntries(in: Syntax(variable), runsOnMain) }
        return framework == .nitro ? entries(of: variable, runsOnMain) : []
      }
        + (framework == .expo
          ? type.items.compactMap { $0.decl.as(FunctionDeclSyntax.self) }
            .filter { $0.name.text == "definition" }
            .flatMap { expoEntries(in: Syntax($0), runsOnMain) } : [])
    }
  }

  /// `var methodQueue: DispatchQueue { .main }` moves every method of a React module to main.
  private static func isMainMethodQueue(_ item: MemberBlockItemSyntax) -> Bool {
    guard let binding = item.decl.as(VariableDeclSyntax.self)?.bindings.first,
      Scopes.names(in: binding.pattern) == ["methodQueue"], let block = binding.accessorBlock
    else { return false }
    return SyntaxHelpers.referencedNames(in: block).contains("main")
  }

  private static func isPrivate(_ modifiers: DeclModifierListSyntax) -> Bool {
    SyntaxHelpers.hasModifier(modifiers, .private, .fileprivate)
  }

  private static func entry(_ function: FunctionDeclSyntax, _ framework: Framework, _ onMain: Bool)
    -> Entry?
  {
    guard let body = function.body, !isPrivate(function.modifiers) else { return nil }
    let exported = SyntaxHelpers.attribute(function.attributes, named: "JS")
    let isExported: Bool
    switch framework {
    case .expo: isExported = exported != nil
    case .nitro: isExported = true
    case .react: isExported = SyntaxHelpers.hasAttribute(function.attributes, named: "objc")
    }
    guard isExported else { return nil }
    let promises: Set<String> = [
      "Promise", "RCTPromiseResolveBlock", "RCTPromiseRejectBlock", "RCTResponseSenderBlock",
    ]
    let isAsync =
      function.signature.effectSpecifiers?.asyncSpecifier != nil
      || !promises.isDisjoint(with: SyntaxHelpers.typeNames(in: function.signature))
      || exported.map { SyntaxHelpers.referencedNames(in: $0).contains("concurrent") } ?? false
    return Entry(
      name: function.name.text, body: Syntax(body), isSync: !isAsync,
      isOnMain: onMain || SyntaxHelpers.hasAttribute(function.attributes, named: "MainActor"),
      isExpo: false)
  }

  /// A Nitro property runs its accessors on the JS thread.
  private static func entries(of variable: VariableDeclSyntax, _ onMain: Bool) -> [Entry] {
    guard !isPrivate(variable.modifiers) else { return [] }
    return variable.bindings.compactMap { binding in
      binding.accessorBlock.map {
        Entry(
          name: binding.pattern.trimmedDescription, body: Syntax($0), isSync: true,
          isOnMain: onMain || SyntaxHelpers.hasAttribute(variable.attributes, named: "MainActor"),
          isExpo: false)
      }
    }
  }

  private static let expoCalls: Set<String> = [
    "Function", "AsyncFunction", "Property", "Constants", "Constant",
  ]

  /// The closures of the Expo module definition, such as `Function("name") { }`.
  private static func expoEntries(in definition: Syntax, _ onMain: Bool) -> [Entry] {
    SyntaxHelpers.functionCalls(in: definition).flatMap { call -> [Entry] in
      let name = SyntaxHelpers.calleeLeafName(call.calledExpression)
      guard expoCalls.contains(name), call.calledExpression.is(DeclReferenceExprSyntax.self) else {
        return []
      }
      var closures = SyntaxHelpers.closures(of: call)
      var isOnMain = onMain
      // `Property("a").get { }.set { }` and `AsyncFunction("a") { }.runOnQueue(.main)`
      var outer = ExprSyntax(call)
      while let member = outer.parent?.as(MemberAccessExprSyntax.self),
        let next = member.parent?.as(FunctionCallExprSyntax.self)
      {
        closures += SyntaxHelpers.closures(of: next)
        if member.declName.baseName.text == "runOnQueue",
          SyntaxHelpers.memberName(next.arguments.first?.expression) == "main"
        {
          isOnMain = true
        }
        outer = ExprSyntax(next)
      }
      // Expo dispatches the functions of a `View` to the main queue.
      let isInView = SyntaxHelpers.ancestors(of: call).contains {
        $0.as(FunctionCallExprSyntax.self).map {
          SyntaxHelpers.calleeLeafName($0.calledExpression) == "View"
        } ?? false
      }
      return closures.map {
        Entry(
          name: name, body: Syntax($0), isSync: name != "AsyncFunction",
          isOnMain: isOnMain || isInView || isMainActor($0), isExpo: true)
      }
    }
  }

  private static func isMainActor(_ closure: ClosureExprSyntax) -> Bool {
    closure.signature.map { SyntaxHelpers.hasAttribute($0.attributes, named: "MainActor") } ?? false
  }

  /// Searches an entry and the functions of this file that it calls. `comingBack` finds the parts of
  /// a pruned node that the search still has to see.
  private static func search<Found>(
    _ body: Syntax, in source: SourceFile, leaving prune: (Syntax) -> Bool,
    comingBack: (Syntax) -> [Syntax] = { _ in [] }, entering enter: (FunctionDeclSyntax) -> Bool,
    visited: Set<String> = [],
    for match: (Syntax) -> Found?
  ) -> Found? {
    var stack = [body]
    var calls: [String] = []
    while let node = stack.popLast() {
      if node.id != body.id && node.is(FunctionDeclSyntax.self) { continue }
      if node.id != body.id && prune(node) {
        stack += comingBack(node)
        continue
      }
      if let found = match(node) { return found }
      if let call = node.as(FunctionCallExprSyntax.self),
        ["", "self"].contains(
          call.calledExpression.as(MemberAccessExprSyntax.self)?.base.map(SyntaxHelpers.dottedChain)
            ?? "")
      {
        calls.append(SyntaxHelpers.calleeLeafName(call.calledExpression))
      }
      stack += node.children(viewMode: .sourceAccurate).reversed()
    }
    for name in calls where !visited.contains(name) {
      let helpers = SyntaxHelpers.nodes(FunctionDeclSyntax.self, in: source.tree)
        .filter { $0.name.text == name && enter($0) }
      for helper in helpers {
        guard let block = helper.body else { continue }
        let found = search(
          Syntax(block), in: source, leaving: prune, comingBack: comingBack, entering: enter,
          visited: visited.union([name]), for: match)
        if let found { return found }
      }
    }
    return nil
  }

  // MARK: - 3. native-bridge-sync-blocking

  private static let laterCalls: Set<String> = [
    "async", "asyncAfter", "detached", "parallel", "addOperation",
  ]

  /// The name of the call that gets a closure.
  private static func callee(of node: Syntax) -> String? {
    guard let closure = node.as(ClosureExprSyntax.self) else { return nil }
    let call =
      closure.parent?.as(FunctionCallExprSyntax.self)
      ?? closure.parent?.parent?.parent?.as(FunctionCallExprSyntax.self)
    return call.map { SyntaxHelpers.calleeLeafName($0.calledExpression) }
  }

  /// Calls that hand their closure to another thread, so the caller doesn't wait for it.
  private static func runsElsewhere(_ node: Syntax) -> Bool {
    callee(of: node).map { $0 == "Task" || laterCalls.contains($0) } ?? false
  }

  private static func blockingReason(_ node: Syntax) -> String? {
    guard let call = node.as(FunctionCallExprSyntax.self) else { return nil }
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
    if chain == "DispatchQueue.main.sync" || chain.hasSuffix(".main.sync") {
      return "DispatchQueue.main.sync (can deadlock the JS and main threads)"
    }
    if ["Data", "NSData", "String"].contains(leaf),
      SyntaxHelpers.argument(call, "contentsOf", "contentsOfFile") != nil
    {
      return "\(leaf)(contentsOf:) synchronous I/O"
    }
    if leaf == "wait", call.calledExpression.is(MemberAccessExprSyntax.self) {
      return "blocking `.wait()` on semaphore/group"
    }
    if chain == "Thread.sleep" || chain == "sleep" || chain == "usleep" {
      return "blocking sleep"
    }
    if chain.hasPrefix("FileManager"), leaf == "contents" || leaf == "contentsOfDirectory" {
      return "synchronous FileManager I/O"
    }
    return nil
  }

  private static func checkNativeBridgeSyncBlocking(_ source: SourceFile) -> [Report] {
    entries(in: source).filter(\.isSync).compactMap { entry in
      let found = search(
        entry.body, in: source, leaving: runsElsewhere,
        entering: { $0.signature.effectSpecifiers?.asyncSpecifier == nil },
        for: { node in blockingReason(node).map { (node, $0) } })
      return found.map { node, reason in
        source.report(
          at: node,
          message: entry.isExpo
            ? "synchronous Expo `\(entry.name)` blocks the JS thread with \(reason); switch to `AsyncFunction`"
            : "synchronous native bridge method `\(entry.name)` blocks the JS thread with \(reason); return a Promise or run asynchronously"
        )
      }
    }
  }

  // MARK: - 4. native-bridge-ui-thread

  private static let uiKitTypes: Set<String> = [
    "UIWindow", "UIView", "UIViewController", "UINavigationController", "UIAlertController",
    "WKWebView",
  ]
  private static let uiMutationMethods: Set<String> = [
    "present", "dismiss", "addSubview", "removeFromSuperview", "setNeedsLayout", "layoutIfNeeded",
    "becomeFirstResponder", "resignFirstResponder",
  ]
  /// `UIPasteboard` isn't here: UIKit marks it as safe on every thread.
  private static let uiSingletons = [
    "UIApplication.shared", "UIScreen.main", "NSApplication.shared",
  ]
  private static let mainCalls: Set<String> = [
    "MainActor.run", "MainActor.assumeIsolated", "RCTExecuteOnMainQueue",
    "RCTUnsafeExecuteOnMainQueueSync", "OperationQueue.main.addOperation",
  ]

  private static func asksForMain(_ element: ConditionElementSyntax) -> Bool {
    element.condition.as(ExprSyntax.self).map(SyntaxHelpers.dottedChain) == "Thread.isMainThread"
  }

  /// True for `guard Thread.isMainThread else { }`, and for `if !Thread.isMainThread { return }`.
  private static func leavesOffMain(_ item: CodeBlockItemSyntax) -> Bool {
    if let check = item.item.as(GuardStmtSyntax.self) {
      return check.conditions.contains(where: asksForMain)
    }
    guard let branch = item.item.as(ExpressionStmtSyntax.self)?.expression.as(IfExprSyntax.self),
      branch.conditions.count == 1, Flow.exits(branch.body),
      let not = branch.conditions.first?.condition.as(PrefixOperatorExprSyntax.self)
    else { return false }
    return not.operator.text == "!"
      && SyntaxHelpers.dottedChain(not.expression) == "Thread.isMainThread"
  }

  /// Calls of `URLSession`, which run their closure on a queue of their own.
  private static let networkCalls: Set<String> = ["dataTask", "downloadTask", "uploadTask"]

  /// The closures inside code of the main thread that leave it again. A plain `Task` may inherit the
  /// main actor, so it isn't one of them.
  private static func leavingMain(_ node: Syntax) -> [Syntax] {
    SyntaxHelpers.nodes(ClosureExprSyntax.self, in: node).map(Syntax.init).filter {
      let name = callee(of: $0) ?? ""
      return (laterCalls.contains(name) || networkCalls.contains(name)) && !runsOnMain($0)
    }
  }

  /// True for a closure that runs on the main thread, for the body of `if Thread.isMainThread`, and
  /// for what follows a check that leaves every other thread.
  private static func runsOnMain(_ node: Syntax) -> Bool {
    if let branch = node.parent?.as(IfExprSyntax.self), node.id == branch.body.id {
      return branch.conditions.contains(where: asksForMain)
    }
    if let item = node.as(CodeBlockItemSyntax.self),
      let list = item.parent?.as(CodeBlockItemListSyntax.self)
    {
      return list.prefix { $0.id != item.id }.contains(where: leavesOffMain)
    }
    guard let closure = node.as(ClosureExprSyntax.self) else { return false }
    if isMainActor(closure) { return true }
    guard
      let call = closure.parent?.as(FunctionCallExprSyntax.self)
        ?? closure.parent?.parent?.parent?.as(FunctionCallExprSyntax.self)
    else { return false }
    let chain = SyntaxHelpers.dottedChain(call.calledExpression)
    return mainCalls.contains(chain)
      || [".main.async", ".main.asyncAfter", ".main.sync"].contains(where: chain.hasSuffix)
  }

  private static func uiAccess(_ node: Syntax) -> String? {
    if let call = node.as(FunctionCallExprSyntax.self) {
      let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
      return uiKitTypes.contains(leaf) || uiMutationMethods.contains(leaf) ? leaf : nil
    }
    guard let member = node.as(MemberAccessExprSyntax.self) else { return nil }
    let chain = SyntaxHelpers.dottedChain(ExprSyntax(member))
    let leaf = member.declName.baseName.text
    let isUI =
      uiSingletons.contains { chain == $0 || chain.hasPrefix("\($0).") }
      || leaf == "rootViewController" || leaf == "keyWindow"
    return isUI ? chain : nil
  }

  private static func checkNativeBridgeUIThread(_ source: SourceFile) -> [Report] {
    entries(in: source).filter { !$0.isOnMain }.compactMap { entry in
      let found = search(
        entry.body, in: source, leaving: runsOnMain, comingBack: leavingMain,
        entering: { !SyntaxHelpers.hasAttribute($0.attributes, named: "MainActor") },
        for: { node in uiAccess(node).map { (node, $0) } })
      return found.map { node, symbol in
        source.report(
          at: node,
          message: entry.isExpo
            ? "UIKit/UI access `\(symbol)` inside Expo `\(entry.name)` runs off the main thread; attach `.runOnQueue(.main)` or hop to `@MainActor`"
            : "UIKit/UI access `\(symbol)` inside native bridge method `\(entry.name)` lacks `@MainActor` or `DispatchQueue.main.async`"
        )
      }
    }
  }
}
