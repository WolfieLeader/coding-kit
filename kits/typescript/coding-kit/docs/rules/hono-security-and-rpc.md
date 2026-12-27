# hono-security-and-rpc

Catches four Hono mistakes: open CORS, swallowed HTTP errors, echoed passwords and removed imports.

**Severity:** 🟠 High · **Stack:** Hono · **Runs:** Backend (prod)

## Why

`cors()` with credentials and any origin lets every site read a signed-in user's data. An `onError` that ignores `HTTPException` turns a 401 into a 500. A validator without a hook sends the request back in its error, password included.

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

## Details

Block `cors()` that sends credentials to any origin (`"*"`, `true`, or a function that echoes the origin), `onError` missing `HTTPException`, also with a handler of this file by its name, removed Hono v4 adapters, and, without a hook, validators whose default 400 echoes a password or the `authorization` header (`sValidator`, `vValidator`, `arktypeValidator`, `hono-openapi`'s `validator`). A body of only plain `z.string()` fields passes, since its error says only that a text is missing.
