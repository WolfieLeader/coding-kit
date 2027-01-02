# secret-answer

**Severity:** 🔴 Critical  
**Profiles:** `service`  
**Runs:** Outside tests

Serializing `passwordHash`, `apiKey`, or `clientSecret` inside response DTOs exposes credentials to callers and caches.

## Bad

```swift
struct UserResponse: Codable {
  let id: String
  let passwordHash: String
}
```

## Good

```swift
struct UserResponse: Codable {
  let id: String
  let displayName: String
}
```

## Details

A token passes in an answer whose name says that it gives one (`LoginResponse`), and as `csrfToken`, which a page has to read. A `csrfSecret` doesn't.
