# weak-crypto

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

MD5 and SHA-1 have practical collision attacks and must not guard integrity or authentication.

## Bad

```swift
let hash = Insecure.MD5.hash(data: payload)
```

## Good

```swift
let hash = SHA256.hash(data: payload)
```

## Details

Covers `Insecure.MD5`, `Insecure.SHA1`, and the MD5, SHA-1, DES and RC4 functions of CommonCrypto.
