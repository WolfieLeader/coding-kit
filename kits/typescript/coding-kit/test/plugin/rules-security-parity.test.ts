import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");
const jsxTester = createTester("tsx");

/** Every case is reported once, under one message. */
const reported = (messageId: string, codes: readonly string[]) =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

const withAuditLog = <Case extends object>(cases: readonly Case[]) =>
  cases.map((given) => ({ ...given, options: [{ tables: ["auditLog"] }] }));

tester.run("no-append-only-writes (a table in a template, and plain text)", getRule("no-append-only-writes"), {
  valid: withAuditLog(
    [
      "sql`SELECT id FROM ${auditLog}`;",
      "sql`INSERT INTO ${auditLog} (id) VALUES (${id})`;",
      "sql`DELETE FROM ${sessions} WHERE id IN (SELECT session_id FROM ${auditLog})`;",
      'pool.query("INSERT INTO audit_log (id) VALUES ($1)", [id]);',
      'pool.query("DELETE FROM sessions WHERE id = $1", [id]);',
      // The name in a value.
      "sql`UPDATE jobs SET note = ${auditLog}`;",
      'search.query("audit_log");',
      'pool.query({ text: "DELETE FROM sessions WHERE id = $1", values: [id] });',
      'pool.query({ name: "DELETE FROM audit_log", text });',
      'prisma.$executeRawUnsafe("DELETE FROM sessions");',
    ].map((code) => ({ code })),
  ),
  invalid: withAuditLog(
    reported("immutableWrite", [
      "sql`DELETE FROM ${auditLog} WHERE id = ${id}`;",
      "sql`UPDATE ${schema.auditLog} SET actor = ${actor}`;",
      "sql`TRUNCATE TABLE ${auditLog}`;",
      "sql`INSERT INTO ${auditLog} (id) VALUES (${id}) ON CONFLICT (id) DO UPDATE SET actor = ${actor}`;",
      'pool.query("DELETE FROM audit_log WHERE id = $1", [id]);',
      "await client.query(`UPDATE audit_log SET actor = $1 WHERE id = ${id}`, [actor]);",
      'const text = "DELETE FROM audit_log";\nawait db.execute(text);',
      'pool.query({ text: "DELETE FROM audit_log WHERE id = $1", values: [id] });',
      'const text = "DELETE FROM audit_log";\nconst query = { text };\nawait pool.query(query);',
      'connection.query({ sql: "DELETE FROM audit_log" });',
      'prisma.$executeRawUnsafe("DELETE FROM audit_log WHERE id = $1", id);',
      'prisma.$queryRawUnsafe("DELETE FROM audit_log RETURNING id");',
    ]),
  ),
});

const gunzip = 'import { createGunzip } from "node:zlib";\n';

tester.run("bounded-decompress (what counts as a limit)", getRule("bounded-decompress"), {
  valid: [
    `${gunzip}const gz = createGunzip();\nawait pipeline(req, gz, limit(1e6), createWriteStream(path));`,
    `${gunzip}const gz = createGunzip();\nreq.pipe(gz).pipe(limit(1e6)).pipe(res);`,
    `${gunzip}const gz = createGunzip();\nreq.pipe(gz);\ngz.pipe(limit(1e6));`,
    `${gunzip}await pipeline(req, createGunzip(), limit(1e6), createWriteStream(path));`,
    `${gunzip}await pipeline(req, createGunzip(), async function* (source) { yield* counted(source); }, res);`,
    'import { unzipSync } from "fflate";\nunzipSync(bytes, { filter: (file) => file.originalSize < MAX_BYTES });',
    'import { unzip } from "fflate";\nunzip(bytes, { filter: isSmall }, done);',
  ],
  invalid: [
    ...reported("unboundedNodeStream", [
      `${gunzip}req.pipe(createGunzip()).pipe(createWriteStream(path));`,
      `${gunzip}req.pipe(createGunzip()).pipe(res);`,
      `${gunzip}await pipeline(req, createGunzip(), fs.createWriteStream(path));`,
      `${gunzip}await pipeline(req, createGunzip(), reply.raw);`,
      `${gunzip}const out = createWriteStream(path);\npipeline(req, createGunzip(), out, (error) => { done(error); });`,
      // The limit stands before the bytes unpack.
      `${gunzip}await pipeline(req, limit(1e6), createGunzip(), response);`,
      `${gunzip}const gz = createGunzip();\nreq.pipe(gz).pipe(res);`,
      `${gunzip}const gz = createGunzip();\nreq.pipe(gz);\nreturnAll(gz);`,
    ]),
    ...reported("unboundedUnzip", [
      'import { unzipSync } from "fflate";\nunzipSync(bytes);',
      'import { unzip } from "fflate";\nunzip(bytes, done);',
      'import * as fflate from "fflate";\nfflate.unzipSync(bytes, {});',
    ]),
  ],
});

