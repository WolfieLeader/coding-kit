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

```ts
import { eq } from "drizzle-orm";

export async function findUser(id: string) {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user ?? null;
}
```

```ts
import { eq } from "drizzle-orm";

export const visits = () =>
  db.select({ id: visit.id, by: users }).from(visit).innerJoin(users, eq(users.id, visit.userId));
```

```ts
import { getTableColumns } from "drizzle-orm";

const columns = getTableColumns(users);
export const findUsers = () => db.select({ ...columns }).from(users);
```

```ts
import { runQuery } from "./run-query";

export const findUsers = () => runQuery(() => db.select().from(users));
```

## ✅ Good

```ts
import { eq } from "drizzle-orm";

const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, id));
console.log(user.name);
```

```ts
import { eq } from "drizzle-orm";

export async function findUser(id: string) {
  const [user] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, id));
  return user ?? null;
}
```

```ts
import { runQuery } from "./run-query";

const listed = { id: users.id, name: users.name };
export const findUsers = () => runQuery(() => db.select({ ...listed, joined: users.createdAt }).from(users));
```

## Details

Refuse a Drizzle query that loads whole rows when the code around it reads a few columns, only checks that a row exists, returns the rows to other files as they are, or sends them to a client: in a response, or as the result of a server function, a tRPC procedure, a loader or an action.

These load whole rows: `.select()`, `.selectDistinct()`, `.selectDistinctOn()`, `.returning()`, `findFirst()` and `findMany()` without columns, `columns: { password: false }`, `getTableColumns(users)`, and a table among the columns, also inside an object, in a const or in `.returning({ users })`: `{ id: visits.id, by: { user: users } }`. A spread is read where this file shows what is in it: `{ ...users }` and `{ found: { ...getTableColumns(users) } }` are whole rows. Columns that another file names, `{ ...listedColumns }`, pass, and so do those of a subquery in this file, `{ ...getColumns(recent) }`. A subquery or a CTE passes, also `db.with(recent).select().from(recent)` with `recent` from another file: its own query names the columns. So does `` { count: sql`count(*)` } ``.

A relational query that names its `columns` still loads whole rows of a relation without any: `with: { author: true }`. The rule reports the relation when the rows are returned or sent to a client. A join table that only leads to the next relation passes: `with: { members: { with: { group: { columns: { name: true } } } } }`.

A function returns its rows to other files when it is exported: by itself, in an object, as a method of a class, or in what an exported function returns, such as `createUsers(db)`. A `private`, `protected` or `#private` method doesn't. For any other function, the rule reads what its callers in the file do with the rows.

`.then((rows) => …)` is read like `await`. So is a helper that only runs the query: one in the same file by what it returns, and one from another file by its name: `dbQuery`, `measureQuery`, `runQuery`, `timedQuery`, `withRetry`, `withSpan`, `withTimeout` or `withTrace`. That one passes when it gets anything but the query, text, numbers and settings, as in `runQuery(() => …, toView)`: that may pick the columns. The rule says nothing about rows that go into another function, such as `toView(rows)`, `.then(toViews)` or `.pipe(…)`, which may pick the columns there, and nothing about a query that gives no rows: `.as("recent")` and `.toSQL()`.

`strict: true` reports each query that loads whole rows, also where the file doesn't show what becomes of them, as in `toView(rows)`, and where the code reads many columns. A query that gives no rows still passes: `exists(query)`, `.as("recent")` and `.toSQL()`.

`literalColumns: true` asks for the columns in the call itself. It reports `select(columns)`, `select({ ...columns })` and `select({ user: userColumns })`, and the same in `returning()`: whoever adds a column there adds it to every query. One column under a name, `{ total }`, passes.

A list with no `.where(…)` and no `.limit(…)` that goes to a client is reported too, also when it names its columns: it grows with the table. A count, a `groupBy()` and a `$dynamic()` query pass.
