import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

/** Every case is reported once, under one message. */
const reported = (messageId: string, codes: readonly string[]) =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

const nextResponse = 'import { NextResponse } from "next/server";\n';

tester.run("no-sensitive-output (NextResponse)", getRule("no-sensitive-output"), {
  valid: [
    `${nextResponse}export const GET = () => NextResponse.json({ ok: true });`,
    // A class of the file's own that only has the name.
    "class NextResponse { static json(body: unknown) { return body; } }\ntry { run(); } catch (error) { NextResponse.json({ error: error.message }); }",
  ],
  invalid: reported("errorResponse", [
    `${nextResponse}export async function GET() { try { return await run(); } catch (error) { return NextResponse.json({ error: error.message }); } }`,
    `${nextResponse}export async function GET() { try { return await run(); } catch (error) { return new NextResponse(error.message, { status: 500 }); } }`,
    'import { NextResponse as Answer } from "next/server";\nexport async function GET() { try { return await run(); } catch (error) { return Answer.json({ error: String(error) }); } }',
  ]),
});

tester.run("no-sensitive-output (res.end and res.write)", getRule("no-sensitive-output"), {
  valid: [
    "try { run(); } catch (error) { res.end(); }",
    // A model's tokens, streamed one by one.
    "for await (const token of stream) res.write(token);",
    "try { run(); } catch (error) { file.write(error.stack); }",
  ],
  invalid: reported("errorResponse", [
    "try { run(); } catch (error) { res.end(error.stack); }",
    "try { run(); } catch (error) { res.write(error.message); }",
    "try { run(); } catch (error) { res.status(500).end(error.message); }",
  ]),
});

tester.run("no-sensitive-output (a destructured catch)", getRule("no-sensitive-output"), {
  valid: [
    "app.get('/', (c) => { try { return run(); } catch ({ code }) { return c.json({ code }); } });",
    // The inner `message` is the program's own text.
    "app.get('/', (c) => { try { return run(); } catch ({ message }) { log(message); { const message = 'Try again'; return c.json({ message }); } } });",
    "try { run(); } catch ({ message }) { console.error(message); }",
  ],
  invalid: [
    ...reported("errorResponse", [
      "app.get('/', (c) => { try { return run(); } catch ({ message }) { return c.json({ message }); } });",
      "app.get('/', (c) => { try { return run(); } catch ({ stack: trace }) { return c.text(trace); } });",
      "app.get('/', (c) => { try { return run(); } catch ({ message = 'none' }) { return c.json({ error: `Failed: ${message}` }); } });",
    ]),
    {
      code: "try { run(); } catch ({ message }) { console.error(message); }",
      options: [{ forbidErrorMessageInLogs: true }],
      errors: [{ messageId: "errorTextInLog" }],
    },
  ],
});

tester.run("no-sensitive-output (a private logger)", getRule("no-sensitive-output"), {
  valid: ["class Users { #logger = logger; add(password: string) { this.#logger.info({ ok: true }); } }"],
  invalid: reported("sensitiveValue", [
    "class Users { #logger = logger; add(password: string) { this.#logger.info({ password }); } }",
  ]),
});

tester.run("no-sensitive-output (one variable of the environment)", getRule("no-sensitive-output"), {
  valid: [
    'const env = process.env.NODE_ENV ?? "development";\nconsole.log(env);',
    'const env = process.env.NODE_ENV || "development";\nconsole.log(`Starting in ${env}`);',
    "const env = process.env.NODE_ENV;\nconsole.log({ env });",
    'const env = "production";\nconsole.log(env);',
    "const env = process.env.APP_ENV ?? process.env.NODE_ENV;\nconsole.log(env);",
    "const env = process.env.SENTRY_ENVIRONMENT;\nconsole.log(env);",
    "const env = process.env.NEXT_PUBLIC_SITE;\nconsole.log(env);",
    "const env = process.env.EXPO_PUBLIC_SITE;\nconsole.log(env);",
  ],
  invalid: [
    ...reported("wholeEnv", [
      "const env = process.env;\nconsole.log(env);",
      "const env = c.env;\nconsole.log({ env });",
      "const env = process.env ?? {};\nconsole.log(env);",
      "const env = loadEnv();\nconsole.log(env);",
      "const env = process.env.API_SECRET ?? '';\nconsole.log(env);",
      "const env = process.env.DATABASE_URL;\nconsole.log(env);",
      "const env = process.env.REDIS_URL ?? '';\nconsole.log(env);",
      "const env = process.env.NEXT_PUBLIC_API_SECRET;\nconsole.log(env);",
    ]),
  ],
});

