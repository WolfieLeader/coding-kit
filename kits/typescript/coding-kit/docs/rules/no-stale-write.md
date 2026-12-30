# no-stale-write

Let the database count. Don't write a number that you read before.

**Severity:** 🟠 High · **Stack:** Drizzle, Services · **Runs:** Prod only

## Why

Two requests at once read a balance of 100, take 80 each, and both write 20. One of the two is lost: the customer spent 160 of 100.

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

## Details

Reports `.update(table).set({ key: row.key + n })` of Drizzle and `update({ data: { key: row.key + n } })` of Prisma. It sees `(row.key ?? 0) + n`, `Math.max(0, row.key - n)`, a sum in a const, and all the new values in one (`.set(patch)`) too. A write that names the old value, or the row's `version` or `updatedAt`, in its `where` passes. So does one in a function that locks the row (`.for("update")`, `FOR UPDATE`) or asks for a stricter transaction (`isolationLevel`), and one to a row that this worker holds by its name (`claimed.attempts`, `where: leased(row)`) or asks for beside its key (`eq(jobs.leaseId, leaseId)`). A plain `db.transaction` alone does not help: Postgres lets both read the old value. A column whose name starts with `version`, `revision` or `lock` passes, because such code compares it before it writes.

It also reads columns that were taken out of the row (`const { stock } = product`), a price that is multiplied or divided, and `.onConflictDoUpdate({ set })`. A lock counts only where it covers this table: the text "FOR UPDATE" in another query or in a comment doesn't.
