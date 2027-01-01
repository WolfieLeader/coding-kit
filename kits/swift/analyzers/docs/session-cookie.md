# session-cookie

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Missing cookie flags expose session tokens to XSS (`HttpOnly`), cleartext interception (`Secure`), and CSRF (`SameSite`).

## Bad

```swift
let cookie = Cookie(name: "session", value: sid)
```

## Good

```swift
let cookie = Cookie(name: "session", value: sid, httpOnly: true, secure: true, sameSite: .lax)
```

## Details

A flag counts in the call, and on a later line (`cookie.isSecure = true`).

Covers Vapor's own session too: the cookie that `SessionsConfiguration(cookieName:)` or a `cookieFactory` makes. The cookie of another middleware is read by its own name.
