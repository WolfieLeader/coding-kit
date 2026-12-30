# no-query-in-loop

Read all the rows in one query, not one query for each row.

**Severity:** 🟡 Medium · **Stack:** Drizzle, Services · **Runs:** Opt-in (prod)

## Why

Each query is a trip to the database, and a loop makes them one by one. With 3 rows nobody notices. With 500 the page takes seconds, and all of them wait for the same few connections.

## ❌ Bad

```ts
for (const order of orders) {
  const [owner] = await db.select({ name: users.name }).from(users).where(eq(users.id, order.ownerId));
  send(order, owner);
}
```

```ts
const owners = await Promise.all(orders.map((order) => prisma.user.findUnique({ where: { id: order.ownerId } })));
```

## ✅ Good

One query for all the keys, and a `Map` to look each one up:

```ts
const ownerIds = orders.map((order) => order.ownerId);
const owners = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ownerIds));
const ownerById = new Map(owners.map((owner) => [owner.id, owner]));
for (const order of orders) send(order, ownerById.get(order.ownerId));
```

A join, where the first query can bring the rows along:

```ts
const rows = await db
  .select({ id: orders.id, ownerName: users.name })
  .from(orders)
  .innerJoin(users, eq(users.id, orders.ownerId));
```

A part of a long list at a time:

```ts
for (const ids of chunk(ownerIds, 500)) {
  owners.push(...(await prisma.user.findMany({ where: { id: { in: ids } } })));
}
```

## Details

Refuse a read that a loop sends once for each item: in `for`, `for…of`, `for…in`, `while` and `do…while`, and in the function that `.map()`, `.flatMap()`, `.forEach()` or `Effect.forEach()` gets. It reads `db.select().from()` and `db.query.users.findFirst()` of Drizzle, `findMany()`, `findUnique()`, `count()`, `aggregate()` and `groupBy()` of Prisma, `selectFrom()` of Kysely, and `find()` and `findOne()` of a TypeORM repository, or of its `manager` with the entity first. The database goes by its name: `db`, `tx`, `prisma`, `this.db`, `getDb()`, `usersRepository`. A function of this file that the loop calls is read too, one step deep: `for (const id of ids) await loadUser(id)`. A function from another file isn't.

These pass, since one query for all wouldn't do the same:

- A loop over many rows at a time: `chunk(ids, 100)`, `batches`, `pages`, `i += 100`, or a query that takes the item as a list, `inArray(users.id, ids)`. The rows of one `batch` are read one by one, so `for (const row of batch)` is reported.
- A loop that goes on until nothing is left, or tries again: a cursor, `while (true)`, `for await (const id of stream)`, `for (const delay of RETRY_DELAYS)`.
- As many queries as the code says: `for (const kind of ["day", "week"])`, `Object.values(Role)`.
- A value that the first item loads for the rest: `settings ??= await …`.
- A read of a table that the loop just wrote to, and a database for each item: `shard.db.select()`, `getDb(shard)`.
- A row that each item locks in a transaction of its own: `.for("update")`, `.forUpdate()`.
- SQLite's `.all()` and `.get()`, which run in the program itself. Writes pass too.
- Queries that nobody waits for in the loop, `ids.map((id) => db.select()…)`, since `db.batch()` may send them at once.

Tests, `scripts/`, migrations, seeds and backfills are left alone. A list that is always short is a fine reason to turn the rule off for that file.