tester.run("no-sensitive-output (the tokens of a language model)", getRule("no-sensitive-output"), {
  valid: [
    "logger.info({ tokenUsage, timeToFirstToken });",
    "logger.info({ tokenBudget: 4000, tokenCost: 0.2, stopToken: '###' });",
    "logger.info({ nextSyncToken, resumeToken, nextPageToken });",
  ],
  invalid: reported("sensitiveValue", [
    "logger.info({ lastSessionToken });",
    "logger.info({ firstUserToken });",
    "logger.info({ accessToken });",
  ]),
});

tester.run("require-secure-cookie-flags (Next.js)", getRule("require-secure-cookie-flags"), {
  valid: [
    'const jar = await cookies(); jar.set("session", token, { httpOnly: true, secure: true, sameSite: "lax" });',
    // Nobody signs in with these.
    '(await cookies()).set("theme", theme);',
    'const jar = await cookies(); jar.set("flash", token);',
    // The name of the variable changes nothing.
    'const cookieStore = await cookies(); cookieStore.set("session", "");',
    'const cookieStore = await cookies(); cookieStore.set("promo", id);',
    'response.cookies.set("csrf_token", value, { secure: true, sameSite: "lax" });',
    // An empty value takes the cookie away.
    'response.cookies.set("session", "");',
    '(await cookies()).set({ name: "session", value: "" });',
    'const jar = await loadJar(); jar.set("session", token);',
    'const sessions = new Map(); sessions.set("session", token);',
  ],
  invalid: reported("missingFlags", [
    '(await cookies()).set("session", token);',
    'const jar = await cookies(); jar.set("session", token, { httpOnly: true });',
    'const jar = cookies(); jar.set("auth-token", token, { secure: true });',
    'const cookieStore = await cookies(); cookieStore.set("session", token);',
    'cookieStore.set("promo", id);',
    'response.cookies.set("session", token, { httpOnly: false, secure: true, sameSite: "lax" });',
    "res.cookies.set(SESSION_COOKIE, token);",
    '(await cookies()).set({ name: "session", value: token, httpOnly: true });',
  ]),
});

tester.run("require-secure-cookie-flags (a deletion)", getRule("require-secure-cookie-flags"), {
  valid: [
    'cookieStore.set("session", old, { expires: new Date(0) });',
    'setCookie(c, "session", old, { maxAge: -1 });',
    'setCookie(c, "session", old, { maxAge: 0 });',
  ],
  invalid: reported("missingFlags", [
    'cookieStore.set("session", token, { expires: new Date(Date.now() + 1000) });',
    'cookieStore.set("session", token, { expires: new Date() });',
    'setCookie(c, "session", token, { maxAge: 60 });',
    'setCookie(c, "session", token, { maxAge: -lifetime });',
  ]),
});

tester.run("no-raw-sql-sinks (Prisma's unsafe calls and SQLite's all, get and run)", getRule("no-raw-sql-sinks"), {
  valid: [
    'const load = (id: string) => prisma.$queryRawUnsafe("SELECT id FROM users WHERE id = $1", id);',
    'const load = (id: string) => sqlite.all("SELECT id FROM users WHERE id = ?", id);',
    'const load = (id: string) => cache.get("user = " + id);',
    // A path and a sentence hold a word of SQL, and no statement.
    'const load = (id: string) => client.get("/select?id=" + id);',
    'const load = (id: string) => job.run("update id = " + id);',
  ],
  invalid: reported("interpolatedSql", [
    'const load = (id: string) => prisma.$queryRawUnsafe("SELECT id FROM users WHERE id = " + id);',
    "const drop = (id: string) => prisma.$executeRawUnsafe(`/* gone */ delete from users where id = ${id}`);",
    'const load = (id: string) => sqlite.all("SELECT id FROM users WHERE id = " + id);',
    'const load = (id: string) => sqlite.get("SELECT id FROM users WHERE id = " + id);',
    'const drop = (id: string) => sqlite.run("DELETE FROM users WHERE id = " + id);',
  ]),
});

