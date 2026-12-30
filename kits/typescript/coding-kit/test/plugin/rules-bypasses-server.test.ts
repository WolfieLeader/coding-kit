import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");

/** Each of these codes gives exactly one report. */
const reported = (messageId: string, codes: readonly string[], filename?: string): Cases["invalid"] =>
  codes.map((code) => ({ code, errors: [{ messageId }], ...(filename === undefined ? {} : { filename }) }));

const SQL = 'import { sql } from "drizzle-orm";\n';
const NS = 'import * as d from "drizzle-orm";\n';

ts.run("no-raw-sql-sinks: raw text from a place that the file doesn't show", getRule("no-raw-sql-sinks"), {
  valid: [
    `${SQL}sql.raw("ASC");`,
    `${SQL}sql.raw.call(sql, "ASC");`,
    `${NS}const { raw } = d.sql; raw("ASC");`,
    `${SQL}export const sorted = (dir: "asc" | "desc") => sql.raw(dir);`,
    `${SQL}export const slow = (ms: number) => sql.raw(\`SET LOCAL statement_timeout = \${ms}\`);`,
    `${SQL}export const by = (name: string) => { if (!COLUMNS.has(name)) throw new Error("no"); return sql.identifier(name); };`,
    `${SQL}export const soon = (hours = 24) => sql.raw(String(hours + 1));`,
    `${SQL}export const columns = Object.entries(getTableColumns(users)).map(([key, column]) => sql\`\${sql.identifier(column.name)} AS \${sql.identifier(key)}\`);`,
    // A template binds what it gets, so an open table name in it is no report.
    `${SQL}export const all = (table) => sql\`SELECT id FROM \${table}\`;`,
    'Reflect.apply(send, client, ["hello"]);',
  ],
  invalid: [
    ...reported("dynamicRawSql", [
      `${SQL}export const by = (params) => sql.raw(params.orderBy);`,
      `${SQL}import { filterClause } from "./filter.ts"; sql.raw(filterClause);`,
      `${SQL}sql.raw(buildOrder());`,
      `${SQL}export const by = (dir) => sql.raw(\`ORDER BY id \${dir}\`);`,
      `${SQL}export const as = (role) => sql.raw(\`SET LOCAL ROLE \${role}\`);`,
      `${SQL}export const by = (dir) => sql.raw.call(sql, dir);`,
      `${SQL}export const by = (dir) => sql.raw.apply(sql, [dir]);`,
      `${SQL}export const by = (dir) => Reflect.apply(sql.raw, sql, [dir]);`,
      `${NS}const { raw } = d.sql; export const by = (dir) => raw(dir);`,
      `${NS}const { raw: text } = d.sql; export const by = (dir) => text(dir);`,
      `${NS}export const by = (dir) => d.sql.raw(dir);`,
    ]),
    ...reported("dynamicIdentifier", [
      `${SQL}export const by = (params) => sql.identifier(params.column);`,
      `${SQL}export const by = (column) => sql.identifier(column);`,
      `${SQL}export const by = (column) => sql.identifier.call(sql, column);`,
      `${SQL}export const by = (column) => Reflect.apply(sql.identifier, sql, [column]);`,
      `${NS}const { identifier } = d.sql; export const by = (column) => identifier(column);`,
    ]),
  ],
});

const DRIZZLE = 'import { eq, and } from "drizzle-orm";\n';
const drop = (body: string): string =>
  `${DRIZZLE}export async function drop(db: Db, where: SQL | undefined, id?: string) { ${body} }`;

