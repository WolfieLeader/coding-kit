# guessable-token

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Outside tests

A generator that isn't cryptographic produces reset codes, session tokens, and nonces that somebody can predict.

## Bad

```swift
let resetToken = String(drand48())
```

## Good

```swift
let resetToken = SymmetricKey(size: .bits256)
```

## Details

Reports `rand`, `random`, `drand48`, the GameplayKit generators, and any generator that isn't the system's, when the result goes into a name such as `token`, `otp` or `nonce`. `Int.random(in:)` and `arc4random` draw from the system's secure generator and pass.
