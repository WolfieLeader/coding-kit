# cipher-nonce

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

Reusing a nonce with the same key in AES-GCM or ChaChaPoly reveals XORed plaintexts and leaks the authentication key.

## Bad

```swift
let sealed = try AES.GCM.seal(data, using: key, nonce: AES.GCM.Nonce(data: Data(repeating: 0, count: 12)))
```

## Good

```swift
let sealed = try AES.GCM.seal(data, using: key)
```

## Details

A nonce from before a loop is reused by each round, and so is one from before `messages.map { }`. `map` of an optional runs once and passes.
