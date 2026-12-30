import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

const reported = (messageId: string) => (code: string) => ({ code, errors: [{ messageId }] });

const drizzle = (code: string): string => `import { eq } from "drizzle-orm"; ${code}`;

// Whole rows that a helper returns: each caller gets every column, and so does the client that a caller answers.
tester.run("require-select-columns (rows that leave the file)", getRule("require-select-columns"), {
  invalid: [
    "export const users = () => db.select().from(users);",
    "export function list() { return db.selectDistinct().from(users).where(eq(users.active, true)); }",
    "export const list = () => db.selectDistinctOn([users.email]).from(users);",
    "export async function find(id: string) { const [row] = await db.select().from(users).where(eq(users.id, id)); return row ?? null; }",
    "export async function find(id: string) { const row = await db.query.users.findFirst({ where: eq(users.id, id) }); if (!row) throw new NotFound(); return row; }",
    "export const find = async (id: string) => ({ user: await db.query.users.findFirst({ columns: { password: false } }) });",
    "export default async function list() { return await db.query.users.findMany(); }",
    "export default () => db.select().from(users);",
    "async function list() { return db.select().from(users); } export { list };",
    "async function list() { return db.select().from(users); } export default list;",
    "export const add = async (row: NewUser) => { const [user] = await db.insert(users).values(row).returning(); return user; };",
    "export const remove = (id: string) => db.delete(users).where(eq(users.id, id)).returning();",
    "export const list = () => db.select(getTableColumns(users)).from(users);",
    "export const list = () => db.select({ u: users }).from(users);",
    "export class Users { list() { return db.select().from(users); } }",
    "export const users = { list: () => db.select().from(users) };",
    "export default { list() { return db.select().from(users); } };",
    // The transaction hands on what its callback returns.
    "export const add = (row: NewUser) => db.transaction(async (tx) => { const [user] = await tx.insert(users).values(row).returning(); return user; });",
    // One helper returns what another one read.
    "const load = () => db.select().from(users); export const list = async () => { const rows = await load(); return rows; };",
    // It logs the row too: the caller still gets all of it.
    "export async function find() { const [row] = await db.select().from(users); audit(row); return row; }",
    // No call in this file shows what is read.
    "function list() { return db.select().from(users); }",
  ].map((code) => reported("returned")(drizzle(code))),
  valid: [
    "export const list = () => db.select({ id: users.id, name: users.name }).from(users);",
    "export const find = () => db.query.users.findFirst({ columns: { id: true, name: true } });",
    "export const add = (row: NewUser) => db.insert(users).values(row).returning({ id: users.id });",
    "export const count = () => db.select({ count: sql`count(*)` }).from(users);",
    "export const rows = () => db.select({ rowid: users.rowid }).from(users);",
    "export const page = () => { const { rowid } = users; return db.select({ rowid }).from(users); };",
    'const sq = db.select({ id: users.id }).from(users).as("sq"); export const list = () => db.select().from(sq);',
    'export const recent = db.$with("recent").as(db.select().from(users));',
    // A mapper of another file picks the columns.
    "export const list = async () => (await db.select().from(users)).map(toView);",
    "export const list = async () => toView(await db.select().from(users));",
    // Its one caller reads most of the row.
    "const load = async () => { const [row] = await db.select().from(users); return row; }; export async function view() { const u = await load(); return [u.a, u.b, u.c, u.d, u.e, u.f]; }",
    // The function goes somewhere else, and so do its rows.
    "const load = () => db.select().from(users); export const start = () => cache.wrap(load);",
    "queue.handle(async () => db.select().from(users));",
    // Its callers read what is around the row.
    "const load = async () => ({ user: await db.query.users.findFirst() }); export async function view() { const { user } = await load(); return toView(user); }",
    // Each calls the other.
    "function a(): Rows { return first ? db.select().from(users) : b(); } function b(): Rows { return a(); } export const run = () => save(b());",
  ].map(drizzle),
});

tester.run("require-select-columns (a helper whose callers are in the file)", getRule("require-select-columns"), {
  invalid: [
    reported("fewColumns")(
      drizzle(
        "const load = async () => { const [row] = await db.select().from(users); return row; }; export async function name() { const user = await load(); return user.name; }",
      ),
    ),
    reported("noColumns")(
      drizzle(
        "async function touch() { return db.update(users).set({ seen: now }).returning(); } export async function run() { await touch(); }",
      ),
    ),
    reported("answered")(
      drizzle(
        "const load = () => db.select().from(users); app.get('/', async (c) => { const rows = await load(); return c.json(rows); });",
      ),
    ),
    // It goes whole to the client, whatever else reads it.
    reported("answered")(
      drizzle(
        "app.get('/', async (c) => { const rows = await db.select().from(users); audit(rows); return c.json(rows); });",
      ),
    ),
  ],
  valid: [],
});

tester.run("require-select-columns (a whole table among the columns)", getRule("require-select-columns"), {
  invalid: [
    "await tx.select({ row: users }).from(users);",
    "await tx.select({ id: visits.id, users }).from(visits).innerJoin(users, eq(users.id, visits.userId));",
    "await db.select({ id: visits.id, by: { user: users } }).from(visits).innerJoin(users, eq(users.id, visits.userId));",
    "await db.select({ user: schema.users }).from(schema.users);",
    "await db.select({ user: getTableColumns(users) }).from(users);",
  ].map((code) => reported("noColumns")(drizzle(code))),
  valid: [
    "const { rowid } = users; await db.select({ rowid }).from(users);",
    "await db.select({ count: sql`count(*)` }).from(users);",
    "await db.select({ user: { id: users.id, name: users.name } }).from(users);",
    "await db.select({ user: schema.users.id }).from(schema.users);",
  ].map(drizzle),
});

