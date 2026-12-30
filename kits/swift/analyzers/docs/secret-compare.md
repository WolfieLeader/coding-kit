# secret-compare

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Outside tests

Short-circuiting `==` leaks matching prefix lengths through response timing differences.

## Bad

```swift
if providedToken == expectedToken { allow() }
```

## Good

```swift
if constantTimeEqual(providedToken, expectedToken) { allow() }
```

## Details

A file that imports SwiftUI, UIKit, or another framework of an app is left alone: nobody can time a comparison on the owner's device. A length, `nil`, an empty text, a kind such as `TokenKind(.comma)`, and a password typed twice pass too. So does an integer or a `UUID`, when the file shows the type of one side: `==` compares it as a whole. When two types share a name, each one must hold a number. `UUID().uuidString` is text and is reported. What a store gives back, such as `TokenStore.load(.session)`, is a secret and is reported.
