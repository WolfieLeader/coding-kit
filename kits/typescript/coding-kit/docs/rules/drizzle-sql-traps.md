# drizzle-sql-traps

Don't spread a list into `and(...)` or `or(...)`.

**Severity:** 🟠 High · **Stack:** Drizzle · **Runs:** Backend

## Why

With an empty list, `and()` returns `undefined`. Drizzle then leaves the whole `WHERE` out, and the query matches every row.

## ❌ Bad

```ts
import { and } from "drizzle-orm";

const where = and(...filters);
```

```ts
import { drizzle } from "drizzle-orm/postgres";

const db = drizzle({ client, jit: true });
```

## ✅ Good

```ts
import { and, eq } from "drizzle-orm";

const where = and(eq(users.id, id), eq(users.isActive, true));
```

## Options

The examples use:

```json
{
  "disallowJit": true
}
```

The kit sets `disallowJit` for `cloudflare-workers` and `bun-compile`, where `jit: true` is refused or slower.

## Details

Refuse Drizzle `and(...list)` / `or(...list)` empty-spread traps that silently drop WHERE predicates (a list that its type keeps from being empty passes: `readonly [SQL, ...SQL[]]`); with `disallowJit` (on in `cloudflare-workers` and `bun-compile`), flag `jit: true`, and `decode: "jit"` or `encode: "jit"` of a codec.

A list beside a condition that can be `undefined`, `and(maybe, ...filters)`, can come out empty too, so it is reported. `and(eq(users.teamId, teamId), ...filters)` always has its first condition, and passes.
