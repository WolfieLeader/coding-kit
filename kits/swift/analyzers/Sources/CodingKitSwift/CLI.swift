import Foundation

/// Output sink abstraction so CLI execution is deterministic and unit-testable.
public struct CLIResult: Sendable, Equatable {
  public let exitCode: Int32
  public let stdout: String
  public let stderr: String
}

/// Command-line interface for `coding-kit-swift`.
public enum CLI {
  public static let version = "0.6.0"

  private static let usage =
    "usage: coding-kit-swift [--profile PROFILE] [--rule RULE]... [--allow RULE[:PATH]]... [--json] [--list-rules] [PATH]..."

  public static func main(_ arguments: [String]) -> Int32 {
    let result = run(arguments)
    if !result.stdout.isEmpty, let data = result.stdout.data(using: .utf8) {
      FileHandle.standardOutput.write(data)
    }
    if !result.stderr.isEmpty, let data = result.stderr.data(using: .utf8) {
      FileHandle.standardError.write(data)
    }
    return result.exitCode
  }

  public static func run(_ arguments: [String]) -> CLIResult {
    switch parseArguments(arguments) {
    case .help:
      return CLIResult(exitCode: 0, stdout: helpText(), stderr: "")
    case .version:
      return CLIResult(exitCode: 0, stdout: "coding-kit-swift \(version)\n", stderr: "")
    case .listRules:
      let lines = RuleRegistry.all.map { rule in
        let profiles = rule.profiles.map(\.rawValue).sorted().joined(separator: ",")
        return "\(rule.name)\t[\(profiles)]\t\(rule.summary)"
      }.joined(separator: "\n")
      return CLIResult(exitCode: 0, stdout: lines + "\n", stderr: "")
    case .error(let msg):
      return CLIResult(exitCode: 2, stdout: "", stderr: "\(usage)\ncoding-kit-swift: \(msg)\n")
    case .check(let opts):
      return executeCheck(opts)
    }
  }

  /// Runs active rules on a parsed `SourceFile`, applying inline exceptions and `--allow` filters.
  public static func analyze(
    source: SourceFile,
    profile: Profile = .service,
    onlyRules: Set<String> = [],
    allowed: Set<String> = []
  ) -> [Report] {
    let selected = RuleRegistry.all.filter { rule in
      if !onlyRules.isEmpty {
        return onlyRules.contains(rule.name)
      }
      return rule.applies(to: profile, source)
    }

    var found = Set<Report>()
    FileIndex.$current.withValue(FileIndex(source.tree)) {
      for rule in selected {
        for report in rule.reports(in: source) {
          found.insert(report.with(file: source.path, rule: rule.name))
        }
      }
    }

    let allowErrors = applyExceptions(
      source: source, ran: Set(selected.map(\.name)), found: &found)
    let filtered = found.filter { report in
      !allowed.contains(report.rule) && !allowed.contains("\(report.rule):\(source.path)")
    }
    return (Array(filtered) + allowErrors).sorted()
  }

  private static func applyExceptions(
    source: SourceFile, ran: Set<String>, found: inout Set<Report>
  ) -> [Report] {
    var errors: [Report] = []
    let known = RuleRegistry.names

    for directive in source.allows {
      let message: String
      if let rule = directive.rule {
        if !known.contains(rule) {
          message = "no rule is named \(rule)"
        } else if !directive.hasReason {
          message = "say why: allow[\(rule)] -- the reason"
        } else {
          let before = found.count
          found = found.filter { !($0.rule == rule && directive.covers.contains($0.line)) }
          // A rule that didn't run says nothing about its exceptions.
          if found.count < before || !ran.contains(rule) {
            continue
          }
          message = "\(rule) finds nothing here, so delete the exception"
        }
      } else {
        message = "name the rule: allow[rule] -- the reason"
      }
      errors.append(
        Report(
          file: source.path,
          line: directive.line,
          column: directive.column,
          rule: "allow",
          message: message
        )
      )
    }

    return errors
  }

