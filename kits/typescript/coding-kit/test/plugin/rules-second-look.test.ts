import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");
const tsx = createTester("tsx");

const reported = (messageId: string, codes: readonly string[]): Cases["invalid"] =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

// The server function itself is in another file.
ts.run("require-server-input-validation: a file with only a middleware", getRule("require-server-input-validation"), {
  valid: [
    'import { createMiddleware } from "@tanstack/react-start"; export const log = createMiddleware().server(({ next }) => next());',
    'import { createMiddleware } from "@tanstack/react-start"; export const own = createMiddleware({ type: "function" }).validator(zSave).server(({ data, next }) => { write(data); return next(); });',
  ],
  invalid: reported("emptyValidator", [
    'import { createMiddleware } from "@tanstack/react-start"; export const own = createMiddleware({ type: "function" }).validator((d: Save) => d);',
    'import { createMiddleware as make } from "@tanstack/react-start"; export const own = make().inputValidator((d: Save) => ({ ...d }));',
  ]),
});

ts.run("no-plain-secret-compare: a password in two words", getRule("no-plain-secret-compare"), {
  valid: ["const isOpen = pass_through === other;", "const isSame = pass_count === total;"],
  invalid: [
    "const isOk = user.pass_word === given;",
    "const isOk = user.pass_phrase === given;",
    "const isOk = PASS_WORD === given;",
    'const isOk = headers["pass-phrase"] === given;',
  ].map((code) => ({ code, errors: 1 })),
});

