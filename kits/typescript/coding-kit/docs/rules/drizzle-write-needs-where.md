# drizzle-write-needs-where

Give every Drizzle `update` and `delete` a `.where(...)` that is always set.

**Severity:** 🔴 Critical · **Stack:** Drizzle · **Runs:** Backend (prod)

## Why

Without one, the write changes every row of the table. A condition that can be `undefined` is no condition, because Drizzle leaves it out. So does `and(...filters)` with an empty list.

## ❌ Bad

```ts
await db.delete(sessions);
```

```ts
await db.update(users).set({ role: "member" }).returning();
```

```ts
const filters: SQL[] = [];
if (name !== undefined) filters.push(eq(users.name, name));
await db.delete(users).where(and(...filters));
```

## ✅ Good

```ts
await db.delete(sessions).where(eq(sessions.userId, userId));
```

```ts
await db.update(users).set({ role: "member" }).where(eq(users.id, id));
```

```ts
const filters: SQL[] = [eq(users.teamId, teamId)];
if (name !== undefined) filters.push(eq(users.name, name));
await db.delete(users).where(and(...filters));
```

## Details

Require `.where(...)` on Drizzle `update` and `delete` chains, with a condition that cannot be `undefined`: an optional parameter, or a variable that only one branch fills, can be. One that every branch fills, or that `assert(where)` checked, passes.

A list of conditions needs one that is always there, `if (filters.length === 0) return` before the write, or `if (filters.length === 0) filters.push(…)`, which fills an empty list. A `pop()`, a `splice()`, `filters.length = 0` or `filters = []` after that takes it away again. A list that another function gets before the write (`addTeam(filters)`) passes, because that one may fill it; `console.log(filters)` doesn't. In a parameter, the type `readonly [SQL, ...SQL[]]` says that there is a first one, and `SQL[]` and `[SQL?]` say that there may be none.

A check counts in the direction that it proves: `if (where) await db.delete(users).where(where)` passes, and `if (!where)` doesn't. A `.where(…)` that a later line adds to a `$dynamic()` query counts when that line always runs.
