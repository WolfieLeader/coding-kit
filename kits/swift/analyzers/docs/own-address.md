# own-address

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Building password reset or callback links from `Host` or `X-Forwarded-Host` lets an attacker poison links to point to their domain.

## Bad

```swift
let reset = "https://\(request.headers[.host] ?? "")/reset/\(code)"
```

## Good

```swift
let reset = "\(config.publicBaseURL)/reset/\(code)"
```