ts.run(
  "drizzle-write-needs-where: a condition that is missing where the write runs",
  getRule("drizzle-write-needs-where"),
  {
    valid: [
      drop("if (!where) return; await db.delete(users).where(where);"),
      drop("if (where) await db.delete(users).where(where);"),
      drop("if (where !== undefined) { await db.delete(users).where(where); }"),
      drop("if (where == null) throw new Error('no'); await db.delete(users).where(where);"),
      drop("where && (await db.delete(users).where(where));"),
      drop("!where || (await db.delete(users).where(where));"),
      drop("return where ? db.delete(users).where(where) : undefined;"),
      drop("if (!where || !id) return; await db.delete(users).where(where);"),
      // Something else decides whether the write runs, and the condition is there each time.
      drop("const q = db.delete(users); q.where(eq(users.id, id)); await q;"),
      drop("const q = db.delete(users); await q.where(eq(users.id, id));"),
      drop("const q = db.delete(users); if (id) q.where(eq(users.id, id)); else q.where(eq(users.id, '0')); await q;"),
      drop("const q = db.delete(users); return id ? q.where(eq(users.id, id)) : q.where(eq(users.id, '0'));"),
      "await kvDb.delete(sessionKey);",
      "export const forget = (db: Kv, sessionKey: string) => db.delete(sessionKey);",
    ],
    invalid: [
      ...reported("deleteMissingWhere", [
        drop("if (!where) await db.delete(users).where(where);"),
        drop("if (where) return; await db.delete(users).where(where);"),
        drop("where || (await db.delete(users).where(where));"),
        drop("if (where === undefined) { await db.delete(users).where(where); }"),
        drop("if (where || id) { await db.delete(users).where(where); }"),
        drop("if (!where && id) return; await db.delete(users).where(where);"),
        drop("return where ? undefined : db.delete(users).where(where);"),
        drop("if (where) { log(); } await db.delete(users).where(where);"),
        drop("const q = db.delete(users); if (id) q.where(eq(users.id, id)); await q;"),
        drop("const q = db.delete(users); await q; q.where(eq(users.id, id));"),
        drop("const q = db.delete(users); id && q.where(eq(users.id, id)); return q;"),
        `${DRIZZLE}import { apiKey } from "./schema.ts"; export const wipe = (db: Db) => db.delete(apiKey);`,
        `${DRIZZLE}import * as schema from "./schema.ts"; export const wipe = (db: Db) => db.delete(schema.sessionKey);`,
        "export const wipe = (db: Db) => db.delete(apiKey).returning();",
      ]),
      ...reported("updateMissingWhere", [
        drop("if (!where) await db.update(users).set({ name }).where(where);"),
        drop("const q = db.update(users).set({ name }); if (id) q.where(eq(users.id, id)); await q;"),
      ]),
    ],
  },
);

ts.run("drizzle-no-outer-db-in-tx: other names for the outer handle", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    "const { db } = ctx; await db.transaction(async (tx) => { await tx.insert(users).values(row); });",
    "await getDb().transaction(async (tx) => { await tx.insert(users).values(row); });",
    "await db.transaction(async ({ tx }) => { await tx.insert(users).values(row); });",
    "await withTx(async (tx) => { await tx.insert(users).values(row); });",
    // The helper gets the transaction, or runs no query of its own.
    "const insertAudit = async (id, handle) => { await handle.insert(audit).values({ id }); }; await db.transaction(async (tx) => { await insertAudit(id, tx); });",
    "const format = (id) => `user:${id}`; await db.transaction(async (tx) => { await tx.insert(audit).values({ id: format(id) }); });",
    "const insertAudit = async (id) => { await db.insert(audit).values({ id }); }; await insertAudit(id); await db.transaction(async (tx) => { await tx.insert(users).values(row); });",
    // Another thing named `tx`, which opens nothing.
    "chain.on('block', async (ctx, tx) => { await db.insert(payments).values({ hash: tx.hash }); });",
    "withTxFee(async (tx) => { await db.insert(payments).values({ hash: tx.hash }); });",
  ],
  invalid: reported("outerDbInTx", [
    "const { db: outer } = ctx; await ctx.db.transaction(async (tx) => { await outer.insert(users).values(row); });",
    "const { db: outer } = ctx; await outer.transaction(async (tx) => { await ctx.db.insert(users).values(row); });",
    "const repo = { db }; await db.transaction(async (tx) => { await repo.db.insert(users).values(row); });",
    "await getDb().transaction(async (tx) => { await getDb().insert(users).values(row); });",
    "await this.getDb().transaction(async (tx) => { await this.getDb().insert(users).values(row); });",
    "await withTenant(id, async ({ tx }) => { await tx.insert(users).values(row); await db.insert(audit).values(row); });",
    "await withTenant(async (ctx, tx) => { await tx.insert(users).values(row); await db.insert(audit).values(row); });",
    "await withTx(async (tx) => { await db.insert(users).values(row); });",
    "await inTransaction(async (tx) => { await db.insert(users).values(row); });",
    "await runInTx(async (tx) => { await db.insert(users).values(row); });",
    "const insertAudit = async (id) => { await db.insert(audit).values({ id }); }; await db.transaction(async (tx) => { await insertAudit(id); });",
    "async function insertAudit(id) { await db.insert(audit).values({ id }); } await db.transaction(async (tx) => { await tx.insert(users).values(row); await insertAudit(id); });",
  ]),
});

