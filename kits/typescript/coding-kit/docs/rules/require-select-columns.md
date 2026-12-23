# require-select-columns

Ask the database for the columns you use.

**Severity:** 🟡 Medium · **Stack:** Drizzle · **Runs:** Backend (prod)

## Why

`select()` loads every column. When the rows go to a client, so does each column that someone adds later, such as a password hash.

## ❌ Bad

```ts
import { eq } from "drizzle-orm";

const [user] = await db.select().from(users).where(eq(users.id, id));
console.log(user.name);
```

## ✅ Good

```ts
import { eq } from "drizzle-orm";

const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, id));
console.log(user.name);
```

## Details

Refuse a Drizzle query that loads whole rows when the code around it reads a few columns, only checks that a row exists, or sends the rows to a client as they are: in a response, or as the result of a server function, a tRPC procedure, a loader or an action.
