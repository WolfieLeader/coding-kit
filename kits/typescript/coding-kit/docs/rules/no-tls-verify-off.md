# no-tls-verify-off

Keep the check of a server's certificate on.

**Severity:** 🟠 High · **Stack:** Security, Drizzle · **Runs:** Always

## Why

Without the check anyone on the network can answer as the server and read everything. For a private authority, trust its certificate instead of turning the check off.

## ❌ Bad

```ts
const options = { rejectUnauthorized: false };
```

Off in one case is off: `NODE_ENV` is easy to forget on a server.

```ts
const options = { rejectUnauthorized: isDev ? false : true };
```

`true` and `"require"` encrypt, and don't check who answers.

```ts
import { drizzle } from "drizzle-orm/postgres";

export const db = drizzle({ connection: { url, ssl: true } });
```

## ✅ Good

```ts
const options = { ca: readFileSync("/etc/ssl/internal-ca.pem") };
```

```ts
import { drizzle } from "drizzle-orm/postgres";

export const db = drizzle({ connection: { url, ssl: "verify-full" } });
```

## Options

The examples use:

```json
{
  "drizzleExplicitSsl": true
}
```

The kit sets `drizzleExplicitSsl` for Node and Bun. A Drizzle connection must then say `ssl` itself, because a connection string without `sslmode` is not encrypted.

## Details

Refuse `rejectUnauthorized: false`, also in one of two cases (`isDev ? false : true`, `strict ?? false`, `!isDev`, `NODE_ENV === "production"`), `NODE_TLS_REJECT_UNAUTHORIZED="0"`, no-op `checkServerIdentity`, and `drizzle-orm/postgres` `ssl: true` or `"require"` (on Node and Bun, also a connection with no `ssl`). What a test expects passes: `expect(connect).toHaveBeenCalledWith({ rejectUnauthorized: false })`.
