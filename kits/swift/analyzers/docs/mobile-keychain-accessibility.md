# mobile-keychain-accessibility

**Severity:** 🟠 High  
**Profiles:** `mobile, native-module`  
**Runs:** Outside tests

`kSecAttrAccessibleAlways` and `kSecAttrAccessibleAlwaysThisDeviceOnly` were deprecated in iOS 12 / macOS 10.14 because items remain readable even before first unlock.

## Bad

```swift
let attrs: [String: Any] = [kSecAttrAccessible as String: kSecAttrAccessibleAlways]
```

## Good

```swift
let attrs: [String: Any] = [kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
```

## Details

A `case` that only recognizes an old item passes, and so does `Constant("ALWAYS") { ... }` of Expo, which only gives JavaScript the raw value.