tester.run("no-unguarded-throwing-builtin (messages)", getRule("no-unguarded-throwing-builtin"), {
  invalid: [
    'window.addEventListener("message", (event) => run(JSON.parse(event.data)));',
    'socket.addEventListener("message", ({ data }) => run(JSON.parse(data)));',
    "socket.onmessage = (event) => run(JSON.parse(event.data));",
    "socket.onmessage = function ({ data: text }) { run(JSON.parse(text)); };",
    'ws.on("message", (data) => run(JSON.parse(data.toString())));',
    'ws.on("message", (data) => { const text = String(data); run(JSON.parse(text)); });',
    "export function receive(event: MessageEvent<string>) { return JSON.parse(event.data); }",
    'ws.on("message", (data) => run(BigInt(data)));',
  ].map(reported("unguarded")),
  valid: [
    'ws.on("message", (data) => { try { run(JSON.parse(data.toString())); } catch (error) { ws.close(1007, "not JSON"); } });',
    "socket.onmessage = (event) => { try { run(JSON.parse(event.data)); } catch (error) { report(error); } };",
    // The text is no part of the message.
    'ws.on("message", () => run(JSON.parse(settings)));',
    'ws.on("message", (data) => run(data, JSON.parse(settings)));',
    // The same tab wrote it, with this release.
    'const draft = JSON.parse(sessionStorage.getItem("draft") ?? "null");',
    'const saved = window.sessionStorage.getItem("draft"); if (saved) restore(JSON.parse(saved));',
    'emitter.on("ready", (config) => run(JSON.parse(config)));',
    "socket.onclose = (event) => run(BigInt(event.code));",
    "rows.map((row) => JSON.parse(row.payload));",
  ],
});

tester.run("no-module-state (what a caller hands over)", getRule("no-module-state"), {
  invalid: [
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); } export const everyone = () => seen;",
    "const members = new Map<string, Member>(); export function save(id: string, member: Member) { members.set(id, member); }",
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); } export function everyone() { return seen; }",
    "const seen = new Set<Member>(); export function record(member: Member) { seen.add(member); } export const everyone = () => [...seen];",
    "const seen = new Set<Member>(); export function record(member: Member) { seen.add(member); } export const list = (c) => c.json(Array.from(seen));",
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); } export function each(run) { for (const one of seen) run(one); }",
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); } app.get('/', (c) => c.json(seen));",
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); } export const dump = () => JSON.stringify(seen);",
    "const orders = new Map(); export function save(id, order) { orders.set(id, { user: order.user, total: order.total }); }",
  ].map(reported("grows")),
  valid: [
    // Another function may empty it.
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); flush(seen); }",
    "let seen: Member[] = []; export function record(member: Member) { seen.push(member); } export const reset = () => { seen = []; };",
    "const members = new Map(); export function save(id, member) { members.set(id, member); } export const drop = (id) => members.delete(id);",
    "const seen: Member[] = []; export function record(member: Member) { seen.push(member); if (seen.length > 100) seen.shift(); } export const everyone = () => seen;",
    // An entry per route or per job, and none of them names a caller.
    "const routes = new Map(); export function route(path, handler) { routes.set(path, handler); } export const all = () => routes;",
    "const handlers = new Map(); export function on(name, run) { handlers.set(name, (ctx) => run(ctx)); }",
    "const roles = new Map(); for (const role of ROLES) roles.set(role.id, role); export const all = () => roles;",
  ],
});

tester.run("no-sensitive-output (a token as the whole body)", getRule("no-sensitive-output"), {
  invalid: [
    "export const GET = async () => new Response(accessToken);",
    "export const GET = async () => new Response(session.accessToken, { status: 200 });",
    "export const GET = async () => new Response(`${user.apiKey}`);",
    "export const GET = async () => new Response(`token=${token}`);",
    "export const GET = async () => new Response(fresh ? refreshToken : null);",
    "store.put(request, response(new Response(accessToken)));",
    'app.get("/key", (c) => c.text(apiKey));',
  ].map(reported("sensitiveValue")),
  valid: [
    // The answer names what it hands over, so the endpoint means to.
    "export const POST = async () => new Response(JSON.stringify({ token }));",
    "export const POST = async () => Response.json({ token });",
    "await cache.put(key, new Response(accessToken));",
    "await caches.default.put(key, new Response(accessToken, { headers }));",
    // Made to be read by the page.
    "export const GET = async () => new Response(csrfToken);",
    "export const GET = async () => new Response(nextPageToken);",
    "export const GET = async () => new Response(body, { headers: { authorization: token } });",
    "export const GET = async () => new Response(String(tokenCount));",
  ],
});

const md5 = (code: string): string => `import { createHash } from "node:crypto"; ${code}`;
const md5Of = (name: string): string => md5(`const kept = createHash("md5").update(${name}).digest("hex");`);