tester.run("no-blocking-kdf (bcrypt)", getRule("no-blocking-kdf"), {
  valid: [
    'import bcrypt from "bcrypt";\nexport const check = (password: string, hash: string) => bcrypt.compare(password, hash);',
    'import bcrypt from "bcrypt";\nconst decoy = bcrypt.hashSync("decoy", 12);',
    'import { hashSync } from "./cache-key.ts";\nexport const key = (text: string) => hashSync(text);',
  ],
  invalid: reported("blockingKdf", [
    'import bcrypt from "bcrypt";\nexport const check = (password: string, hash: string) => bcrypt.compareSync(password, hash);',
    'import * as bcrypt from "bcryptjs";\nexport const hash = (password: string) => bcrypt.hashSync(password, 12);',
    'import { compareSync } from "bcryptjs";\nexport const check = (password: string, hash: string) => compareSync(password, hash);',
    'import { verifySync } from "@node-rs/bcrypt";\nexport const check = (password: string, hash: string) => verifySync(password, hash);',
    'const bcrypt = require("bcrypt");\nexports.hash = (password) => bcrypt.hashSync(password, 12);',
  ]),
});

const hono = 'import { Hono } from "hono";\n';

tester.run("hono-security-and-rpc (origin: true and a named handler)", getRule("hono-security-and-rpc"), {
  valid: [
    `${hono}app.use(cors({ origin: true }));`,
    `${hono}app.use(cors({ origin: false, credentials: true }));`,
    `${hono}const onError = (err, c) => err instanceof HTTPException ? err.getResponse() : c.text("no", 500);\napp.onError(onError);`,
    `${hono}import { onError } from "./errors.ts";\napp.onError(onError);`,
  ],
  invalid: [
    ...reported("wildcardCorsCredentials", [`${hono}app.use(cors({ origin: true, credentials: true }));`]),
    ...reported("onErrorMissingHttpException", [
      `${hono}const onError: ErrorHandler = (err, c) => c.json({ error: "internal" }, 500);\napp.onError(onError);`,
      `${hono}app.onError(answer);\nfunction answer(err: Error, c: Context) { return c.json({ error: "internal" }, 500); }`,
    ]),
  ],
});

const pgTable = 'import { pgTable, pgTableCreator } from "drizzle-orm/pg-core";\n';
const pgSchema = 'import { pgSchema } from "drizzle-orm/pg-core";\n';

