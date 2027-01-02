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

/** A recovery code is looked up as unused, and then marked. */
const spend = (find: string, write: string, before = ""): string =>
  `async function redeem(userId, hash) { ${before}const code = await ${find}; if (!code) return false; await ${write}; return true; }`;
const FIND_CODE = "db.recoveryCode.findFirst({ where: { userId, code: hash, usedAt: null } })";
const MARK_CODE = "db.recoveryCode.update({ where: { id: code.id }, data: { usedAt: new Date() } })";
const SELECT_CODE =
  "db.select().from(codes).where(and(eq(codes.code, hash), isNull(codes.usedAt))).limit(1).then(first)";
const SET_CODE = "db.update(codes).set({ usedAt: new Date() }).where(eq(codes.id, code.id))";
/** The same inside of a call that takes the work. */
const redeemIn = (open: string, close = ")"): string =>
  `export const redeem = (userId, hash) => ${open}async (tx) => { const code = await ${FIND_CODE.replace("db", "tx")}; if (!code) return false; await ${MARK_CODE.replace("db", "tx")}; return true; }${close};`;

/** The same in a route of Express, which answers by a call. */
const redeemAt = (answer: string, more = ""): string =>
  `app.post("/redeem", async (req, res) => { const { userId, hash } = req.body; const code = await ${FIND_CODE}; if (!code) { res.status(404).json({ error: "Gone" }); return; } ${more}await ${MARK_CODE}; ${answer} });`;

/** The same for a number that was read before. */
const payIn = (open: string, close = ")"): string =>
  `export const pay = (id, amount) => ${open}async (tx) => { const account = await tx.account.findFirst({ where: { id } }); await tx.account.update({ where: { id }, data: { balance: account.balance - amount } }); }${close};`;
const NO_LOCKS = [
  'lockRouter.post("/pay", ',
  'exclusiveOffers.on("accepted", ',
  "lock.map(",
  'app.lock("/pay", ',
  "lockDb.transaction(",
  "withWakeLock(",
  "withoutLock(",
];
tester.run("no-stale-write (what lets one wait for the other)", getRule("no-stale-write"), {
  valid: [
    payIn("withLock(id, "),
    payIn("redlock.using([id], 5000, "),
    `const STRICT = { isolationLevel: "Serializable" }; ${payIn("db.$transaction(", ", STRICT)")}`,
    payIn("db.$transaction(", ', { isolationLevel: "RepeatableRead" })'),
    ...[
      "withRedisLock(id, ",
      "withRedlock(id, ",
      "db.withAdvisoryLock(id, ",
      "runWithLock(id, ",
      "lock.acquire(id, ",
    ].map((open) => payIn(open)),
    // The lock is there before the row is read.
    "async function pay(id, amount) { await lock.acquire(id); const account = await db.account.findFirst({ where: { id } }); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }",
    "async function pay(id, amount) { let account; await lock.acquire(id); [account] = await db.select().from(accounts).where(eq(accounts.id, id)); await db.update(accounts).set({ balance: account.balance - amount }).where(eq(accounts.id, id)); }",
    "async function pay(id, amount) { let account; await accountLock.acquire(id); account = await db.account.findFirst({ where: { id } }); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }",
  ],
  invalid: reported("staleWrite", [
    payIn("db.$transaction("),
    payIn("db.$transaction(", ', { isolationLevel: "ReadCommitted" })'),
    payIn("db.$transaction(", ", { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })"),
    payIn("withBlock(id, "),
    // A route, a listener and a list that are named for a lock hold none.
    ...NO_LOCKS.map((open) => payIn(open)),
    // The row was read before the lock.
    "async function pay(id, amount) { const account = await db.account.findFirst({ where: { id } }); await lock.acquire(id); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }",
    "async function pay(id, amount) { const account = await db.account.findFirst({ where: { id } }); await lock.acquire(id); const { balance } = account; await db.account.update({ where: { id }, data: { balance: balance - amount } }); }",
    "async function pay(account, amount) { await lock.acquire(account.id); await db.account.update({ where: { id: account.id }, data: { balance: account.balance - amount } }); }",
    // This lock is let go again before the row is read, or another function takes it.
    "async function pay(id, amount) { await lock.acquire(id, async () => await ping()); const account = await db.account.findFirst({ where: { id } }); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }",
    "export function store(db) { const reserve = async (id) => { await lock.acquire(id); }; const pay = async (id, amount) => { const account = await db.account.findFirst({ where: { id } }); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }; return { pay, reserve }; }",
    "async function pay(id, amount) { await wakeLock.acquire(); const account = await db.account.findFirst({ where: { id } }); await db.account.update({ where: { id }, data: { balance: account.balance - amount } }); }",
  ]),
});