tester.run("no-weak-crypto (codes that open an account)", getRule("no-weak-crypto"), {
  invalid: [
    ...[
      "accessCode",
      "activationCode",
      "apiKey",
      "authCode",
      "authorizationCode",
      "backupCode",
      "confirmationCode",
      "deviceCode",
      "invitationCode",
      "loginCode",
      "mfaCode",
      "oneTimeCode",
      "one_time_code",
      "pairingCode",
      "passcode",
      "recoveryCodes",
      "resetCode",
      "row.reset_code",
      "signInCode",
      "smsCode",
      "totpCode",
      "user.verificationCode",
      "verifyCode",
    ].map(md5Of),
    'import { createHash } from "node:crypto"; const kept = createHash("sha1").update(resetCode).digest("hex");',
    // A bare `code`, where the line or its function says what the code opens.
    md5('export const verifyCode = (code) => createHash("md5").update(code).digest("hex");'),
    md5('async function login(email, code) { return find(email, createHash("sha1").update(code).digest("hex")); }'),
    md5('function resetPassword(code) { return createHash("md5").update(code).digest("hex"); }'),
    md5('await db.insert(otps).values({ userId, hash: createHash("md5").update(code).digest("hex") });'),
  ].map(reported("weakHash")),
  valid: [
    ...[
      "statusCode",
      "errorCode",
      "countryCode",
      "currencyCode",
      "zipCode",
      "postalCode",
      "httpCode",
      "exitCode",
      "sourceCode",
      "sort_code",
      "languageCode",
      "timeCode",
      "phoneCode",
      "promoCode",
      "codec",
      // Source code, as a bundler hashes it.
      "code",
    ].map(md5Of),
    md5('export const cacheKey = (id, code) => createHash("md5").update(id).update(code).digest("hex");'),
  ],
});

// What a query hands to `.then()` is what `await` gives.
tester.run("require-select-columns (rows in a promise chain)", getRule("require-select-columns"), {
  invalid: [
    ...[
      "export const first = () => db.select().from(users).then((rows) => rows[0]);",
      "export const list = () => db.select().from(users).then((rows) => rows);",
      "export const first = () => db.select().from(users).then(([user]) => user ?? null);",
      "export const first = () => db.select().from(users).then(async (rows) => { audit(rows); return rows[0]; });",
      "export const first = () => db.select().from(users).then(function (rows) { return rows[0]; }).catch(fail);",
      "export const list = () => db.select().from(users).catch(fail);",
      "export const active = () => db.select().from(users).then((rows) => rows.filter((row) => row.active));",
      "export const find = () => db.query.users.findFirst().then((user) => user ?? null);",
      "export const add = (row: NewUser) => db.insert(users).values(row).returning().then((rows) => rows[0]);",
      "const load = () => db.select().from(users); export const first = () => load().then((rows) => rows[0]);",
    ].map((code) => reported("returned")(drizzle(code))),
    reported("answered")(drizzle('app.get("/", (c) => db.select().from(users).then((rows) => c.json(rows)));')),
    ...[
      "export const names = () => db.select().from(users).then((rows) => rows.map((row) => row.name));",
      "export const name = () => db.query.users.findFirst().then((user) => user?.name);",
    ].map((code) => reported("fewColumns")(drizzle(code))),
    // `const rows = await …; return rows.length > 0;` is reported the same way: one column answers it.
    reported("noColumns")(drizzle("export const any = () => db.select().from(users).then((rows) => rows.length > 0);")),
  ],
  valid: [
    "export const list = () => db.select().from(users).then((rows) => rows.map(toView));",
    "export const list = () => db.select().from(users).then(toViews);",
    "export const list = () => db.select().from(users).then((rows) => toViews(rows));",
    "export const find = () => db.query.users.findFirst().then(toView);",
    "export const list = () => db.select().from(users).then((rows) => rows.map(toView)).catch(fail);",
    "export const list = () => db.select().from(users).pipe(Effect.map(toViews));",
    "export const find = () => db.query.users.findFirst().pipe(Effect.map(toView));",
    "export const add = (row: NewUser) => db.insert(users).values(row).returning().pipe(Effect.map(toViews));",
    "const load = () => db.query.users.findFirst(); export const find = () => load().then(toView);",
  ].map(drizzle),
});

tester.run("require-select-columns (what a helper really returns)", getRule("require-select-columns"), {
  invalid: [
    "export class Users { public list() { return db.select().from(users); } }",
    // A table beside the CTE is still whole.
    "export const list = () => db.with(recent).select().from(users).innerJoin(recent, eq(recent.id, users.id));",
    "export const list = () => db.with(recent).select({ user: users }).from(users);",
  ].map((code) => reported("returned")(drizzle(code))),
  valid: [
    // No other file can call these.
    "export class Users { #load() { return db.select().from(users); } }",
    "export class Users { private load() { return db.select().from(users); } }",
    "export class Users { protected load() { return db.select().from(users); } }",
    "export class Users { #load = () => db.select().from(users); }",
    "export class Users { private readonly load = () => db.select().from(users); }",
    // A part of another query, and its text: no rows.
    'export const active = () => db.select().from(users).where(eq(users.active, true)).as("active");',
    "export const text = () => db.select().from(users).toSQL();",
    "export const ids = () => db.select().from(users).getSQL();",
    // A CTE of another file, whose own query names the columns.
    "export const list = () => db.with(recent).select().from(recent);",
    "export const list = () => db.with(recent, active).select().from(recent).innerJoin(active, eq(active.id, recent.id));",
    "export const list = () => db.with(recent).select({ row: recent }).from(recent);",
    // SQLite query terminators return the rows directly, so `.map(toView)` or `?.name` after them is not part of the query.
    "export const list = () => db.select().from(users).all().map(toView);",
    "export const list = () => db.select().from(users).sync().map(toView);",
    "export const getName = () => db.select().from(users).get()?.name;",
  ].map(drizzle),
});

