# no-pooled-session-state

Keep nothing on a Postgres connection that a pooler shares.

**Severity:** 🟠 High · **Stack:** Security, Drizzle · **Runs:** Opt-in (Backend)

## Why

PgBouncer, Hyperdrive and other transaction poolers give a connection to another client after each transaction. What stays on it goes along: a `SET app.org_id` for one customer then holds for the next one's queries.

## ❌ Bad

```ts
await db.execute(sql`SET app.org_id = ${orgId}`);
```

```ts
await client.query("SELECT set_config('app.org_id', $1, false)", [orgId]);
```

```ts
await client.query("SELECT pg_advisory_lock($1)", [jobId]);
```

```ts
await client.query("LISTEN orders");
```

## ✅ Good

```ts
await db.transaction(async (tx) => {
  await tx.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);
  await tx.execute(sql`SET LOCAL statement_timeout = 5000`);
});
```

```ts
await client.query("SELECT pg_advisory_xact_lock($1)", [jobId]);
```

## Details

Turn it on where the program reaches Postgres through a transaction pooler. With a connection of its own, or a pooler in session mode, the code is right as it is.

The rule reads the text of `` sql`…` ``, `$queryRaw`, `.query(…)`, `.query({ text })`, `.execute(…)`, `.exec(…)`, `.prepare(…)`, `.unsafe(…)` and `sql.raw(…)`, also from a `const` of the file. It refuses:

- `SET` without `LOCAL`, `SET SESSION`, `SET ROLE` and `SET TIME ZONE`. `SET LOCAL`, `SET TRANSACTION` and `SET CONSTRAINTS` end with the transaction. So does the `SET` of an `UPDATE`, which is no setting.
- `set_config(…, false)`, also as `false::boolean`. A third argument from a variable passes.
- `pg_advisory_lock`, `pg_try_advisory_lock` and `pg_advisory_unlock`. The ones with `xact` in their name end with the transaction.
- `RESET` and `RESET ALL`, which change the connection for whoever gets it next.
- `CREATE TEMP TABLE` without `ON COMMIT DROP`.
- `PREPARE` and `DEALLOCATE`. `PREPARE TRANSACTION` is something else, and passes.
- `LISTEN` and `UNLISTEN`. `NOTIFY` works through a pooler.