ts.run("drizzle-no-outer-db-in-tx: a transaction that is an Effect", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    {
      code: 'import { Effect as E } from "effect"; db.transaction(E.fnUntracedEager(function* (tx) { yield* tx.insert(users).values(row); }));',
      options: [{ effectTransactions: true }],
    },
  ],
  invalid: [
    'import { Effect as E } from "effect"; db.transaction(E.fn("save")(function* (tx) { yield* db.insert(users).values(row); }));',
    'import { Effect } from "effect"; db.transaction(Effect.fnUntracedEager(function* (tx) { yield* db.insert(users).values(row); }));',
    'import * as Effect from "effect/Effect"; db.transaction(Effect.fnUntraced(function* (tx) { yield* db.insert(users).values(row); }));',
  ].map((code) => ({ code, options: [{ effectTransactions: true }], errors: [{ messageId: "outerDbInTx" }] })),
});

const TRAPS = 'import { and, or, eq } from "drizzle-orm";\n';
ts.run("drizzle-sql-traps: a first condition that can be missing too", getRule("drizzle-sql-traps"), {
  valid: [
    `${TRAPS}and(eq(t.a, 1), ...filters);`,
    `${TRAPS}and(cond ? eq(t.a, 1) : eq(t.a, 2), ...filters);`,
    `${TRAPS}and(ownedBy(user), ...filters);`,
    `${TRAPS}export const list = (scope: SQL) => and(scope, ...filters);`,
  ],
  invalid: reported("spreadCondition", [
    `${TRAPS}and(cond ? eq(t.a, 1) : undefined, ...filters);`,
    `${TRAPS}const maybe = q ? eq(t.name, q) : undefined; and(maybe, ...filters);`,
    `${TRAPS}and(q && eq(t.name, q), ...filters);`,
    `${TRAPS}and(undefined, ...filters);`,
    `${TRAPS}export const list = (scope?: SQL) => and(scope, ...filters);`,
    `${TRAPS}export const list = (scope: SQL | undefined) => or(scope, ...filters);`,
    `${TRAPS}let status; if (q) status = eq(t.status, q); and(status, ...filters);`,
  ]),
});

const JIT = 'import { drizzle } from "drizzle-orm/postgres";\n';
const noJit = [{ disallowJit: true }];
ts.run("drizzle-sql-traps: a driver that builds its decoders from strings", getRule("drizzle-sql-traps"), {
  valid: [
    { code: `${JIT}drizzle({ connection: { url, decode: "interpreted" } });`, options: noJit },
    { code: `${JIT}drizzle(url, { decode: "jit" });` },
    { code: 'import { other } from "drizzle-orm/postgres"; other({ decode: "jit" });', options: noJit },
  ],
  invalid: [
    `${JIT}drizzle({ connection: { url, decode: "jit" } });`,
    `${JIT}drizzle({ connection: { url, encode: "jit" } });`,
    `${JIT}drizzle(url, { decode: "jit" });`,
    `${JIT}const connection = { url, decode: "jit" as const }; drizzle({ connection });`,
  ].map((code) => ({ code, options: noJit, errors: [{ messageId: "jitCodecs" }] })),
});

