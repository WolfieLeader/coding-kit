# drizzle-no-legacy-v0-api

Use the Drizzle 1.0 names.

**Severity:** ⚪ Low · **Stack:** Drizzle · **Runs:** Backend

## Why

`relations()` is gone and `.enableRLS()` is on its way out. Many examples still show both.

## ❌ Bad

```ts
import { relations } from "drizzle-orm";

export const userRelations = relations(users, ({ many }) => ({ posts: many(posts) }));
```

```ts
import { pgTable } from "drizzle-orm/pg-core";

export const users = pgTable("users", {}).enableRLS();
```

## ✅ Good

```ts
import { defineRelations } from "drizzle-orm";
import { pgTable } from "drizzle-orm/pg-core";

export const users = pgTable.withRLS("users", {});
export const relations = defineRelations({ users, posts });
```

## Details

Flag removed Drizzle `relations()` (`defineRelations`) and deprecated `.enableRLS()` (`pgTable.withRLS`).
