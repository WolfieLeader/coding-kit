# mobile-insecure-storage

**Severity:** 🔴 Critical  
**Profiles:** `mobile, native-module`  
**Runs:** Outside tests

`UserDefaults` writes plain unencrypted plist files on disk; Apple explicitly warns against storing sensitive data there.

## Bad

```swift
UserDefaults.standard.set(accessToken, forKey: "authToken")
```

## Good

```swift
SecItemAdd(keychainQuery as CFDictionary, nil)
```

## Details

Covers `UserDefaults`, `@AppStorage` and `@SceneStorage`. A switch such as `hasToken: Bool` passes, and so does `nil` or an empty text, which takes the old value away.
