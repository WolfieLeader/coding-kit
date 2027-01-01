# weak-crypto

**Severity:** 🔴 Critical  
**Profiles:** `all`  
**Runs:** Outside tests

MD5 and SHA-1 have practical collision attacks and must not guard integrity or authentication.

## Bad

```swift
let signature = Insecure.MD5.hash(data: payload)
```

## Good

```swift
let signature = HMAC<SHA256>.authenticationCode(for: payload, using: key)
```

## Details

Covers `Insecure.MD5`, `Insecure.SHA1`, and the MD5, SHA-1, DES and RC4 functions of CommonCrypto.

A hash is reported when a name says that it guards something: a password, a PIN, a nonce, a token, a salt, a signature, a session, or a code that opens an account (`activationCode`). The rule reads these names:

- **The statement,** and the lines that made what goes into the hash (`let data = Data(form.password.utf8)`).
- **The code around it:** the function, the `init` or the property, their parameters, and the type.
- **Each use in the same file** of the variable or the helper that holds the hash. `password.md5` reports the helper `String.md5`. A use in another file isn't seen.

A checksum, a cache key, and a UUID of version 5 may use any hash. A broken cipher is always reported.

`HMAC<Insecure.MD5>` is reported, and `HMAC<Insecure.SHA1>` isn't: no attack on SHA-1 reaches it there, and one-time codes ([RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)) and OAuth 1 ask for it.
