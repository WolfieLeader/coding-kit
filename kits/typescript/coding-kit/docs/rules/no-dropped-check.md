# no-dropped-check

Use the answer of every check, and return every answer that you make.

**Severity:** 🟠 High · **Stack:** Security, Hono, Next.js · **Runs:** Prod only

## Why

`timingSafeEqual` and `bcrypt.compare` say yes or no. They never stop the code. When nobody reads the answer, a wrong password signs in.

## ❌ Bad

```ts
import bcrypt from "bcrypt";

await bcrypt.compare(password, user.hash);
startSession(user);
```

In Hono an answer that is made and not returned is not sent. The code after it runs.

```ts
import { createMiddleware } from "hono/factory";

export const adminOnly = createMiddleware(async (c, next) => {
  if (!isAdmin(c)) c.json({ error: "forbidden" }, 403);
  await next();
});
```

`update` of an AES-GCM decipher gives the text before anything is checked. Only `final` compares the tag, so without it a changed message is read as a real one.

```ts
import { createDecipheriv } from "node:crypto";

const decipher = createDecipheriv("aes-256-gcm", key, iv);
decipher.setAuthTag(tag);
const text = decipher.update(sealed, undefined, "utf8");
```

## ✅ Good

```ts
import bcrypt from "bcrypt";

if (!(await bcrypt.compare(password, user.hash))) throw new Unauthorized();
startSession(user);
```

```ts
import { createMiddleware } from "hono/factory";

export const adminOnly = createMiddleware(async (c, next) => {
  if (!isAdmin(c)) return c.json({ error: "forbidden" }, 403);
  await next();
});
```

```ts
import { createDecipheriv } from "node:crypto";

const decipher = createDecipheriv("aes-256-gcm", key, iv);
decipher.setAuthTag(tag);
const text = decipher.update(sealed, undefined, "utf8") + decipher.final("utf8");
```

## Details

Reports a statement that is only a call of `timingSafeEqual`, `crypto.verify`, `createVerify(…).verify`, `crypto.subtle.verify`, `crypto.subtle.timingSafeEqual` of Workers, `compare` and `verify` of bcrypt and argon2, `Bun.password.verify`, or `safeParse`. A check that throws, such as `jwtVerify` or `schema.parse`, may stand alone, and so may one with a callback. A comparison with a made-up hash passes when its name says so (`DUMMY_HASH`, `NO_USER_HASH`, `fakeHash`): it makes sign-in take as long for a user who isn't there. Reports an answer too that nobody returns: `c.json(…)` and its likes in a file that uses Hono, `Response.json(…)`, `NextResponse.redirect(…)` and `new Response(…)`, also behind `isAdmin(c) || …` or an `await`. `await res.text()` reads an answer and passes. Reports too the `update` of a GCM, OCB or ChaCha20-Poly1305 decipher in a function that never calls its `final`. A decipher that the code hands on, pipes or returns passes, because someone else may finish it.