tester.run("require-select-columns (more ways to write a whole table)", getRule("require-select-columns"), {
  invalid: [
    ...[
      "await db.select({ row: isUser ? users : visits }).from(visits).innerJoin(users, eq(users.id, visits.userId));",
      "await db.select({ row: isUser ? visits.id : users }).from(visits).innerJoin(users, eq(users.id, visits.userId));",
      "await db.select({ row: picked ?? users }).from(users);",
      "await db.select({ user: { ...getTableColumns(users) } }).from(users);",
      "const cols = { u: users }; await db.select(cols).from(users);",
      "const cols = getTableColumns(users); await db.select(cols).from(users);",
      "const cols = getTableColumns(users); await db.select({ user: cols }).from(users);",
    ].map((code) => reported("noColumns")(drizzle(code))),
    ...[
      "export const list = async () => { const rows = await db.select().from(users); return { data: rows } as const; };",
      "export const list = async () => { const rows = await db.select().from(users); return { data: rows } satisfies Page; };",
      "export const list = async () => ({ data: (await db.select().from(users)) as User[] });",
      "const list = () => db.select().from(users); export const repo = { list };",
      "async function list() { return db.select().from(users); } export default { list };",
      "export const createRepo = (db) => ({ list: () => db.select().from(users) });",
      "export function createRepo(db) { return { list: async () => db.select().from(users) }; }",
      "export function createRepo(db) { const list = () => db.select().from(users); return { list }; }",
      "export class Users { list = () => db.select().from(users); }",
      "export const list = () => db.select().from(users).all();",
      "export const one = () => db.select().from(users).get();",
      // The inner name is only for the function itself.
      "const load = function loadUsers() { return db.select().from(users); }; export const list = async () => { const rows = await load(); return rows; };",
    ].map((code) => reported("returned")(drizzle(code))),
    reported("fewColumns")(
      drizzle(
        "const load = async function loadUser() { const [row] = await db.select().from(users); return row; }; export async function name() { const user = await load(); return user.name; }",
      ),
    ),
    reported("fewColumns")(drizzle("export const ids = () => db.select().from(users).all().map((u) => u.id);")),
  ],
  valid: [
    "await db.select({ id: isUser ? users.id : visits.id }).from(visits).innerJoin(users, eq(users.id, visits.userId));",
    "const cols = { id: users.id, name: users.name }; await db.select(cols).from(users);",
    "const { password, ...rest } = getTableColumns(users); await db.select(rest).from(users);",
    "const a = { ...b }; const b = { ...a }; await db.select(a).from(users);",
    "const load = function loadUsers() { return db.select().from(users); }; export const list = async () => toViews(await load());",
    // The factory stays in the file, and its caller isn't followed.
    "const createRepo = (db) => ({ list: () => db.select().from(users) }); start(createRepo(db));",
    "export const start = (db) => { queue.run({ list: () => db.select().from(users) }); };",
  ].map(drizzle),
});

tester.run("no-sensitive-output (a row under the name of a secret)", getRule("no-sensitive-output"), {
  invalid: [
    'app.get("/", (c) => c.body(accessToken));',
    "export const GET = async () => new Response(accessToken.trim());",
    "export const GET = async () => new Response(accessToken.value);",
    "export const GET = async () => new globalThis.Response(accessToken);",
    "export const GET = async () => new Response(password);",
    // A password is one in each form.
    'app.get("/", (c) => c.json(password));',
    // Type-only declarations do not shadow the runtime Response global.
    "interface Response { ok: boolean } export const GET = async () => Response.json({ password });",
    "type Response = { ok: boolean }; export const GET = async () => new Response(accessToken);",
    'import type { Response } from "./dom-event.js"; export const GET = async () => new Response(accessToken);',
  ].map(reported("sensitiveValue")),
  valid: [
    'app.post("/", async (c) => { const tokenResponse = await exchange(c); return c.json(tokenResponse); });',
    'app.post("/", async (c) => { const [apiKey] = await db.insert(apiKeys).values(v).returning({ id: apiKeys.id, name: apiKeys.name }); return c.json(apiKey, 201); });',
    "export const GET = async () => Response.json(apiKey);",
    "export const GET = async () => new Response(JSON.stringify(apiKey));",
    "export const POST = async () => new Response(tokenResponse.body, { status: tokenResponse.status });",
    // An object goes in there as often as a text.
    'app.get("/", (req, res) => res.send(apiKey));',
    // Another class of that name.
    'import { Response } from "./dom-event.js"; export const made = new Response(accessToken);',
    "class Response { constructor(readonly token: string) {} } export const made = new Response(accessToken);",
    'import { Response } from "./dom-event.js"; export const made = Response.json({ password });',
  ],
});

