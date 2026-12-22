import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** Bugs that a narrower rule must still find, next to the same code with the fix that the rule's message names. */
function run(rule: string, messageId: string, bugs: readonly string[], fixed: readonly string[]): void {
  const found = plugin.rules[rule];
  if (found === undefined) throw new Error(`missing rule: ${rule}`);
  tester.run(`${rule} (what a request sends)`, found as unknown as Parameters<RuleTester["run"]>[1], {
    valid: [...fixed],
    invalid: bugs.map((code) => ({ code, errors: [{ messageId }] })),
  });
}

const order = (sort: string): string => `await pool.query(\`SELECT id FROM users ORDER BY \${${sort}}\`);`;

run(
  "no-raw-sql-sinks",
  "interpolatedSql",
  [
    // The ways to read a request.
    `const { body } = req; ${order("body.sort")}`,
    `const { sort } = req.query; ${order("sort")}`,
    `const store = await cookies(); ${order('store.get("sort")')}`,
    order('getCookie(c, "sort")'),
    order("JSON.parse(await c.req.text()).sort"),
    `const [body] = await Promise.all([c.req.json(), load(c)]); ${order("body.sort")}`,
    // The schema in this file takes any text.
    `const Query = z.object({ sort: z.string() }); app.get("/", zValidator("query", Query), async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    // Nothing checked the type that the code claims.
    "const { limit }: { limit: number } = await req.json(); await pool.query(`SELECT id FROM users LIMIT ${limit}`);",
    // No helper for HTML, and no strip that keeps quotes, makes a value safe in SQL.
    "await pool.query(`SELECT id FROM users WHERE name = '${escapeHtml(req.query.name)}'`);",
    order('req.query.sort.replace(/[^\\x20-\\x7E]/g, "")'),
    `const build = (q: string) => ({ sort: q, params: [1] }); const { sort } = build(req.query.q); ${order("sort")}`,
    `const build = (q: string) => ({ sort: q, dir: "asc" }); const { dir, sort } = build(req.query.q); await pool.query(\`SELECT id FROM users ORDER BY \${dir} \${sort}\`);`,
    // One part is escaped, and the same value goes in again as it is.
    `const { sort } = req.query; ${order("quoteIdent(sort) + sort")}`,
    `const { sort } = req.query; ${order('sort.replace(/[^\\w]/g, "") + sort')}`,
    `const count = (text: string): number => text.length; export const find = (sort: string) => { const n: number = count(sort); return pool.query(\`SELECT id FROM users ORDER BY \${n}, \${sort}\`); };`,
    // The check comes too late, or is about another value.
    `const { sort } = req.query; ${order("sort")} if (!COLUMNS.includes(sort)) return;`,
    `const { sort, dir } = req.query; if (!COLUMNS.includes(dir)) return; ${order("sort")}`,
    `const { sort } = req.query; if (!COLUMNS.includes(sort)) log(sort); ${order("sort")}`,
  ],
  [
    `const { sort } = req.query; const column = COLUMNS.includes(sort) ? sort : "name"; ${order("column")}`,
    `const { sort } = req.query; if (!COLUMNS.includes(sort)) return; ${order("sort")}`,
    `const { sort } = req.query; if (!sort || !COLUMNS.has(sort)) throw new Error("sort"); ${order("sort")}`,
    `const { sort } = req.query; if (COLUMNS.has(sort)) { ${order("sort")} }`,
    `const Query = z.object({ sort: z.enum(["name", "age"]) }); app.get("/", zValidator("query", Query), async (c) => { const { sort } = c.req.valid("query"); ${order("sort")} });`,
    order("quoteIdent(req.query.sort)"),
    `const build = (q: string) => ({ sort: "name", params: [q] }); const { sort } = build(req.query.q); ${order("sort")}`,
    order('req.query.sort.replace(/[^\\w]/g, "")'),
  ],
);

run(
  "no-dynamic-member-write",
  "dynamicWrite",
  [
    "const tags = {}; for (const pair of req.query.tags.split(',')) { const [key, value] = pair.split(':'); tags[key.trim()] = value; }",
    "el[`${req.query.a}${req.query.b}`] = value;",
    "el['inner' + req.query.kind] = value;",
    "el[ok ? '/v1/logs' : req.query.kind] = value;",
  ],
  ["answers[`/v1/logs?kind=${req.query.kind}`] = answer;", "answers['/v1/logs?kind=' + req.query.kind] = answer;"],
);

run(
  "no-dynamic-regexp",
  "dynamic",
  [
    'const norm = (text: string) => text.trim(); new RegExp(norm("a") + norm(req.query.q));',
    "new RegExp(decodeURIComponent(req.query.q));",
    "export const find = (words: readonly string[]) => new RegExp(words.join('|'));",
    "export const find = (words: Array<string>) => new RegExp(words.join('|'));",
  ],
  ["const { kind } = req.query; if (!KINDS.has(kind)) return; new RegExp(kind);"],
);

run(
  "safe-redirect",
  "unsafeRedirect",
  [
    'const { searchParams, origin } = new URL(request.url); const next = searchParams.get("next") ?? "/"; export const GET = () => NextResponse.redirect(`${origin}${next}`);',
    "res.redirect(env.APP_URL + req.query.next);",
    'res.redirect("https://example.com" + req.query.next);',
    // A request for `//evil.com/`.
    "app.get('*', (c) => c.redirect(c.req.path.slice(0, -1), 301));",
    'app.get("/", (c) => c.redirect(getCookie(c, "dest") ?? "/"));',
    "res.redirect(decodeURIComponent(req.query.next));",
    'import { redirect } from "next/navigation"; export default async function Page({ searchParams }: { searchParams: Promise<{ dest?: string }> }) { const { dest } = await searchParams; redirect(dest ?? "/"); }',
    'app.get("/", zValidator("query", z.object({ url: z.string() })), (c) => c.redirect(c.req.valid("query").url));',
    // `//evil.com` starts with a slash too.
    'const { next } = req.query; res.redirect(next.startsWith("/") ? next : "/");',
  ],
  [
    'const { next } = req.query; res.redirect(isSafeRedirect(next) ? next : "/");',
    "const { next } = req.query; if (!ALLOWED.has(next)) return; res.redirect(next);",
    "export const GET = () => NextResponse.redirect(`${origin}/teams/${id}`);",
    "const url = new URL(request.url); export const GET = () => Response.redirect(`${moved}${url.search}`);",
    "const { q } = req.query; res.redirect(`${home}${q ? `?q=${q}` : ''}`);",
  ],
);

run(
  "no-plain-secret-compare",
  "plainCompare",
  [
    'const store = await headers(); if (store.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) deny();',
    'const { headers } = req; if (headers["x-api-key"] !== process.env.API_KEY) deny();',
    // Whoever sends the guess picks the row by it.
    'const key = keys.find((key) => key.apiKey === req.headers["x-api-key"]);',
    "const { email, password } = req.body; const user = users.find((user) => user.email === email && user.password === password);",
    "const { refreshToken } = await c.req.json(); if (current.refreshToken !== refreshToken) deny();",
    // A schema doesn't stop a guess, whatever it says.
    'app.post("/", async (c) => { const { resetToken } = c.req.valid("json"); if (user.resetToken !== resetToken) deny(); });',
    "app.use(bearerAuth({ verifyToken: async (token) => token === env.API_TOKEN }));",
    // The cookie picks the user. The token is the server's.
    'const { token } = c.req.valid("json"); if (c.req.user.resetToken !== token) deny();',
    "const user = await getUserFromCookie(c); if (user.resetToken !== (await c.req.json()).resetToken) deny();",
  ],
  [
    "const { refreshToken } = await load(); if (current.refreshToken !== refreshToken) save();",
    // One caller sent both.
    "const { csrfToken } = await c.req.json(); if (csrfToken !== (await getCsrfCookie(c))) deny();",
    'const { csrfToken } = c.req.valid("json"); if (csrfToken !== (await getCsrfCookie(c))) deny();',
  ],
);

run(
  "no-module-state",
  "callData",
  [
    "let currentUser: User | null = null; app.use(async (c, next) => { if (!currentUser) currentUser = await load(c); await next(); });",
    "let currentUser: User; export const me = async (req: Request) => (currentUser ??= await loadUser(req));",
    "let client: Client; export function get(req: Request) { if (!client) client = createClient(URL, { headers: { Authorization: req.headers.authorization } }); return client; }",
    "let currentUser: User; export function setCurrentUser(user: User) { currentUser = user; }",
    "const state = {}; app.use(async (c, next) => { state.user = await loadUser(c); await next(); });",
    'const cache = new Map(); app.use(async (c, next) => { cache.set("me", await loadUser(c)); await next(); });',
  ],
  [
    "let client: Client; export function get(url: string) { if (!client) client = createClient(url); return client; }",
    "let logger: Logger; export function setLogger(next: Logger) { logger = next; }",
    'const cache = new Map(); export async function rates(db: Db) { cache.set("rates", await loadRates(db)); }',
  ],
);

run(
  "no-sensitive-output",
  "sensitiveValue",
  [
    'app.post("/forgot", async (c) => c.json({ ok: true, resetToken }));',
    'app.get("/me", (c) => c.json({ id: user.id, totpSecret: user.totpSecret }));',
  ],
  ['app.post("/keys", async (c) => c.json({ apiKey }));'],
);
run(
  "no-sensitive-output",
  "envSecret",
  ['app.get("/config", (c) => c.json({ key: env.STRIPE_SECRET_KEY }));'],
  ['app.get("/config", (c) => c.json({ key: env.STRIPE_PUBLISHABLE_KEY }));'],
);
run(
  "no-sensitive-output",
  "errorResponse",
  [
    "app.onError((err, c) => { if (err instanceof AppError) return c.json({ stack: err.stack }); return c.text('error', 500); });",
    "app.onError((err, c) => { if (err instanceof DatabaseError) return c.json({ error: err.message }); return c.text('error', 500); });",
  ],
  [
    "app.onError((err, c) => { if (err instanceof AppError) return c.json({ error: err.message }); return c.text('error', 500); });",
  ],
);

run(
  "no-weak-crypto",
  "weakHash",
  [
    'import crypto from "node:crypto"; const hash = crypto.createHash("sha1"); hash.update(req.body.password); await save(hash.digest("hex"));',
    'import { createHash } from "node:crypto"; const sha1 = (text: string) => createHash("sha1").update(text).digest("hex"); if (sha1(body + SECRET) === signature) accept();',
    'import { createHash } from "node:crypto"; const hashPin = (pin: string) => createHash("md5").update(pin).digest("hex");',
    'import { createHash } from "node:crypto"; class PasswordService { hash(text: string) { return createHash("sha1").update(text).digest("hex"); } }',
  ],
  [
    'import { createHash } from "node:crypto"; const sha1 = (text: string) => createHash("sha1").update(text).digest("hex"); const etag = sha1(page);',
  ],
);

run(
  "no-json-parse-cast",
  "unsafeCast",
  [
    // `{ email: { $ne: null } }` fits neither, and nothing says so.
    "const body = JSON.parse(await c.req.text()) as { email?: string };",
    "const body = JSON.parse(await c.req.text()) as Partial<User>;",
  ],
  ["const body = JSON.parse(await c.req.text()) as { email?: unknown };"],
);

run(
  "no-unguarded-throwing-builtin",
  "unguarded",
  ['socket.on("message", (raw) => { const event = JSON.parse(raw.toString()); apply(event); });'],
  ['socket.on("message", (raw) => { try { apply(JSON.parse(raw.toString())); } catch (error) { drop(error); } });'],
);

/** `redirectNotManual` is for servers, where the preset asks for it. */
const keepsKey = (headers: string): string =>
  `await fetch("https://api.example.com/v1", { signal: AbortSignal.timeout(5000), headers: ${headers} });`;

tester.run(
  "require-fetch-deadline (a key that a redirect carries along)",
  plugin.rules["require-fetch-deadline"] as unknown as Parameters<RuleTester["run"]>[1],
  {
    valid: [keepsKey("new Headers({ Authorization: key })"), keepsKey('[["accept", "text/html"]]')].map((code) => ({
      code,
      options: [{ requireManualRedirect: true }],
    })),
    invalid: [
      keepsKey('new Headers({ "x-api-key": key })'),
      keepsKey('[["x-api-key", key]]'),
      `const headers = new Headers(); headers.set("x-api-key", key); ${keepsKey("headers")}`,
      `const headers: Record<string, string> = {}; headers["x-api-key"] = key; ${keepsKey("headers")}`,
    ].map((code) => ({
      code,
      options: [{ requireManualRedirect: true }],
      errors: [{ messageId: "redirectNotManual" }],
    })),
  },
);
