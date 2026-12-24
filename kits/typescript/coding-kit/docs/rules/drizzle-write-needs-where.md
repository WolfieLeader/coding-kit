# drizzle-write-needs-where

Give every Drizzle `update` and `delete` a `.where(...)` that is always set.

**Severity:** 🔴 Critical · **Stack:** Drizzle · **Runs:** Backend (prod)

## Why

Without one, the write changes every row of the table. A condition that can be `undefined` is no condition, because Drizzle leaves it out.

## ❌ Bad

```ts
await db.delete(sessions);
```

```ts
await db.update(users).set({ role: "member" }).returning();
```

## ✅ Good

```ts
await db.delete(sessions).where(eq(sessions.userId, userId));
```

```ts
await db.update(users).set({ role: "member" }).where(eq(users.id, id));
```

## Details

Require `.where(...)` on Drizzle `update` and `delete` chains, with a condition that cannot be `undefined`: an optional parameter, or a variable that only one branch fills, can be. One that every branch fills, or that `assert(where)` checked, passes.
