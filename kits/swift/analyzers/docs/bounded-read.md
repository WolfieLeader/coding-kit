# bounded-read

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Outside tests

A small compressed payload can expand to gigabytes, and an unbounded HTTP body collection can exhaust server memory.

## Bad

```swift
let data = try await request.body.collect(upTo: .max)
```

## Good

```swift
let data = try await request.body.collect(upTo: 1_048_576)
```

## Details

In a file that imports Vapor, `body.collect()` passes: Vapor stops at 16 KB unless the app or the route sets another limit. `collect(max: nil)` and `collect(max: .unlimited)` are reported.