tester.run("no-module-state (what an entry holds)", getRule("no-module-state"), {
  invalid: [
    "const orders = new Map(); export function save(id, order) { orders.set(id, { owner: order.user, total: order.total }); }",
    "const members = new Map(); export function save(id, member) { members.set(id, { member, at: Date.now() }); }",
    "const members = new Map(); export function save(id, member) { members.set(id, { ...member }); }",
    "const members = new Map(); export function save(id, member) { members.set(id, member as Row); }",
    "const members = new Map(); export function save(id, member) { members.set(id, [member, 1]); }",
    "const kept = new Map(); export function save(id, input) { kept.set(id, input.session); }",
    "const seen = new Set(); export function mark(id) { seen.add(`user:${id}`); }",
    "const seen = []; export function record(id) { seen.push({ userId: id }); }",
    "const seen = new Map(); export function record(key, id) { seen.set(key, { memberId: id }); }",
  ].map(reported("grows")),
  valid: [
    "const routes = new Map(); export function route(path, handler) { routes.set(path, { handler, auth: true }); }",
    "const plugins = new Map(); export function plugin(name, make) { plugins.set(name, { onRequest: make.onRequest }); }",
    "const routes = []; export function route(path, handler) { routes.push({ path, handler, auth: true }); }",
    'const jobs = new Map(); export function job(id, run) { jobs.set(id, { run, kind: "session" }); }',
    "const jobs = new Map(); export function job(id, run) { jobs.set(id, run as Handler<Session>); }",
    "const jobs = new Map(); export function job(id, run) { jobs.set(id, wrap<Session>(run)); }",
    "const jobs = new Map(); export function job(id, run) { jobs.set(id, { run, auth: authPlugin }); }",
    "const jobs = new Map(); export function job(id, run) { jobs.set(id, { id, run: (session) => run(session) }); }",
  ],
});

tester.run("no-weak-crypto (more codes, and what is only code)", getRule("no-weak-crypto"), {
  invalid: [
    ...[
      "twoFactorCode",
      "two_factor_code",
      "user2faCode",
      "user2FACode",
      "twoFACode",
      "tfaCode",
      "twoStepCode",
      "magicCode",
      "magicLinkCode",
      "oauthCode",
      "oAuthCode",
      "authenticationCode",
      "authenticatorCode",
    ].map(md5Of),
    md5('function sendResetEmail(code) { return createHash("md5").update(code).digest("hex"); }'),
    md5('function verifyLoginCode(code) { return createHash("md5").update(code).digest("hex"); }'),
  ].map(reported("weakHash")),
  valid: [
    md5('function resetCache(code) { return createHash("md5").update(code).digest("hex"); }'),
    md5('function verifyBundle(code) { return createHash("md5").update(code).digest("hex"); }'),
    md5('export const verify = (chunk, code) => chunk.hash === createHash("md5").update(code).digest("hex");'),
    ...["factorCode", "stepCode", "magicNumberCodec"].map(md5Of),
  ],
});

tester.run("no-unguarded-throwing-builtin (more ways to get a message)", getRule("no-unguarded-throwing-builtin"), {
  invalid: [
    "export function receive(room: Room, event: MessageEvent) { return JSON.parse(event.data); }",
    "export function receive(room: Room, { data }: MessageEvent<string>) { return JSON.parse(data); }",
    "socket.onmessage = (e) => { const { data } = e; run(JSON.parse(data)); };",
    "socket.onmessage = (e) => { const { data: text } = e; run(JSON.parse(text.trim())); };",
    "socket.onmessage = (e) => { const raw = e.data; run(JSON.parse(raw.toString())); };",
    "function handle(event) { run(JSON.parse(event.data)); } ws.onmessage = handle;",
    "const handle = (event) => run(JSON.parse(event.data)); ws.onmessage = handle;",
    'const handle = (event) => run(JSON.parse(event.data)); ws.addEventListener("message", handle);',
    "self.onmessage = (event) => run(JSON.parse(event.data));",
    "onmessage = (event) => run(JSON.parse(event.data));",
    'ws.once("message", (data) => run(JSON.parse(data.toString())));',
    'function handle(data) { run(JSON.parse(data.toString())); } ws.on("message", handle);',
  ].map(reported("unguarded")),
  valid: [
    "function handle(event) { run(JSON.parse(event.data)); } ws.onclose = handle;",
    'function handle(event) { run(JSON.parse(event.data)); } ws.addEventListener("close", handle);',
    'ws.once("open", (data) => run(JSON.parse(data)));',
    // Another `data` than the message's.
    "socket.onmessage = ({ data }) => { audit(data); run(JSON.parse(row.data)); };",
    // The other parameter is the program's own.
    "export function receive(settings: string, event: MessageEvent) { return JSON.parse(settings); }",
    // A schema checked the message.
    "socket.onmessage = (e) => { const message = parse(e.data); total += BigInt(message.amount); };",
    "socket.onmessage = (e) => { const { data } = e; try { run(JSON.parse(data)); } catch (error) { report(error); } };",
    "const a = b.data; const b = a.data; JSON.parse(a);",
  ],
});

