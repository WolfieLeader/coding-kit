# native-bridge-sync-blocking

**Severity:** 🔴 Critical  
**Profiles:** `native-module`  
**Runs:** Outside tests

Synchronous Expo `Function`, Nitro non-`Promise`, and TurboModule methods execute on the JavaScript thread, so blocking I/O freezes JS execution and `DispatchQueue.main.sync` can deadlock.

## Bad

```swift
final class FilesModule: Module {
  func definition() -> ModuleDefinition {
    Function("loadFile") { (url: URL) in
      return try Data(contentsOf: url)
    }
  }
}
```

## Good

```swift
final class FilesModule: Module {
  func definition() -> ModuleDefinition {
    AsyncFunction("loadFile") { (url: URL) in
      return try Data(contentsOf: url)
    }
  }
}
```
