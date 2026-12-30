/// Sensitive and personal-data naming classifier aligned with Go (`sensitive.go`),
/// Rust (`names.rs`), Python (`names.py`), and TypeScript (`invariants/words.test.ts`).
public enum Names {
  public static let secrets: Set<String> = [
    "password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken",
    "sessiontoken", "clientsecret", "apikey", "privatekey", "secretkey", "signingkey",
    "encryptionkey", "authorization", "bearer", "jwt", "cookie", "setcookie",
    "creditcard", "cardnumber", "cvv", "ssn",
  ]

  public static let personal: Set<String> = [
    "email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip",
    "userip", "clientaddress", "urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
  ]

  public static let passwords: Set<String> = ["password", "passwd", "passphrase"]

  public static let passwordHashes: Set<String> = [
    "passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash",
    "hashedpassword", "hashpassword",
  ]

  public static let acts: Set<String> = [
    "change", "create", "forgot", "forgotten", "need", "needs", "require",
    "requires", "reset", "set", "show", "update",
  ]

  public static let sameData: Set<String> = ["number", "address", "value", "raw"]

  public static let hidden: Set<String> = [
    "has", "is", "hashed", "masked", "redacted", "encrypted",
  ]

  public static let opensNothing: Set<String> = [
    "page", "next", "prev", "previous", "cursor", "continuation",
    "first", "last", "stop", "max", "per",
  ]

  public static let ownMachines: Set<String> = ["server", "host", "node", "pod"]

  public static let hostHeaders: Set<String> = [
    "host", "x-forwarded-host", "x-forwarded-server", "x-original-host",
  ]

  public static let cacheHeaders: Set<String> = [
    "cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control",
  ]

  /// A cache looks at the address alone, unless `Vary` names one of these.
  public static let varyingHeaders: Set<String> = [
    "authorization", "cookie", "x-forwarded-host",
    "x-forwarded-proto", "x-forwarded-scheme",
  ]

  public static let highCardinality: Set<String> = [
    "id", "userid", "accountid", "customerid", "tenantid", "orgid", "orderid",
    "sessionid", "requestid", "traceid", "spanid", "correlationid", "uuid",
    "guid", "email", "phone", "ip", "ipaddress", "clientip", "remoteip",
    "url", "uri", "path", "query", "token", "username",
  ]

  /// Splits camelCase, PascalCase, snake_case, kebab-case, and dot-separated identifiers into lowercase words.
  public static func words(_ name: String) -> [String] {
    var found: [String] = []
    let separators: Set<Character> = [".", "_", "-", " ", "/"]
    let parts = name.split(whereSeparator: { separators.contains($0) })
    for part in parts {
      let letters = Array(part)
      var current = ""
      for i in letters.indices {
        let ch = letters[i]
        let isAfterSmall = i > 0 && !letters[i - 1].isUppercase
        let isBeforeSmall = i + 1 < letters.count && letters[i + 1].isLowercase
        if !current.isEmpty && ch.isUppercase && (isAfterSmall || isBeforeSmall) {
          found.append(current)
          current = ""
        }
        current.append(ch.lowercased())
      }
      if !current.isEmpty {
        found.append(current)
      }
    }
    if found.isEmpty {
      found.append(name.lowercased())
    }
    return found
  }

  private static func find(_ wordList: [String], in listed: Set<String>) -> Int? {
    guard let first = wordList.first, !hidden.contains(first) else {
      return nil
    }
    for last in wordList.indices.reversed() {
      let word = wordList[last]
      if last > 0 && listed.contains(wordList[last - 1] + word) {
        return last - 1
      }
      if listed.contains(word) {
        return last
      }
      if !sameData.contains(word) {
        return nil
      }
    }
    return nil
  }

  private static func isAfter(
    _ wordList: [String], at index: Int, word: String, before: Set<String>
  ) -> Bool {
    index > 0 && wordList[index] == word && before.contains(wordList[index - 1])
  }

  public static func endsIn(_ name: String, listed: Set<String>) -> Bool {
    let w = words(name)
    guard let at = find(w, in: listed) else { return false }
    return !isAfter(w, at: at, word: "token", before: opensNothing)
  }

  public static func isSecret(_ name: String) -> Bool {
    endsIn(name, listed: secrets)
  }

  public static func isPassword(_ name: String) -> Bool {
    let w = words(name)
    guard let first = w.first, !acts.contains(first) else { return false }
    return find(w, in: passwords) != nil
  }

  public static func isPasswordHash(_ name: String) -> Bool {
    let w = words(name)
    guard let first = w.first, first != "has" && first != "is" else { return false }
    let last = w.count - 1
    if passwordHashes.contains(w[last]) {
      return true
    }
    if last > 0 && passwordHashes.contains(w[last - 1] + w[last]) {
      return true
    }
    return false
  }

  public static func isPersonal(_ name: String) -> Bool {
    let w = words(name)
    if isSecret(name) || w == ["ip"] {
      return true
    }
    guard let at = find(w, in: personal) else { return false }
    return !isAfter(w, at: at, word: "ip", before: ownMachines)
  }

  public static func isHighCardinality(_ name: String) -> Bool {
    let w = words(name)
    guard let first = w.first, !hidden.contains(first) else { return false }
    if isPersonal(name) { return true }
    let last = w.count - 1
    if highCardinality.contains(w[last]) {
      return true
    }
    if last > 0 && highCardinality.contains(w[last - 1] + w[last]) {
      return true
    }
    return false
  }
}
