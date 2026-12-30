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
