# no-weak-crypto

Use SHA-256, AES-GCM and long keys where something is protected, and a slow hash for a password.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

MD5, SHA-1, DES, RC4 and ECB are broken, and a fixed IV gives away what two messages have in common. A hash that protects nothing, such as a cache key or an ETag, may be MD5. SHA-256 is right for a token, and wrong for a password: it is so fast that one graphics card tries billions of passwords a second.

## ❌ Bad

```ts
import { createHash } from "node:crypto";

const passwordHash = createHash("md5").update(password).digest("hex");
```

```ts
import { createHash } from "node:crypto";

const kept = createHash("sha1").update(resetCode).digest("hex");
```

```ts
import { createCipheriv } from "node:crypto";

createCipheriv("aes-256-gcm", key, Buffer.alloc(12));
```

```ts
import { createHash } from "node:crypto";

const stored = createHash("sha256").update(salt + password).digest("hex");
```

## ✅ Good

```ts
import { scrypt } from "node:crypto";

scrypt(password, salt, 64, save);
```

```ts
import { createCipheriv, randomBytes } from "node:crypto";

createCipheriv("aes-256-gcm", key, randomBytes(12));
```

```ts
import { createHash } from "node:crypto";

const etag = createHash("md5").update(body).digest("hex");
```

## Details

Refuse MD5/SHA-1 (including `Bun.CryptoHasher`, `Bun.MD5`, `Bun.SHA1`) where the hash guards something: a password, a token, a signature, or a code that opens an account (`resetCode`, `twoFactorCode`, `oneTimeCode`). A `statusCode` or a `zipCode` opens nothing, and a bare `code` counts only beside a name that says so, as in `login(email, code)`: it is source code as often, as in `verifyBundle(code)`. A cache key or ETag passes, and so does the SHA-1 that the list of leaked passwords (`api.pwnedpasswords.com`) asks for. A password in SHA-256 or any other fast hash is reported too, unless `bcrypt`, `scrypt` or their like takes the result, also through a const or a function of the same file (your own function named `hash` counts by the calls in its body, not by its name or a comment), or `timingSafeEqual` compares it in the same function. Also ECB/DES/RC4 ciphers, `createCipher`, static/zero IVs (one that `getRandomValues(iv)` or `iv.set(randomBytes(12))` fills passes, when it does so before the cipher and over the whole IV), one random IV that is made or filled when the module loads and used for every message, RSA and DSA keys under 2048 bits, and `minVersion` `TLSv1` or `TLSv1.1`.
