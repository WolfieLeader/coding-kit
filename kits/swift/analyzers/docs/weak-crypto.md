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

MD5 and SHA-1 are reported wherever they run, because the code around a hash doesn't show who trusts it. The pin of a certificate (`Insecure.SHA1.hash(data: certificate).hex == pinned`), the check of an update, and a signature that others can make (`Insecure.MD5.hash(data: key + body)`) look like a plain checksum. For a cache key, or a protocol that asks for one, say so: `// coding-kit: allow[weak-crypto] -- reason`.

`HMAC<Insecure.MD5>` is reported, and `HMAC<Insecure.SHA1>` isn't: no attack on SHA-1 reaches it there, and one-time codes ([RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)) and OAuth 1 ask for it.
