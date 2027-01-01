# error-text

**Severity:** 🟡 Medium  
**Profiles:** `service`  
**Runs:** Outside tests

Returning `error.localizedDescription` or `String(describing: error)` in 5xx responses leaks SQL schema, hostnames, and internal paths.

## Bad

```swift
return Response(status: .internalServerError, body: .init(byteBuffer: .init(string: error.localizedDescription)))
```

## Good

```swift
logger.error("request failed: \(error)")
return Response(status: .internalServerError, body: .init(byteBuffer: .init(string: "internal server error")))
```

## Details

Follows a name of the text into `.init(string: text)`. A function in between, such as `publicMessage(for: error)`, chooses the text, and passes.
