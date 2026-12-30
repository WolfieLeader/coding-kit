# plain-http

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Outside tests

Cleartext `http://` and `ws://` traffic exposes credentials and payloads to any network observer. Localhost and in-cluster `.svc.cluster.local` addresses remain allowed.

## Bad

```swift
let url = URL(string: "http://payments.example.com/charge")!
```

## Good

```swift
let url = URL(string: "https://payments.example.com/charge")!
```