ts.run("require-select-columns: rows that a wrapper hands on", getRule("require-select-columns"), {
  valid: [
    'app.get("/", async (c) => { const rows = await db.select({ id: users.id }).from(users).limit(20); return c.json(paginate(rows, 20)); });',
    'app.get("/", async (c) => { const rows = await db.select().from(users).limit(20); return c.json(await enrich(rows, toView)); });',
  ],
  invalid: reported("answered", [
    'app.get("/", async (c) => { const rows = await db.select().from(users).limit(20); return c.json(paginate(rows, 20)); });',
    'app.get("/", async (c) => { const rows = await withRetryOnPrimary(() => db.select().from(users).limit(20)); return c.json(rows); });',
  ]),
});

const answer = (query: string): string =>
  `app.get("/", async (c) => { const rows = await ${query}; return c.json(rows); });`;
ts.run("require-select-columns: a list without an end", getRule("require-select-columns"), {
  valid: [
    answer("db.select({ id: users.id }).from(users).limit(50)"),
    answer("db.select({ id: users.id }).from(users).limit(limit).offset(offset)"),
    answer("db.select({ total: count() }).from(users)"),
    answer("db.select({ total: sql<number>`count(*)` }).from(users)"),
    answer("db.query.users.findMany({ columns: { id: true }, limit: 50 })"),
    answer("db.query.users.findFirst({ columns: { id: true } })"),
    // The rows of one parent, or one row.
    answer("db.select({ id: users.id }).from(users).where(eq(users.id, id))"),
    answer("db.select({ id: posts.id }).from(posts).where(eq(posts.userId, id))"),
    answer("db.query.posts.findMany({ columns: { id: true }, where: { userId: id } })"),
    // Nothing here shows where they go.
    "const rows = await db.select({ id: users.id }).from(users); await exportCsv(rows);",
    'const [row] = await db.select({ id: users.id }).from(users); app.get("/", (c) => c.json(row));',
    answer("db.select({ id: users.id }).from(users).$dynamic()"),
  ],
  invalid: reported("unbounded", [
    answer("db.select({ id: users.id }).from(users)"),
    answer("db.select({ id: users.id }).from(users).orderBy(users.name)"),
    answer("db.select({ id: users.id, team: teams.name }).from(users).leftJoin(teams, eq(teams.id, users.teamId))"),
    answer("db.query.users.findMany({ columns: { id: true } })"),
    "export const loader = async () => db.select({ id: users.id }).from(users);",
    "'use server'; export async function list() { return db.query.users.findMany({ columns: { id: true } }); }",
  ]),
});

ts.run("no-stale-write: a value taken out of the row first", getRule("no-stale-write"), {
  valid: [
    "const { balance } = row; await db.update(accounts).set({ balance: sql`balance - 1` }).where(eq(accounts.id, id));",
    "const { balance } = row; await db.update(accounts).set({ balance: balance - 1 }).where(and(eq(accounts.id, id), eq(accounts.balance, balance)));",
    "async function pay() { const [row] = await tx.select().from(accounts).where(eq(accounts.id, id)).for('update'); await tx.update(accounts).set({ balance: row.balance - 1 }).where(eq(accounts.id, id)); }",
    "async function pay() { await tx.execute(sql`SELECT id FROM accounts WHERE id = ${id} FOR UPDATE`); await tx.update(accounts).set({ balance: row.balance - 1 }).where(eq(accounts.id, id)); }",
    "async function pay() { await db.transaction(async (tx) => { await tx.update(accounts).set({ balance: row.balance - 1 }).where(eq(accounts.id, id)); }, { isolationLevel: 'serializable' }); }",
    "const { left } = layout; await db.update(boxes).set({ width: left + 1 }).where(eq(boxes.id, id));",
  ],
  invalid: reported("staleWrite", [
    "const { balance } = row; await db.update(accounts).set({ balance: balance - amount }).where(eq(accounts.id, id));",
    "const { balance: old } = await load(id); await db.update(accounts).set({ balance: old - amount }).where(eq(accounts.id, id));",
    "const [{ balance }] = await db.select().from(accounts); await db.update(accounts).set({ balance: balance - amount }).where(eq(accounts.id, id));",
    "async function pay() { /* FOR UPDATE would be better */ await db.update(accounts).set({ balance: row.balance - 1 }).where(eq(accounts.id, id)); }",
    "async function pay() { const jobs = await db.select().from(queue).for('update'); await db.update(accounts).set({ balance: row.balance - 1 }).where(eq(accounts.id, id)); }",
    "await db.insert(accounts).values(row).onConflictDoUpdate({ target: accounts.id, set: { balance: row.balance + amount } });",
    "await db.update(accounts).set({ balance: row.balance * 2 }).where(eq(accounts.id, id));",
    "await db.update(accounts).set({ balance: row.balance / 2 }).where(eq(accounts.id, id));",
  ]),
});

