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

Refuse calling outer `db` inside `db.transaction((tx) => ...)` callbacks instead of `tx`. A helper that also gets the innermost `tx` passes, and Drizzle's Effect drivers pass: there `db` joins the open transaction. The callback of a helper of your own (`withRetries(async (tx) => ...)`) counts too when it runs queries on `tx`: there no handle named `db` from outside may be used. A `Database` of `bun:sqlite` or `better-sqlite3` passes, whether the file makes it with `new Database()`, takes it as `db: Database`, or keeps it in a field of a class: its `transaction()` gives the callback no `tx`, and every query on the one connection runs inside.

`openers: ["withTenant"]` names functions of your own that open a transaction and hand it to their callback: `withTenant(id, async (scoped) => …)`. There the first parameter is the transaction, whatever its name and whatever runs on it. A callback with no parameter passes, because it has no handle to use instead.
