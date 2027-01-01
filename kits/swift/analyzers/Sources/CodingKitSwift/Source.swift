import Foundation
import SwiftParser
import SwiftSyntax

/// Profile controlling which analyzer rules run by default.
public enum Profile: String, CaseIterable, Sendable, Codable {
  case service
  case mobile
  case nativeModule = "native-module"
  case library
  case cli
  case all
}

/// One diagnostic reported by a rule. Lines and columns are 1-based.
public struct Report: Hashable, Comparable, Sendable, Codable {
  public let file: String
  public let line: Int
  public let column: Int
  public let rule: String
  public let message: String

  public init(file: String = "", line: Int, column: Int, rule: String = "", message: String) {
    self.file = file
    self.line = line
    self.column = column
    self.rule = rule
    self.message = message
  }

  public func with(file: String, rule: String) -> Report {
    Report(file: file, line: line, column: column, rule: rule, message: message)
  }

  public static func < (lhs: Report, rhs: Report) -> Bool {
    if lhs.file != rhs.file { return lhs.file < rhs.file }
    if lhs.line != rhs.line { return lhs.line < rhs.line }
    if lhs.column != rhs.column { return lhs.column < rhs.column }
    if lhs.rule != rhs.rule { return lhs.rule < rhs.rule }
    return lhs.message < rhs.message
  }
}

/// Inline exception directive: `// coding-kit: allow[rule] -- reason`.
public struct AllowDirective: Sendable, Equatable {
  public let line: Int
  public let column: Int
  public let rule: String?
  public let hasReason: Bool
  public let covers: ClosedRange<Int>
}

/// The files that a rule reads.
public enum RuleScope: String, Sendable {
  case always = "Always"
  case outsideTests = "Outside tests"
  case outsideTestsAndMigrations = "Outside tests and migrations"
  case testsOnly = "Tests only"
}

/// Descriptor for one analyzer rule.
public struct Rule: Sendable {
  public let name: String
  public let summary: String
  public let profiles: Set<Profile>
  public let scope: RuleScope
  /// True for a rule about what a caller learns. Nobody else can call the code of an app, unless
  /// the file opens a listener.
  public let needsCaller: Bool
  public let check: @Sendable (SourceFile) -> [Report]

  public init(
    name: String,
    summary: String,
    profiles: Set<Profile>,
    scope: RuleScope = .outsideTests,
    needsCaller: Bool = false,
    check: @escaping @Sendable (SourceFile) -> [Report]
  ) {
    self.name = name
    self.summary = summary
    self.profiles = profiles
    self.scope = scope
    self.needsCaller = needsCaller
    self.check = check
  }

  /// Reports what the rule finds, when it reads files like this one.
  public func reports(in source: SourceFile) -> [Report] {
    switch scope {
    case .always: check(source)
    case .outsideTests: source.isTest ? [] : check(source)
    case .outsideTestsAndMigrations:
      source.isTest || isMigrationPath(source.projectPath) ? [] : check(source)
    case .testsOnly: source.isTest ? check(source) : []
    }
  }

  public func applies(to profile: Profile) -> Bool {
    profile == .all || profiles.contains(profile)
  }

  /// Says whether the rule reads a file under a profile.
  func applies(to profile: Profile, _ source: SourceFile) -> Bool {
    let hasCaller = !RuleRegistry.appleMobileProfiles.contains(profile) || source.opensListener
    return applies(to: profile) && (!needsCaller || hasCaller)
  }
}

/// Errors raised while reading or discovering Swift source files.
public enum SourceError: Error, CustomStringConvertible, Sendable {
  case unreadable(String)

  public var description: String {
    switch self {
    case .unreadable(let msg): msg
    }
  }
}

/// Parsed Swift source file ready for AST and text inspection.
public struct SourceFile: @unchecked Sendable {
  public let path: String
  /// The path from the root of the project, whose folders say what a file is for.
  let projectPath: String
  public let text: String
  public let tree: SourceFileSyntax
  public let converter: SourceLocationConverter
  public let allows: [AllowDirective]
  public let isTest: Bool
  public let imports: Set<String>

  /// Reads a file. A relative path starts at `folder`, or at the current one.
  public static func read(path: String, from folder: URL? = nil) throws -> SourceFile {
    let url = URL(fileURLWithPath: path, relativeTo: folder)
    let data: Data
    do {
      data = try Data(contentsOf: url)
    } catch {
      throw SourceError.unreadable("\(path): \(error.localizedDescription)")
    }
    guard let raw = String(data: data, encoding: .utf8) else {
      throw SourceError.unreadable("\(path): not UTF-8 text")
    }
    let stripped = raw.hasPrefix("\u{FEFF}") ? String(raw.dropFirst()) : raw
    return parse(path: path, text: stripped, projectPath: pathInProject(of: url, from: folder))
  }

