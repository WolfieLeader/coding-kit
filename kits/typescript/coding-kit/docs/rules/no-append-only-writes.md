# no-append-only-writes

Only add rows to a table that is a history.

**Severity:** 🟠 High · **Stack:** Drizzle · **Runs:** Opt-in (Drizzle)

## Why

An audit log that can be changed proves nothing. To correct an entry, add another one. You name the tables.

## ❌ Bad

```ts
await db.delete(auditEvents).where(eq(auditEvents.id, id));
```

```ts
const query = sql`UPDATE audit_events SET actor = ${actor}`;
```

```ts
const query = sql`DELETE FROM ${auditEvents} WHERE id = ${id}`;
```

## ✅ Good

```ts
await db.insert(auditEvents).values({ action: "corrected", ref: id });
```

## Options

The examples use:

```json
{
  "tables": [
    "auditEvents"
  ]
}
```

## Details

Refuse `UPDATE`/`DELETE`/`TRUNCATE`/`MERGE`/`onConflictDoUpdate` on configured append-only tables, in Drizzle calls, in `sql` templates and in the text of `.query(…)`, `.query({ text })`, `.execute(…)` and Prisma's `$executeRawUnsafe(…)` and `$queryRawUnsafe(…)`.