  private static func executeCheck(_ opts: Options) -> CLIResult {
    var unreadable: [String] = []
    var files: [String] = []

    do {
      files = try discoverSwiftFiles(targets: opts.targets)
    } catch {
      unreadable.append("\(error)")
    }

    var reports: [Report] = []
    for path in files {
      do {
        let source = try SourceFile.read(path: path)
        reports.append(
          contentsOf: analyze(
            source: source,
            profile: opts.profile,
            onlyRules: opts.rules,
            allowed: opts.allowed
          )
        )
      } catch {
        unreadable.append("\(error)")
      }
    }

    reports.sort()

    var out = ""
    if opts.json {
      let encoder = JSONEncoder()
      encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
      if let data = try? encoder.encode(reports), let text = String(data: data, encoding: .utf8) {
        out = text + "\n"
      }
    } else {
      for r in reports {
        out += "\(r.file):\(r.line):\(r.column): \(r.rule): \(r.message)\n"
      }
    }

    let err = unreadable.map { "coding-kit-swift: \($0)\n" }.joined()
    if !unreadable.isEmpty {
      return CLIResult(exitCode: 2, stdout: out, stderr: err)
    }
    return CLIResult(exitCode: reports.isEmpty ? 0 : 1, stdout: out, stderr: "")
  }

  private static func helpText() -> String {
    let ruleLines = RuleRegistry.all.map { "  \($0.name): \($0.summary)" }.joined(separator: "\n")
    return """
      \(usage)

      Finds bugs, security issues, and native-bridge mistakes in Swift using SwiftSyntax.

        PATH                   a Swift file or directory (default: .)
        --profile PROFILE      service (default), mobile, native-module, library, cli, all
        --rule RULE            run only the named rule (repeatable)
        --allow RULE[:PATH]    turn a rule off globally or for one file
        --json                 output findings as JSON
        --list-rules           list all available rules
        --version              show the version
        -h, --help             show this text

      rules:
      \(ruleLines)

      Inline exception: // coding-kit: allow[RULE] -- the reason
      Exit codes: 0 clean, 1 findings, 2 usage or read error.

      """
  }

  private struct Options {
    var profile: Profile = .service
    var rules: Set<String> = []
    var allowed: Set<String> = []
    var json = false
    var targets: [String] = []
  }

  private enum ParsedRequest {
    case check(Options)
    case help
    case version
    case listRules
    case error(String)
  }

  private static func parseArguments(_ arguments: [String]) -> ParsedRequest {
    var opts = Options()
    var acceptFlags = true
    var idx = 0

    while idx < arguments.count {
      let arg = arguments[idx]
      idx += 1

      if !acceptFlags || !arg.hasPrefix("-") {
        opts.targets.append(arg)
        continue
      }
      if arg == "--" {
        acceptFlags = false
        continue
      }
      if arg == "-h" || arg == "--help" {
        return .help
      }
      if arg == "--version" {
        return .version
      }
      if arg == "--list-rules" {
        return .listRules
      }
      if arg == "--json" {
        opts.json = true
        continue
      }
      if arg == "--profile" || arg.hasPrefix("--profile=") {
        let value: String
        if arg == "--profile" {
          guard idx < arguments.count else { return .error("--profile needs a value") }
          value = arguments[idx]
          idx += 1
        } else {
          value = String(arg.dropFirst("--profile=".count))
        }
        guard let profile = Profile(rawValue: value) else {
          return .error("unknown profile \(value)")
        }
        opts.profile = profile
        continue
      }
      if arg == "--rule" || arg.hasPrefix("--rule=") {
        let value: String
        if arg == "--rule" {
          guard idx < arguments.count else { return .error("--rule needs a rule name") }
          value = arguments[idx]
          idx += 1
        } else {
          value = String(arg.dropFirst("--rule=".count))
        }
        guard RuleRegistry.names.contains(value) else {
          return .error("no rule is named \(value)")
        }
        opts.rules.insert(value)
        continue
      }
      if arg == "--allow" || arg.hasPrefix("--allow=") {
        let value: String
        if arg == "--allow" {
          guard idx < arguments.count else { return .error("--allow needs a rule") }
          value = arguments[idx]
          idx += 1
        } else {
          value = String(arg.dropFirst("--allow=".count))
        }
        let parts = value.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
        let rule = String(parts[0])
        guard RuleRegistry.names.contains(rule) else {
          return .error("no rule is named \(rule)")
        }
        let path = parts.count == 2 ? normalizePath(String(parts[1])) : nil
        if path == "" {
          return .error("--allow \(rule): needs a path after the colon")
        }
        opts.allowed.insert(path.map { "\(rule):\($0)" } ?? rule)
        continue
      }
      return .error("unknown option \(arg)")
    }

    if opts.targets.isEmpty {
      opts.targets = ["."]
    }
    return .check(opts)
  }
}