  /// Parses text. `projectPath` says where the file lies when `path` starts somewhere else.
  public static func parse(path: String, text: String, projectPath: String? = nil) -> SourceFile {
    let tree = Parser.parse(source: text)
    let converter = SourceLocationConverter(fileName: path, tree: tree)
    let allows = extractAllows(from: tree, converter: converter)
    let imports = extractImports(from: tree)
    return SourceFile(
      path: path,
      projectPath: projectPath ?? path,
      text: text,
      tree: tree,
      converter: converter,
      allows: allows,
      isTest: isTestPath(projectPath ?? path) || importsTests(tree),
      imports: imports
    )
  }

  /// True for a file that takes connections from other machines.
  var opensListener: Bool {
    text.contains("Listener")
      && tree.tokens(viewMode: .sourceAccurate).contains {
        ["NWListener", "NetworkListener"].contains($0.text)
      }
  }

  public func location(of position: AbsolutePosition) -> (line: Int, column: Int) {
    let loc = converter.location(for: position)
    return (loc.line, loc.column)
  }

  public func report(at node: some SyntaxProtocol, message: String) -> Report {
    let loc = location(of: node.positionAfterSkippingLeadingTrivia)
    return Report(file: path, line: loc.line, column: loc.column, message: message)
  }

  public func report(line: Int, column: Int, message: String) -> Report {
    Report(file: path, line: line, column: column, message: message)
  }
}

private func extractImports(from tree: SourceFileSyntax) -> Set<String> {
  var result: Set<String> = []
  for item in tree.statements {
    if let decl = item.item.as(ImportDeclSyntax.self) {
      let moduleName = decl.path.map(\.name.text).joined(separator: ".")
      if !moduleName.isEmpty {
        result.insert(moduleName)
      }
    }
  }
  return result
}

/// True for a file that imports a test framework, also under `#if canImport(Testing)`.
private func importsTests(_ tree: SourceFileSyntax) -> Bool {
  SyntaxHelpers.nodes(
    ImportDeclSyntax.self, in: tree,
    prune: { $0.is(MemberBlockSyntax.self) || $0.is(CodeBlockSyntax.self) }
  ).contains { ["Testing", "XCTest"].contains($0.path.first?.name.text) }
}

/// The path of a file from the root of its repository or package. Without a root, it starts with the
/// name of the folder that the command runs in.
private func pathInProject(of file: URL, from start: URL?) -> String {
  let files = FileManager.default
  let resolved = file.standardizedFileURL.resolvingSymlinksInPath()
  var package: URL?
  var folder = resolved.deletingLastPathComponent()
  while folder.path != "/" {
    if files.fileExists(atPath: folder.appendingPathComponent(".git").path) {
      package = folder
      break
    }
    if files.fileExists(atPath: folder.appendingPathComponent("Package.swift").path) {
      package = folder
    }
    folder.deleteLastPathComponent()
  }
  let current = start ?? URL(fileURLWithPath: files.currentDirectoryPath)
  let above = current.standardizedFileURL.resolvingSymlinksInPath().deletingLastPathComponent()
  let isBelow = resolved.pathComponents.starts(with: above.pathComponents)
  let root =
    package ?? (isBelow ? above : resolved.deletingLastPathComponent().deletingLastPathComponent())
  return resolved.pathComponents.dropFirst(root.pathComponents.count).joined(separator: "/")
}

private let allowPrefix = "// coding-kit: allow"

