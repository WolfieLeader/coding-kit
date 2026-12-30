# hono-security-and-rpc

Catches six Hono mistakes: open CORS, an echoed `Origin`, a served project folder, swallowed HTTP errors, echoed passwords and removed imports.

**Severity:** 🟠 High · **Stack:** Hono · **Runs:** Backend (prod)

## Why

`cors()` with credentials and any origin lets every site read a signed-in user's data. `serveStatic` with the project folder as its `root` sends your source, `package.json` and `.env` to who asks. An `onError` that ignores `HTTPException` turns a 401 into a 500. A validator without a hook sends the request back in its error, password included.

## ❌ Bad

```ts
import { Hono } from "hono";
import { cors } from "hono/cors";

app.use("*", cors({ origin: (origin) => origin, credentials: true }));
```

```ts
import { Hono } from "hono";

app.onError((err, c) => c.json({ error: "internal" }, 500));
```

```ts
import { vValidator } from "@hono/valibot-validator";

app.post("/login", vValidator("json", schema), (c) => signIn(c.req.valid("json").password));
```

```ts
import { Hono } from "hono";

app.use("*", async (c, next) => {
  c.header("Access-Control-Allow-Origin", c.req.header("Origin"));
  c.header("Access-Control-Allow-Credentials", "true");
  await next();
});
```

```ts
import { serveStatic } from "@hono/node-server/serve-static";

app.use("*", serveStatic({ root: "." }));
```

## ✅ Good

```ts
import { Hono } from "hono";
import { cors } from "hono/cors";

app.use("*", cors({ origin: ["https://app.example.com"], credentials: true }));
```

```ts
import { HTTPException } from "hono/http-exception";

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  return c.json({ error: "internal" }, 500);
});
```

```ts
import { serveStatic } from "@hono/node-server/serve-static";

app.use("*", serveStatic({ root: "./public" }));
```

## Details

Block `cors()` that sends credentials to any origin (`"*"`, `true`, or a function that echoes the origin), the same written by hand (the request's own `Origin` in `Access-Control-Allow-Origin`, also as `origin ? origin : "*"`, beside `Access-Control-Allow-Credentials: true`; code that first looks at the text of the origin passes, with a list, a pattern or a `switch`, and `if (origin)` or one refused site is no such look), `serveStatic` of the project folder (`root: "."`, or none, unless the route names a folder in it, as `/static/*` does), `onError` missing `HTTPException`, also with a handler of this file by its name, removed Hono v4 adapters, and, without a hook, validators whose default 400 echoes a password or the `authorization` header (`sValidator`, `vValidator`, `arktypeValidator`, `hono-openapi`'s `validator`). A body of only plain `z.string()` fields passes, since its error says only that a text is missing.

A look at the origin has to leave no way in for other sites. `origin.startsWith("https://")`, `origin.includes("example.com")`, `/example\.com/.test(origin)` and `origin.endsWith("example.com")` let one in, so they don't count, in a handler or in the `origin` function of `cors()`, nor when they ask `new URL(origin).hostname`. In `/^https:\/\/a\.com|b\.com$/` each side of the `|` is open at one end. `origin.endsWith(".example.com")` and a pattern from `^` to `$` do.

With the `z.object({ … })` of a validator in the same file, only its own fields say whether the body holds a secret. An `onError` that sends the visitor back with `c.redirect(…)` hides no status, and passes. `hono/cloudflare-pages` has no replacement in Hono 5: deploy the app as a Worker with static assets.
