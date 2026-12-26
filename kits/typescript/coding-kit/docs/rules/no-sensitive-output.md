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

```ts
c.json({ passwordHash: user.passwordHash });
```

```ts
export const GET = () => new Response(accessToken);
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

Refuse whole `env`, whole `req`, env secrets and credentials in logs and responses, and error internals in responses (including `Bun.serve({ development: true })` without an `error` handler). The message of an error class that the project wrote may be sent past an `instanceof` that surely holds, its stack never. It follows a `const`, an error from `.catch((e) => ...)` or `onError`, the parts of `catch ({ message, stack })`, and all headers at once (`c.req.header()`). Next.js's `NextResponse`, `res.end()` and `res.write()` answer too, and a private `this.#logger` logs. A `const env` that holds the name of an environment (`process.env.NODE_ENV ?? "development"`) or a public variable (`NEXT_PUBLIC_*`) isn't the whole `env`; one that holds `process.env.DATABASE_URL` is reported, and what a language model spent (`tokenUsage`, `tokenBudget`, `timeToFirstToken`) is no token. A field named for a secret passes in a log when its value shows none: a fixed text, a yes or no, the hash of a token that the line makes (`hashToken(token)`), or the secret's name.

The stored hash of a password, PIN, one-time code, recovery code, API key, token or secret is a credential too: people guess the password from it. So `passwordHash`, `argon2Hash`, `otp_hash`, `apiKeyHash` and `tokenHash` are reported in logs and answers, and `commitHash`, `contentHash` or a plain `hash` isn't. A log may hold the hash of a random token that the same file makes: `const tokenHash = hashToken(token); logger.info({ tokenHash })`. The hash of a password, a PIN or a code stays out, also when the line makes it (`{ pinHash: sha256(pin) }`, `{ password: hashPassword(password) }`), because a list of guesses finds what it was made from.

An answer with a `token`, `secret` or `apiKey`, such as `c.json({ token })`, passes on purpose: an endpoint may hand its owner a new one, or repeat what the request sent, and one line can't tell these from a leak. The name in the answer says that the endpoint means to hand it over, so `new Response(JSON.stringify({ token }))` passes too. A token that is the whole text of an answer has no such name: `new Response(accessToken)` and `c.text(apiKey)` are reported, except a CSRF token, a public key, and what goes into a cache (`cache.put(key, new Response(token))`). `c.json(apiKey)` passes, because `apiKey` can be a row with only its ID and its name. A secret that surely belongs to the server is reported in every form: an environment secret, a password, a private key, a cookie, a reset token or a stored hash.

A `const error` that holds only fixed texts and an error's `code` may be sent, and so may an `error: string`, unless a caller in the same file passes `String(err)`, `err.toString()`, `` `Failed: ${err}` `` or `err.message`.

`contextNames: ["answer"]` replaces the names that an answer's object has: `c`, `ctx`, `context`, `res`, `response`, `reply` and `HttpServerResponse`.
