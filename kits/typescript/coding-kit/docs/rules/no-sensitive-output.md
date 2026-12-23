# no-sensitive-output

Keep secrets, whole requests and error details out of logs and responses.

**Severity:** 🟠 High · **Stack:** Security, Hono · **Runs:** Backend (prod)

## Why

Logs are copied to many places, and a response goes to whoever asked. `env` and `req` hold keys and cookies, and an error's message can name hosts, paths and SQL.

## ❌ Bad

```ts
logger.info({ env }, "started");
```

```ts
c.json({ detail: err.message }, 500);
```

## ✅ Good

```ts
logger.info({ region: env.REGION }, "started");
```

```ts
logger.error({ err }, "payment failed");
c.json({ error: "payment_failed" }, 500);
```

## Details

Refuse whole `env`, whole `req`, env secrets and credentials in logs and responses, and error internals in responses (including `Bun.serve({ development: true })` without an `error` handler). The message of an error class that the project wrote may be sent past an `instanceof` that surely holds, its stack never. It follows a `const`, an error from `.catch((e) => ...)` or `onError`, and all headers at once (`c.req.header()`). A field named for a secret passes in a log when its value shows none: a fixed text, a yes or no, a hash, or the secret's name. A `const error` that holds only fixed texts and an error's `code` may be sent, and so may an `error: string`, unless a caller in the same file passes `String(err)`, `err.toString()`, `` `Failed: ${err}` `` or `err.message`.