const EFFECT = 'import { Effect } from "effect";\n';
ts.run("no-query-in-loop: a loop that runs its query in a function", getRule("no-query-in-loop"), {
  valid: [
    `${EFFECT}Effect.forEach(chunk(ids, 100), Effect.fn(function* (batch) { return yield* db.select().from(users).where(inArray(users.id, batch)); }));`,
    "const loadUser = (id) => cache.get(id); for (const id of ids) await loadUser(id);",
    "const loadUser = (id) => db.select().from(users).where(eq(users.id, id)); await loadUser(first);",
    "const next = () => db.select().from(jobs).limit(10); for (const page of pages) await next(page);",
    "const loadUser = (id) => db.select().from(users).where(eq(users.id, id)); const calls = ids.map((id) => () => loadUser(id));",
  ],
  invalid: [
    ...reported("queryInLoop", [
      `${EFFECT}Effect.forEach(ids, Effect.fn(function* (id) { return yield* Effect.tryPromise(() => db.select().from(users).where(eq(users.id, id))); }));`,
      `${EFFECT}Effect.forEach(ids, Effect.fnUntraced(function* (id) { return yield* db.select().from(users).where(eq(users.id, id)); }));`,
      `${EFFECT}Effect.forEach(ids, Effect.fn("load")(function* (id) { return yield* db.select().from(users).where(eq(users.id, id)); }));`,
      "const loadUser = (id) => db.select().from(users).where(eq(users.id, id)); for (const id of ids) await loadUser(id);",
      "async function loadUser(db, id) { const [user] = await db.select().from(users).where(eq(users.id, id)); return user; } for (const id of ids) { await loadUser(db, id); }",
      "const loadUser = async (id) => { return await db.query.users.findFirst({ where: { id } }); }; await Promise.all(ids.map((id) => loadUser(id)));",
      "const loadUser = async (id) => { return await db.query.users.findFirst({ where: { id } }); }; await Promise.all(ids.map(loadUser));",
    ]),
  ],
});

ts.run("database-clock: other ways to write the time of the app server", getRule("database-clock"), {
  valid: [
    "const t = pgTable('t', { createdAt: timestamp({ withTimezone: true }).defaultNow() });",
    "const t = pgTable('t', { createdAt: timestamp().default(sql`now()`) });",
    "await db.update(t).set({ updatedAt: sql`clock_timestamp()` });",
    "await db.update(t).set({ expiresAt: new Date(input.expiresAt).toISOString() });",
    "await db.update(t).set({ format: new Date().toISOString() });",
    "const t = pgTable('t', { name: text().default(sql`'none'`) });",
  ],
  invalid: [
    ...reported("nonCreationDefaultNow", [
      "const t = pgTable('t', { updatedAt: timestamp({ withTimezone: true }).defaultNow() });",
      "const t = pgTable('t', { updatedAt: timestamp().notNull().defaultNow() });",
      "const t = pgTable('t', { updatedAt: timestamp('updated_at').default(sql`now()`) });",
      "const t = pgTable('t', { updatedAt: timestamp().default(sql`CURRENT_TIMESTAMP`).notNull() });",
    ]),
    ...reported("appClock", [
      "await db.update(t).set({ updatedAt: new Date().toISOString() });",
      "await db.update(t).set({ updatedAt: new Date().getTime() });",
      "await db.update(t).set({ updatedAt: Date.now() });",
      "await db.update(t).set({ updatedAt: new Date(Date.now()) });",
      "await db.update(t).set({ updatedAt: Temporal.Now.instant() });",
      "await db.update(t).set({ updatedAt: Temporal.Now.instant().toString() });",
      "await db.update(t).set({ updated_at: new Date() });",
    ]),
  ],
});

