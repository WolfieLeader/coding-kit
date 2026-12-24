import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

function getRule(name: string): Parameters<RuleTester["run"]>[1] {
  const rule = plugin.rules[name];
  if (rule === undefined) throw new Error(`missing rule: ${name}`);
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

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

tester.run("no-unguarded-throwing-builtin (messages and session storage)", getRule("no-unguarded-throwing-builtin"), {
  invalid: [
    'const draft = JSON.parse(sessionStorage.getItem("draft") ?? "null");',
    'const saved = window.sessionStorage.getItem("draft"); if (saved) restore(JSON.parse(saved));',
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
