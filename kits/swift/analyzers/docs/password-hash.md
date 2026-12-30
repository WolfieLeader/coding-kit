# password-hash

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

Unsalted fast hashes like SHA-256 can be brute-forced at billions of guesses per second on commodity GPUs.

## Bad

```swift
let digest = SHA256.hash(data: Data(password.utf8))
```

## Good

```swift
let key = derivePBKDF2(password: password, salt: salt, rounds: 600_000)
```
