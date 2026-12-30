# require-token-checks

Check a token before you believe it, and give it an end when you sign it.

**Severity:** 🔴 Critical · **Stack:** Security, Services · **Runs:** Prod only

## Why

The text of a JWT can be read and written by everyone. Only its signature says who made it. A token that says `"role": "admin"` and is only decoded makes anyone an admin.

## ❌ Bad

```ts
import { decodeJwt } from "jose";

const { sub } = decodeJwt(token);
```

A token with no end works forever, also after someone stole it.

```ts
import jwt from "jsonwebtoken";

const token = jwt.sign({ sub: user.id }, env.SECRET);
```

Nothing ties this code to the visitor who began to sign in.

```ts
const body = new URLSearchParams({ grant_type: "authorization_code", code: c.req.query("code") ?? "" });
```

A signature says who signed a token, not whom it is for. One that the same provider made for another app opens this one too.

```ts
import { jwtVerify } from "jose";

const { payload } = await jwtVerify(token, key);
```

Without `algorithms`, `jsonwebtoken` picks one by what the token and the key look like.

```ts
import jwt from "jsonwebtoken";

jwt.verify(token, publicKey, { issuer: "https://auth.example.com" });
```

## ✅ Good

```ts
import { jwtVerify } from "jose";

const { payload } = await jwtVerify(token, key, { issuer: "https://auth.example.com", audience: "web" });
```

```ts
import jwt from "jsonwebtoken";

const token = jwt.sign({ sub: user.id }, env.SECRET, { expiresIn: "15m" });
```

A provider token for Apple's push service has no `exp`: Apple counts an hour from `iat`.

```ts
import { SignJWT } from "jose";

const token = await new SignJWT({ iss: env.APPLE_TEAM_ID })
  .setProtectedHeader({ alg: "ES256", kid: env.APPLE_KEY_ID })
  .setIssuedAt()
  .sign(key);
```

```ts
if (c.req.query("state") !== getCookie(c, "state")) return c.text("Sign in again", 400);
const body = new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier });
```

## Details

Reports `jwtVerify` of `jose` when it is told none of `issuer`, `audience` and `algorithms`. With a key set from `createRemoteJWKSet`, also in a field or a getter (`this.jwks`), `algorithms` alone is not enough: the keys sign for every app of that provider. `verify` of `hono/jwt` is asked for `iss` or `aud`. Code that compares `payload.iss` or `payload.aud` itself passes, also in a schema (`iss: z.literal(ISSUER)`). Code that only reads or logs them doesn't. Reports `verify` of `jsonwebtoken` without `algorithms`, but for a key with `secret` in its name: with one, only the HMAC algorithms pass. So does a file that also signs these tokens with its one `new SignJWT` or `sign` of `hono/jwt`, and so do options that the rule can't read. With a key of your own, code that compares what the token is for passes too (`payload.type !== "access"`). Reports `decodeJwt` and `UnsecuredJWT.decode` of `jose`, and `decode` of `jsonwebtoken`, `hono/jwt` and `jwt-decode`. These pass: a read of only the times (`exp`, `iat`) or of the `header`, which says which key to check with (`if (!decoded) return` alone is no such read: anyone can write a token that is there); a token that the same function also verifies, unless an empty `catch` drops that answer, or has just signed; an `id_token` that came straight from the provider; and code of a page, which has no key to check with. Reports a token that is signed with no end, when the claims and the options are written in the same place. One token passes without an end: `iss` and `iat` and no other claim, signed with `ES256` and a `kid`. That is [the provider token of Apple's push service](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns), which refuses it an hour after `iat`, and it says nothing about a user. With a `sub`, an `aud` or any other claim it needs an end. Checking for `exp` where the token is read is not asked for: the signer decides it. Reports an exchange of an `authorization_code` in a file whose code never mentions `state`, `nonce` or a `code_verifier`. A comment that does is no check. The rule sees one file: when another one checks the `state`, say so in a disable with a reason.