tester.run("drizzle-column-types (a table from a callback)", getRule("drizzle-column-types"), {
  valid: [
    `${pgTable}export const orders = pgTable("orders", (t) => ({ id: t.bigint({ mode: "number" }).primaryKey(), seats: t.integer(), at: t.timestamp({ withTimezone: true }) }));`,
    // Another library's builder, and the callback that lists the indexes.
    "export const orders = table('orders', (t) => ({ id: t.serial() }));",
    `${pgTable}export const orders = pgTable("orders", columns, (t) => [t.serial()]);`,
    `${pgTable}export const orders = pgTable("orders", (t) => ({ at: rows.map((t) => t.timestamp()) }));`,
    `${pgTable}export const orders = pgTable("orders", ({ bigserial, ...t }) => ({ id: bigserial({ mode: "number" }).primaryKey() }));`,
    `${pgTable}export const orders = pgTable("orders", ({ t }) => ({ id: t.serial() }));`,
    `${pgSchema}export const orders = menu("auth").table("orders", (t) => ({ id: t.serial() }));`,
    `${pgSchema}export const orders = pgSchema("auth").view("orders", (t) => ({ id: t.serial() }));`,
  ],
  invalid: [
    ...reported("narrow", [
      `${pgTable}export const orders = pgTable("orders", (t) => ({ id: t.serial().primaryKey() }));`,
      `${pgTable}export const orders = pgTable("orders", (t) => ({ id: t.integer("id").primaryKey() }));`,
      `${pgTable}const createTable = pgTableCreator((name) => "app_" + name);\nexport const orders = createTable("orders", (d) => ({ id: d.integer().primaryKey() }));`,
      `${pgTable}export const orders = pgTable("orders", ({ serial }) => ({ id: serial().primaryKey() }));`,
      `${pgTable}export const orders = pgTable("orders", ({ integer: int }) => ({ id: int("id").primaryKey() }));`,
      `${pgSchema}export const orders = pgSchema("auth").table("orders", (t) => ({ id: t.serial() }));`,
      `${pgSchema}const auth = pgSchema("auth");\nexport const orders = auth.table("orders", ({ serial }) => ({ id: serial() }));`,
    ]),
    ...reported("timestamp", [
      `${pgTable}export const orders = pgTable("orders", (t) => { return { at: t.timestamp("created_at") }; });`,
    ]),
  ],
});

tester.run("no-public-env-secret (more prefixes, and names that hold no secret)", getRule("no-public-env-secret"), {
  valid: [
    "const url = process.env.NEXT_PUBLIC_RESET_PASSWORD_URL;",
    "const length = import.meta.env.VITE_PASSWORD_MIN_LENGTH;",
    "const { VITE_ENABLE_PASSWORD_LOGIN } = import.meta.env;",
    "const url = process.env.NEXT_PUBLIC_PASSWORD_URL;",
    "const length = process.env.NEXT_PUBLIC_PASSWORD_LENGTH;",
    "const canLogIn = process.env.NEXT_PUBLIC_PASSWORD_LOGIN;",
    "const secret = process.env.APP_SECRET;",
  ],
  invalid: reported("publicSecret", [
    "const secret = process.env.EXPO_PUBLIC_API_SECRET;",
    "const secret = process.env.REACT_APP_STRIPE_SECRET_KEY;",
    "const { GATSBY_ADMIN_PASSWORD } = process.env;",
    "const secret = process.env.NEXT_PUBLIC_URL_SIGNING_SECRET;",
    // Such an address holds the secret itself.
    "const url = process.env.NEXT_PUBLIC_SECRET_WEBHOOK_URL;",
    "const url = import.meta.env.VITE_SERVICE_ROLE_URL;",
    "const url = import.meta.env.VITE_PRIVATE_KEY_URL;",
    "const url = process.env.NEXT_PUBLIC_DB_PASSWORD_URL;",
    "const url = process.env.NEXT_PUBLIC_DATABASE_PASSWORD_URL;",
    "const url = process.env.NEXT_PUBLIC_PASSWORD_SECRET_URL;",
  ]),
});

const readRow = "const [row] = await db.select().from(accounts);\n";
const readPost = "const row = await prisma.a.findUnique({ where: { id } });\n";

