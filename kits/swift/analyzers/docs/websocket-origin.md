# websocket-origin

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Browsers send ambient cookies on cross-site WebSocket handshakes; accepting every origin permits cross-site WebSocket hijacking.

## Bad

```swift
router.webSocket("/ws") { _, _ in }
```

## Good

```swift
router.webSocket("/ws", shouldUpgrade: { req in allowedOrigins.contains(req.headers[.origin] ?? "") }) { _, _ in }
```
