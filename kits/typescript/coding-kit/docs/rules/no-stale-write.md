# no-stale-write

Let the database count, and let it say who came first. Don't write what you read before.

**Severity:** 🟠 High · **Stack:** Drizzle, Services · **Runs:** Prod only

## Why

Two requests at once read a balance of 100, take 80 each, and both write 20. One of the two is lost: the customer spent 160 of 100.

The same happens to a thing that works once. Two requests at once look up an unused recovery code, both find it, and both sign in with it.

## ❌ Bad

```ts
const [row] = await db.select().from(accounts).where(eq(accounts.id, id));
await db
  .update(accounts)
  .set({ balance: row.balance - amount })
  .where(eq(accounts.id, id));
```

```ts
const post = await prisma.post.findUnique({ where: { id } });
await prisma.post.update({ where: { id }, data: { views: post.views + 1 } });
```

```ts
export async function redeem(userId: string, hash: string) {
  const code = await prisma.recoveryCode.findFirst({ where: { userId, code: hash, usedAt: null } });
  if (!code) return false;
  await prisma.recoveryCode.update({ where: { id: code.id }, data: { usedAt: new Date() } });
  return true;
}
```

## ✅ Good

```ts
await db
  .update(accounts)
  .set({ balance: sql`${accounts.balance} - ${amount}` })
  .where(and(eq(accounts.id, id), gte(accounts.balance, amount)));
```

```ts
await prisma.post.update({ where: { id }, data: { views: { increment: 1 } } });
```

```ts
export async function redeem(userId: string, hash: string) {
  const { count } = await prisma.recoveryCode.updateMany({
    where: { userId, code: hash, usedAt: null },
    data: { usedAt: new Date() },
  });
  return count === 1;
}
```

```ts
export async function redeem(userId: string, hash: string) {
  const spent = await db
    .update(codes)
    .set({ usedAt: new Date() })
    .where(and(eq(codes.userId, userId), eq(codes.code, hash), isNull(codes.usedAt)))
    .returning({ id: codes.id });
  return spent.length === 1;
}
```

## Details

Reports `.update(table).set({ key: row.key + n })` of Drizzle and `update({ data: { key: row.key + n } })` of Prisma. It sees `(row.key ?? 0) + n`, `Math.max(0, row.key - n)`, a sum in a const, and all the new values in one (`.set(patch)`) too. A write that names the old value, or the row's `version` or `updatedAt`, in its `where` passes. So does one in a function that locks the row (`.for("update")`, `FOR UPDATE`), takes an advisory lock (`pg_advisory_xact_lock`), or asks for a stricter transaction (`isolationLevel` with `RepeatableRead`, `Serializable` or `Snapshot`). `ReadCommitted` doesn't count. These locks count when the read and the write both stand in the function that they run: `withLock(key, async () => { … })` and names like `withRedisLock`, `redlock.using(…)`, `lock.acquire(key, async () => { … })`, `mutex.runExclusive(…)` and `serializable(…)`. So does a plain `await lock.acquire(key)` in the same function, when it stands before the read: a lock that comes after the read protects an old value. Any other name with "lock" in it, such as `lockRouter.post(…)` or `wakeLock.acquire()`, doesn't count. A write passes too when it goes to a row that this worker holds by its name (`claimed.attempts`, `where: leased(row)`) or asks for beside its key (`eq(jobs.leaseId, leaseId)`). A plain `db.transaction` alone does not help: Postgres lets both read the old value. A column whose name starts with `version`, `revision` or `lock` passes, because such code compares it before it writes.

It also reads columns that were taken out of the row (`const { stock } = product`), a price that is multiplied or divided, and `.onConflictDoUpdate({ set })`. A lock counts only where it covers this table: the text "FOR UPDATE" in another query or in a comment doesn't.

### A thing that works once

It also reports a one-time thing that a function looks up as unused and then marks by its key alone. The look-up is Prisma's `findFirst`, `findUnique` or `findMany`, or Drizzle's `select()` or `db.query`, with `usedAt: null`, `used: false`, `isNull(codes.usedAt)` or the like. The write sets that same column in the same table. The names it knows are `used`, `redeemed`, `consumed`, `claimed` and `accepted`, each also with `is` or `At`.

It reports only when the second request gets something too: the function uses the row for more than a check, waits for another call (`await openSession(userId)`), or answers with a value (`return true`, or `res.json({ ok: true });` and `res.cookie(…);` in Express and Fastify). An answer with a status of 400 or more, or in a `catch`, refuses the request.

These pass:

- A write that asks for anything more than a key in its `where`.
- A lock or a stricter transaction, as above.
- A mark that does no harm twice: `used: true` on an upload, with nothing after it.
- An `upsert` or an `onConflictDoNothing()` as the only other thing that happens.
- A loop over the rows that were found, and a write that marks all that one person has.

What it can't tell:

- An invitation that is followed by `membership.create(…)` is reported, also when a unique index refuses the second member. The file doesn't show the index. Put the condition in the `where`, or write the member with an `upsert`.
- It doesn't read SQL text, a look-up in another function, or a check after the look-up (`if (code.usedAt) return`).
