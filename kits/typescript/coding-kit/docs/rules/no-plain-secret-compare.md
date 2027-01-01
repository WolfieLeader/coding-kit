# no-plain-secret-compare

Compare a secret with `crypto.timingSafeEqual`, not with `===`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Prod only

## Why

`===` stops at the first character that differs, so the time it takes tells an attacker how much of a guess was right. The rule reports a caller's guess that meets a password, token, key, signature or HMAC. Two values that the program itself holds pass.

## ❌ Bad

```ts
if (provided === storedApiKey) {
  allow();
}
```

## ✅ Good

```ts
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (text: string) => createHash("sha256").update(text).digest();

if (timingSafeEqual(digest(provided), digest(storedApiKey))) {
  allow();
}
```

Asking whether there is a key at all tells an attacker nothing.

```ts
if (apiKey === "") {
  throw new Error("API_KEY is not set");
}
```

## Details

Require `crypto.timingSafeEqual` where a caller's guess meets a secret, token, signature or HMAC: with `===`, `.equals()`, `.localeCompare()`, `Buffer.compare()`, `Object.is()` or a `switch` (`switch (apiKey) { case given: … }`). `signatures.includes(expected)` and `authHeader.indexOf(apiKey)` count when both sides hold a secret. A list counts by itself: `tokens.includes(given)`, `[token].includes(given)`, `[...tokens].includes(given)` and `secrets[0] === given`, unless the code cuts it from a text (`text.split(" ")`) or writes out each item (`const tokens = ["if", "else"]`). A list cut from a secret of the environment counts by any name: `const allowed = process.env.API_TOKENS.split(",")`. Looking for the name of a secret passes: `secrets.includes(secretName)`, `tokens.includes(tokenId)`. `token.includes(".")` and `message.includes(token)` pass, and so does `tokens.has(token)`, which looks up a hash. `token.localeCompare(other) < 0` and a `sort` ask which comes first, so they pass too.

Besides passwords, tokens, keys and signatures, a secret is a code that signs someone in (`otp`, `otpCode`, `passcode`, `resetCode`, `verificationCode`), the hash of a password (`passwordHash`), and each of these with a number at the end (`token2`). A `statusCode`, a `Step.Otp` and a `tokenHash`, by which a random token is looked up, are none. `password1 === password2` passes: a form asks for it twice.

Two values that the program itself holds pass. So does a kept value that the next line replaces (`if (kept === token) return client; kept = token;`), a count (`const token = ++latest`), the `skipToken` that a file imports from TanStack Query, and a file format's own mark (`view.getUint32(0) === END_SIGNATURE`). Code that runs in a page passes too, also when it reads its own address (`new URLSearchParams(location.search)`). In a file that a page and a server share, a value from a request (`getCookie(c, "session")`) or from the environment is still reported.

- `extraSecretNames: ["codeHash"]` names secrets of your own. Each one counts at the end of a name, in any spelling, and for a list of them: `storedCodeHash`, `CODE_HASH`, `codeHashes`.
- `checkSetHas: true` also reports `apiKeys.has(given)`. A lookup by hash tells far less than `===`, so it is off at first. Turn it on where each secret has to go through `timingSafeEqual`.
- `allowLiterals: ["guest"]` names texts that are no secret.
