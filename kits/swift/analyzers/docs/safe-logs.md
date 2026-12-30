# safe-logs

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Outside tests

Logs are retained and shared widely; logging passwords, tokens, raw headers, or `os.Logger` secrets marked `privacy: .public` leaks working credentials.

## Bad

```swift
logger.info("login token=\(authToken, privacy: .public)")
```

## Good

```swift
logger.info("login token=\(authToken, privacy: .private)")
```