tester.run("no-stale-write (values in a const)", getRule("no-stale-write"), {
  valid: [
    `async function pay() { ${readRow}const patch = { name: row.name }; await db.update(accounts).set(patch).where(eq(accounts.id, id)); }`,
    `async function pay() { ${readRow}const patch = { balance: row.balance - amount }; await db.update(accounts).set(patch).where(and(eq(accounts.id, id), eq(accounts.balance, row.balance))); }`,
    `async function pay() { ${readRow}const isSame = and(eq(accounts.id, id), eq(accounts.balance, row.balance)); await db.update(accounts).set({ balance: row.balance - amount }).where(isSame); }`,
    `async function add() { ${readPost}const args = { where: { id, n: row.n }, data: { n: row.n + 1 } }; await prisma.a.updateMany(args); }`,
    `async function add() { ${readPost}const where = { id, n: row.n }; await prisma.a.updateMany({ where, data: { n: row.n + 1 } }); }`,
  ],
  invalid: reported("staleWrite", [
    `async function pay() { ${readRow}const patch = { balance: row.balance - amount }; await db.update(accounts).set(patch).where(eq(accounts.id, id)); }`,
    "async function read() { const post = await prisma.post.findUnique({ where: { id } }); const data = { views: post.views + 1 }; await prisma.post.update({ where: { id }, data }); }",
    `async function add() { ${readPost}const args = { where: { id }, data: { n: row.n + 1 } }; await prisma.a.updateMany(args); }`,
    `async function add() { ${readPost}const args = { where: { id, n: { gte: row.n } }, data: { n: row.n + 1 } }; await prisma.a.updateMany(args); }`,
  ]),
});

const nodeCrypto = 'import { createCipheriv, randomBytes } from "node:crypto";\n';

