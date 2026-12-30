# drizzle-no-outer-db-in-tx

Inside a transaction, use `tx` and not `db`.

**Severity:** 🟠 High · **Stack:** Drizzle · **Runs:** Backend (prod)

## Why

A query on `db` runs outside the transaction, so it stays when the rest is rolled back. It also takes a second connection, and under load every request can end up waiting for one.

## ❌ Bad

```ts
await db.transaction(async (tx) => {
  await db.insert(orders).values(order);
});
```

## ✅ Good

```ts
await db.transaction(async (tx) => {
  await tx.insert(orders).values(order);
});
```

## Details

Refuse calling outer `db` inside `db.transaction((tx) => ...)` callbacks instead of `tx`. A helper that also gets the innermost `tx` passes, and Drizzle's Effect drivers pass: there `db` joins the open transaction. The callback of a helper of your own (`withRetries(async (tx) => ...)`) counts too when it runs queries on `tx`: there no handle named `db` from outside may be used, and neither may the one that the helper got first, whatever its name: `store` in `withTx(store, async (tx) => ...)`. It follows another name for a handle (`const other = db`), and a callback that is passed by its name (`db.transaction(updateOrder)`, `this.db.transaction(this.updateOrder)`) when the same file has it. A `Database` of `bun:sqlite` or `better-sqlite3` passes, whether the file makes it with `new Database()`, takes it as `db: Database`, or keeps it in a field of a class: its `transaction()` gives the callback no `tx`, and every query on the one connection runs inside.

`openers: ["withTenant"]` names functions of your own that open a transaction and hand it to their callback: `withTenant(id, async (scoped) => …)`. There the first parameter is the transaction, whatever its name and whatever runs on it. A callback with no parameter passes, because it has no handle to use instead.

`disallowOuterHandleArg: true` also reports a helper that gets both handles, `audit(tx, db)`. It is off by default, because such a helper usually runs on `tx`.

`effectTransactions: true` checks transactions that are an Effect too, also with a callback from `Effect.fn` or `Effect.fnUntraced`. Turn it on when your own runner hands `tx` to its callback and doesn't keep the connection in the fiber, so that `db` runs outside.

The handle can also come from a call (`getDb().insert(…)`), from an object (`const { db } = ctx`), or sit in a function of this file that the callback calls without `tx`. The transaction can be the second parameter, and a helper called `withTx` or `runInTransaction` opens one even when its callback never uses it.
