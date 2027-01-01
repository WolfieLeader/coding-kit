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

## Details

An address whose whole host is a value (`"http://\(host)/"`) passes when a parameter, a setting, or another device gives it, because whoever gave it chose it. The rule follows the constants of the file, so `let host = "api.example.com"` is reported, also as one side of a ternary or of `??`. So is a constant of another type, such as `Config.apiHost`, and an address with a password in it.

The names of XML namespaces pass by their address, such as `http://purl.org/dc/`. A name such as `NamespaceClient` or `placeholderURL` proves nothing.
