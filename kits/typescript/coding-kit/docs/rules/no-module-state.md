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

```ts
const members = new Map<string, Member>();

export function save(id: string, member: Member) {
  members.set(id, member);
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

Refuse server state at module scope that one request leaves for the next: a variable, an object, a map or a `globalThis` property that keeps a caller's data, a collection that gains an entry per caller and loses none, and a shared TanStack `QueryClient`. On `cloudflare-workers`, also Postgres, MySQL and Redis clients made there.

An entry belongs to a caller when its key or its value is named for one (`userId`, `member`, `order.user`). The name of a field or a type says nothing: `{ handler, auth: true }` is a route. Code that only reads the collection, such as `return seen`, `[...seen]` or `c.json(seen)`, doesn't bound it. An empty object is a collection too: `seen[userId] = true` adds to `const seen = {}`. A ring buffer (`ring[slot % 8] = user`) never grows, and passes. The rule says nothing when the file looks at its size, takes entries out (`seen.delete(id)`, `delete seen[id]`), or hands the collection to another function, which may.

`strict: true` refuses all state at module scope, whoever's it is, for a server that keeps none: each `let` and `var`, an object, a list or a map that a function changes, an exported `Map` or `Set` that no type calls `Readonly…`, a write to `globalThis`, and an instance of any class. `allowedClasses` names the classes that keep nothing between requests, as the code writes them, and `allowedGlobalWrites` the properties:

```json
{
  "strict": true,
  "allowedClasses": ["Hono", "TextEncoder", "Intl.NumberFormat"],
  "allowedGlobalWrites": ["__registry"]
}
```
