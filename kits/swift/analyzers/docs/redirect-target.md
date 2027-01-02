# redirect-target

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Unvalidated redirects turn trusted URLs into open redirectors for phishing campaigns.

## Bad

```swift
func login(next: String) -> Response { return Response.redirect(to: next) }
```

## Good

```swift
func login(next: String) -> Response {
  guard ["/account", "/orders"].contains(next) else { return Response.redirect(to: "/") }
  return Response.redirect(to: next)
}
```

## Details

These pass: a path or a host of your own before the value (`"\(baseURL)/orders/\(id)"`), a value that an allowlist checked or gave back (`allowed.first(where: { $0 == next })`), an `if` or `switch` expression whose branches all pass, and an enum case named `redirect`.

A check for slashes alone proves nothing: a browser reads `/\evil.example` as `//evil.example`, and drops a tab between two slashes. `next.hasPrefix("/orders/")` is enough. So is a redirect to a path that you build in the call (`"/packages/\(id)"`). To take any path of your site, check all four: `/` at the start, no `//`, no backslash, and no control character (`next.rangeOfCharacter(from: .controlCharacters) == nil`).

A helper of the same file counts as if its body stood at the call, so an `isLocalPath(next)` that only looks for slashes is reported. So is `safePath(next)` when it gives back a value that it didn't check. The rule sees only the name of a helper in another file, and trusts `isAllowed(next)`, `isValidPath(next)` and their like. It reports the result of any other function or type, such as `SiteURL.package(name)`.

A check counts until the name gets a new value: after `next = request.other` or `let next = request.other`, check it again. A variable is yours only when every value it gets is, and that holds for `guard var`, `if var`, and `self.target` too. `blocked.contains(next) == false` is a blocklist, and proves nothing.
