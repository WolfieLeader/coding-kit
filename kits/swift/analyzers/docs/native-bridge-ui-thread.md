# native-bridge-ui-thread

**Severity:** 🟠 High  
**Profiles:** `native-module`  
**Runs:** Outside tests

Expo `AsyncFunction`, Nitro `Promise.async`, and TurboModule methods run off the main thread by default; mutating UIKit views or controllers without `@MainActor` or `.runOnQueue(.main)` causes crashes and undefined behavior.

## Bad

```swift
final class FilesModule: Module {
  func definition() -> ModuleDefinition {
    AsyncFunction("showAlert") {
      UIApplication.shared.keyWindow?.rootViewController?.present(alert, animated: true)
    }
  }
}
```

## Good

```swift
final class FilesModule: Module {
  func definition() -> ModuleDefinition {
    AsyncFunction("showAlert") {
      UIApplication.shared.keyWindow?.rootViewController?.present(alert, animated: true)
    }.runOnQueue(.main)
  }
}
```

## Details

Code after `guard Thread.isMainThread else { return }` passes, but not in a closure that leaves the main thread again, such as `DispatchQueue.global().async { }`, `Task.detached { }`, or a `dataTask` callback. `UIPasteboard` passes: UIKit marks it as safe on every thread (`NS_SWIFT_SENDABLE`).
