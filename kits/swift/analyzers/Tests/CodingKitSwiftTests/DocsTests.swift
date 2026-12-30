import CodingKitSwift
import Foundation
import Testing

/// Runs the examples on the page of each rule.
@Suite("Rule pages")
struct DocsTests {
  static let docs = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().appendingPathComponent("../../docs").standardizedFileURL

  @Test(arguments: RuleRegistry.all.map(\.name))
  func examplesMatchTheRule(_ name: String) throws {
    let rule = try #require(RuleRegistry.all.first { $0.name == name })
    let page = try String(
      contentsOf: Self.docs.appendingPathComponent("\(name).md"), encoding: .utf8)
    #expect(page.contains("**Runs:** \(rule.scope.rawValue)"))

    let bad = try #require(example(in: page, under: "## Bad"))
      .replacingOccurrences(of: "<U+200B>", with: "\u{200B}")
    let good = try #require(example(in: page, under: "## Good"))
    #expect(!reports(bad, rule).isEmpty)
    #expect(reports(good, rule).isEmpty)
  }

  private func example(in page: String, under heading: String) -> String? {
    guard let start = page.range(of: "\(heading)\n\n```swift\n") else { return nil }
    let rest = page[start.upperBound...]
    return rest.range(of: "\n```").map { String(rest[..<$0.lowerBound]) }
  }

  private func reports(_ code: String, _ rule: Rule) -> [Report] {
    let path = rule.scope == .testsOnly ? "Tests/AppTests/AppTests.swift" : "Sources/App/App.swift"
    return CLI.analyze(
      source: SourceFile.parse(path: path, text: code), profile: .all, onlyRules: [rule.name])
  }
}