tester.run("require-select-columns (relations)", getRule("require-select-columns"), {
  valid: [
    'app.get("/", async (c) => c.json(await db.query.posts.findMany({ columns: { id: true }, with: { author: { columns: { name: true } } } })));',
    // The join table only leads to `group`, which names its columns.
    'app.get("/", async (c) => c.json(await db.query.users.findMany({ columns: { id: true }, with: { members: { with: { group: { columns: { name: true } } } } } })));',
    // This file doesn't show what becomes of the rows.
    "const posts = await db.query.posts.findMany({ columns: { id: true }, with: { author: true } });\nrender(posts);",
    'app.get("/", async (c) => c.json(await db.query.posts.findMany({ columns: { id: true }, with: { author: false } })));',
  ],
  invalid: [
    ...reported("relation", [
      'app.get("/", async (c) => c.json(await db.query.posts.findMany({ columns: { id: true }, with: { author: true } })));',
      'app.get("/", async (c) => c.json(await db.query.posts.findFirst({ columns: { id: true }, with: { comments: { limit: 5 } } })));',
      'app.get("/", async (c) => c.json(await db.query.users.findMany({ columns: { id: true }, with: { members: { with: { group: true } } } })));',
      "export const list = () => db.query.posts.findMany({ columns: { id: true }, with: { author: true } });",
    ]),
  ],
});

tester.run("no-module-state (an object as a collection)", getRule("no-module-state"), {
  valid: [
    "const seen = {};\nexport function add(userId: string) { seen[userId] = Date.now(); delete seen[userId]; }",
    "const seen = {};\nexport function setUser(userId: string) { seen[userId] = true; }",
    "const names = {};\nexport function add(plugin: string) { names[plugin] = true; }",
    // Other code may empty it.
    "const seen = {};\nexport function add(userId: string) { seen[userId] = true; prune(seen); }",
    "const seen = {};\nfor (const user of users) seen[user.id] = user;",
    // Eight places, whoever asks.
    "const ring = [];\nlet slot = 0;\nexport function add(user: User) { ring[slot % 8] = user; slot += 1; }",
    "const SIZE = 8;\nconst ring = [];\nexport function add(user: User) { const at = user.id % SIZE; ring[at] = user; }",
    "const labels = { on: 'On' };\nexport function add(userId: string) { labels[userId] = 'x'; }",
  ],
  invalid: reported("grows", [
    "const seen = {};\nexport function add(userId: string) { seen[userId] = Date.now(); }",
    "const hits: Record<string, number> = {};\nexport function count(ip: string) { hits[ip] = (hits[ip] ?? 0) + 1; }",
    "const hits: Record<string, number> = {};\nexport function count(ip: string) { hits[ip] ??= 0; return hits[ip]; }",
    "const seen = {};\nexport function add(userId: number, most: number) { seen[userId % most] = true; }",
    "const seen = {};\nexport function add(userId: number) { seen[userId + 8] = true; }",
  ]),
});

tester.run("no-json-parse-cast (a declared type)", getRule("no-json-parse-cast"), {
  valid: [
    "async function load(req: Request) { const body: unknown = JSON.parse(await req.text()); return body; }",
    "async function load(req: Request) { const body: any = JSON.parse(await req.text()); return body; }",
    "async function load(req: Request) { const body: Order = OrderSchema.parse(JSON.parse(await req.text())); return body; }",
    // The program's own file, and a text that this file can't trace.
    'const config: Config = JSON.parse(readFileSync("config.json", "utf8"));',
    "function parse(text: string): Config { return JSON.parse(text); }",
    "async function load(req: Request): Promise<unknown> { return JSON.parse(await req.text()); }",
    "async function load(req: Request) { return JSON.parse(await req.text()); }",
    // The inner function has no type of its own.
    "function load(req: Request): Loader { return async () => { return JSON.parse(await req.text()); }; }",
  ],
  invalid: reported("unsafeCast", [
    "async function load(req: Request) { const body: Order = JSON.parse(await req.text()); return body.id; }",
    "async function load(req: Request) { const { id }: Order = JSON.parse(await req.text()); return id; }",
    "async function load(req: Request): Promise<Order> { return JSON.parse(await req.text()); }",
    "const load = (req: Request): Order => JSON.parse(req.headers.get('x-order') ?? '');",
    "function load(req: Request): Order { return JSON.parse(req.body); }",
    // A cast under a declared type is one mistake.
    "async function load(req: Request) { const o: Order = JSON.parse(await req.text()) as Order; return o; }",
    "async function load(req: Request) { const o: Order = <Order>JSON.parse(await req.text()); return o; }",
    "async function load(req: Request) { const o: Order = (JSON.parse(await req.text()) as Order)!; return o; }",
    "async function load(req: Request): Promise<Order> { return JSON.parse(await req.text()) as Order; }",
    "const load = (req: Request): Order => JSON.parse(req.body) as Order;",
    "async function load(req: Request) { const o: Order = JSON.parse(await req.text())!; return o; }",
    "async function load(req: Request) { const o: Order = JSON.parse(await req.text()) as any; return o; }",
  ]),
});
