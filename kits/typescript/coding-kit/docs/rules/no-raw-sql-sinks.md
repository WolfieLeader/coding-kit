# no-raw-sql-sinks

Bind values into SQL. Never write them into its text.

**Severity:** 🔴 Critical · **Stack:** Security, Drizzle · **Runs:** Backend (prod)

## Why

A value inside the text of a query can change the query (SQL injection). A table or column name can't be bound, so check it against a list first.

## ❌ Bad

```ts
const query = `SELECT * FROM users WHERE id = ${userId}`;
```

```ts
const order = sql.raw(`ORDER BY ${column}`);
```

## ✅ Good

```ts
const rows = await db.execute(sql`SELECT id, name FROM users WHERE id = ${userId}`);
```

```ts
const order = sql.raw("ASC");
```

## Details

Refuse a value written into SQL text where a bind parameter can go, and a table or column name that any text can get into, through `sql.raw(...)`, `sql.identifier(...)`, `.execute()`, `.query()`, `.query({ text })`, `$queryRawUnsafe` or `$executeRawUnsafe`. `.stream()`, `.cursor()`, `new Cursor()` of `pg-cursor`, `new QueryStream()` of `pg-query-stream` and SQLite's `.all()`, `.get()` and `.run()` count when the text is a whole SQL statement, because a chat model has a `stream` too, and a cache has a `get`. A tag that binds its values passes: `sql`, `$queryRaw` and `Prisma.sql`. A name that was checked against a list first, or compared with the allowed ones, passes, also when the answer waits in a const (`const isKnown = COLUMNS.has(sort)`). A new value after the check needs a new check. The `randomUUID()` of `node:crypto` passes too. Text that a `let` collects with `+=` is read whole: `text += " AND name = $1"` passes, and ``text += ` AND name = '${name}'` `` is reported. An escape counts only when it is written for SQL, such as `escapeIdentifier` of `pg` or your own `escapeSql`, not `escapeRegExp`. Doubling the quotes counts only when it reaches every one of them: `replaceAll`, or a regex with `g`.

`requireStaticDriverText: true` asks more, in files that import a Postgres driver: the text of each query has to be written in the file. `client.query(text)` is reported when `text` is a parameter or an import, though nothing shows that input gets into it. `trustedTypes: ["StaticSql"]` names types of your own whose values are always written in code. A parameter or a `const` with that type passes, `(text: StaticSql) => client.query(text)`. A cast doesn't, `text as StaticSql`.

`sql.raw(…)` and `sql.identifier(…)` bind nothing, so they take only what this file shows to be safe: text that is written out, a number, a union of texts, or a name that was checked. A parameter that is any `string`, and a value from another file, are reported. The name of a table's own column passes, as in Drizzle's upsert, ``sql.raw(`excluded.${users.lastLogin.name}`)``: the schema writes it. `users` has to be a table that Drizzle makes here with a written name, or an import from a schema file or one that a query here takes. A name such as `session`, `user` or `req` counts only with such a query: `db.insert(session)`. `sql.raw.call(…)`, `Reflect.apply(sql.raw, …)` and `const { raw } = sql` are read the same way.
