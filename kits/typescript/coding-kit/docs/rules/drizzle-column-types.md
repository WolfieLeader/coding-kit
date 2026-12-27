# drizzle-column-types

Store a time with its zone, and a key in 64 bits.

**Severity:** 🟡 Medium · **Stack:** Drizzle · **Runs:** Backend

## Why

`timestamp()` drops the time zone, so nobody can say which moment it was. An `integer` key runs out after 2.1 billion rows, and changing it later locks the table. A count or a size may be an `integer`.

## ❌ Bad

```ts
import { pgTable, timestamp } from "drizzle-orm/pg-core";

export const orders = pgTable("orders", { createdAt: timestamp("created_at") });
```

```ts
import { pgTable, serial } from "drizzle-orm/pg-core";

export const orders = pgTable("orders", { id: serial().primaryKey() });
```

## ✅ Good

```ts
import { bigint, integer, pgTable, timestamp } from "drizzle-orm/pg-core";

export const orders = pgTable("orders", {
  id: bigint({ mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  seats: integer().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }),
});
```

## Details

Refuse `timestamp()` without `withTimezone: true`, and a key held in 32 or 16 bits (`serial()`, or `integer()` as a primary key), from `drizzle-orm/pg-core`, which squawk otherwise sees only in the generated SQL. It reads `pgTable("orders", (t) => ({ id: t.serial() }))`, `({ serial }) => ({ id: serial() })` and the tables of `pgSchema("auth").table(…)` too. A count or a size may be an `integer()`.
