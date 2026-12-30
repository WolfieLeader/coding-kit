# database-clock

Take the time from the database, not from the server.

**Severity:** 🟡 Medium · **Stack:** Drizzle · **Runs:** Opt-in (Drizzle)

## Why

Two servers never agree on the time, so rows can end up in the wrong order. `now()` is the time when the transaction started, before it waited for a lock.

## ❌ Bad

```ts
await db.insert(jobs).values({ updatedAt: new Date() });
```

```ts
await db.update(jobs).set({ updatedAt: sql`now()` });
```

## ✅ Good

```ts
const dbNow = await readClock(tx);
await tx.insert(jobs).values({ updatedAt: dbNow });
```

```ts
const createdAt = timestamp("created_at").defaultNow();
```

## Details

Refuse app `new Date()`, tx-start `now()`, and non-creation `.defaultNow()` on DB writes. It reads what `.insert(table).values()`, `.update(table).set()` and `.onConflictDoUpdate({ set })` write, also through a `const` (`const now = new Date()`). `Object.values(row)` and the `set` of a cache or a `Map` write to no table, and pass.

- `allowDefaultNowColumns: ["created_at"]` replaces the columns that may use `.defaultNow()`, `created_at` and `createdAt`.

The app's clock is `new Date()`, `Date.now()`, `new Date(Date.now() + ttl)`, `.toISOString()` of one, and `Temporal.Now`. A number counts only in a column that is named for a time, such as `expiresAt` or `expires_at`. A column whose name Drizzle takes from its key (`createdAt: timestamp()`) is read by that key.
