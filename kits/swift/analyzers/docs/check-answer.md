# check-answer

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

Explicitly discarding (`_ =`) or ignoring C `OSStatus` / security verification return values lets invalid signatures, failed Keychain operations, or failed RNG calls pass silently.

## Bad

```swift
_ = SecTrustEvaluateWithError(trust, &error)
```

## Good

```swift
guard SecTrustEvaluateWithError(trust, &error) else { return false }
```

## Details

Nobody reads what a closure gives back to `queue.async { }`, to `Task { }`, or to a call whose own result is unused, so a check there is reported too. The action of a view, such as `Button("Save") { }`, and `group.addTask { }` are the same, unless code reads the results of the group (`for await status in group`).

These pass: `try verify(token)`, which throws its answer, `server.authorize(&request)`, which only puts credentials into a request, and a `SecItemDelete` right before a `SecItemAdd`, because the add fails when the old item is still there.
