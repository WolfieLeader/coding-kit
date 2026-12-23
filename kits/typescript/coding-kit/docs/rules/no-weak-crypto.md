# no-weak-crypto

Use SHA-256, AES-GCM and long keys where something is protected.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

MD5, SHA-1, DES, RC4 and ECB are broken, and a fixed IV gives away what two messages have in common. A hash that protects nothing, such as a cache key or an ETag, may be MD5.

## ❌ Bad

```ts
import { createHash } from "node:crypto";

const passwordHash = createHash("md5").update(password).digest("hex");
```

```ts
import { createCipheriv } from "node:crypto";

createCipheriv("aes-256-gcm", key, Buffer.alloc(12));
```

## ✅ Good

```ts
import { createCipheriv, randomBytes } from "node:crypto";

createCipheriv("aes-256-gcm", key, randomBytes(12));
```

```ts
import { createHash } from "node:crypto";

const etag = createHash("md5").update(body).digest("hex");
```

## Details

Refuse MD5/SHA-1 (including `Bun.CryptoHasher`, `Bun.MD5`, `Bun.SHA1`) where the hash guards something: a password, a token, a signature. A cache key or ETag passes, and so does the SHA-1 that the list of leaked passwords (`api.pwnedpasswords.com`) asks for. Also ECB/DES/RC4 ciphers, `createCipher`, static/zero IVs, one random IV that is made or filled when the module loads and used for every message, RSA and DSA keys under 2048 bits, and `minVersion` `TLSv1` or `TLSv1.1`.
