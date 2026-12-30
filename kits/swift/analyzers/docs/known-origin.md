# known-origin

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Prefix checks like `origin.hasPrefix("https://example.com")` match `https://example.com.evil.test`, and wildcard CORS with credentials exposes authenticated responses.

## Bad

```swift
if origin.hasPrefix("https://example.com") { allow() }
```

## Good

```swift
if allowedOrigins.contains(origin) { allow() }
```
