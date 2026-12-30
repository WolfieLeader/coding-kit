# token-check

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

Decoding JWT payloads without verifying signatures trusts attacker-forged claims, and tokens without `exp` remain valid forever.

## Bad

```swift
let claims = try jwt.unverified(token, as: SessionPayload.self)
```

## Good

```swift
let claims = try jwt.verify(token, as: SessionPayload.self)
```