// `runQuery(() => query)` adds a retry, a timer or an error type, and gives the rows as the query gave them.
tester.run("require-select-columns (a query in a helper's callback)", getRule("require-select-columns"), {
  invalid: [
    ...[
      "export const list = () => runQuery(() => tx.select().from(users));",
      "export const list = () => runQuery(async () => { const rows = await tx.select().from(users); return rows; });",
      "export const find = async (id: string) => { const [user] = await dbQuery(() => db.select().from(users).where(eq(users.id, id))); return user ?? null; };",
      "export const find = () => withRetry(() => db.query.users.findFirst());",
      ...["dbQuery", "measureQuery", "runQuery", "timedQuery", "withRetry", "withSpan", "withTimeout", "withTrace"].map(
        (helper) => `export const list = () => ${helper}(() => db.select().from(users));`,
      ),
      // A name, a number and settings map no rows.
      "export const list = () => withSpan('users.list', () => db.select().from(users));",
      "export const list = (id: string) => withSpan(`users.${id}`, () => db.select().from(users));",
      "export const list = () => withRetry(() => db.select().from(users), { retries: 3, wait: { ms: 50 } });",
      "const LIMIT = 500; export const list = () => withTimeout(() => db.select().from(users), LIMIT);",
      "export const add = (row: NewUser) => dbQuery(() => db.insert(users).values(row).returning());",
      "export class Users { list() { return this.runQuery(() => db.select().from(users)); } }",
      // This file has the helper, so its name says nothing: what it returns does.
      "const guard = async (run: Run) => { try { return await run(); } catch (error) { throw toDbError(error); } }; export const list = () => guard(() => db.select().from(users));",
      "function attempt(run: Run) { return run(); } export const list = () => attempt(() => db.select().from(users));",
      "const guard = (name: string, run: Run) => run(); export const list = () => guard('users', () => db.select().from(users));",
    ].map((code) => reported("returned")(drizzle(code))),
    reported("answered")(drizzle("app.get('/', async (c) => c.json(await runQuery(() => db.select().from(users))));")),
    reported("fewColumns")(
      drizzle(
        "const guard = (run: Run) => run(); export const names = async () => { const rows = await guard(() => db.select().from(users)); return rows.map((row) => row.name); };",
      ),
    ),
  ],
  valid: [
    "export const list = () => runQuery(() => db.select({ id: users.id }).from(users));",
    "export const list = async () => (await runQuery(() => db.select().from(users))).map(toView);",
    "export const list = () => runQuery(async () => (await db.select().from(users)).map(toView));",
    "export const list = () => runQuery(() => db.select().from(users).all().map(toView));",
    "export const list = () => dbQuery(() => db.select().from(users)).then(toViews);",
    "export const list = () => dbQuery(() => db.select().from(users)).pipe(Effect.map(toViews));",
    "export const find = () => dbQuery(() => db.query.users.findFirst()).pipe(Effect.map(toView));",
    'export const active = () => runQuery(() => db.select().from(users).as("active"));',
    "export const text = () => runQuery(() => db.select().from(users).toSQL());",
    // Something else that it gets may map the rows, or name their columns.
    "export const list = () => runQuery(() => db.select().from(users), toView);",
    "export const list = () => withSchema(UserView, () => db.select().from(users));",
    "export const list = () => runMapped(toView, () => db.select().from(users));",
    "app.get('/', async (c) => c.json(await runQuery(() => db.select().from(users), toView)));",
    "export const list = () => dbQuery(UserView, () => db.select().from(users));",
    "export const list = () => dbQuery(() => db.select().from(users), (rows) => rows.map(toView));",
    "export const list = () => dbQuery(() => db.select().from(users), { retries: 3, map: toView });",
    "export const list = () => dbQuery(() => db.select().from(users), { ...options });",
    "export const list = () => dbQuery(() => db.select().from(users), ...rest);",
    "const runQuery = async (run: Run, map: Map) => map(await run()); export const list = () => runQuery(() => db.select().from(users), toView);",
    // Nothing says that it gives back what its callback returns.
    "export const list = () => runJob(() => db.select().from(users));",
    "export const list = () => loadQuery(() => db.select().from(users));",
    "export const list = (c: Context) => timed(c, 'users', () => db.select().from(users));",
    "export const job = () => queue.handle(() => db.select().from(users));",
    "export const users = withAuth(() => db.select().from(users));",
    // This file shows that these don't.
    "const run = async (job: Run) => { await job(); }; export const warm = () => run(() => db.select().from(users));",
    "const runQuery = async (run: Run) => toViews(await run()); export const list = () => runQuery(() => db.select().from(users));",
    "const runQuery = (run: Run) => cache.wrap(run); export const list = () => runQuery(() => db.select().from(users));",
    "const runQuery = (...runs: Run[]) => runs; export const list = () => runQuery(() => db.select().from(users));",
    // `data` and `error` are what the helper returns, and no columns.
    "export const find = async () => { const { data, error } = await runQuery(() => db.query.users.findFirst()); if (error) throw error; return toView(data); };",
  ].map(drizzle),
});