ts.run("schema-table-exports: what a schema file hands on from others", getRule("schema-table-exports"), {
  valid: [
    { code: 'export * from "./users.ts";', filename: "src/db/schema/index.ts" },
    { code: 'export { users } from "./users.ts";', filename: "src/db/schema/index.ts" },
    { code: 'export { users } from "./tables/users.ts";', filename: "src/db/schema/index.ts" },
    { code: 'export { users } from "./users.schema.ts";', filename: "src/db/schema/teams.ts" },
    { code: 'export { listItems, setMembers } from "./lists.ts";', filename: "src/db/schema/index.ts" },
    { code: 'export type { User } from "./user-service.ts";', filename: "src/db/schema/index.ts" },
  ],
  invalid: [
    'export * from "./queries.ts";',
    'export { getUserById } from "./user-service.ts";',
    'export { getUserById } from "./users.ts";',
    'export * from "./user-repository";',
    'export * from "./helpers/index.ts";',
  ].map((code) => ({ code, filename: "src/db/schema/index.ts", errors: [{ messageId: "nonTableExport" }] })),
});

const run = (statement: string): string => `${SQL}await db.execute(sql\`${statement}\`);`;
ts.run("no-pooled-session-state: more that stays on the connection", getRule("no-pooled-session-state"), {
  valid: [
    run("SELECT set_config('app.tenant', ${tenant}, true::boolean)"),
    run("CREATE TEMP TABLE staged (id int) ON COMMIT DROP"),
    run("CREATE TABLE prepared (id int)"),
    run("UPDATE users SET reset = now()"),
    run("SELECT 'RESET ALL'"),
    run("PREPARE TRANSACTION 'pay-1'"),
  ],
  invalid: [
    ...reported("sessionReset", [run("RESET statement_timeout"), run("RESET ALL"), run("BEGIN; RESET ROLE")]),
    ...reported("sessionConfig", [
      run("SELECT set_config('app.tenant', ${tenant}, false::boolean)"),
      run("SELECT set_config('app.tenant', ${tenant}, false::bool)"),
      run("SELECT set_config('app.tenant', ${tenant}, CAST(false AS boolean))"),
    ]),
    ...reported("sessionTable", [
      run("CREATE TEMP TABLE staged (id int)"),
      run("CREATE TEMPORARY TABLE IF NOT EXISTS staged AS SELECT 1"),
      run("CREATE LOCAL TEMP TABLE staged (id int) ON COMMIT DELETE ROWS"),
    ]),
    ...reported("sessionStatement", [
      run("PREPARE byId (int) AS SELECT id FROM users WHERE id = $1"),
      run("DEALLOCATE byId"),
      run("DEALLOCATE ALL"),
    ]),
  ],
});

