import Foundation
import SwiftSyntax

/// A regular expression that is compiled once for the process.
struct Pattern: Sendable {
  private let regex: NSRegularExpression

  init(_ pattern: String, ignoringCase: Bool = true) {
    do {
      regex = try NSRegularExpression(
        pattern: pattern, options: ignoringCase ? [.caseInsensitive] : [])
    } catch {
      preconditionFailure("invalid pattern \(pattern): \(error)")
    }
  }

  func matches(_ text: String) -> Bool {
    firstMatch(in: text) != nil
  }

  /// The groups of the first match, where the first is the whole match, and the text after it.
  func firstMatch(in text: String) -> (groups: [String?], rest: String)? {
    let whole = NSRange(text.startIndex..., in: text)
    guard let match = regex.firstMatch(in: text, range: whole),
      let end = Range(match.range, in: text)?.upperBound
    else { return nil }
    let groups = (0..<match.numberOfRanges).map { index in
      Range(match.range(at: index), in: text).map { String(text[$0]) }
    }
    return (groups, String(text[end...]))
  }

  func replacing(in text: String, with template: String) -> String {
    regex.stringByReplacingMatches(
      in: text, range: NSRange(text.startIndex..., in: text), withTemplate: template)
  }
}

/// SQL that a file writes as a string literal.
struct SQLText {
  let node: StringLiteralExprSyntax
  /// Statements without comments or quoted values. An interpolation reads as the name `_x_`.
  let statements: [String]
  /// True when a query call takes the literal, so that keywords in lower case are SQL too.
  let isQuery: Bool

  private static let queryCalls: Set<String> = [
    "query", "execute", "raw", "run", "prepare", "simpleQuery", "unprepared", "makeStatement",
    "cachedStatement", "fetchAll", "fetchOne", "fetchCursor", "fetchSet", "SQLRequest", "SQL",
    "PostgresQuery", "SQLQueryString", "sqlite3_exec", "sqlite3_prepare_v2",
  ]
  private static let boundLabels: Set<String> = [
    "arguments", "binds", "bindings", "parameters", "values",
  ]

  private static let quoted = Pattern("'(?:[^']|'')*'")
  private static let comment = Pattern(#"--[^\n]*|/\*[\s\S]*?\*/"#)
  private static let keyword = Pattern(
    #"\b(?:SELECT|UPDATE|DELETE|INSERT|SET|LISTEN|PREPARE|CREATE|RETURNING)\b"#)

  /// Every literal of a file that holds an SQL keyword and isn't the value of a parameter.
  static func all(in source: SourceFile) -> [SQLText] {
    SyntaxHelpers.stringLiterals(in: source.tree).compactMap(SQLText.init)
  }

  init?(_ node: StringLiteralExprSyntax) {
    var text = Self.read(node)
    guard Self.keyword.matches(text) else { return nil }
    // `"DELETE FROM users " + "WHERE id = 1"` is one text.
    if let sequence = node.parent?.parent?.as(SequenceExprSyntax.self) {
      let elements = Array(sequence.elements)
      let start = elements.firstIndex { $0.id == ExprSyntax(node).id } ?? elements.count
      if elements.prefix(start).contains(where: { $0.is(StringLiteralExprSyntax.self) }) {
        return nil
      }
      for element in elements.dropFirst(start + 1) {
        if element.as(BinaryOperatorExprSyntax.self)?.operator.text == "+" { continue }
        text += element.as(StringLiteralExprSyntax.self).map(Self.read) ?? Self.placeholder(element)
      }
    }
    var isQuery = false
    for ancestor in SyntaxHelpers.ancestors(of: node) {
      if ancestor.is(ClosureExprSyntax.self) || ancestor.is(CodeBlockItemSyntax.self) { break }
      if let label = ancestor.as(LabeledExprSyntax.self)?.label?.text {
        if Self.boundLabels.contains(label) { return nil }
        if label == "sql" || label == "literal" { isQuery = true }
      }
      if let call = ancestor.as(FunctionCallExprSyntax.self) {
        let leaf = SyntaxHelpers.calleeLeafName(call.calledExpression)
        // The callee holds the query of `query("...").bind("...")`, and the argument a value.
        let isArgument = call.arguments.contains {
          $0.position <= node.position && node.position < $0.endPosition
        }
        if leaf == "bind" && isArgument { return nil }
        if Self.queryCalls.contains(leaf) && isArgument { isQuery = true }
      }
    }
    self.node = node
    self.isQuery = isQuery
    let bare = Self.comment.replacing(in: Self.quoted.replacing(in: text, with: "''"), with: " ")
    statements = bare.split(separator: ";").map {
      $0.trimmingCharacters(in: .whitespacesAndNewlines)
    }
  }

  private static func read(_ literal: StringLiteralExprSyntax) -> String {
    let flat = SyntaxHelpers.flatten(literal)
    var holes = flat.holes[...]
    return flat.text.reduce(into: "") { text, character in
      if character == SyntaxHelpers.hole {
        text += holes.popFirst().map(placeholder) ?? "_x_"
      } else {
        text.append(character)
      }
    }
  }

  /// `\(whereClause)` brings a filter of its own.
  private static func placeholder(_ expr: ExprSyntax) -> String {
    let words = SyntaxHelpers.referencedNames(in: expr).flatMap(Names.words)
    return words.contains("where") ? " WHERE _x_ " : "_x_"
  }

  /// Matches SQL and not prose: a query call takes the text, or its first keyword is in capitals.
  func isSQL(_ match: String?) -> Bool {
    guard let match else { return false }
    let first = match.prefix { $0.isLetter }
    return isQuery || first == first.uppercased()
  }

  /// A table or column: `users`, `"users"`, `public.users`, or an interpolation.
  static let name = #"(?:"[^"]+"|[A-Za-z_]\w*)(?:\s*\.\s*(?:"[^"]+"|[A-Za-z_]\w*))*"#

  /// The text up to the end of its statement, without what stands in parentheses: a `WHERE` in a
  /// subquery filters the subquery.
  static func sameLevel(_ text: String) -> String {
    var depth = 0
    var result = ""
    for character in text {
      if character == "(" { depth += 1 }
      if depth == 0 && character == ")" { break }
      if depth == 0 { result.append(character) }
      if character == ")" { depth -= 1 }
    }
    return result
  }

  /// `public."users"` and `users` name one table, as far as one file tells.
  static func lastPart(_ name: String) -> String {
    let last = name.split(separator: ".").last.map(String.init) ?? name
    return last.trimmingCharacters(in: CharacterSet(charactersIn: "\" \n\t")).lowercased()
  }
}
