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

```ts
import { text } from "drizzle-orm/pg-core";
import { appSchema } from "./schema.ts";

export const audit = appSchema.table("audit", { id: text("id") });
```

## Details

Restrict DB schema files to exporting Drizzle table/enum/schema/view/relation definitions and types. A `pgSchema` from another file counts where the code defines something with it: `appSchema.table("audit", { … })`. Views (`pgView("active").as(…)`), policies (`pgPolicy("own").link(orders)`), `defineRelationsPart` and tables of a `pgTableCreator` count too. The MySQL and SQLite builders count the same. So do `t.pgTable` after `import * as t from "drizzle-orm/pg-core"`, and a table that `export { teams }` names.

- `helperFiles: ["parts.ts"]` names the files in the schema folder that may hold functions. It replaces the default, `columns.ts`. No schema file may export them again.
- `builders: ["pgTable", "pgEnum"]` replaces the list of Drizzle functions whose result may be exported.

`export * from "./queries.ts"` and `export { getUser } from "./users.ts"` export code, so they are reported. A file says that it holds code by its name (`queries`, `user-service`, `helpers/`), and a function by a verb: `getUser`, `createTeam`.
