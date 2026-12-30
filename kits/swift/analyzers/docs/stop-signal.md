# stop-signal

**Severity:** 🟡 Medium  
**Profiles:** `service`  
**Runs:** Outside tests

Container orchestrators send `SIGTERM` during rolling deploys; handling only `SIGINT` drops in-flight requests.

## Bad

```swift
let signals: [UnixSignal] = [.sigint]
```

## Good

```swift
let signals: [UnixSignal] = [.sigint, .sigterm]
```
