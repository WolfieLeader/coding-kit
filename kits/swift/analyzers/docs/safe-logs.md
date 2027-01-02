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

## Details

`os_log("... \(token)")` and `Logger` of Apple hide a string by default, so only `privacy: .public` is reported there.

A function of your own is a log too when its name ends in `log` (`appLog("...")`), or starts with it and ends in a level (`logError("...")`). It hides nothing, so a secret in it is reported without `privacy: .public`.