tester.run("require-select-columns (columns from a spread)", getRule("require-select-columns"), {
  invalid: [
    "await db.select({ ...users }).from(users);",
    "await db.select({ found: { ...users } }).from(users);",
    "const cols = getTableColumns(users); await db.select({ ...cols }).from(users);",
    "const cols = getTableColumns(users); await db.select({ found: { ...cols } }).from(users);",
    "const cols = { ...getTableColumns(users) }; await db.select({ ...cols }).from(users);",
    "const cols = { ...users }; await db.select({ found: { ...cols } }).from(users);",
    "const cols = { u: users }; await db.select({ ...cols }).from(users);",
    "await db.select({ ...getColumns(users) }).from(users);",
    'const sq = db.select({ id: visits.id }).from(visits).as("sq"); await db.select({ ...getColumns(sq), ...getColumns(users) }).from(users).innerJoin(sq, eq(sq.id, users.id));',
    "const base = { u: users }; const cols = { ...base }; await db.select(cols).from(users);",
    "await db.select({ id: users.id, ...(isAdmin ? getTableColumns(users) : {}) }).from(users);",
    "await db.select({ id: users.id, ...(isAdmin && { user: users }) }).from(users);",
    "await db.insert(users).values(row).returning({ users });",
    "await db.insert(users).values(row).returning({ user: users });",
    "await db.insert(users).values(row).returning({ user: getTableColumns(users) });",
    "await db.update(users).set(row).where(eq(users.id, id)).returning({ ...users });",
    "await db.delete(schema.users).where(eq(schema.users.id, id)).returning({ user: schema.users });",
    "await db.update(users).set(row).from(visits).returning({ id: users.id, visit: visits });",
  ].map((code) => reported("noColumns")(drizzle(code))),
  valid: [
    "const cols = { id: users.id, name: users.name }; await db.select({ ...cols }).from(users);",
    "const cols = { id: users.id, name: users.name }; await db.select({ found: { ...cols } }).from(users);",
    "const { id, name } = getTableColumns(users); await db.select({ id, name }).from(users);",
    "const { password, ...cols } = getTableColumns(users); await db.select({ ...cols }).from(users);",
    // The subquery names its columns.
    'const sq = db.select({ id: users.id }).from(users).as("sq"); await db.select({ ...getColumns(sq) }).from(sq);',
    'const sq = db.select({ id: users.id }).from(users).as("sq"); await db.select({ found: { ...getTableColumns(sq) } }).from(sq);',
    'const sq = db.select({ id: users.id }).from(users).as("sq"); const cols = getColumns(sq); await db.select(cols).from(sq);',
    'const recent = db.$with("recent").as(db.select({ id: visits.id }).from(visits)); await db.with(recent).select({ ...getColumns(recent) }).from(recent);',
    // The file that has the columns names them.
    'import { userColumns } from "./columns"; await db.select({ ...userColumns, rank: visits.rank }).from(users);',
    "export const list = (cols: Columns) => db.select({ ...cols }).from(users);",
    "await db.insert(users).values(row).returning({ id: users.id, user: { name: users.name } });",
    "const { rowid } = users; await db.insert(users).values(row).returning({ rowid });",
    "await db.insert(users).values(row).returning({ ...userColumns });",
    // The code reads the table under its name, and a table is no column.
    "const [row] = await db.insert(users).values(user).returning({ user: users }); use(row.user.name);",
    // It names itself, which no program does, and the rule still ends.
    "const cols = { ...cols }; await db.select(cols).from(users);",
  ].map(drizzle),
});

// Each name alone in a file: the precheck of a rule must know every name that the rule does.
tester.run("create-route-property-order (each creator alone)", getRule("create-route-property-order"), {
  invalid: [
    "createRoute({ loader, beforeLoad });",
    "createRootRoute({ loader, beforeLoad });",
    "createRootRouteWithContext<Context>()({ loader, beforeLoad });",
    'createFileRoute("/orders")({ loader, beforeLoad });',
  ].map(reported("outOfOrder")),
  valid: ["createRoute({ beforeLoad, loader });"],
});

tester.run("no-tanstack-query-void-query-fn (each call alone)", getRule("no-tanstack-query-void-query-fn"), {
  invalid: [
    "useQuery",
    "useSuspenseQuery",
    "useInfiniteQuery",
    "useSuspenseInfiniteQuery",
    "queryOptions",
    "infiniteQueryOptions",
  ].map((name) => reported("voidQueryFn")(`${name}({ queryKey, queryFn: async () => { await fetch("/orders"); } });`)),
  valid: ["infiniteQueryOptions({ queryKey, queryFn: () => load() });"],
});

// HTML reads the names in any case.
createTester("tsx").run("no-zoom-lock (in any case)", getRule("no-zoom-lock"), {
  invalid: [
    '<meta name="viewport" content="width=device-width, User-Scalable=no" />;',
    '<meta name="viewport" content="width=device-width, MAXIMUM-SCALE=1" />;',
  ].map(reported("zoomLock")),
  valid: ['<meta name="viewport" content="width=device-width, Initial-Scale=1" />;'],
});

tester.run("no-plain-secret-compare (what was sent, not a model's tokens)", getRule("no-plain-secret-compare"), {
  invalid: [
    "export const isAdmin = (inputToken: string) => inputToken === process.env.ADMIN_TOKEN;",
    "export const isAdmin = (outputToken: string) => outputToken === process.env.ADMIN_TOKEN;",
    "export const isAdmin = (maxToken: string) => maxToken === process.env.ADMIN_TOKEN;",
  ].map(reported("plainCompare")),
  valid: [
    "export const isFull = (inputTokens: number, usage: Usage) => inputTokens === usage.maxTokens;",
    "export const isSame = (completionToken: string, row: Row) => completionToken === row.completionToken;",
  ],
});

