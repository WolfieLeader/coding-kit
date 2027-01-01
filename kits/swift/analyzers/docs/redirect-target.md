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

A check for slashes alone proves nothing: a browser reads `/\evil.example` as `//evil.example`. `next.hasPrefix("/orders/")` is enough. So is a redirect to a path that you build in the call (`"/packages/\(id)"`). The rule doesn't look into a function or a type that builds one, such as `SiteURL.package(name)`, and reports it.

A check counts until the name gets a new value: after `next = request.other` or `let next = request.other`, check it again. A variable is yours only when every value it gets is, and that holds for `guard var`, `if var`, and `self.target` too. `blocked.contains(next) == false` is a blocklist, and proves nothing.