const onWorkers = (codes: readonly string[]) => codes.map((code) => ({ code, options: [{ socketClients: true }] }));
ts.run("no-module-state: more clients that hold a socket on Workers", getRule("no-module-state"), {
  valid: onWorkers([
    'import { Pool } from "pg"; export default { async fetch(req, env) { const pool = new Pool({ connectionString: env.DB }); return handle(pool); } };',
    'import { connect } from "cloudflare:sockets"; export const open = (address) => connect(address);',
    'import { connect } from "./connect.ts"; export const socket = connect(address);',
    'import { Pool } from "pg"; export default class Store { pool = new Pool(); }',
    'import { types } from "pg"; types.setTypeParser(20, BigInt); export const numeric = types.getTypeParser(1700);',
    // A Layer says how to make the client. It opens nothing until something builds it.
    'import * as DrizzlePostgresClient from "drizzle-orm/postgres/client/effect"; export const DbLive = DrizzlePostgresClient.layer({ url });',
    'import { ManagedRuntime } from "effect"; import { DbLive } from "./db.ts"; export const runtime = ManagedRuntime.make(DbLive);',
    'import { ManagedRuntime } from "effect"; import * as DrizzlePostgresClient from "drizzle-orm/postgres/client/effect"; const DbLive = DrizzlePostgresClient.layer({ url }); export default { fetch: (req) => ManagedRuntime.make(DbLive).runPromise(handle(req)) };',
  ]),
  invalid: onWorkers([
    'import { Pool } from "pg"; export const pool = new Pool({ connectionString });',
    'import pg from "pg"; export const pool = new pg.Pool({ connectionString });',
    'import { Client as PgClient } from "pg"; const client = new PgClient(connectionString);',
    'const { Pool } = require("pg"); const pool = new Pool();',
    'import { connect } from "cloudflare:sockets"; const socket = connect("db.example.com:5432");',
    'import { GlideClient } from "@valkey/valkey-glide"; export const cache = await GlideClient.createClient({ addresses });',
    'import { createPool } from "mysql2/promise"; export default createPool(url);',
    'import { drizzle } from "drizzle-orm/postgres"; export default { db: drizzle(url) };',
    'import { ManagedRuntime } from "effect"; import * as DrizzlePostgresClient from "drizzle-orm/postgres/client/effect"; export const runtime = ManagedRuntime.make(DrizzlePostgresClient.layer({ url }));',
    'import { Layer, ManagedRuntime } from "effect"; import { DrizzlePostgresClient } from "drizzle-orm/postgres/client/effect/node"; const DbLive = DrizzlePostgresClient.layer({ url }); const AppLive = Users.layer.pipe(Layer.provide(DbLive)); export const runtime = ManagedRuntime.make(AppLive);',
  ]).map((item) => ({ ...item, errors: [{ messageId: "socketClient" }] })),
});

const noCompile = (codes: readonly string[]) => codes.map((code) => ({ code, options: [{ disallowCompile: true }] }));
ts.run("prefer-zod-validate: compile under each name that zod gives it", getRule("prefer-zod-validate"), {
  valid: [
    ...noCompile([
      'import { compile } from "handlebars"; compile(text);',
      'import type { compile } from "zod"; export type Compile = typeof compile;',
      'import * as z from "zod"; z.string().parse(x);',
      'import { withParser } from "zod/v4/core"; withParser(schema, parser);',
    ]),
    'import { compile } from "zod"; compile(schema);',
    // TypeScript already refuses it.
    'import * as z from "zod"; z.record(z.string());',
  ],
  invalid: [
    ...noCompile([
      ...["zod", "zod/v4", "zod/mini", "zod/v4-mini", "zod/v4/mini", "zod/v4/core", "astro/zod"].map(
        (from) => `import { compile as fast } from "${from}"; export const User = fast(schema);`,
      ),
      'import { compileFn } from "zod/v4/core"; export const parsers = schemas.map(compileFn);',
      'import * as core from "zod/v4/core"; core.compileFn(schema);',
      'import * as z from "zod/v4/mini"; z.compile(schema);',
      'import { z } from "zod"; z.core.compileFn(schema);',
      'const { compile } = require("zod"); compile(schema);',
    ]).map((item) => ({ ...item, errors: [{ messageId: "disallowCompile" }] })),
    ...reported("useValidateMini", [
      'import * as z from "zod/v4/mini"; if (z.safeParse(schema, value).success) run();',
      'import { safeParse } from "zod/v4/mini"; if (safeParse(schema, value).success) run();',
    ]),
  ],
});