const cors = (code: string): string => `import { cors } from "hono/cors"; ${code}`;
tester.run("hono-security-and-rpc (CORS options in a const)", getRule("hono-security-and-rpc"), {
  invalid: [
    'const options = { origin: "*", credentials: true }; app.use(cors(options));',
    'const on = true; app.use(cors({ origin: "*", credentials: on }));',
    'const every = "*"; const options = { origin: every, credentials: !0 }; app.use(cors(options));',
  ].map((code) => reported("wildcardCorsCredentials")(cors(code))),
  valid: [
    'const options = { origin: "https://example.com", credentials: true }; app.use(cors(options));',
    'const options = { origin: "*", credentials: false }; app.use(cors(options));',
    "export const allow = (options: Options) => cors(options);",
  ].map(cors),
});

tester.run("bounded-decompress (no size in `out`)", getRule("bounded-decompress"), {
  invalid: [
    'import { gunzipSync } from "fflate"; export const open = (body: Uint8Array) => gunzipSync(body, { out: null });',
    'import { gunzip } from "fflate"; export const open = (body: Uint8Array) => gunzip(body, { out: null }, done);',
  ].map(reported("unboundedFflate")),
  valid: [
    'import { gunzipSync } from "fflate"; export const open = (body: Uint8Array) => gunzipSync(body, { out: new Uint8Array(MAX) });',
  ],
});

const saves = (action: string): string => `<button disabled={isPending} onClick={() => ${action}}>Go</button>;`;
createTester("tsx").run("no-pending-disabled (an action is no way back)", getRule("no-pending-disabled"), {
  invalid: ["backupNow()", "closeAccount()", "cancelSubscription()", "keepAll()"].map((action) =>
    reported("pendingDisabled")(saves(action)),
  ),
  valid: [
    "back()",
    "goBack()",
    "router.back()",
    "navigation.goBack()",
    "close()",
    "closeModal()",
    "cancelDialog()",
    "onClose(false)",
  ].map(saves),
});

tester.run("no-unfailable-test (what looks like a check)", getRule("no-unfailable-test"), {
  invalid: [
    ...['checkoutCart("a");', 'checkout("a");', 'shop.checkout("a");'].map((step) =>
      reported("noAssertion")(`test("buys", () => { ${step} });`),
    ),
    ...[
      "expect(rows.length).toBeGreaterThanOrEqual(0);",
      "expect(seen.size).toBeGreaterThanOrEqual(0);",
      "expect(rows.length).toBeGreaterThan(-1);",
      "expect(page.rows.length).toBeGreaterThanOrEqual(-1);",
    ].map((step) => reported("neverNegative")(`test("lists", () => { const rows = list(); ${step} });`)),
    ...[
      "expect(order).toEqual(order);",
      "expect(order.total).toStrictEqual(order.total);",
      "expect(order).toBe(order);",
      "expect({ id: order.id }).toEqual({ id: order.id });",
    ].map((step) => reported("sameValue")(`test("adds", () => { const order = add(); ${step} });`)),
  ],
  valid: [
    ...["checkOrder(order);", "checkOutput(text);", "checkOutcome(run);", "check(order);"].map(
      (step) => `test("adds", () => { ${step} });`,
    ),
    "expect(rows.length).toBeGreaterThan(0);",
    "expect(rows.length).toBeGreaterThanOrEqual(1);",
    "expect(rows.length).not.toBeGreaterThanOrEqual(0);",
    // A balance can be below zero, and a missing list has no length.
    "expect(balance.total).toBeGreaterThanOrEqual(0);",
    "expect(rows?.length).toBeGreaterThanOrEqual(0);",
    // Two calls may answer differently, and a getter may make a new object each time.
    "expect(add(1)).toEqual(add(1));",
    "expect(await load()).toEqual(await load());",
    "expect(store.state).toBe(store.state);",
    "expect(() => 1).toEqual(() => 1);",
    "expect(order).not.toBe(order);",
    "expect(order).toEqual(copy);",
  ].map((step) => (step.startsWith("test(") ? step : `test("holds", async () => { ${step} });`)),
});

const UNREAD_ERRORS = [
  "try { save(); } catch (error) { stop(); }",
  "try { save(); } catch (error) { { const error = 1; console.log(error); } }",
  "try { save(); } catch (error) { items.map((error) => error.id); }",
  "try { save(); } catch ({ message }) { log({ message: 'failed' }); }",
  // A default and a write put something in, and neither reads what went wrong.
  'try { save(); } catch ({ message = "unknown" }) { log("failed"); }',
  'try { save(); } catch ({ message, label = message }) { log("failed"); }',
  'try { save(); } catch (error) { error = 1; log("failed"); }',
];
const READ_ERRORS = [
  'try { save(); } catch ({ message = "unknown" }) { log(message); }',
  "try { save(); } catch (error) { error = wrap(error); throw error; }",
  "try { save(); } catch (error) { { const cause = error; report(cause); } }",
  "try { save(); } catch (error) { later(() => report({ error })); }",
];
tester.run("require-catch-binding (an error that nothing reads)", getRule("require-catch-binding"), {
  // `no-unused-vars` reads no script of a component, whose template may use the variables.
  invalid: UNREAD_ERRORS.flatMap((code) =>
    ["Page.vue", "Page.svelte", "Page.astro"].map((filename) => ({
      ...reported("unusedBinding")(code),
      filename,
    })),
  ),
  // In the rest it reports them.
  valid: [...UNREAD_ERRORS, ...READ_ERRORS, ...READ_ERRORS.map((code) => ({ code, filename: "Page.vue" }))],
});
