# fail-open

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

Returning `true` in a `catch` or `guard else` error path inside an authorization check grants access whenever a backend or verifier fails.

## Bad

```swift
func authorize(_ token: String) -> Bool {
  do { return try verify(token) }
  catch { return true }
}
```

## Good

```swift
func authorize(_ token: String) -> Bool {
  do { return try verify(token) }
  catch { return false }
}
```

## Details

Covers `catch`, `guard`, `if`, `?? true`, and `case .failure:` of a `switch`.
