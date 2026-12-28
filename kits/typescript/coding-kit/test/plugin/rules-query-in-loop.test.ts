import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");
const errors = [{ messageId: "queryInLoop" }];
const READ = "await db.select({ id: users.id }).from(users).where(eq(users.id, id))";

tester.run("no-query-in-loop", getRule("no-query-in-loop"), {
  valid: [
    // One query for all of them.
    "const rows = await db.select({ id: users.id }).from(users).where(inArray(users.id, ids));",
    "for (const user of await db.select({ id: users.id }).from(users)) send(user);",
    "for (const id of ids) names.push(byId.get(id));",
    "const rows = await db.select({ id: users.id }).from(users); rows.map((row) => row.id);",
    "Effect.map((id) => db.select({ id: users.id }).from(users));",
    // Nobody waits here: `db.batch` may send them all at once.
    "const queries = ids.map((id) => db.select({ id: users.id }).from(users)); await db.batch(queries);",
    // A part of a query, and its text.
    "for (const id of ids) parts.push(await db.select({ id: users.id }).from(users).as(id));",
    "for (const id of ids) log(await db.select({ id: users.id }).from(users).toSQL());",
    "for (const id of ids) await load(db.select({ id }));",
    // Another function runs it, and the file doesn't show how often.
    "for (const id of ids) { onOpen(async () => { await db.user.findMany({ where: { id } }); }); }",
    // A count that no list gives.
    "for (let i = 0; i < 3; i++) { await db.user.count(); }",
    "for (;;) { const row = await db.user.findFirst({ where }); if (!row) break; }",
    "while (true) { await db.user.findFirst({ where }); }",
    "do { rows = await db.user.findMany({ cursor }); } while (rows.at(-1));",
    "while (await db.user.count()) { await wait(); }",
  ],
  invalid: [
    `for (const id of ids) { ${READ}; }`,
    `for (const id in byId) { ${READ}; }`,
    `for (let i = 0; i < ids.length; i++) { const id = ids[i]; ${READ}; }`,
    `for (let i = 0; i < ids.size; i += 1) { const id = ids[i]; ${READ}; }`,
    `while (queue.length > 0) { const id = queue.pop(); ${READ}; }`,
    `do { const id = queue.pop(); ${READ}; } while (queue.length > 0);`,
    `await Promise.all(ids.map(async (id) => { const [row] = ${READ}; return row; }));`,
    "await Promise.all(ids.map((id) => db.select({ id: users.id }).from(users).where(eq(users.id, id))));",
    "await Promise.allSettled(ids.flatMap((id) => [db.user.findUnique({ where: { id } })]));",
    `ids.forEach(async (id) => { ${READ}; });`,
    "Effect.forEach(ids, (id) => db.select({ id: users.id }).from(users).where(eq(users.id, id)));",
    "pipe(ids, Effect.forEach((id) => db.select({ id: users.id }).from(users).where(eq(users.id, id))));",
    "Effect.forEach(ids, (id) => Effect.gen(function* () { yield* db.select({ id: users.id }).from(users); }));",
    "Effect.forEach(ids, (id) => Effect.tryPromise({ try: () => db.user.findUnique({ where: { id } }), catch: toError }));",
    "for (const id of ids) { await db.transaction(async (tx) => { await tx.user.findUnique({ where: { id } }); }); }",
    "for (const id of ids) { const row = isOld ? await db.user.findFirst({ where: { id } }) : undefined; }",
    "for (const id of ids) { const row = cache.get(id) ?? (await db.user.findFirst({ where: { id } })); }",
    // A list that starts empty, and a slice of something else.
    "const ids: string[] = []; ids.push(first); for (const id of ids) { await db.user.findUnique({ where: { id } }); }",
    "for (const id of ids) { log(id.slice(0, 8)); await db.user.findUnique({ where: { id } }); }",
  ].map((code) => ({ code, errors })),
});

tester.run("no-query-in-loop (databases)", getRule("no-query-in-loop"), {
  valid: [
    // SQLite runs in the program, and Drizzle's Durable Object driver too.
    "for (const id of ids) { await db.select({ id: users.id }).from(users).where(eq(users.id, id)).get(); }",
    "for (const id of ids) { await db.select({ id: users.id }).from(users).all(); }",
    // Writes are for `db.insert(users).values(rows)`, and often go one by one on purpose.
    "for (const user of rows) { await db.insert(users).values(user); }",
    "for (const id of ids) { await prisma.user.update({ where: { id }, data }); }",
    // An array, a page and a menu.
    "for (const id of ids) { const row = await rows.find((one) => one.id === id); }",
    "for (const id of ids) { const row = await repository.find((one) => one.id === id); }",
    "for (const name of names) { await page.select(name); }",
    "for (const name of names) { await menu.find(name); }",
  ],
  invalid: [
    "await db.selectDistinct({ id: users.id }).from(users)",
    "await this.db.select({ id: users.id }).from(users)",
    "await (await getDb()).select({ id: users.id }).from(users)",
    "await db.query.users.findFirst({ where: { id } })",
    "await prisma.user.findMany({ where: { ownerId: id } })",
    "await this.prisma.user.count({ where: { ownerId: id } })",
    "await prisma.order.aggregate({ where: { ownerId: id }, _sum: { total: true } })",
    "await kysely.selectFrom('users').select('id').where('id', '=', id).executeTakeFirst()",
    "await userRepository.findOneBy({ id })",
    "await this.usersRepo.find({ where: { id } })",
    "await dataSource.getRepository(User).findOne({ where: { id } })",
    "await manager.findOne(User, { where: { id } })",
  ].map((query) => ({ code: `for (const id of ids) { const row = ${query}; }`, errors })),
});