const DRIZZLE = 'import { sql } from "drizzle-orm"; ';
const SCHEMA = `${DRIZZLE}import { users } from "./db/schema.ts"; `;
const COLUMNS = 'import { getTableColumns, sql } from "drizzle-orm"; ';
ts.run("no-raw-sql-sinks: the name of a table's own column", getRule("no-raw-sql-sinks"), {
  valid: [
    // https://orm.drizzle.team/docs/guides/upsert
    `${SCHEMA}export const save = (values) => db.insert(users).values(values).onConflictDoUpdate({ target: users.id, set: { lastLogin: sql.raw(\`excluded.\${users.lastLogin.name}\`) } });`,
    `${SCHEMA}export const name = sql.identifier(users.name.name);`,
    // Nothing in its path says so, and the code writes to it.
    `${DRIZZLE}import { users } from "../users.ts"; await db.insert(users).values(values).onConflictDoUpdate({ target: users.id, set: { name: sql.raw(\`excluded.\${users.name.name}\`) } });`,
    `${DRIZZLE}import { users } from "../users.ts"; await db.select({ name: sql.identifier(users.name.name) }).from(users);`,
    `${DRIZZLE}import * as schema from "./schema"; export const name = sql.identifier(schema.users.name.name);`,
    `${DRIZZLE}import * as all from "../all.ts"; await db.update(all.users).set({ name: sql.raw(all.users.name.name) });`,
    `${DRIZZLE}import { pgTable, text } from "drizzle-orm/pg-core"; const users = pgTable("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { pgSchema, text } from "drizzle-orm/pg-core"; const users = pgSchema("auth").table("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { pgTableCreator, text } from "drizzle-orm/pg-core"; const createTable = pgTableCreator((name) => "app_" + name); const users = createTable("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    // A table that is called as a visitor is: a query of this file takes it.
    `${DRIZZLE}import { session } from "./schema.ts"; await db.delete(session).where(isOld); export const name = sql.identifier(session.id.name);`,
    `${DRIZZLE}import { user } from "../auth.ts"; await this.db.insert(user).values(values).onConflictDoUpdate({ target: user.id, set: { email: sql.raw(\`excluded.\${user.email.name}\`) } });`,
    `${DRIZZLE}import { users } from "../users.ts"; await client.insert(users).values(values).onConflictDoUpdate({ target: users.id, set: { name: sql.raw(\`excluded.\${users.name.name}\`) } });`,
    `${DRIZZLE}import { users } from "../users.ts"; await getDb().delete(users); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { users } from "../users.ts"; await db.with(old).delete(users); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { pgTable as table, text } from "drizzle-orm/pg-core"; const users = table("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { pgTable } from "drizzle-orm/pg-core"; const TABLE = "users"; const users = pgTable.withRLS(TABLE, columns); export const name = sql.identifier(users.name.name);`,
    // The maker or the name of the table stands in another file.
    `${DRIZZLE}import { authSchema } from "./auth-schema.ts"; const accounts = authSchema.table("accounts", { name: text() }); export const name = sql.identifier(accounts.name.name);`,
    `${DRIZZLE}import { authSchema } from "../auth.ts"; const accounts = authSchema.table("accounts", { name: text() }); export const name = sql.identifier(accounts.name.name);`,
    `${DRIZZLE}import { pgTable } from "../core.ts"; const users = pgTable("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { createTable } from "./schema/table.ts"; const users = createTable("users", { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { pgTable } from "drizzle-orm/pg-core"; import { TABLES } from "../names.ts"; const users = pgTable(TABLES.users, { name: text() }); export const name = sql.identifier(users.name.name);`,
    `${DRIZZLE}import { makeUsers } from "../make.ts"; const users = makeUsers(); await db.insert(users).values(values).onConflictDoUpdate({ target: users.id, set: { name: sql.raw(\`excluded.\${users.name.name}\`) } });`,
    `${COLUMNS}export const setAll = (table, columns) => { const own = getTableColumns(table); return columns.map((column) => sql.raw(\`excluded.\${own[column].name}\`)); };`,
  ],
  invalid: [
    ...reported("dynamicRawSql", [
      `${SCHEMA}export const f = (req) => sql.raw(\`excluded.\${req.query.name}\`);`,
      `${SCHEMA}export const f = (req) => sql.raw(\`excluded.\${req.body.user.name}\`);`,
      `${SCHEMA}export const f = (users) => sql.raw(\`excluded.\${users.lastLogin.name}\`);`,
      `${DRIZZLE}export const f = (req) => { const users = parseTable(req.body); return sql.raw(users.first.name); };`,
      // `table` of this file reads the request.
      `${DRIZZLE}export const f = (req) => { const users = table(req.body); return sql.raw(users.first.name); };`,
      `${DRIZZLE}export const f = (req) => { const users = table("users", req.body); return sql.raw(users.first.name); };`,
      `${DRIZZLE}export const f = (req) => { const users = data.table(req.body); return sql.raw(users.first.name); };`,
      `${DRIZZLE}import { pgTable } from "drizzle-orm/pg-core"; import { req } from "./request.ts"; const users = pgTable(req.name, columns); export const text = sql.raw(users.first.name);`,
      `${DRIZZLE}import { table } from "../parse.ts"; const users = table("users", input); export const text = sql.raw(users.first.name);`,
      `${DRIZZLE}export const f = async (req) => { const users = parse(req.body); await cache.delete(users); return sql.raw(users.first.name); };`,
      `${DRIZZLE}import { pgTable } from "drizzle-orm/pg-core"; export const f = (req) => { const users = pgTable(req.body.name, columns); return sql.raw(users.first.name); };`,
      ...["req", "request", "session", "body", "query", "params", "ctx", "c", "input", "user"].map((name) =>
        `${DRIZZLE}import { ${name} } from "./schema.ts"; export const text = sql.raw(${name}.body.user.name);`.replace(
          ".body.user",
          ".user",
        ),
      ),
      `${DRIZZLE}import { req } from "./schema.ts"; export const text = sql.raw(req.body.user.name);`,
      `${DRIZZLE}import * as db from "./db.ts"; export const text = sql.raw(db.session.user.name);`,
      `${DRIZZLE}import { session } from "./session.ts"; cache.delete(session); export const text = sql.raw(session.user.name);`,
      `${DRIZZLE}import { session } from "./session.ts"; cache.update(session); export const text = sql.raw(session.user.name);`,
      `${DRIZZLE}import { session } from "./session.ts"; queue.insert(session); export const text = sql.raw(session.user.name);`,
      `${DRIZZLE}import { session } from "./session.ts"; path.join(session, "a"); export const text = sql.raw(session.user.name);`,
      `${DRIZZLE}const users = await load(); export const text = sql.raw(users.first.name);`,
      `${DRIZZLE}import { session } from "./session.ts"; export const text = sql.raw(session.user.name);`,
    ]),
    ...reported("dynamicIdentifier", [
      `${SCHEMA}export const f = (req) => sql.identifier(req.query.sort.name);`,
      `${SCHEMA}export const f = (req) => sql.identifier(users[req.query.sort].label);`,
    ]),
  ],
});

const hidden = (codePoint: string, code: string) => ({
  code,
  errors: [{ messageId: "invisibleChar", data: { codePoint } }],
});
ts.run("no-invisible-characters: an ending on what a bracket closes", getRule("no-invisible-characters"), {
  valid: [
    // Persian: `${n} of them`.
    "const a = `${n}\u200C\u0647\u0627`;",
    'const a = "{count}\u200C\u0647\u0627";',
    'const a = "(API)\u200C\u0647\u0627";',
    'const a = "[1]\u200C\u0647\u0627";',
    'const a = "\u00AB\u06A9\u062A\u0627\u0628\u00BB\u200C\u0647\u0627";',
    'const a = "\u201CAPI\u201D\u200C\u0647\u0627";',
    // Kannada.
    "const a = `${n}\u200C\u0C97\u0CB3\u0CC1`;",
  ],
  invalid: [
    hidden("U+200C", "const a = `${n}\u200Cadmin`;"),
    hidden("U+200C", "const a = `${n}\u200C`;"),
    hidden("U+200C", 'const a = "(API)\u200C";'),
    hidden("U+200C", 'const a = "(API)\u200C \u0647\u0627";'),
    hidden("U+200C", 'const a = "(a)\u200C\u0456";'),
    hidden("U+200C", 'const a = "(a)\u200C\u4E2D";'),
    hidden("U+200C", "const a = \"'API'\u200C\u0647\u0627\";"),
    hidden("U+200C", 'const a = "(\u200C\u0647\u0627";'),
    hidden("U+200C", 'const a = "API \u200C\u0647\u0627";'),
    hidden("U+200C", 'const a = "(a)\u200C\u200C\u200C\u200C\u0647\u0627";'),
  ],
});

const ROUTER = 'import { redirect } from "@tanstack/react-router"; ';
tsx.run("safe-redirect: the page itself, and the one above it", getRule("safe-redirect"), {
  valid: [
    `${ROUTER}export const go = () => { throw redirect({ to: "." }); };`,
    `${ROUTER}export const go = () => { throw redirect({ to: ".." }); };`,
    `${ROUTER}export const go = () => { throw redirect({ to: "../orders" }); };`,
  ],
  invalid: [`${ROUTER}export const go = () => { throw redirect({ to: ".evil.com" }); };`].map((code) => ({
    code,
    errors: 1,
  })),
});

const HONO = 'import { Hono } from "hono"; import { cors } from "hono/cors"; ';
const allowing = (origin: string): string => `${HONO}app.use(cors({ origin: ${origin}, credentials: true }));`;
const answering = (body: string): string =>
  `${HONO}app.use(async (c, next) => { const origin = c.req.header("Origin") ?? ""; ${body} await next(); });`;
const send = 'c.header("access-control-allow-origin", origin); c.header("access-control-allow-credentials", "true");';
ts.run("hono-security-and-rpc: a look that another site passes too", getRule("hono-security-and-rpc"), {
  valid: [
    ...[
      '(o) => o.endsWith(".example.com") ? o : null',
      '(o) => o.startsWith("https://app.example.com/") ? o : null',
      "(o) => /^https:\\/\\/[a-z]+\\.example\\.com$/.test(o) ? o : null",
      "(o) => ALLOWED.includes(o) ? o : null",
      "(o) => ALLOWED.some((site) => o.startsWith(site)) ? o : null",
      '(o) => o === "https://example.com" ? o : null',
      '(o) => o.startsWith("https://") && ALLOWED.has(o) ? o : null',
      '(o) => new URL(o).hostname.endsWith(".example.com") ? o : null',
      "(o) => isAllowed(o) ? o : null",
      "(o) => /^(?:https:\\/\\/a\\.com|https:\\/\\/b\\.com)$/.test(o) ? o : null",
      "(o) => /^https:\\/\\/a\\.com$|^https:\\/\\/b\\.com$/.test(o) ? o : null",
      "(o) => /^https:\\/\\/[a|b]\\.com$/.test(o) ? o : null",
      '(o) => o.toLowerCase().endsWith(".example.com") ? o : null',
      '(o) => { const { hostname } = new URL(o); return hostname.endsWith(".example.com") ? o : null; }',
      '(o) => SITES[o].includes("web") ? o : null',
      "(o) => { const { hostname } = new URL(o); return HOSTS.has(hostname) ? o : null; }",
    ].map(allowing),
    ...[
      `if (ALLOWED.includes(origin)) { ${send} }`,
      `if (!ALLOWED.includes(origin)) return next(); ${send}`,
      `if (ALLOWED.has(origin)) { ${send} }`,
      `const isAllowed = ALLOWED.includes(origin); if (isAllowed) { ${send} }`,
      'const allowed = ALLOWED.includes(origin) ? origin : ""; c.header("access-control-allow-origin", allowed); c.header("access-control-allow-credentials", "true");',
    ].map(answering),
    `${HONO}app.use(async (c, next) => { const origin = c.req.header("Origin") || "none"; if (ALLOWED.includes(origin)) { ${send} } await next(); });`,
  ],
  invalid: [
    ...reported(
      "wildcardCorsCredentials",
      [
        '(o) => o.endsWith("example.com") ? o : null',
        '(o) => o.startsWith("https://") ? o : null',
        '(o) => o.startsWith("https://app.example.com") ? o : null',
        '(o) => o.includes("example.com") ? o : null',
        '(o) => o.indexOf("example.com") !== -1 ? o : null',
        "(o) => /example\\.com/.test(o) ? o : null",
        '(o) => { if (!o.endsWith("example.com")) return null; return o; }',
        '(o) => o.startsWith("https://") && o.endsWith("example.com") ? o : null',
        "(o) => /^https:\\/\\/a\\.com|b\\.com$/.test(o) ? o : null",
        '(o) => new URL(o).hostname.endsWith("example.com") ? o : null',
        '(o) => new URL(o).host.includes("example.com") ? o : null',
        '(o) => o.toLowerCase().endsWith("example.com") ? o : null',
        '(o) => o.trim().toLowerCase().endsWith("example.com") ? o : null',
        '(o) => { const { hostname } = new URL(o); return hostname.endsWith("example.com") ? o : null; }',
        '(o) => { const host = new URL(o).hostname; return host.endsWith("example.com") ? o : null; }',
        '(o) => { const url = new URL(o); return url.hostname.endsWith("example.com") ? o : null; }',
        '(o) => { const url = new URL(o); const host = url.hostname; return host.endsWith("example.com") ? o : null; }',
      ].map(allowing),
    ),
    ...reported(
      "echoedCorsOrigin",
      [
        `if (origin) { ${send} }`,
        `if (origin !== "") { ${send} }`,
        `if (origin.endsWith("example.com")) { ${send} }`,
        `if (origin.includes("example.com")) { ${send} }`,
        `if (/^https:\\/\\/a\\.com|b\\.com$/.test(origin)) { ${send} }`,
        `if (new URL(origin).hostname.endsWith("example.com")) { ${send} }`,
        `if (origin.toLowerCase().endsWith("example.com")) { ${send} }`,
        `const host = new URL(origin).hostname; if (host.endsWith("example.com")) { ${send} }`,
        `const url = new URL(origin); if (url.hostname.endsWith("example.com")) { ${send} }`,
        send,
      ].map(answering),
    ),
  ],
});

const asking = (predicate: string): string =>
  `import { HttpMiddleware } from "effect/http"; export const mw = HttpMiddleware.cors({ allowedOrigins: ${predicate}, credentials: true });`;
ts.run("effect-server-security: a predicate that another site passes too", getRule("effect-server-security"), {
  valid: [
    "(o) => ALLOWED.has(o)",
    '(o) => o.endsWith(".example.com")',
    '(o) => o === "https://example.com" || o.endsWith(".example.com")',
    '(o) => o.startsWith("https://") && ALLOWED.has(o)',
    '(o) => o.startsWith("https://") && o.endsWith(".example.com")',
    '(o) => { if (!ALLOWED.has(o)) return false; return o.startsWith("https://"); }',
    '(o) => !o.includes("evil") && ALLOWED.has(o)',
    '(o) => (o.startsWith("https://") && ALLOWED.has(o)) || o === "https://example.com"',
    "(o) => /^https:\\/\\/[a-z]+\\.example\\.com$/.test(o)",
    '(o) => { const host = new URL(o).hostname; return host.endsWith(".example.com"); }',
    '(o) => { const { hostname } = new URL(o); return hostname.endsWith(".example.com"); }',
    '(o) => { if (o.endsWith(".example.com")) return true; return false; }',
    '(o) => (o.endsWith(".example.com") ? true : false)',
    '(o) => { if (o.includes("evil")) return false; return ALLOWED.has(o); }',
    '(o) => { if (o.startsWith("https://") && ALLOWED.has(o)) return true; return false; }',
    "(o) => { const o2 = o2.trim(); return ALLOWED.has(o2); }",
  ].map(asking),
  invalid: reported(
    "corsCredentialsAnyOrigin",
    [
      '(o) => o.endsWith("example.com")',
      '(o) => o.endsWith("example.com") ? o : ""',
      '(o) => o.startsWith("https://")',
      '(o) => o.includes("example.com")',
      '(o) => o.indexOf("example.com") >= 0',
      '(o) => ALLOWED.has(o) || o.endsWith("example.com")',
      '(o) => o.startsWith("https://") && o.endsWith("example.com")',
      '(o) => !!o && o.endsWith("example.com")',
      '(o) => { if (!o) return false; return o.endsWith("example.com"); }',
      '(o) => new URL(o).hostname.endsWith("example.com")',
      '(o) => o.toLowerCase().endsWith("example.com")',
      "(o) => /^https:\\/\\/a\\.com|b\\.com$/.test(o)",
      '(o) => { const host = new URL(o).hostname; return host.endsWith("example.com"); }',
      '(o) => { const url = new URL(o); return url.hostname.endsWith("example.com"); }',
      '(o) => { const { hostname } = new URL(o); return hostname.endsWith("example.com"); }',
      '(o) => { const isOurs = o.endsWith("example.com"); return isOurs; }',
      '(o) => { if (o.endsWith("example.com")) return true; return false; }',
      '(o) => { if (!o.endsWith("example.com")) return false; return true; }',
      '(o) => (o.endsWith("example.com") ? true : false)',
    ].map(asking),
  ),
});

const onWorkers = (codes: readonly string[]) => codes.map((code) => ({ code, options: [{ socketClients: true }] }));
const EFFECT_PG = 'import { ManagedRuntime } from "effect"; import { PgClient } from "@effect/sql-pg"; ';
ts.run("no-module-state: a runtime with Effect's own Postgres client", getRule("no-module-state"), {
  valid: onWorkers([
    `${EFFECT_PG}export const DbLive = PgClient.layer({ url });`,
    `${EFFECT_PG}const DbLive = PgClient.layer({ url }); export default { fetch: (req) => ManagedRuntime.make(DbLive).runPromise(handle(req)) };`,
    'import { ManagedRuntime } from "effect"; import { SqliteClient } from "@effect/sql-sqlite-do"; export const runtime = ManagedRuntime.make(SqliteClient.layer({ db }));',
  ]),
  invalid: onWorkers([
    `${EFFECT_PG}export const runtime = ManagedRuntime.make(PgClient.layer({ url }));`,
    'import { Layer, ManagedRuntime } from "effect"; import * as PgClient from "@effect/sql-pg/PgClient"; const DbLive = PgClient.layerConfig({ url }); export const runtime = ManagedRuntime.make(Users.layer.pipe(Layer.provide(DbLive)));',
  ]).map((item) => ({ ...item, errors: [{ messageId: "socketClient" }] })),
});

ts.run("no-identical-branches: branches that differ for the compiler", getRule("no-identical-branches"), {
  valid: [
    "const a = isNew ? (x satisfies A) : (x satisfies B);",
    "const a = isNew ? (x satisfies A) : x;",
    // Each branch picks another overload of `fn`.
    'if (typeof x === "string") fn(x); else fn(x);',
    'if (typeof x === "string") { return fn(x); } else { return fn(x); }',
    'const a = typeof x === "string" ? fn(x) : fn(x);',
    "const a = x instanceof Date ? format(x, 1) : format(x, 1);",
    "const a = Array.isArray(row.tags) ? join(row.tags) : join(row.tags);",
    'const a = "id" in x ? save(x) : save(x);',
  ],
  invalid: [
    ...reported("identicalTernary", [
      "const a = isNew ? (x satisfies A) : (x satisfies A);",
      "const a = isNew ? x : x;",
      'const a = typeof x === "string" ? fn(y) : fn(y);',
      'const a = typeof x === "string" ? x : x;',
      'const a = x.kind === "new" ? fn(x) : fn(x);',
      "const a = isNew(x) ? fn(x) : fn(x);",
    ]),
    ...reported("identicalIfElse", [
      "if (isNew) fn(x); else fn(x);",
      'if (typeof x === "string") fn(x.id); else fn(x.id);',
      // One call of the two would be an overload, and the rest is a copy.
      'if (typeof x === "string") { fn(x); log("done"); } else { fn(x); log("done"); }',
      'if (typeof x === "string") { try { open(); fn(x); } finally { close(); } } else { try { open(); fn(x); } finally { close(); } }',
    ]),
  ],
});

const PROCESS = 'import { execFileSync, execSync, spawnSync } from "node:child_process"; ';
ts.run("no-unfailable-test: a program that has to exit with 0", getRule("no-unfailable-test"), {
  valid: [
    `${PROCESS}test("the CLI starts", () => { execFileSync("node", ["dist/cli.js", "--help"]); });`,
    `${PROCESS}test("the CLI starts", () => { execSync("node dist/cli.js --help"); });`,
    'import * as cp from "node:child_process"; test("the CLI starts", () => { cp.execFileSync("node", ["dist/cli.js"]); });',
    `${PROCESS}const run = (...args) => execFileSync("node", ["dist/cli.js", ...args]); test("the CLI starts", () => { run("--help"); });`,
    `${PROCESS}test("the CLI starts", () => { const { status } = spawnSync("node", ["dist/cli.js"]); if (status !== 0) throw new Error("it failed"); });`,
    `${PROCESS}test("the CLI starts", () => { try { execFileSync("node", ["dist/cli.js"]); } finally { clean(); } });`,
    `${PROCESS}test("the CLI starts", () => { try { execFileSync("node", ["dist/cli.js"]); } catch (cause) { throw new Error("it failed", { cause }); } });`,
  ],
  invalid: [
    // It gives back a status, and throws nothing.
    `${PROCESS}test("the CLI starts", () => { spawnSync("node", ["dist/cli.js"]); });`,
    `${PROCESS}test("the CLI starts", () => { const { status } = spawnSync("node", ["dist/cli.js"]); console.log(status); });`,
    `${PROCESS}test("the CLI starts", () => { try { execFileSync("node", ["dist/cli.js"]); } catch {} });`,
    'test("a broken store", () => { const store = { load: () => { throw new Error("down"); } }; start(store); });',
  ].map((code) => ({ code, errors: 1 })),
});
