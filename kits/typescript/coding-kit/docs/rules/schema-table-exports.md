# schema-table-exports

Keep queries and helpers out of the schema files.

**Severity:** ⚪ Low · **Stack:** Drizzle · **Runs:** Opt-in (Drizzle)

## Why

Drizzle's tools load these files, and so does everything that needs a table. A query in there brings its own imports along, and circles start.

## ❌ Bad

```ts
import { pgTable } from "drizzle-orm/pg-core";

export function findUser(id: string) {
  return db.query.users.findFirst({ where: { id } });
}
```

## ✅ Good

```ts
import { pgTable, text } from "drizzle-orm/pg-core";

export const users = pgTable("users", { id: text("id") });
export type User = typeof users.$inferSelect;
```

## Details

Restrict DB schema files to exporting Drizzle table/enum/schema/view/relation definitions and types.