tester.run("no-query-in-loop (loops with a reason)", getRule("no-query-in-loop"), {
  valid: [
    // Many rows a time.
    "for (const part of chunk(ids, 100)) { await db.user.findMany({ where: { id: { gt: part[0] } } }); }",
    "for (const batch of batches) { await db.user.findMany({ where: { id: { gt: batch[0] } } }); }",
    "for (let i = 0; i < ids.length; i += 100) { await db.user.findMany({ where: { id: { gt: ids[i] } } }); }",
    "for (const some of groups) { await db.select({ id: users.id }).from(users).where(inArray(users.id, some)); }",
    "for (const some of groups) { await db.user.findMany({ where: { id: { in: some.map((row) => row.id) } } }); }",
    "const ids = [...all]; while (ids.length > 0) { const some = ids.splice(0, 100); await db.user.findMany({ where: { id: { gt: some[0] } } }); }",
    // Until nothing is left, or until it works.
    "let rows = await next(); while (rows.length > 0) { rows = await db.user.findMany({ where }); }",
    "for (const delay of RETRY_DELAYS) { const row = await db.user.findFirst({ where }); if (row) break; await wait(delay); }",
    "for (const attempt of [1, 2, 3]) { await db.user.findFirst({ where }); }",
    // As many as the code says.
    'for (const kind of ["day", "week"]) { await db.report.count({ where: { kind } }); }',
    "for (const role of Object.values(Role)) { await db.user.count({ where: { role } }); }",
    "await Promise.all(KINDS.map((kind) => db.report.count({ where: { kind } })));",
    "await Promise.all(Array.from({ length: 3 }).map(() => db.report.count({ where })));",
    // The first one loads it for all.
    "let settings; for (const id of ids) { if (!settings) settings = await db.setting.findFirst({ where }); send(id, settings); }",
    "let settings; for (const id of ids) { settings ??= await db.setting.findFirst({ where }); send(id, settings); }",
    // What the loop just wrote.
    "for (const id of ids) { await db.delete(files).where(eq(files.id, id)); await db.select({ n: count() }).from(files); }",
    // A database for each.
    "for (const shard of shards) { await shard.db.select({ id: users.id }).from(users); }",
    "for (const url of urls) { const db = connect(url); await db.select({ id: users.id }).from(users); }",
    ...[
      "scripts/fix-names.ts",
      "src/db/migrations/0001.ts",
      "src/db/seed.ts",
      "src/backfill-names.ts",
      "src/user.test.ts",
    ].map((filename) => ({ code: `for (const id of ids) { ${READ}; }`, filename })),
  ],
  invalid: [
    // Set inside the loop, so each item loads it again.
    "for (const id of ids) { let row; if (!row) row = await db.user.findFirst({ where: { id } }); }",
    // Another table than the one it wrote.
    "for (const id of ids) { await db.delete(files).where(eq(files.id, id)); await db.select({ id: users.id }).from(users); }",
    "const all = [...ids]; for (const id of all) { await db.user.findUnique({ where: { id } }); }",
  ].map((code) => ({ code, errors })),
});

tester.run("no-query-in-loop (one query for all can't do it)", getRule("no-query-in-loop"), {
  valid: [
    // The rows come one by one, so no list of keys is there to ask for.
    "for await (const id of stream) { await db.user.findUnique({ where: { id } }); }",
    // Each item has a transaction of its own, and holds its row until the end of it.
    'for (const id of ids) { await db.transaction(async (tx) => { await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, id)).for("update"); }); }',
    'for (const id of ids) { await db.transaction().execute(async (trx) => { await trx.selectFrom("jobs").select("id").where("id", "=", id).forUpdate().execute(); }); }',
    // A database, and a table, for each.
    "for (const tenant of tenants) { await getDb(tenant).user.findMany(); }",
    "for (const { id } of tenants) { await getDb(id).select({ id: users.id }).from(users); }",
    "for (const entity of entities) { await dataSource.getRepository(entity).count(); }",
    // The item is a list.
    'for (const some of groups) { await db.selectFrom("users").select("id").where("id", "in", some).execute(); }',
    "for (const [at, part] of chunks.entries()) { await db.user.findMany({ where: { id: { gt: part[at] } } }); }",
    // A manager of something else.
    "for (const id of ids) { await manager.find(id); }",
    "for (const kind of kinds) { await this.manager.count(kind); }",
  ],
  invalid: [
    // One transaction can lock all of them in one query.
    'await db.transaction(async (tx) => { for (const id of ids) { await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, id)).for("update"); } });',
    "for (const id of ids) { await getDb(region).user.findUnique({ where: { id } }); }",
    'for (const id of ids) { await db.selectFrom("users").select("id").where("id", "=", id).execute(); }',
    // One batch holds many rows, and the loop takes them one by one.
    "for (const row of batch) { await db.user.findUnique({ where: { id: row.id } }); }",
    "for (const id of batchIds) { await db.user.findUnique({ where: { id } }); }",
    "await Promise.all(page.map((row) => db.user.findUnique({ where: { id: row.id } })));",
    "for (const id of ids) { await entityManager.findOneBy(User, { id }); }",
  ].map((code) => ({ code, errors })),
});