tester.run("no-stale-write (a one-time thing that two requests spend)", getRule("no-stale-write"), {
  valid: [
    // The write asks again, so only one of two gets the row.
    spend(FIND_CODE, "db.recoveryCode.update({ where: { id: code.id, usedAt: null }, data: { usedAt: new Date() } })"),
    `async function redeem(userId, hash) { const code = await ${FIND_CODE}; const { count } = await db.recoveryCode.updateMany({ where: { id: code.id, usedAt: null }, data: { usedAt: new Date() } }); return count === 1; }`,
    spend(SELECT_CODE, SET_CODE.replace("eq(codes.id, code.id)", "and(eq(codes.id, code.id), isNull(codes.usedAt))")),
    spend(SELECT_CODE, SET_CODE.replace("eq(codes.id, code.id)", "unused(code.id)")),
    spend(FIND_CODE, MARK_CODE.replace("{ id: code.id }", "unused(code.id)")),
    spend(FIND_CODE, MARK_CODE.replace("{ id: code.id }", "{ id: code.id, ...unused }")),
    // Another column holds the state, or the version of the row.
    spend(FIND_CODE, MARK_CODE.replace("{ id: code.id }", '{ id: code.id, status: "OPEN" }')),
    spend(SELECT_CODE, SET_CODE.replace("eq(codes.id, code.id)", "and(eq(codes.id, code.id), eq(codes.version, 1))")),
    // The database makes the second one wait, or fail.
    spend(SELECT_CODE.replace(".limit(1)", '.for("update")'), SET_CODE),
    spend(FIND_CODE, MARK_CODE, "await db.$queryRaw`SELECT id FROM codes WHERE code = ${hash} FOR UPDATE`; "),
    spend(FIND_CODE, MARK_CODE, "await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`; "),
    ...['{ isolationLevel: "Serializable" }', "{ isolationLevel: Levels.Serializable }", "STRICT"].map(
      (options) =>
        `const STRICT = { isolationLevel: "Serializable" }; ${redeemIn("db.$transaction(", `, ${options})`)}`,
    ),
    // The name of the helper says that one waits for the other.
    redeemIn("serializable("),
    redeemIn("withLock(`code:${userId}`, "),
    redeemIn("redlock.using([`code:${userId}`], 5000, "),
    redeemIn("this.mutex.runExclusive("),
    spend(FIND_CODE, MARK_CODE, "const held = await redlock.acquire([userId], 5000); "),
    redeemIn("lock.acquire(userId, "),
    redeemIn("withCodeLock(userId, "),
    // It looks up any code, another table, or another column.
    spend("db.recoveryCode.findFirst({ where: { userId, code: hash } })", MARK_CODE),
    spend(FIND_CODE.replace("recoveryCode", "backupCode"), MARK_CODE),
    spend(SELECT_CODE.replaceAll("codes", "invites"), SET_CODE),
    spend(FIND_CODE.replace("usedAt", "revokedAt"), MARK_CODE.replace("usedAt", "revokedAt")),
    spend(FIND_CODE, MARK_CODE.replace("usedAt", "seenAt")),
    spend(FIND_CODE.replace("usedAt: null", "OR: [{ usedAt: null }, { isReusable: true }]"), MARK_CODE),
    spend(SELECT_CODE.replace("isNull(codes.usedAt)", "or(isNull(codes.usedAt), codes.isReusable)"), SET_CODE),
    spend(FIND_CODE.replace("usedAt: null", "usedAt: { not: null }"), MARK_CODE),
    // Twice does no harm: nobody learns who was first, and nothing else happens.
    "export async function markUsed(id) { const file = await db.upload.findFirst({ where: { id, used: false } }); if (!file) return; await db.upload.update({ where: { id: file.id }, data: { used: true } }); }",
    "export async function acceptTerms(userId) { const row = await db.terms.findFirst({ where: { userId, acceptedAt: null } }); if (!row || row.version < LATEST) return; await db.terms.update({ where: { id: row.id }, data: { acceptedAt: new Date() } }); }",
    "export async function accept(answerId) { const [answer] = await db.select().from(answers).where(and(eq(answers.id, answerId), eq(answers.accepted, false))); if (!answer) return; await db.update(answers).set({ accepted: true }).where(eq(answers.id, answer.id)); }",
    "export async function accept(answerId) { const found = await db.select().from(answers).where(and(eq(answers.id, answerId), eq(answers.accepted, false))); const answer = found[0]; if (!answer) return; await db.update(answers).set({ accepted: true }).where(eq(answers.id, answer.id)); }",
    "export async function markUsed(id) { const file = await db.upload.findFirst({ where: { id, used: false } }); const user = await currentUser(); if (file?.ownerId !== user.id) { await warn(id); return; } await db.upload.update({ where: { id: file.id }, data: { used: true } }); }",
    // The second one writes the same member again.
    "export async function join(token, userId) { const invite = await db.invite.findFirst({ where: { token, acceptedAt: null } }); if (!invite) throw new Gone(); await db.member.upsert({ where: { teamId_userId: { teamId: invite.teamId, userId } }, create: { teamId: invite.teamId, userId }, update: {} }); await db.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }); return { ok: true }; }",
    "export async function join(token, userId) { const [invite] = await db.select().from(invites).where(and(eq(invites.token, token), isNull(invites.acceptedAt))); if (!invite) throw new Gone(); await db.insert(members).values({ teamId: invite.teamId, userId }).onConflictDoNothing(); await db.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.id, invite.id)); }",
    // It marks all that one person has, or works through a batch.
    "export async function resend(userId) { const old = await db.code.findMany({ where: { userId, usedAt: null } }); await db.code.updateMany({ where: { userId }, data: { usedAt: new Date() } }); return old.length; }",
    "export async function clean() { const rows = await db.importRow.findMany({ where: { consumedAt: null }, take: 100 }); for (const row of rows) { await handle(row); await db.importRow.update({ where: { id: row.id }, data: { consumedAt: new Date() } }); } return rows.length; }",
    'export async function open(kind, id) { if (kind === "list") return db.invite.findMany({ where: { usedAt: null } }); await db.invite.update({ where: { id }, data: { usedAt: new Date() } }); return true; }',
    // The answer says that it failed, or there is none.
    redeemAt(""),
    redeemAt("if (isLate) res.status(409).json({ error: 'Late' });"),
    redeemAt("if (isLate) { res.json({ isLate }); return; }"),
    redeemAt("if (isLate) res.sendStatus(410);"),
    `app.post("/used", async (req, res) => { const { userId, hash } = req.body; try { const code = await ${FIND_CODE}; if (!code) return; await ${MARK_CODE}; } catch { res.json({ error: "Not saved" }); } });`,
    redeemAt(
      "res.json({ ok: true });",
      "await db.member.upsert({ where: { userId }, create: { userId, teamId: code.teamId }, update: {} }); ",
    ),
    redeemAt("res.json({ ok: true });").replace("{ id: code.id }", "{ id: code.id, usedAt: null }"),
    // It gives the code back.
    spend(FIND_CODE, MARK_CODE.replace("new Date()", "null")),
    // Two functions, and nothing says that one runs after the other.
    `const store = { find: async (userId, hash) => await ${FIND_CODE}, mark: async (code) => { await ${MARK_CODE}; } };`,
  ],
  invalid: reported("spentTwice", [
    spend(FIND_CODE, MARK_CODE),
    spend(FIND_CODE.replace("findFirst", "findFirstOrThrow"), MARK_CODE.replace("update(", "updateMany(")),
    // A hash with a salt: each of the unused codes is tried.
    "async function redeem(userId, given) { const codes = await db.recoveryCode.findMany({ where: { userId, usedAt: null } }); for (const code of codes) { if (await verify(code.hash, given)) { await db.recoveryCode.update({ where: { id: code.id }, data: { usedAt: new Date() } }); return true; } } return false; }",
    `await db.$transaction(async (tx) => { const code = await ${FIND_CODE.replace("db", "tx")}; if (!code) throw new Gone(); await ${MARK_CODE.replace("db", "tx")}; return code.userId; });`,
    `async function redeem(userId, hash) { const code = await ${FIND_CODE}; await db.$transaction(async (tx) => { await ${MARK_CODE.replace("db", "tx")}; await tx.user.update({ where: { id: code.userId }, data: { isVerified: true } }); }); }`,
    `async function redeem(userId, hash) { const code = await ${FIND_CODE}; if (!code) return; await openSession(code.userId); await ${MARK_CODE}; }`,
    "async function redeem(userId, given) { const codes = await db.recoveryCode.findMany({ where: { userId, usedAt: null } }); const match = codes.find((code) => matches(code.hash, given)); if (!match) return false; await db.recoveryCode.update({ where: { id: match.id }, data: { usedAt: new Date() } }); return true; }",
    // It never touches the row that it found, and opens a second session all the same.
    `async function redeem(userId, hash) { const code = await ${FIND_CODE}; if (!code) return; await ${MARK_CODE}; await openSession(userId); }`,
    `async function redeem(userId, hash, password) { const code = await ${FIND_CODE}; if (!code) throw new Gone(); await db.$transaction([${MARK_CODE}, db.user.update({ where: { id: userId }, data: { password } })]); }`,
    // Two sessions, and nothing in the file says that the table refuses the second.
    "async function redeem(token) { const link = await db.link.findFirst({ where: { token, usedAt: null } }); await db.session.create({ data: { userId: link.userId } }); await db.link.update({ where: { id: link.id }, data: { usedAt: new Date() } }); }",
    // Both transactions see the code unused.
    ...['"ReadCommitted"', '"read committed"', '"READ_COMMITTED"', "Levels.ReadCommitted", "LOOSE.isolationLevel"].map(
      (level) =>
        `const LOOSE = { isolationLevel: "ReadCommitted" }; ${redeemIn("db.$transaction(", `, { isolationLevel: ${level} })`)}`,
    ),
    `const LOOSE = { isolationLevel: "ReadCommitted" }; ${redeemIn("db.$transaction(", ", LOOSE)")}`,
    // These names hold no lock.
    redeemIn("withBlock("),
    redeemIn("retryOnDeadlock("),
    redeemIn("clock.run("),
    redeemIn("unlock("),
    ...NO_LOCKS.map((open) => redeemIn(open)),
    spend(FIND_CODE, MARK_CODE, "await wakeLock.acquire(); "),
    // The lock comes after the look-up, when both have found the code.
    spend(FIND_CODE, `${MARK_CODE}; await lock.acquire([userId])`),
    spend(FIND_CODE, `lock.acquire([userId]); await ${MARK_CODE}`),
    // The second request gets the cookie too.
    redeemAt('res.cookie("sid", sign(userId)); res.json({ ok: true });'),
    redeemAt('res.cookie("sid", sign(userId)); next();'),
    ...[
      "res.json({ ok: true });",
      "res.status(201).json({ ok: true });",
      'res.redirect("/app");',
      "res.sendStatus(204);",
    ].map((answer) => redeemAt(answer)),
    redeemAt("reply.code(200).send({ ok: true });").replace("(req, res)", "(req, reply)"),
    ...["used", "isUsed", "redeemed", "consumed", "claimed", "accepted"].map((flag) =>
      spend(
        FIND_CODE.replace("usedAt: null", `${flag}: false`),
        MARK_CODE.replace("usedAt: new Date()", `${flag}: true`),
      ),
    ),
    ...["redeemedAt", "consumedAt", "claimedAt", "acceptedAt", "used_at"].map((at) =>
      spend(FIND_CODE.replace("usedAt", at), MARK_CODE.replace("usedAt", at)),
    ),
    spend(FIND_CODE.replace("usedAt: null", "AND: [{ usedAt: { equals: null } }]"), MARK_CODE),
    spend(FIND_CODE, MARK_CODE.replace("{ id: code.id }", "{ userId_code: { userId, code: hash } }")),
    "async function redeem(where, hash) { const unused = { code: hash, usedAt: null }; const code = await db.recoveryCode.findUnique({ where: unused }); const args = { where: { id: code.id }, data: { usedAt: now() } }; await db.recoveryCode.update(args); return code.userId; }",
    spend(SELECT_CODE, SET_CODE),
    spend(SELECT_CODE, `${SET_CODE}.returning()`),
    spend(
      SELECT_CODE.replace("isNull(codes.usedAt)", "eq(codes.used, false)"),
      SET_CODE.replace("usedAt: new Date()", "used: true"),
    ),
    spend(
      SELECT_CODE.replace("isNull(codes.usedAt)", "not(codes.used)"),
      SET_CODE.replace("usedAt: new Date()", "used: true"),
    ),
    spend(SELECT_CODE, SET_CODE.replace("new Date()", "sql`now()`")),
    spend("db.query.codes.findFirst({ where: and(eq(codes.code, hash), isNull(codes.usedAt)) })", SET_CODE),
    spend(
      "db.query.codes.findFirst({ where: (row, { and, eq, isNull }) => and(eq(row.code, hash), isNull(row.usedAt)) })",
      SET_CODE,
    ),
    spend("db.query.codes.findFirst({ where: { code: hash, usedAt: { isNull: true } } })", SET_CODE),
    // The query has the name of the table, and the variable another.
    spend(
      "db.query.codes.findFirst({ where: and(eq(codesTable.code, hash), isNull(codesTable.usedAt)) })",
      SET_CODE.replaceAll("codes", "codesTable"),
    ),
    // The lock is on another table.
    spend(SELECT_CODE, SET_CODE, 'await db.select().from(users).for("update"); '),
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
