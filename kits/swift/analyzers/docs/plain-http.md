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

An address whose whole host is a value (`"http://\(host)/"`) passes only when the file shows that it is this machine: `let host = "localhost"`, also through a ternary or a `switch` whose every side is local. A parameter, `config.host` and the answer of a server can name any machine, so they are reported, and so is `given ?? "localhost"`. For a server that its owner runs on the same network, say so: `// coding-kit: allow[plain-http] -- reason`.

The names of XML namespaces pass by their address, such as `http://purl.org/dc/`. A name such as `NamespaceClient` or `placeholderURL` proves nothing.
