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

## ✅ Good

```ts
import { jwtVerify } from "jose";

const { payload } = await jwtVerify(token, key, { issuer: "https://auth.example.com", audience: "web" });
```

```ts
import jwt from "jsonwebtoken";

const token = jwt.sign({ sub: user.id }, env.SECRET, { expiresIn: "15m" });
```

```ts
if (c.req.query("state") !== getCookie(c, "state")) return c.text("Sign in again", 400);
const body = new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier });
```

## Details

Reports `decodeJwt` and `UnsecuredJWT.decode` of `jose`, and `decode` of `jsonwebtoken`, `hono/jwt` and `jwt-decode`. These pass: a read of only the times (`exp`, `iat`) or of the `header`, which says which key to check with (`if (!decoded) return` alone is no such read: anyone can write a token that is there); a token that the same function also verifies, unless an empty `catch` drops that answer, or has just signed; an `id_token` that came straight from the provider; and code of a page, which has no key to check with. Reports a token that is signed with no end, when the claims and the options are written in the same place. Checking for `exp` where the token is read is not asked for: the signer decides it. Reports an exchange of an `authorization_code` in a file that never mentions `state`, `nonce` or a `code_verifier`. The rule sees one file: when another one checks the `state`, say so in a disable with a reason.