tester.run("no-weak-crypto (a destructured subtle, and an IV filled with set)", getRule("no-weak-crypto"), {
  valid: [
    'const { subtle } = globalThis.crypto;\nexport const hash = (token: string) => subtle.digest("SHA-256", encode(token));',
    'const { subtle } = library;\nexport const signToken = (token: string) => subtle.digest("SHA-1", encode(token));',
    `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(randomBytes(12)); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(randomBytes(12), 0); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(SIZE); iv.set(randomBytes(SIZE)); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = new Uint8Array(12); iv.set(crypto.getRandomValues(new Uint8Array(12))); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(randomBytes(iv.length)); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = new Uint8Array(12); iv.set(crypto.getRandomValues(new Uint8Array(iv.byteLength))); return createCipheriv("aes-256-gcm", key, iv); }`,
    `${nodeCrypto}export function seal(key: Buffer) { const iv = new Uint8Array(12); return createCipheriv("aes-256-gcm", key, crypto.getRandomValues(iv)); }`,
  ],
  invalid: [
    ...reported("weakHash", [
      'const { subtle } = globalThis.crypto;\nexport const signToken = (token: string) => subtle.digest("SHA-1", encode(token));',
      'const { subtle: s } = crypto;\nexport const signToken = (token: string) => s.digest("SHA-1", encode(token));',
      'import { webcrypto } from "node:crypto";\nconst { subtle } = webcrypto;\nexport const signToken = (token: string) => subtle.digest("SHA-1", encode(token));',
      'const subtle = crypto.subtle;\nexport const signToken = (token: string) => subtle.digest("SHA-1", encode(token));',
    ]),
    ...reported("staticIv", [
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(PREFIX); return createCipheriv("aes-256-gcm", key, iv); }`,
      `${nodeCrypto}const once = randomBytes(12);\nexport function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(once); return createCipheriv("aes-256-gcm", key, iv); }`,
      // The cipher has read the zeros already.
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); const cipher = createCipheriv("aes-256-gcm", key, iv); iv.set(randomBytes(12)); return cipher; }`,
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); const cipher = createCipheriv("aes-256-gcm", key, iv); crypto.getRandomValues(iv); return cipher; }`,
      // Some of the bytes stay the same in every message.
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(randomBytes(4)); return createCipheriv("aes-256-gcm", key, iv); }`,
      `${nodeCrypto}export function seal(key: Buffer) { const iv = new Uint8Array(12); iv.set(crypto.getRandomValues(new Uint8Array(4))); return createCipheriv("aes-256-gcm", key, iv); }`,
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(16); iv.set(randomBytes(12), 4); return createCipheriv("aes-256-gcm", key, iv); }`,
      `${nodeCrypto}export function seal(key: Buffer) { const iv = Buffer.alloc(12); iv.set(randomBytes(other.length)); return createCipheriv("aes-256-gcm", key, iv); }`,
      // A size that names itself has none.
      `${nodeCrypto}export function seal(key: Buffer) { const size = new Uint8Array(size); const iv = Buffer.alloc(12); iv.set(crypto.getRandomValues(size)); return createCipheriv("aes-256-gcm", key, iv); }`,
    ]),
  ],
});

tester.run("no-tls-verify-off (another name for the environment)", getRule("no-tls-verify-off"), {
  valid: [
    'const env = process.env;\nenv.NODE_TLS_REJECT_UNAUTHORIZED = "1";',
    'const env = loadEnv();\nenv.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
  ],
  invalid: reported("tlsEnvDisabled", [
    'const env = process.env;\nenv.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
    'const { env } = process;\nenv.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
  ]),
});

tester.run("safe-telemetry-keys (spans and events)", getRule("safe-telemetry-keys"), {
  valid: [
    'tracer.startSpan("checkout", { attributes: { "user.id": id } });',
    'span.addEvent("sent", { count: 2 });',
    // A calendar, and not a trace.
    'calendar.addEvent("standup", { email });',
  ],
  invalid: reported("highCardinalityKey", [
    'tracer.startSpan("checkout", { attributes: { "user.email": email } });',
    'tracer.startActiveSpan("checkout", { attributes: { email } }, (span) => run(span));',
    'span.addEvent("sent", { "user.email": email });',
    'trace.getActiveSpan()?.addEvent("sent", { email });',
  ]),
});

jsxTester.run("no-raw-colors (one side of a border, and a ring's offset)", getRule("no-raw-colors"), {
  valid: ['<div className="border-t border-t-2 border-x-border ring-offset-2 ring-offset-background" />'],
  invalid: reported("rawColor", [
    '<div className="border-t-red-500" />',
    '<div className="border-x-white" />',
    '<div className="ring-offset-slate-900" />',
  ]),
});

tester.run("no-zoom-lock (Next.js's viewport object)", getRule("no-zoom-lock"), {
  valid: [
    'export const viewport = { width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };',
    "const viewport = { maximumScale: 1 };",
    "export const chart = { maximumScale: 1, userScalable: false };",
    "const viewport = { maximumScale: 1 };\nexport { viewport as chart };",
    'export const viewport = { userScalable: "yes" };',
    // Next.js leaves a 0 out of the tag.
    "export const viewport = { userScalable: 0 };",
  ],
  invalid: reported("zoomLock", [
    'export const viewport = { width: "device-width", maximumScale: 1 };',
    "export const viewport: Viewport = { userScalable: false };",
    "export const viewport = { maximumScale: 0.5 } satisfies Viewport;",
    "export function generateViewport() { return { userScalable: false }; }",
    "const viewport = { maximumScale: 1 };\nexport { viewport };",
    "const page = { userScalable: false };\nexport { page as viewport };",
    "function generateViewport() { return { userScalable: false }; }\nexport { generateViewport };",
    'export const viewport = { userScalable: "no" };',
    'export const viewport = { userScalable: "0" };',
  ]),
});

tester.run("no-real-time-wait-in-tests (waitForLoadState)", getRule("no-real-time-wait-in-tests"), {
  valid: ['await page.waitForLoadState("domcontentloaded");', 'await sync("networkidle");'],
  invalid: reported("networkIdle", [
    'await page.waitForLoadState("networkidle");',
    'await page.waitForLoadState("networkidle", { timeout: 5000 });',
  ]),
});

tester.run("require-catch-binding (which resolve asks a question)", getRule("require-catch-binding"), {
  valid: [
    "try { require.resolve(name); } catch { next(); }",
    "try { import.meta.resolve(name); } catch { next(); }",
    "try { createRequire(import.meta.url).resolve(name); } catch { next(); }",
    "const req = createRequire(import.meta.url); try { req.resolve(name); } catch { next(); }",
    "const find = module.createRequire(import.meta.url); try { find.resolve(name); } catch { next(); }",
    "const ownRequire = make(); try { ownRequire.resolve(name); } catch { next(); }",
  ],
  invalid: reported("missingBinding", [
    "new Promise((resolve) => { try { resolve(save(order)); } catch { next(); } });",
    "try { write(path.resolve(folder, name)); } catch { next(); }",
    "const req = open(url); try { req.resolve(name); } catch { next(); }",
    'try { createRequire(import.meta.url)("./orders").resolve(name); } catch { next(); }',
  ]),
});