/// Extracts `// coding-kit: allow[rule] -- reason` directives from SwiftSyntax line-comment trivia,
/// ignoring string literals, multiline strings, and `///` documentation comments.
public func extractAllows(from tree: SourceFileSyntax, converter: SourceLocationConverter)
  -> [AllowDirective]
{
  var commentEntries: [(line: Int, col: Int, comment: String, isAlone: Bool)] = []
  var codeLines = Set<Int>()

  for token in tree.tokens(viewMode: .sourceAccurate) {
    if token.tokenKind != .endOfFile {
      let tokLoc = converter.location(for: token.positionAfterSkippingLeadingTrivia)
      codeLines.insert(tokLoc.line)
    }

    func scanTrivia(_ trivia: Trivia, startPos: AbsolutePosition) {
      var offset = startPos.utf8Offset
      for piece in trivia {
        if case .lineComment(let text) = piece {
          let loc = converter.location(for: AbsolutePosition(utf8Offset: offset))
          commentEntries.append((loc.line, loc.column - 1, text, false))
        }
        offset += piece.sourceLength.utf8Length
      }
    }

    scanTrivia(token.leadingTrivia, startPos: token.position)
    scanTrivia(token.trailingTrivia, startPos: token.endPositionBeforeTrailingTrivia)
  }

  let resolved = commentEntries.map { entry in
    (
      line: entry.line, col: entry.col, comment: entry.comment,
      isAlone: !codeLines.contains(entry.line)
    )
  }
  let aloneSet = Set(resolved.filter(\.isAlone).map(\.line))
  var directives: [AllowDirective] = []

  for entry in resolved {
    guard let range = entry.comment.range(of: allowPrefix) else { continue }
    let after = String(entry.comment[range.upperBound...])
    let parsedRule: String?
    let rest: String
    if after.hasPrefix("["), let closeIdx = after.firstIndex(of: "]") {
      let inside = String(after[after.index(after: after.startIndex)..<closeIdx])
      parsedRule = inside.isEmpty ? nil : inside
      rest = String(after[after.index(after: closeIdx)...])
    } else {
      parsedRule = nil
      rest = ""
    }

    let hasReason: Bool
    if rest.hasPrefix(" -- ") {
      hasReason = !rest.dropFirst(4).trimmingCharacters(in: .whitespaces).isEmpty
    } else {
      hasReason = false
    }

    let covers: ClosedRange<Int>
    if entry.isAlone {
      var target = entry.line + 1
      while aloneSet.contains(target) {
        target += 1
      }
      covers = (entry.line + 1)...target
    } else {
      covers = entry.line...entry.line
    }

    let prefixChars = entry.comment.distance(from: entry.comment.startIndex, to: range.lowerBound)
    directives.append(
      AllowDirective(
        line: entry.line,
        column: entry.col + prefixChars + 1,
        rule: parsedRule,
        hasReason: hasReason,
        covers: covers
      )
    )
  }

  return directives
}

/// True for a file in a folder of tests. Its own name proves nothing: `SpeedTest.swift` may be the
/// feature of an app, and a test imports `Testing` or `XCTest`.
public func isTestPath(_ path: String) -> Bool {
  path.split(separator: "/").dropLast().contains { $0 == "tests" || $0.hasSuffix("Tests") }
}

/// True for a file that sets a database up, where a whole table is what you mean.
func isMigrationPath(_ path: String) -> Bool {
  let folders = path.split(separator: "/").dropLast().map { $0.lowercased() }
  return !Set(folders).isDisjoint(with: ["migration", "migrations", "seed", "seeds"])
}

/// True for tests that wait for real services.
func isIntegrationPath(_ path: String) -> Bool {
  let words = path.split(separator: "/").flatMap { Names.words(String($0)) }
  return !Set(words).isDisjoint(with: ["integration", "e2e"]) || path.contains("UITests")
}

private let ignoredDirectories: Set<String> = [
  ".git", ".build", ".swiftpm", "DerivedData", "Pods", "Carthage", "Checkouts", "node_modules",
  "testdata",
]

/// Discovers `.swift` files under the given file or directory targets.
public func discoverSwiftFiles(targets: [String]) throws -> [String] {
  let fm = FileManager.default
  var found = Set<String>()

  for target in targets {
    var isDir: ObjCBool = false
    guard fm.fileExists(atPath: target, isDirectory: &isDir) else {
      throw SourceError.unreadable("\(target): no such file or folder")
    }
    if !isDir.boolValue {
      found.insert(normalizePath(target))
      continue
    }

    var stack: [String] = [target]
    var addedForTarget = false
    while let dir = stack.popLast() {
      let entries: [String]
      do {
        entries = try fm.contentsOfDirectory(atPath: dir).sorted()
      } catch {
        throw SourceError.unreadable("\(dir): \(error.localizedDescription)")
      }
      for entry in entries {
        if entry.hasPrefix(".") || ignoredDirectories.contains(entry) {
          continue
        }
        let full = dir == "." ? entry : "\(dir)/\(entry)"
        var childIsDir: ObjCBool = false
        guard fm.fileExists(atPath: full, isDirectory: &childIsDir) else { continue }
        if childIsDir.boolValue {
          // A link to a folder can lead back to its parent.
          let type = try? fm.attributesOfItem(atPath: full)[.type] as? FileAttributeType
          if type != .typeSymbolicLink { stack.append(full) }
        } else if entry.hasSuffix(".swift") {
          found.insert(normalizePath(full))
          addedForTarget = true
        }
      }
    }
    if !addedForTarget {
      throw SourceError.unreadable("\(target): no Swift file in it")
    }
  }

  return found.sorted()
}

public func normalizePath(_ path: String) -> String {
  var p = path
  while p.hasPrefix("./") {
    p.removeFirst(2)
  }
  return p
}
