# no-module-state

Don't keep one request's data where the next request finds it.

**Severity:** 🟠 High · **Stack:** Core TypeScript, TanStack, Drizzle · **Runs:** Prod only

## Why

A variable at the top of a server file lives as long as the server. One user's data can reach another user, and a list that only grows uses up the memory.

## ❌ Bad

```ts
export let activeUser: string | null = null;

export function handle(req) {
  activeUser = req.user;
}
```

On Workers, a database client at the top fails on the second request.

```ts
import { drizzle } from "drizzle-orm/postgres";
import { env } from "cloudflare:workers";

export const db = drizzle(env.HYPERDRIVE.connectionString);
```

## ✅ Good

```ts
export function handle(req) {
  return greet(req.user);
}
```

```ts
const MAX_RETRIES = 3;
```

## Options

The examples use:

```json
{
  "socketClients": true
}
```

The kit sets `socketClients` for `cloudflare-workers`, where a socket belongs to the request that opened it.

## Details

Refuse server state at module scope that one request leaves for the next: a variable, an object, a map or a `globalThis` property that keeps a caller's data, a collection that only grows, and a shared TanStack `QueryClient`. On `cloudflare-workers`, also Postgres, MySQL and Redis clients made there.
