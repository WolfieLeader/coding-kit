# telemetry-keys

**Severity:** 🟡 Medium  
**Profiles:** `all`  
**Runs:** Always

PII in trace attributes leaks user data into observability backends, and unbounded IDs in metric dimensions explode time-series cardinality.

## Bad

```swift
let counter = Counter(label: "requests", dimensions: [("user_id", userID)])
```

## Good

```swift
let counter = Counter(label: "requests", dimensions: [("status", "ok")])
```

## Details

Reports what the code writes. Reading an attribute back passes.
