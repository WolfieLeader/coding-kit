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

A secret in front of the text is not a signature: SHA-256 can be continued, so an attacker adds to the text and gets a hash that is right. Use an HMAC.

```ts
import { createHash } from "node:crypto";

const signature = createHash("sha256").update(secret + body).digest("hex");
```

One salt for everyone lets one list of guesses open every account.

```ts
import { scryptSync } from "node:crypto";

const stored = scryptSync(password, "my-app-salt", 64);
```

```ts
import { randomBytes } from "node:crypto";

const resetToken = randomBytes(8).toString("hex");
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

```ts
import { createHmac } from "node:crypto";

const signature = createHmac("sha256", secret).update(body).digest("hex");
```

```ts
import { randomBytes } from "node:crypto";

const resetToken = randomBytes(32).toString("hex");
```

## Details

Refuse MD5/SHA-1 (including `Bun.CryptoHasher`, `Bun.MD5`, `Bun.SHA1`) where the hash guards something: a password, a token, a signature, or a code that opens an account (`resetCode`, `twoFactorCode`, `oneTimeCode`). A `statusCode` or a `zipCode` opens nothing, and a bare `code` counts only beside a name that says so, as in `login(email, code)`: it is source code as often, as in `verifyBundle(code)`. A cache key or ETag passes, and so does the SHA-1 that the list of leaked passwords (`api.pwnedpasswords.com`) asks for. A password in SHA-256 or any other fast hash is reported too, unless `bcrypt`, `scrypt` or their like takes the result, also through a const or a function of the same file (your own function named `hash` counts by the calls in its body, not by its name or a comment), or `timingSafeEqual` compares it in the same function. Also ECB/DES/RC4 ciphers, `createCipher`, static/zero IVs (one that `getRandomValues(iv)` or `iv.set(randomBytes(12))` fills passes, when it does so before the cipher and over the whole IV), one random IV that is made or filled when the module loads and used for every message, RSA and DSA keys under 2048 bits, and `minVersion` `TLSv1` or `TLSv1.1`.

Reports a hash over a secret and a text together (SHA-3 passes: nobody can add to what it read), a salt that is written in the code of `scrypt`, `pbkdf2` or `argon2` when it hashes a password, and `randomBytes` or `getRandomValues` of under 16 bytes for a token, a secret or a key. A `lockToken`, `leaseToken` or `syncToken` lets nobody in, and passes. A key made from a secret of the environment (`process.env.APP_KEY`, or `const { APP_KEY } = process.env`) may have a fixed salt, and tests may have both a fixed salt and a short token.
