import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("tsx");

tester.run("react-effect-discipline (false reports)", getRule("react-effect-discipline"), {
  valid: [
    // `react/set-state-in-effect` owns this one.
    "useEffect(() => { setTheme(theme); }, [theme]);",
    // Sending is not loading: React's docs keep an analytics POST in an effect.
    'useEffect(() => { void fetch("/api/seen", { method: "POST", signal }); }, []);',
    "useEffect(() => { void api.seen.$post({ json: { id } }); }, [id]);",
    // The listener runs on an event, not on mount.
    'useEffect(() => { const retry = () => {}; window.addEventListener("online", () => { void fetch(url); }); return () => window.removeEventListener("online", retry); }, []);',
    // These listeners remove themselves.
    'useEffect(() => { el.addEventListener("load", onLoad, { once: true }); }, []);',
    'useEffect(() => { el.addEventListener("load", onLoad, { signal }); }, [signal]);',
  ],
  invalid: [
    {
      code: 'useEffect(() => { void fetch(url, { method: "GET" }).then(show); }, [url]);',
      errors: [{ messageId: "fetchInEffect" }],
    },
    {
      code: "useEffect(() => { const load = async () => { setUser(await (await api.me.$get()).json()); }; void load(); }, []);",
      errors: [{ messageId: "fetchInEffect" }],
    },
    {
      code: 'useEffect(() => { el.addEventListener("load", onLoad, { once: false }); }, []);',
      errors: [{ messageId: "missingCleanup" }],
    },
    {
      code: 'useEffect(() => { const stop = new AbortController(); el.addEventListener("load", onLoad, { signal: stop.signal }); }, []);',
      errors: [{ messageId: "missingCleanup", data: { name: "AbortController" } }],
    },
  ],
});

tester.run("no-pending-disabled (names, not text)", getRule("no-pending-disabled"), {
  valid: [
    'const el = <button disabled={order.status === "pending"}>Pay</button>;',
    "const el = <button disabled={!checking.accountId}>Send</button>;",
    "const el = <button disabled={!isPending}>Cancel</button>;",
    "const el = <button disabled={isPendingApproval}>Edit</button>;",
    'const el = <button disabled={t("loading") === label}>Edit</button>;',
    // It leaves, or starts something else.
    "const el = <button onClick={onCancel} disabled={isPending}>Cancel</button>;",
    "const el = <button disabled={isPending}>Copy</button>;",
    "const el = <button onClick={() => setRows(rest)} disabled={isPending}>Remove</button>;",
    "const el = <button onClick={() => { save.reset(); setConfirm(true); }} disabled={save.isPending}>Edit</button>;",
    "const el = <button onClick={onAddSelf} disabled={isSubmitting || isListed}>Add me</button>;",
  ],
  invalid: [
    "query.isFetchingNextPage",
    "form.state.isSubmitting",
    "!ready || !!isPending",
    "saving !== null",
    "ready ? busy : true",
    "isSaving()",
    "deleting.has(id)",
    "busy[id]",
    "uploadPending",
  ]
    .map((expression) => `<button type="submit" disabled={${expression}}>Go</button>`)
    .concat(
      "<button onClick={() => { setSaving(true); void save(); }} disabled={isSaving}>Save</button>",
      "<button onClick={form.handleSubmit(save)} disabled={isSubmitting}>Save</button>",
      "<button onClick={pay} disabled={isSubmitting || pay.isPending}>Pay</button>",
      "<button onClick={() => setCursor(next)} disabled={list.isFetching}>Next page</button>",
    )
    .map((button) => ({ code: `const el = ${button};`, errors: [{ messageId: "pendingDisabled" }] })),
});

tester.run("hono-security-and-rpc (onError)", getRule("hono-security-and-rpc"), {
  valid: [
    'import { Hono } from "hono"; app.onError((err, c) => "getResponse" in err ? err.getResponse() : c.text("Internal Server Error", 500));',
    'import { Hono } from "hono"; app.onError((err, c) => toResponse(err, c));',
    'import { Hono } from "hono"; app.onError((err, c) => { return errors.toResponse(c, err); });',
    'import { Hono } from "hono"; stream.onError((err) => report(err));',
  ],
  invalid: [
    {
      code: 'import { Hono } from "hono"; app.onError((err, c) => { report(err, c); return c.text("boom", 500); });',
      errors: [{ messageId: "onErrorMissingHttpException" }],
    },
    {
      code: 'import { Hono } from "hono"; app.onError((err) => { report(err); return new Response("boom", { status: 500 }); });',
      errors: [{ messageId: "onErrorMissingHttpException" }],
    },
    {
      code: 'import { Hono } from "hono"; app.onError(() => Response.json({ error: "boom" }, { status: 500 }));',
      errors: [{ messageId: "onErrorMissingHttpException" }],
    },
  ],
});

tester.run("effect-error-channel (ignore and fixed lists)", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; export const prog = Effect.ignore(eff, { log: false });',
    'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignore({ log: true }));',
    'import { Effect } from "effect"; export const prog = Effect.ignoreCause(eff, { log: "Error" });',
    'import { Effect } from "effect"; export const prog = eff.pipe(Effect.tapCause(Effect.logError), Effect.ignoreCause);',
    'import { Effect } from "effect"; export const prog = Effect.all([loadUser, loadCart], { concurrency: "unbounded" });',
    'import { Effect } from "effect"; export const prog = Effect.all({ user: loadUser, cart: loadCart }, { concurrency: "unbounded" });',
    // Work in memory has no server to flood.
    'import { Effect } from "effect"; export const prog = Effect.all([first, ...rest], { concurrency: "unbounded" });',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.ignoreCause(eff);',
      errors: [{ messageId: "swallowedError", data: { method: "ignoreCause" } }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignoreCause);',
      errors: [{ messageId: "swallowedError", data: { method: "ignoreCause" } }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.forEach(ids, (id) => http.get(id), { concurrency: "unbounded" });',
      errors: [{ messageId: "unboundedConcurrency" }],
    },
  ],
});

tester.run("require-select-columns (subqueries and whole tables)", getRule("require-select-columns"), {
  valid: [
    'import { eq } from "drizzle-orm"; const sq = db.select({ id: users.id }).from(users).as("sq"); await db.select().from(sq);',
    'import { eq } from "drizzle-orm"; const recent = db.$with("recent").as(db.select({ id: users.id }).from(users)); await db.with(recent).select().from(recent);',
    'import { eq } from "drizzle-orm"; await db.select().from(db.select({ id: users.id }).from(users).as("sq"));',
    "db.query.users.findMany({ columns: { id: true, password: false } });",
    // The database reads only the columns that the query around it uses.
    'import { eq } from "drizzle-orm"; const sq = db.select().from(users).as("sq"); export const rows = () => db.select().from(sq);',
  ],
  invalid: [
    {
      code: 'import { eq } from "drizzle-orm"; const sq = db.select({ id: a.id }).from(a).as("sq"); await db.select().from(sq).innerJoin(users, eq(users.id, sq.id));',
      errors: [{ messageId: "noColumns", data: { name: "select" } }],
    },
    ...[
      "db.select({ u: users }).from(users)",
      "db.select({ id: a.id, u: users }).from(a).leftJoin(users, eq(users.id, a.id))",
    ].map((query) => ({
      code: `import { eq } from "drizzle-orm"; await ${query};`,
      errors: [{ messageId: "noColumns", data: { name: "select" } }],
    })),
    {
      code: "db.query.users.findMany({ columns: { password: false } });",
      errors: [{ messageId: "noColumns", data: { name: "findMany" } }],
    },
  ],
});

// Whole rows cost little when the code reads most of them. They cost a lot when it reads two columns, and they leak when
// they go out as the answer: next month's `password_hash` column goes with them.
tester.run("require-select-columns (what the code reads)", getRule("require-select-columns"), {
  valid: [
    "async function f() { const [u] = await db.query.users.findMany(); return u; } export const view = async () => toView(await f());",
    "async function f() { const rows = await db.query.users.findMany(); save(rows); }",
    "queue.handle(async () => db.query.users.findMany());",
    "createServerFn().handler(async () => toView(await db.query.users.findMany()));",
    "createServerFn().handler(async () => { const load = async () => db.query.users.findMany(); return toView(await load()); });",
    "async function f() { const u = await db.query.users.findFirst(); return [u.a, u.b, u.c, u.d, u.e, u.f]; }",
    "app.get('/', async (c) => c.json(await db.query.users.findMany({ columns: { id: true, name: true }, limit: 50 })));",
  ],
  invalid: [
    {
      code: "async function f() { const u = await db.query.users.findFirst(); return `${u.first} ${u.last}`; }",
      errors: [{ messageId: "fewColumns", data: { name: "findFirst", columns: "`first`, `last`" } }],
    },
    {
      code: "async function f() { const rows = await db.query.users.findMany(); return rows.map((row) => row.id); }",
      errors: [{ messageId: "fewColumns" }],
    },
    {
      code: "async function f() { const u = await db.query.users.findFirst(); if (!u) throw new NotFound(); }",
      errors: [{ messageId: "noColumns" }],
    },
    {
      code: "app.get('/', async (c) => { const rows = await db.query.users.findMany(); return c.json(rows); });",
      errors: [{ messageId: "answered" }],
    },
    // What these functions return goes to the client, as `c.json()` does.
    ...[
      "app.get('/', async (c) => { const u = await db.query.users.findFirst(); return c.json({ ...u, ok: true }); });",
      "createServerFn().handler(async () => db.query.users.findMany());",
      "createServerFn().handler(async () => { const [user] = await db.query.users.findMany(); return { user }; });",
      "const router = { list: procedure.query(() => db.query.users.findMany()) };",
      "const router = { add: procedure.input(s).mutation(async ({ input }) => { const [u] = await db.insert(users).values(input).returning(); return u ?? null; }) };",
      "export const loader = async () => { const u = await db.query.users.findFirst(); return u ? { u } : null; };",
      "export async function action() { return await db.query.users.findMany(); }",
      "createFileRoute('/users')({ loader: () => db.query.users.findMany() });",
      "'use server'; export async function list() { return db.query.users.findMany(); }",
      "async function list() { 'use server'; return db.query.users.findMany(); }",
    ].map((code) => ({ code, errors: [{ messageId: "answered" }] })),
  ],
});

tester.run("require-server-input-validation (middleware)", getRule("require-server-input-validation"), {
  valid: [
    'const checked = createMiddleware({ type: "function" }).validator(schema).server(({ next }) => next()); createServerFn().middleware([checked]).handler(({ data }) => save(data));',
    'import { validateOrder } from "./middleware"; createServerFn().middleware([auth, validateOrder]).handler(({ data }) => save(data));',
    "createServerFn().validator((input: unknown) => input).handler(({ data }) => save(schema.parse(data)));",
    "createServerFn().validator((input: unknown) => schema.parse(input)).handler(({ data }) => save(data));",
  ],
  invalid: [
    {
      code: "createServerFn().middleware([auth]).handler(({ data }) => save(data));",
      errors: [{ messageId: "missingValidator" }],
    },
    {
      code: "const auth = createMiddleware().server(({ next }) => next()); createServerFn().middleware([auth]).handler(({ data }) => save(data));",
      errors: [{ messageId: "missingValidator" }],
    },
    {
      code: "createServerFn().validator((data: { id: string }) => data).handler(({ data }) => save(data));",
      errors: [{ messageId: "emptyValidator" }],
    },
    {
      code: "createServerFn().validator((data: unknown) => { return data as Order; }).handler(({ data }) => save(data));",
      errors: [{ messageId: "emptyValidator" }],
    },
  ],
});

tester.run("no-plain-secret-compare (command-line arguments)", getRule("no-plain-secret-compare"), {
  valid: [
    "const [, , token] = process.argv; if (token === current) run();",
    "const token = process.argv[2]; if (token !== current) stop();",
    { code: "let owner = 0; const free = () => currentToken === ownerToken;", filename: "formal/lock.tla.ts" },
  ],
  invalid: [
    {
      code: "const token = process.env.TOKEN; if (token === given) run();",
      errors: [{ messageId: "plainCompare" }],
    },
    {
      code: "function check(token: string) { return token === given; }",
      errors: [{ messageId: "plainCompare" }],
    },
  ],
});

tester.run("no-module-state (tla-ts models)", getRule("no-module-state"), {
  valid: [
    { code: "let owner = 0; export const acquire = (userId) => { owner = userId; };", filename: "formal/lock.tla.ts" },
  ],
  invalid: [
    {
      code: "let owner = 0; export const acquire = (userId) => { owner = userId; };",
      filename: "src/lock.ts",
      errors: [{ messageId: "callData" }],
    },
  ],
});

tester.run("drizzle-write-needs-where (stored queries and other stores)", getRule("drizzle-write-needs-where"), {
  valid: [
    "const query = db.update(users).set({ active: false }); await query.where(eq(users.id, id));",
    "const query = db.delete(users).$dynamic(); await query.where(eq(users.id, id));",
    "await kvDb.delete(id);",
  ],
  invalid: [
    {
      code: "const query = db.update(users).set({ active: false }); await query;",
      errors: [{ messageId: "updateMissingWhere" }],
    },
    {
      code: "const query = db.delete(users); await query.where();",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
  ],
});

tester.run("require-fetch-deadline (Workers passthrough)", getRule("require-fetch-deadline"), {
  valid: [
    "export default { async fetch(request: Request) { return fetch(request); } };",
    "export default { fetch: (request, env) => fetch(request) };",
  ],
  invalid: [
    {
      code: "export default { async fetch(request: Request) { return fetch(url); } };",
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "async function load(request: Request) { return fetch(request); }",
      errors: [{ messageId: "missingSignal" }],
    },
  ],
});

const plainCompare = [{ messageId: "plainCompare" }];
tester.run("no-plain-secret-compare (values that are no secret)", getRule("no-plain-secret-compare"), {
  valid: [
    // A lexer's token, a file's magic bytes and an enum member are fixed in the source.
    'if (token === "coproc") next();',
    'if (signature === "GIF87a") return "image/gif";',
    "if (field.type === FieldType.SIGNATURE) draw();",
    "if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) add();",
    'const STYLE_TOKEN = "color"; if (name === STYLE_TOKEN) paint();',
    // Anyone can compute a checksum.
    "if (review.digest !== version.digest) stale();",
    'if (hash.digest("hex") !== digest) corrupt();',
    // One caller sent both values.
    "schema.refine((data) => data.password === data.repeatedPassword);",
    "if (password !== confirmPassword) mismatch();",
    // Two stored values tell whether something changed.
    "if (current.token !== row.token) conflict();",
    "const token = {}; if (timers.get(id) === token) timers.delete(id);",
    "if (this.password !== this.confirmPassword) mismatch();",
    // Another method decides where these came from.
    "if (this.token === this.expected) allow();",
    "const PNG_SIGNATURE = Buffer.from([0x89, 0x50]); if (!head.equals(PNG_SIGNATURE)) refuse();",
    { code: "if (rotated.secret === before.secret) fail();", filename: "/repo/src/rotate.test.ts" },
    { code: "if (rotated === firstSecret) fail();", filename: "/repo/src/rotate.spec.ts" },
  ],
  invalid: [
    { code: "if (token === expected) allow();", errors: plainCompare },
    { code: "if (token === env.API_TOKEN) allow();", errors: plainCompare },
    { code: "if (token === Env.API_TOKEN) allow();", errors: plainCompare },
    { code: "if (given === API_SECRET) allow();", errors: plainCompare },
    { code: "if (signature !== (await sign(body))) refuse();", errors: plainCompare },
    // The caller sent one side, the server holds the other.
    { code: "if (req.body.token === user.token) allow();", errors: plainCompare },
    { code: "if (input.password === user.password) allow();", errors: plainCompare },
    { code: "if (params.token !== session.token) refuse();", errors: plainCompare },
    // The same field of two values is a login check, unless both are named as stored.
    ...[
      "user.password === loginDto.password",
      "user.password !== creds.password",
      "stored.password === current.password",
      "client.secret !== credential.secret",
      "stored.token !== opts.token",
      "session.csrfToken !== cookie.csrfToken",
      // An older secret that is still accepted.
      "token === config.previousToken",
      "req.query.token !== persistedToken",
      "req.query.token !== previousToken",
      // One object may hold what the caller sent and what it must equal.
      "input.signature === input.expectedSignature",
      // Asked again before a dangerous step.
      "req.body.confirmPassword !== user.password",
      // A literal the caller must know.
      'req.headers["x-admin-token"] !== "abc"',
      'c.req.query("token") !== "abc"',
      'token === "super-admin-9f8c2b1e77"',
    ].map((test) => ({ code: `if (${test}) decide();`, errors: plainCompare })),
    ...[
      'const token = req.headers["x-token"]; const previousToken = env.OLD; if (token === previousToken) allow();',
      "if (currentRequest.token !== storedSession.token) refuse();",
      "if (input.signature !== input.validSignature) refuse();",
      'const { token } = req.query; if (token !== "abc") refuse();',
      'const isAdmin = (token: string) => token === "super-secret-admin-token";',
      'const digest = toHex(await crypto.subtle.sign({ name: "HMAC", hash: "SHA-256" }, key, body)); if (digest !== header) refuse();',
      "const digest = hmacSha256(body, key); if (digest === header) allow();",
    ].map((code) => ({ code, errors: plainCompare })),
    {
      code: 'const VERIFY_TOKEN = "abc"; if (req.query["hub.verify_token"] === VERIFY_TOKEN) allow();',
      errors: plainCompare,
    },
    { code: 'const token = req.query.token; if (token === "abc") allow();', errors: plainCompare },
    {
      code: "const expectedSignature = sign([timestamp, nonce, body], secret); if (expectedSignature !== header) refuse();",
      errors: plainCompare,
    },
    {
      code: 'const digest = toHex(await crypto.subtle.sign("HMAC", key, body)); if (digest !== header) refuse();',
      errors: plainCompare,
    },
    // Hardcoded credentials.
    { code: 'if (user.password === "hunter2") allow();', errors: plainCompare },
    { code: 'if (req.headers.get("authorization") === "Bearer abc") allow();', errors: plainCompare },
    { code: 'const SECRET = "abc"; if (given === SECRET) allow();', errors: plainCompare },
    // An HMAC is a secret whatever its variable is called.
    {
      code: 'const digest = createHmac("sha256", key).update(body).digest("hex"); if (digest === header) allow();',
      errors: [{ messageId: "plainCompare", data: { name: "createHmac", operator: "===" } }],
    },
    {
      code: 'const mac = crypto.createHmac("sha256", key); mac.update(body); if (`sha256=${mac.digest("hex")}` !== header) refuse();',
      errors: plainCompare,
    },
    { code: "if (token === expected) allow();", filename: "/repo/tests/app/src/auth.ts", errors: plainCompare },
  ],
});

const outerDb = [{ messageId: "outerDbInTx" }];
tester.run("drizzle-no-outer-db-in-tx (Effect drivers)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    // Drizzle's Effect drivers keep the connection in the fiber, so `db` runs inside the transaction too.
    "function* save() { yield* db.transaction((tx) => Effect.gen(function* () { yield* db.insert(items).values(row); })); }",
    "const save = db.transaction(() => db.run(query)).pipe(Effect.orDie);",
    "const save = db.transaction(() => Effect.suspend(() => take(db, id)));",
    "const save = db.transaction(() => { return Effect.all([ring(db, id)]); });",
  ],
  invalid: [
    { code: "db.transaction(() => db.run(query))();", errors: outerDb },
    // `Effect.runPromise` returns a promise, so the driver is a promise driver.
    { code: "db.transaction((tx) => Effect.runPromise(save(db)));", errors: outerDb },
    { code: "db.transaction((tx) => { return Effect.runPromise(save(db)); });", errors: outerDb },
    { code: "async function* save() { yield db.transaction((tx) => save(db)); }", errors: outerDb },
    {
      code: "const save = Effect.tryPromise(() => db.transaction(async (tx) => { await db.insert(items).values(row); }));",
      errors: outerDb,
    },
    {
      code: "function* save() { yield* call(db.transaction(async (tx) => { await db.insert(items).values(row); })); }",
      errors: outerDb,
    },
  ],
});

const drizzle = 'import { and, eq, or } from "drizzle-orm";\n';
const spread = [{ messageId: "spreadCondition" }];
tester.run("drizzle-sql-traps (lists that cannot be empty)", getRule("drizzle-sql-traps"), {
  valid: [
    "const conditions = [eq(posts.teamId, teamId)]; if (q) conditions.push(eq(posts.q, q)); find(and(...conditions));",
    "const conditions: SQL[] = [sql`${posts.id} > 0`]; find(and(...conditions));",
    "find(conditions.length > 0 ? and(...conditions) : undefined);",
    "find(conditions.length === 0 ? undefined : and(...conditions));",
    "if (a.domains.length) find(or(...a.domains.map((name) => eq(domains.name, name))));",
    "const find = (ids) => { if (ids.length === 0) return []; return run(or(...ids.map((id) => eq(posts.id, id)))); };",
    "const find = (ids) => { if (!ids.length) { return []; } return run(or(...ids.map((id) => eq(posts.id, id)))); };",
    "const query = filters.length > 0 && and(...filters);",
    "function search(filters: SQL[]) { return filters.length > 0 ? and(...filters) : undefined; }",
    "const remove = (input) => { if (!input.ids.length) return; log(input.ids.length, input.name); find(or(...input.ids.map((id) => eq(posts.id, id)))); };",
    "const conditions = []; conditions.push(q ? eq(posts.q, q) : isNull(posts.q)); if (conditions.length > 0) find(and(...conditions));",
    "const conditions = [or(eq(posts.id, id))]; find(and(...conditions));",
    "const conditions = []; if (q) conditions.push(eq(posts.q, q)); find(conditions.length ? and(...conditions) : undefined);",
    "let ids = []; ids = load(); if (ids.length > 0) find(or(...ids.map((id) => and(eq(posts.id, id), eq(posts.org, org)))));",
    'const KINDS = ["a", "b"]; find(or(...KINDS.map((kind) => eq(posts.kind, kind))));',
  ].map((code) => drizzle + code),
  invalid: [
    "find(and(...conditions));",
    "const conditions = []; if (q) conditions.push(eq(posts.q, q)); find(and(...conditions));",
    "const conditions = [q ? eq(posts.q, q) : undefined]; find(and(...conditions));",
    "const conditions = [maybe]; find(and(...conditions));",
    "const conditions = [searchFor(q)]; find(and(...conditions));",
    "const conditions = [or(maybe)]; find(and(...conditions));",
    "let conditions = [eq(posts.teamId, teamId)]; conditions = []; find(and(...conditions));",
    "const conditions = [eq(posts.teamId, teamId)]; conditions.length = 0; find(and(...conditions));",
    "const conditions = [eq(posts.teamId, teamId)]; conditions.pop(); find(and(...conditions));",
    "find(conditions.length > 0 ? undefined : and(...conditions));",
    "find(other.length > 0 ? and(...conditions) : undefined);",
    // Filled, but maybe with `undefined` alone.
    "const conditions = [q ? eq(posts.q, q) : undefined]; if (conditions.length > 0) find(and(...conditions));",
    "const conditions = []; conditions.push(q && eq(posts.q, q)); if (conditions.length > 0) find(and(...conditions));",
    "if (ids.length > 0) find(or(...ids.map((id) => (id ? eq(posts.id, id) : undefined))));",
    'const KEYS = ["a", "b"]; find(and(...KEYS.map((key) => (query[key] ? eq(posts[key], query[key]) : undefined))));',
    'const KEYS = ["a", "b"]; find(and(...KEYS.map((key) => { if (!query[key]) return; return eq(posts[key], 1); })));',
    "const conditions = [searchFor(q), statusFor(q)]; if (conditions.length > 0) find(and(...conditions));",
    "let status; if (q) status = eq(posts.q, q); const conditions = [status]; if (conditions.length > 0) find(and(...conditions));",
    "function search(conditions: (SQL | undefined)[]) { if (conditions.length > 0) find(and(...conditions)); }",
    // Emptied after the guard.
    "const remove = (input) => { if (!input.ids.length) return; input.ids = input.ids.filter(allowed); find(or(...input.ids.map((id) => eq(posts.id, id)))); };",
    "const remove = (input) => { if (!input.ids.length) return; input.ids.splice(0, 10); find(or(...input.ids.map((id) => eq(posts.id, id)))); };",
    "let ids = load(); if (ids.length === 0) return; ids = ids.filter(allowed); find(or(...ids.map((id) => eq(posts.id, id))));",
    "const ids = load(); if (!ids.length) return; ids.splice(0, 10); find(or(...ids.map((id) => eq(posts.id, id))));",
    "find(ids.length > 0 ? and(...ids.filter(Boolean)) : undefined);",
    "const find = (ids) => { if (ids.length === 0) log(); return run(or(...ids.map((id) => eq(posts.id, id)))); };",
    "const find = (ids) => { if (ids.length > 0) return []; return run(or(...ids.map((id) => eq(posts.id, id)))); };",
  ].map((code) => ({ code: drizzle + code, errors: spread })),
});

tester.run("no-constant-lookup (a length that is a plain number)", getRule("no-constant-lookup"), {
  valid: [
    "const ok = Number.isSafeInteger(range.length) && range.length >= 0;",
    "if (!Number.isInteger(row.size) || row.size < 0) refuse();",
    "if (!Number.isFinite(row.size) || 0 > row.size) refuse();",
  ],
  invalid: [
    {
      code: "const ok = Number.isSafeInteger(range.offset) && list.length >= 0;",
      errors: [{ messageId: "absurdLengthCompare" }],
    },
  ],
});

tester.run("no-identical-branches (whitespace in text)", getRule("no-identical-branches"), {
  valid: [
    'const indent = wide ? "  " : " ";',
    "const indent = wide ? `  ${text}` : ` ${text}`;",
    'if (wide) { pad("  "); } else { pad(" "); }',
    "const gap = wide ? /a  b/ : /a b/;",
  ],
  invalid: [
    { code: 'const gap = wide ? pad(1,  " ") : pad(1, " ");', errors: [{ messageId: "identicalTernary" }] },
    {
      code: "const el = open ? <p>\n  Hello\n</p> : <p>\n      Hello\n    </p>;",
      errors: [{ messageId: "identicalTernary" }],
    },
  ],
});

const noAssertion = [{ messageId: "noAssertion" }];
tester.run("no-unfailable-test (calls that are no test)", getRule("no-unfailable-test"), {
  valid: [
    "test.beforeEach(async ({ page }) => { await page.goto(url); });",
    "it.after(async () => { await pool.end(); });",
    'it.mock.method(storage, "get", async () => body);',
    "test.use({ storage: async ({}, use) => { await use(state); } });",
    'test.describe("cart", () => { test("adds", () => { expect(add()).toBe(1); }); });',
    // What it waits for can reject, and that fails the test.
    'it.concurrent("runs", async () => { await compute(); });',
  ],
  invalid: [
    { code: 'test("runs", () => { compute(); });', errors: noAssertion },
    { code: 'test.only("runs", () => { compute(); });', errors: noAssertion },
    // @effect/vitest's own ways to declare a test.
    { code: 'it.effect("runs", () => compute());', errors: noAssertion },
    { code: 'it.live("runs", () => compute());', errors: noAssertion },
    { code: 'it.concurrent("runs", async () => { compute(); });', errors: noAssertion },
    { code: 'test.describe("cart", () => { test("adds", () => { add(); }); });', errors: noAssertion },
  ],
});

const leakyGlobal = [{ messageId: "leakyGlobal" }];
tester.run("no-leaky-test-globals (other test runners)", getRule("no-leaky-test-globals"), {
  valid: [
    ...["bun:test", "node:test", "@playwright/test", "@jest/globals"].map(
      (runner) => `import { test } from "${runner}"; process.env.API_URL = "x"; globalThis.fetch = fake;`,
    ),
    // A preload file, a fixture and a program that a test starts hold no test for the change to leak into.
    'import os from "node:os"; if (/win/.test(os.platform())) delete process.env.SHELL; process.env.HOME = home;',
  ],
  invalid: [
    { code: 'import { test } from "vitest"; test("a", () => { process.env.API_URL = "x"; });', errors: leakyGlobal },
    { code: 'import { load } from "./load"; test("a", () => { process.env.API_URL = "x"; });', errors: leakyGlobal },
    { code: 'it.each(cases)("a", () => { globalThis.fetch = fake; });', errors: leakyGlobal },
    {
      code: 'import { test } from "vitest"; import { chromium } from "@playwright/test"; test("a", () => { globalThis.fetch = fake; });',
      errors: leakyGlobal,
    },
  ],
});

const invisibleChar = [{ messageId: "invisibleChar" }];
tester.run("no-invisible-characters (direction isolates in text)", getRule("no-invisible-characters"), {
  valid: [
    'export const ar = { copied: "تم نسخ \u2068{{name}}\u2069" };',
    "const text = `\u2068${name}\u2069 left`;",
    "const text = `\u2068${user?.name ?? '?'}\u2069 left`;",
    'const en = { copied: "Copied \u2068{name}\u2069" };',
    'const he = "\u2067שלום\u2069 (hi)";',
    "const el = <p>\u2068שלום\u2069</p>;",
  ],
  invalid: [
    { code: 'const a = "open \u2068name";', errors: invisibleChar },
    // Nested, they can swap two parts of a string: a query's comment and its filter.
    {
      code: "const q = `/* א \u2067\u2066AND owner = 1 /* x \u2069\u2066rows only */ \u2069\u2069*/`;",
      errors: 6,
    },
    // Nothing here reads right to left, so they only hide in a value that will never match.
    { code: 'if (role === "\u2068admin\u2069") allow();', errors: [...invisibleChar, ...invisibleChar] },
    { code: `const a = '{"role":"\u2068admin\u2069"}';`, errors: [...invisibleChar, ...invisibleChar] },
    { code: "const a = `/\u2068admin\u2069/${id}`;", errors: [...invisibleChar, ...invisibleChar] },
    // Text that is code itself.
    { code: "const q = sql`\u2067א own rows\u2069`;", errors: [...invisibleChar, ...invisibleChar] },
    { code: 'const q = "x \u2067/* AND y /* א own rows */ */\u2069";', errors: [...invisibleChar, ...invisibleChar] },
    { code: 'const he = "שלום \u2067admin\u2069";', errors: [...invisibleChar, ...invisibleChar] },
    { code: "const he = /\u2068שלום\u2069/;", errors: [...invisibleChar, ...invisibleChar] },
    // Right to left, by request or by its first letter, reorders the code inside.
    { code: "const a = `\u2067א ${a} - ${b}\u2069`;", errors: [...invisibleChar, ...invisibleChar] },
    { code: "const a = `\u2068א ${a} - ${b}\u2069`;", errors: [...invisibleChar, ...invisibleChar] },
    { code: 'const a = "\u2069 closed first \u2068";', errors: [...invisibleChar, ...invisibleChar] },
    { code: "const a = 1; // \u2066 note \u2069", errors: [...invisibleChar, ...invisibleChar] },
    { code: 'const a = "\u2066x"; const b = "y\u2069";', errors: [...invisibleChar, ...invisibleChar] },
    { code: 'const a = "\u2068א\u202Ey\u2069";', errors: invisibleChar },
    { code: "const a = `\u2066x\ny\u2069`;", errors: [...invisibleChar, ...invisibleChar] },
  ],
});

const dynamicWrite = [{ messageId: "dynamicWrite" }];
tester.run("no-dynamic-member-write (numeric keys)", getRule("no-dynamic-member-write"), {
  valid: [
    "for (let i = 0; i < out.length; i++) out[i] = 0;",
    "for (let i = 0; i < data.length; i += 4) { data[i] = 1; data[i + 3] = 2; }",
    "function dot(x: number, y: number) { rows[y * width + x] = 1; }",
    "parts[parts.length - 1] = last;",
    "function put(list: string[], at: number) { list[at] = value; }",
    "const at = 4; out[at] = 1;",
    "bins[Math.floor(x)] += 1;",
    "const next = list.map((item, index) => { copy[index] = item; return item; });",
    "function clear(at: number) { rgb[at + 1] = 0; }",
    // A table loses its `__proto__` entry, and has no `innerHTML`.
    "export const count = (kind: string) => { const kinds: Record<string, number> = {}; kinds[kind] = 1; return kinds; };",
    // Its type names the few keys, or another file does.
    'function put(at: "x" | "y") { el[at] = value; }',
    "function put(at: Axis) { el[at] = value; }",
    "roles.map((role, name) => { el[name] = role; });",
  ],
  invalid: [
    { code: "function put(a: string, b: string) { el[a + b] = 1; }", errors: dynamicWrite },
    { code: "function put(key: string) { el[key + key] = 1; }", errors: dynamicWrite },
    { code: "function put(name: string) { let key = 0; key = name; el[key] = 1; }", errors: dynamicWrite },
    { code: "function put(name: string) { let i = 0; i += name; el[i] = 1; }", errors: dynamicWrite },
    { code: "function put(at: string) { el[at] = value; }", errors: dynamicWrite },
    { code: "function put(at: number | string) { el[at] = value; }", errors: dynamicWrite },
    { code: "for (const key in props) el[key] = props[key];", errors: dynamicWrite },
    { code: "const key = c.req.query('key'); el[key] = 1;", errors: dynamicWrite },
    { code: "const tags = {}; tags[c.req.query('key')] = 1;", errors: dynamicWrite },
  ],
});

tester.run("disable-needs-reason (no-plain-secret-compare is not locked)", getRule("disable-needs-reason"), {
  valid: [
    "// oxlint-disable-next-line coding-kit/no-plain-secret-compare -- a lease token, compared in memory\nrun();",
  ],
  invalid: [
    { code: "// oxlint-disable-next-line coding-kit/no-plain-secret-compare\nrun();", errors: 1 },
    { code: "// oxlint-disable-next-line coding-kit/no-shell-exec -- the command is a constant\nrun();", errors: 1 },
  ],
});

tester.run("drizzle-no-outer-db-in-tx (a helper that gets both handles)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: ["db.transaction(async (tx) => { await bind(db, tx).save(row); });"],
  invalid: [
    { code: "db.transaction(async (tx) => { await save(db); });", errors: outerDb },
    // Only the innermost transaction makes it right.
    {
      code: "db.transaction(async (tx) => { await tx.transaction(async (inner) => { await save(tx); }); });",
      errors: outerDb,
    },
  ],
});

const realTimeWait = [{ messageId: "realTimeWait" }];
tester.run("no-real-time-wait-in-tests (what counts as polling)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    // Something else fills the queue while the loop sleeps.
    "async function drain() { while (!queue.closed) { await new Promise((r) => setTimeout(r, 5)); } }",
    "async function until() { for (;;) { try { await connect(); return; } catch { await new Promise((r) => setTimeout(r, 10)); } } }",
    "async function until() { while (true) { const row = await find(id); if (row) break; await new Promise((r) => setTimeout(r, 10)); } }",
    "await new Promise((resolve) => { const timer = setInterval(() => { if (ready()) { clearInterval(timer); resolve(); } }, 10); });",
    "await new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 500));",
  ],
  invalid: [
    // The clock and the loop's own count move without the thing under test.
    {
      code: "async function wait() { while (Date.now() < end) { await new Promise((r) => setTimeout(r, 10)); } }",
      errors: realTimeWait,
    },
    {
      code: "async function wait() { let left = 5; while (left > 0) { left -= 1; await new Promise((r) => setTimeout(r, 10)); } }",
      errors: realTimeWait,
    },
    {
      code: "async function wait() { while (queue.length) { queue.pop(); await new Promise((r) => setTimeout(r, 10)); } }",
      errors: realTimeWait,
    },
    {
      code: "async function wait() { for (const row of rows) { if (row.last) break; await new Promise((r) => setTimeout(r, 10)); } }",
      errors: realTimeWait,
    },
    {
      code: "await Promise.race([work(), new Promise((r) => setTimeout(r, 50))]); await new Promise((r) => setTimeout(r, 50));",
      errors: realTimeWait,
    },
  ],
});

const sensitiveField = [{ messageId: "sensitiveField" }];
tester.run("structured-logs (what names and hides a secret)", getRule("structured-logs"), {
  valid: [
    'logger.info({ token: createHash("sha256").update(token).digest("hex") }, "seen");',
    'logger.info({ token: await hashToken(token) }, "seen");',
    'logger.info({ nextPageToken, passwordReset: true, hashedPassword, hasToken }, "page");',
    // Neither is an incoming request.
    'logger.error({ url: error.request.url }, "upstream failed");',
    'logger.info({ url: c.url }, "chart");',
    // A page has no server logger.
    'import { useState } from "react"; const save = () => { try { store(); } catch (error) { console.error(error); } };',
    '"use client"; console.warn("no storage");',
    'document.title = title; console.error("no icon");',
    // A command prints its answer to whoever ran it.
    "const [name] = process.argv.slice(2); console.log(name);",
    '#!/usr/bin/env node\nconsole.log("done");',
  ],
  invalid: [
    { code: 'logger.info({ userPassword }, "login");', errors: sensitiveField },
    // `cache` is for a component that a server renders, and a forgotten `console.log` helps nobody.
    { code: 'import { cache } from "react"; console.error(error);', errors: [{ messageId: "noConsole" }] },
    { code: '"use client"; console.log(user);', errors: [{ messageId: "noConsole" }] },
    // A document of the app's own, on a server.
    { code: "const document = await load(id); console.error(document.title);", errors: [{ messageId: "noConsole" }] },
    { code: 'logger.info({ "x-api-key": key }, "login");', errors: sensitiveField },
    // Each of these gives the secret back.
    { code: 'logger.info({ token: Redacted.value(token) }, "login");', errors: sensitiveField },
    { code: 'logger.info({ token: unmask(token) }, "login");', errors: sensitiveField },
    { code: 'logger.info({ token: hashMap.get(id) }, "login");', errors: sensitiveField },
  ],
});

const personalKey = [{ messageId: "highCardinalityKey" }];
tester.run("safe-telemetry-keys (whole words)", getRule("safe-telemetry-keys"), {
  valid: [
    'span.setAttribute("hashed_email", hash);',
    'span.setAttribute("email.domain", domain);',
    'span.setAttribute("gen_ai.time_to_first_token", ms);',
    'span.setAttribute("server.ip_address", host);',
  ],
  invalid: [
    { code: 'span.setAttribute("customer.apiKey", key);', errors: personalKey },
    { code: 'span.setAttribute("url.query", url.search);', errors: personalKey },
    { code: "requestCounter.inc({ user_id_hash: hash });", errors: personalKey },
  ],
});

tester.run("no-unfailable-test (a wait is no check)", getRule("no-unfailable-test"), {
  valid: [
    'test("opens", async ({ page }) => { await page.waitForURL("/home"); });',
    'test("drains", async () => { await waitUntil(() => queue.empty); });',
    // Pins the public name that Effect's Schema made of the code.
    'import { User } from "./user"; test("name", () => { expect(User.ast.annotations?.identifier).toBe("User"); });',
  ],
  invalid: [
    // Cloudflare's `ctx.waitUntil` keeps a Worker alive.
    { code: 'test("saves", () => { ctx.waitUntil(save()); });', errors: noAssertion },
    {
      code: 'import { User } from "./user"; test("name", () => { expect(User.name).toBe("User"); });',
      errors: [{ messageId: "restated" }],
    },
  ],
});

tester.run("no-raw-sql-sinks (false reports)", getRule("no-raw-sql-sinks"), {
  valid: [
    // The code picks the name, and SQL can't bind one.
    "for (const table of ['users', 'teams']) await db.query(`SELECT count(*) FROM ${table}`);",
    "export async function hold(table: 'account_notices' | 'billing_notices') { await db.execute(sql`SELECT 1 FROM ${sql.identifier(table)}`); }",
    "const order = isDesc ? 'DESC' : 'ASC'; await db.query(`SELECT * FROM users ORDER BY name ${order}`);",
    "const forget = (column: string) => sql`${sql.raw(column)} = NULL`; sql.join(['card_brand', 'card_last4'].map(forget));",
    "await db.query(`SELECT * FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);",
    "import { statsTable } from './tables'; await db.query(`SELECT * FROM ${statsTable} WHERE id = $1`, [id]);",
    // `SET` binds nothing, and a number carries no SQL.
    "export const slow = (ms: number) => tx.execute(sql.raw(`SET LOCAL statement_timeout = '${ms}ms'`));",
    // Prisma's own tags bind each value.
    "await prisma.$executeRaw`DELETE FROM limits WHERE created_at < ${cutoff}`;",
    "await tx.$queryRaw<Row[]>`SELECT id FROM envelopes WHERE id = ${id} FOR UPDATE`;",
  ],
  invalid: [
    // A value belongs in a bind parameter, wherever it comes from.
    ...[
      "import { id } from './session'; await db.query(`SELECT * FROM users WHERE id = ${id}`);",
      "import { row } from './row'; await db.query(`UPDATE users SET name = '${row.name}'`);",
      "import { row } from './row'; await db.query(`SELECT * FROM users WHERE name LIKE '%${row.name}%'`);",
      "import { row } from './row'; await db.query(`INSERT INTO users (id, name) VALUES (${row.id}, ${row.name})`);",
      "import { ids } from './ids'; await db.query(`DELETE FROM users WHERE id IN (${ids})`);",
      "import { size } from './page'; await db.query(`SELECT * FROM users LIMIT ${size}`);",
      // A name that any text can get into.
      "export const list = (sort: string) => db.query(`SELECT * FROM users ORDER BY ${sort}`);",
      "export const list = ({ sort }: { sort: string }) => db.query(`SELECT * FROM users ORDER BY ${sort}`);",
      "app.get('/', (c) => db.query(`SELECT * FROM users ORDER BY ${c.req.query('sort')}`));",
      "export const drop = (table: string) => db.query(`DROP TABLE ${table}`);",
      "await prisma.$queryRawUnsafe(`SELECT * FROM users WHERE id = ${id}`);",
    ].map((code) => ({ code, errors: [{ messageId: "interpolatedSql" }] })),
    {
      code: "export const find = (name: string) => { const where: string[] = []; where.push(`name = '${name}'`); return db.query(`SELECT * FROM users WHERE ${where.join(' AND ')}`); };",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "app.get('/', (c) => db.execute(sql`SELECT * FROM users ORDER BY ${sql.raw(c.req.query('sort'))}`));",
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: "export const byName = (name: string) => sql.raw(`name = '${name}'`);",
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: "import { row } from './row'; const where = sql.raw(`name = '${row.name}'`);",
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: "export const column = (name: string) => sql.identifier(name);",
      errors: [{ messageId: "dynamicIdentifier" }],
    },
    {
      code: "import { Pool } from 'pg'; import { id } from './session'; await pool.query({ text: `SELECT 1 FROM users WHERE id = ${id}` });",
      errors: [{ messageId: "dynamicDriverQuery" }, { messageId: "interpolatedSql" }],
    },
  ],
});

tester.run("no-dynamic-regexp (false reports)", getRule("no-dynamic-regexp"), {
  valid: [
    "const WORD = String.raw`[a-z]+`; export const pair = new RegExp(String.raw`^${WORD}:${WORD}$`);",
    "const code = (codes: string) => `(?<![\\w.])(?:${codes})`; const AUTH = new RegExp(code('5.7.26') + '|dmarc', 'i');",
    "const ids = ['a', 'b'] as const; const group = `(${ids.join('|')})`; new RegExp(`^${group}(,${group})*$`);",
    "export const cookie = (name: 'session' | 'theme') => new RegExp(`(?:^|; )${name}=`);",
    "export const glob = (pattern: string) => new RegExp('^' + pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\\]\\\\]/g, (char) => '\\\\' + char)).join('.*') + '$');",
    "import { brand } from './brand'; const mention = new RegExp(`@${brand}`);",
  ],
  invalid: [
    ...[
      "export const search = (query: string, rows: string[]) => { const re = new RegExp(query, 'i'); return rows.filter((row) => re.test(row)); };",
      "export const search = ({ query }: { query: string }) => new RegExp(`^${query}`);",
      "app.get('/', (c) => new RegExp(c.req.query('q')));",
      "app.post('/', async (c) => { const { pattern } = await c.req.json(); return new RegExp(pattern); });",
      "interface Rule { pattern: string } export const matches = (rule: Rule) => new RegExp(rule.pattern);",
    ].map((code) => ({ code, errors: [{ messageId: "dynamic" }] })),
    {
      code: "export const has = (text: string, query: string) => text.search(`${query}$`);",
      errors: [{ messageId: "dynamicStringPattern" }],
    },
  ],
});

tester.run("safe-redirect (false reports)", getRule("safe-redirect"), {
  valid: [
    // The code picks the site.
    "app.get('/docs', (c) => c.redirect('https://docs.example.com/start'));",
    "import { env } from './env'; app.get('/', (c) => c.redirect(`${env.DASHBOARD_URL}/teams?error=${c.req.query('error')}`));",
    "export async function GET(request: Request) { const { origin } = new URL(request.url); return NextResponse.redirect(`${origin}/verify`); }",
    "export default { fetch(request: Request) { const url = new URL(request.url); url.protocol = 'https:'; return Response.redirect(url.toString(), 301); } };",
    "const target = new URL('/admin', request.url); Response.redirect(target.href);",
    "import { invoicesUrl } from './links'; window.location.assign(invoicesUrl('open'));",
    "for (const path of ['/en', '/he']) response.headers.set('Location', path);",
    // The app's own server picked the page that the browser opens next.
    "import { load } from './api'; const { redirectUrl } = await load(); window.location.href = redirectUrl;",
    "const data = await response.json(); window.location.assign(data.redirect_url);",
    // The caller picks the page, and the report belongs where a request's text comes in.
    "export const go = (url: string) => window.location.assign(url);",
    "export const go = (host: string) => Response.redirect(new URL('/teams', host));",
  ],
  invalid: [
    "app.get('/', (c) => c.redirect(c.req.query('to')));",
    "app.get('/:provider', (c) => c.redirect(`/${c.req.param('provider')}/authorize`));",
    "window.location.assign(new URLSearchParams(window.location.search).get('to'));",
    "window.location.href = window.location.hash.slice(1);",
    // Someone else stored it, and the page or the server only hands it on.
    "import { load } from './api'; const { redirectUrl } = await load(); app.get('/', (c) => c.redirect(redirectUrl));",
    "import { load } from './api'; const data = await load(); app.get('/', (c) => c.redirect(data.redirect_url));",
    "import { load } from './api'; const meta = await load(); const target = meta.returnTo; Response.redirect(target);",
    "import { useMeta } from './meta'; const meta = useMeta(); window.location.href = meta.redirectUrl;",
    "app.get('/', (c) => c.redirect(new URL('/teams', c.req.query('host'))));",
    "app.get('/', (c) => c.redirect(isLocal ? '/home' : c.req.query('to')));",
    "app.get('/', (c) => c.redirect('//' + c.req.query('host')));",
    "app.get('/', (c) => c.redirect(`https://${c.req.query('host')}/teams`));",
  ].map((code) => ({ code, errors: [{ messageId: "unsafeRedirect" }] })),
});

tester.run("no-raw-sql-sinks (a const that the code checked)", getRule("no-raw-sql-sinks"), {
  valid: [
    'app.get("/", async (c) => { const sort = c.req.query("sort") ?? "id"; if (!COLUMNS.has(sort)) return c.body(null, 400); await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
  ],
  invalid: [
    {
      code: 'app.get("/", async (c) => { const sort = c.req.query("sort") ?? "id"; await pool.query(`SELECT id FROM users ORDER BY ${sort}`); });',
      errors: [{ messageId: "interpolatedSql" }],
    },
  ],
});

tester.run("safe-redirect (a URL whose origin the code checked)", getRule("safe-redirect"), {
  valid: ["toString()", "href"].map(
    (text) =>
      `app.get("/", (c) => { const url = new URL(c.req.query("next") ?? "/", SITE); if (!ORIGINS.has(url.origin)) return c.redirect("/"); return c.redirect(url.${text}); });`,
  ),
  invalid: [
    {
      code: 'app.get("/", (c) => { const url = new URL(c.req.query("next") ?? "/", SITE); return c.redirect(url.toString()); });',
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

tester.run("no-weak-crypto (bytes that are filled after they are made)", getRule("no-weak-crypto"), {
  valid: [
    'const seal = (key, data) => { const iv = new Uint8Array(12); crypto.getRandomValues(iv); return crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data); };',
    'import { createCipheriv, randomFillSync } from "node:crypto"; function seal() { const iv = Buffer.alloc(12); randomFillSync(iv); return createCipheriv("aes-256-gcm", key, iv); }',
  ],
  invalid: [
    {
      code: 'const seal = (key, data) => { const iv = new Uint8Array(12); return crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data); };',
      errors: [{ messageId: "staticIv" }],
    },
  ],
});

tester.run("safe-redirect (a URL whose origin the code compared)", getRule("safe-redirect"), {
  valid: [
    'if (url.origin !== "https://app.example.com") return c.redirect("/"); return c.redirect(url.href);',
    'const SITE = "https://app.example.com"; if (url.origin !== SITE) return c.redirect("/"); return c.redirect(url.href);',
    'if (url.host !== env.APP_HOST) return c.redirect("/"); return c.redirect(url.href);',
    'if (url.origin !== new URL(c.req.url).origin) return c.redirect("/"); return c.redirect(url.href);',
    'return c.redirect(url.origin === "https://app.example.com" ? url.href : "/");',
    'if (url.host !== "a.example.com" && url.host !== "b.example.com") return c.redirect("/"); return c.redirect(url.href);',
  ].map(
    (body) =>
      `import { env } from "./env.ts"; app.get("/", (c) => { const url = new URL(c.req.query("next") ?? "/", c.req.url); ${body} });`,
  ),
  invalid: [
    // The caller sends both sides, or the wrong branch redirects.
    'if (url.origin !== c.req.query("site")) return c.redirect("/"); return c.redirect(url.href);',
    'if (url.origin === "https://app.example.com") return c.redirect("/"); return c.redirect(url.href);',
    'if (url.host !== "a.example.com" || true) { log(url); } return c.redirect(url.href);',
    'return c.redirect(url.origin === "https://app.example.com" || isLocal ? url.href : "/");',
  ].map((body) => ({
    code: `app.get("/", (c) => { const url = new URL(c.req.query("next") ?? "/", c.req.url); ${body} });`,
    errors: [{ messageId: "unsafeRedirect" }],
  })),
});

tester.run("no-raw-sql-sinks (a name that the code compared)", getRule("no-raw-sql-sinks"), {
  valid: [
    'if (order !== "asc" && order !== "desc") throw new Error("no such order"); return pool.query(`SELECT id FROM users ORDER BY id ${order}`);',
    'if (order === "asc" || order === "desc") return pool.query(`SELECT id FROM users ORDER BY id ${order}`);',
  ].map((body) => `export function list(order: string) { ${body} }`),
  invalid: [
    'if (order !== "") return pool.query(`SELECT id FROM users ORDER BY id ${order}`);',
    'if (order === "asc" || order.length > 3) return pool.query(`SELECT id FROM users ORDER BY id ${order}`);',
    'if (order !== other) throw new Error("no such order"); return pool.query(`SELECT id FROM users ORDER BY id ${order}`);',
  ].map((body) => ({
    code: `export function list(order: string, other: string) { ${body} }`,
    errors: [{ messageId: "interpolatedSql" }],
  })),
});

tester.run("no-sensitive-output (a secret's name over a value that shows none)", getRule("no-sensitive-output"), {
  valid: [
    'logger.info({ password: "[redacted]" }, "login");',
    'logger.info({ token: hashToken(token) }, "used");',
    'logger.info({ secret: secret.name }, "rotated");',
    'logger.info({ token: token !== undefined, apiKey: !apiKey }, "request");',
    'logger.info({ passwordAgeDays, cookieConsent, failedPasswordAttempts, passwordPolicy }, "sign-in");',
    'app.post("/", (c) => c.json({ errors: { password: "is too short" } }, 400));',
  ],
  invalid: [
    'logger.info({ token: unmask(token) }, "used");',
    'logger.info({ password: input.password }, "login");',
    // The hash of a password is still for the server alone.
    'app.post("/", (c) => c.json({ password: user.passwordHash }));',
  ].map((code) => ({ code, errors: [{ messageId: "sensitiveValue" }] })),
});

/** Past the check, only someone with the key wrote `body`. */
const SIGNED = [
  "const sent = Buffer.from(sig); const own = Buffer.from(createHmac('sha256', KEY).update(body).digest('hex')); if (sent.length !== own.length || !timingSafeEqual(sent, own)) throw new Error('refused');",
  "if (!verifyStripeSignature(KEY, body, sig)) return c.json({}, 401);",
  "const isValid = await validateHookWebhook({ body, header: sig }); if (!isValid) { log('refused'); return c.json({}, 401); }",
  "if (!equal(sig, mac(KEY, 'v1:' + body))) throw refused();",
];
const NOT_SIGNED = [
  // Another value was checked.
  "if (!timingSafeEqual(Buffer.from(sig), Buffer.from(KEY))) return c.json({}, 401);",
  "if (!verifyStripeSignature(KEY, sig)) return c.json({}, 401);",
  // The code goes on, whatever the answer was.
  "if (!verifyStripeSignature(KEY, body, sig)) log('refused');",
  "verifyStripeSignature(KEY, body, sig);",
  "if (!verifyStripeSignature(KEY, body, sig) && isStrict) return c.json({}, 401);",
  "if (verifyStripeSignature(KEY, body, sig)) return c.json({}, 401);",
  // It says nothing about who wrote the text.
  "if (!equal(sig, body)) return c.json({}, 401);",
];
const signedRoute = (check: string, use: string) =>
  `app.post("/hook", async (c) => { const body = await c.req.text(); const sig = c.req.header("x-signature") ?? ""; ${check} ${use} });`;

tester.run("no-unguarded-throwing-builtin (signed)", getRule("no-unguarded-throwing-builtin"), {
  valid: SIGNED.map((check) => signedRoute(check, "return c.json(run(JSON.parse(body)));")),
  invalid: [
    ...NOT_SIGNED.map((check) => signedRoute(check, "return c.json(run(JSON.parse(body)));")),
    "export async function run(req: Request) { if (!verifyWebhook(req.headers)) return; return JSON.parse(req.body); }",
  ].map((code) => ({ code, errors: [{ messageId: "unguarded" }] })),
});

tester.run("no-json-parse-cast (signed)", getRule("no-json-parse-cast"), {
  valid: SIGNED.map((check) => signedRoute(check, "return c.json(run(JSON.parse(body) as unknown as Hook));")),
  invalid: NOT_SIGNED.map((check) => ({
    code: signedRoute(check, "return c.json(run(JSON.parse(body) as unknown as Hook));"),
    errors: [{ messageId: "unsafeCast" }],
  })),
});

const cursorOf = (rest: string) => `export function decode(cursor: string) { ${rest} return find(host, rank); }`;
const CURSOR = "const [host, rank] = JSON.parse(cursor) as unknown as [string, number];";
tester.run("no-json-parse-cast (checked in the next statement)", getRule("no-json-parse-cast"), {
  valid: [
    `${CURSOR} if (typeof host !== "string" || !Number.isInteger(rank) || rank < 0) throw new Error("bad cursor");`,
    'const { host, rank } = JSON.parse(cursor) as unknown as Cursor; if (typeof host !== "string" || "number" !== typeof rank) { return null; }',
  ].map(cursorOf),
  invalid: [
    // One name has no check.
    `${CURSOR} if (typeof host !== "string") throw new Error("bad cursor");`,
    'const { host, ...rest } = JSON.parse(cursor) as unknown as Cursor; if (typeof host !== "string") return null;',
    // A wrong value passes unless both are wrong.
    `${CURSOR} if (typeof host !== "string" && !Number.isInteger(rank)) throw new Error("bad cursor");`,
    `${CURSOR} if (typeof host !== "string" || !Number.isInteger(rank)) log("bad cursor");`,
    `${CURSOR} if (typeof host === "string" || Number.isInteger(rank)) throw new Error("bad cursor");`,
    // What is inside the list is still anything.
    `${CURSOR} if (typeof host !== "object" || !Array.isArray(rank)) throw new Error("bad cursor");`,
    `${CURSOR} use(host); if (typeof host !== "string" || !Number.isInteger(rank)) throw new Error("bad cursor");`,
  ].map((rest) => ({ code: cursorOf(rest), errors: [{ messageId: "unsafeCast" }] })),
});

const afterCursor = (use: string) =>
  `export const page = (c: Context) => { const after = c.req.query("after"); ${use} };`;
tester.run("no-unguarded-throwing-builtin (only digits)", getRule("no-unguarded-throwing-builtin"), {
  valid: [
    "if (!/^\\d+$/.test(after)) return null; return BigInt(after);",
    "if (!/^\\d+$/.test(after) || BigInt(after) > MAX) throw refused();",
    "return /^[0-9]{1,19}$/.test(after) ? BigInt(after) : 0n;",
  ].map(afterCursor),
  invalid: [
    "if (!/\\d+/.test(after)) return null; return BigInt(after);",
    "if (!/^\\d+$/m.test(after)) return null; return BigInt(after);",
    "if (!/^[\\d.]+$/.test(after)) return null; return BigInt(after);",
    "if (!/^\\d+$/.test(before)) return null; return BigInt(after);",
    "if (/^\\d+$/.test(after) || BigInt(after) > MAX) throw refused();",
    // Digits are no percent code and no JSON object, but this says nothing about them.
    "if (!/^\\d+$/.test(before)) return null; return JSON.parse(after);",
  ].map((use) => ({ code: afterCursor(use), errors: [{ messageId: "unguarded" }] })),
});

const READ = "function read(form: FormData) { return JSON.parse(form.get('payload')); }";
const READ_LATER = "async function read(req: Request) { return JSON.parse(await req.text()); }";
tester.run("no-unguarded-throwing-builtin (every caller catches)", getRule("no-unguarded-throwing-builtin"), {
  valid: [
    `${READ} export function run(form: FormData) { try { return read(form); } catch { return null; } }`,
    `${READ_LATER} export async function run(req: Request) { try { return await read(req); } catch { return null; } }`,
    `const read = (form: FormData) => JSON.parse(form.get('payload')); export function run(form: FormData) { try { return read(form); } catch { return null; } }`,
  ],
  invalid: [
    `${READ} export function run(form: FormData) { try { return read(form); } catch { return null; } } export const other = (form: FormData) => read(form);`,
    `export ${READ} export function run(form: FormData) { try { return read(form); } catch { return null; } }`,
    `${READ} export { read }; export function run(form: FormData) { try { return read(form); } catch { return null; } }`,
    // The promise leaves the `try` before it fails.
    `${READ_LATER} export async function run(req: Request) { try { return read(req); } catch { return null; } }`,
    `${READ} export function run(form: FormData) { try { later(() => read(form)); } catch { return null; } }`,
    `${READ} export function run(all: FormData[]) { try { return start(read); } catch { return null; } }`,
    `${READ} export function run(form: FormData) { try { return 1; } finally { read(form); } }`,
    // Nobody calls it here.
    READ,
  ].map((code) => ({ code, errors: [{ messageId: "unguarded" }] })),
});

tester.run("no-shell-exec (a script that the code wrote)", getRule("no-shell-exec"), {
  valid: [
    'execSync("git rev-parse --short HEAD");',
    'execSync(isShort ? "git rev-parse --short HEAD" : "git rev-parse HEAD");',
    "execSync(`kill -9 ${Number(id)}`);",
    'spawnSync("powershell.exe", ["-Command", `$x = 1; ${isAdd ? "$x + 1" : "$x"}`]);',
    'const COMMAND = "git status"; execSync(COMMAND);',
  ].map(
    (use) =>
      `import { execSync, spawnSync } from "node:child_process"; export function run(isShort: boolean, isAdd: boolean, id: string) { ${use} }`,
  ),
  invalid: [
    "execSync(id);",
    "execSync(`git show ${id}`);",
    'execSync("git show " + id);',
    'execSync(isShort ? "git status" : id);',
    "execSync(process.env.COMMAND);",
    "const COMMAND = `git show ${id}`; execSync(COMMAND);",
    "let command = 'git show '; command += id; execSync(command);",
    "execSync(...parts);",
    "execSync(load());",
    // A page escaper keeps `;` and `$(`.
    "execSync(`echo ${escapeHtml(id)}`);",
  ].map((use) => ({
    code: `import { execSync } from "node:child_process"; export function run(isShort: boolean, id: string) { ${use} }`,
    errors: [{ messageId: "noExec" }],
  })),
});

tester.run("no-shell-exec (a test's own script)", getRule("no-shell-exec"), {
  valid: [
    {
      code: 'import { serve } from "./fake"; const child = Bun.spawn(["sh", "-c", `sleep 1; run --server ${serve().url}`]);',
      filename: "/repo/run/process.test.ts",
    },
  ],
  invalid: [
    {
      code: 'const child = Bun.spawn(["sh", "-c", `sleep 1; ${part} run --server ${fake.url}`]);',
      filename: "/repo/run/process.ts",
      errors: [{ messageId: "noDynamicShell" }],
    },
    {
      code: 'const run = (command: string) => Bun.spawn(["sh", "-c", command]);',
      filename: "/repo/run/process.test.ts",
      errors: [{ messageId: "noDynamicShell" }],
    },
  ],
});

const UNZIP = 'import { gunzipSync } from "node:zlib";';
tester.run("bounded-decompress (bytes that ship in the code)", getRule("bounded-decompress"), {
  valid: [
    `${UNZIP} const FONT = "H4sIA"; export const font = gunzipSync(Buffer.from(FONT, "base64"));`,
    'import { MASKS } from "./masks.js"; const inflate = async (text: string) => new Response(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).text(); export const masks = inflate(MASKS);',
  ],
  invalid: [
    { code: `${UNZIP} export const unpack = (body: Buffer) => gunzipSync(body);`, id: "unboundedDecompress" },
    {
      code: `${UNZIP} export const unpack = async (c) => gunzipSync(await c.req.arrayBuffer());`,
      id: "unboundedDecompress",
    },
    {
      // One caller sends its own.
      code: 'import { MASKS } from "./masks.js"; const inflate = async (text: string) => new Response(new Blob([atob(text)]).stream().pipeThrough(new DecompressionStream("gzip"))).text(); export const masks = inflate(MASKS); app.post("/", async (c) => c.text(await inflate(await c.req.text())));',
      id: "unboundedWebStream",
    },
    {
      code: 'export const unpack = (blob: Blob) => blob.stream().pipeThrough(new DecompressionStream("gzip"));',
      id: "unboundedWebStream",
    },
  ].map(({ code, id }) => ({ code, errors: [{ messageId: id }] })),
});

const client = (body: string) =>
  `class Client { #keptToken?: string; #lastToken?: string; #api?: Api; get(token: string) { ${body} } }`;
tester.run("no-plain-secret-compare (a value that the next one replaces)", getRule("no-plain-secret-compare"), {
  valid: [
    "if (this.#api && this.#keptToken === token) return this.#api; this.#keptToken = token; this.#api = make(token); return this.#api;",
    "return recipients.map((recipient) => (recipient.token === token ? recipient : { ...recipient, token: '' }));",
  ].map(client),
  invalid: [
    "if (this.#keptToken === token) return this.#api; return make(token);",
    // It keeps the right one, after someone found it.
    "if (this.#keptToken === token) { this.#keptToken = token; return this.#api; } throw refused();",
    "if (this.#keptToken !== token) throw refused(); this.#keptToken = token;",
    "if (this.#keptToken === token || isOpen) return this.#api; if (isNew) { this.#keptToken = token; }",
    "if (this.#keptToken === token) return this.#api; this.#lastToken = token;",
  ].map((body) => ({ code: client(body), errors: [{ messageId: "plainCompare" }] })),
});

const FORGOT =
  '.post("/forgot", sValidator("json", Forgot), async (c) => { const { email } = c.req.valid("json"); await send(email); })';
const HONO = 'import { sValidator } from "@hono/standard-validator";';
tester.run("hono-security-and-rpc (a failed check that holds no secret)", getRule("hono-security-and-rpc"), {
  valid: [
    `${HONO} app.post("/2fa", sValidator("json", z.object({ token: z.string(), password: z.string().trim().optional() })), run);`,
    // The route before it takes a password, and this one doesn't.
    `${HONO} import { Forgot } from "./types"; app.post("/in", async (c) => signIn(await read(c), password))${FORGOT};`,
    `${HONO} import { Forgot } from "./types"; app.post("/forgot", sValidator("json", Forgot), async (c) => { const { email } = c.req.valid("json"); await sendPassword(email, password); });`,
    'import { Hono } from "hono"; app.onError((err, c) => { const failure = describe(err); return c.json({ error: failure.code }, failure.status); });',
    'import { Hono } from "hono"; app.onError(async (err, c) => { const { known } = await describe(err); let answer = known; return c.json({ error: answer.code }, answer.status as Status); });',
  ],
  invalid: [
    // The email fails, and the whole body goes back.
    `${HONO} app.post("/in", sValidator("json", z.object({ password: z.string(), email: z.email() })), run);`,
    `${HONO} app.post("/in", sValidator("json", z.object({ password: z.string().min(8) })), run);`,
    `${HONO} app.post("/in", sValidator("json", z.object({ password: z.string(), ...rest })), run);`,
    `${HONO} import { In } from "./types"; app.post("/in", sValidator("json", In), async (c) => { const { email, password } = c.req.valid("json"); });`,
    `${HONO} import { In } from "./types"; app.post("/in", sValidator("json", In), async (c) => { const { email } = c.req.valid("json"); const body = c.req.valid("json"); check(body.password); });`,
    `${HONO} import { In } from "./types"; app.post("/in", sValidator("json", In), async (c) => { const { email, ...rest } = c.req.valid("json"); check(rest.password); });`,
  ].map((code) => ({ code, errors: [{ messageId: "validatorEchoesInput" }] })),
});

tester.run("hono-security-and-rpc (an error that keeps its status)", getRule("hono-security-and-rpc"), {
  valid: ['import { Hono } from "hono"; app.onError((err, c) => toResponse(err, c));'],
  invalid: [
    "const message = textOf(err); return c.json({ message }, 500);",
    "const failure = describe(err); return c.json({ message: failure.message }, 500);",
    "const failure = describe(c); return c.json({ message: failure.message }, failure.status);",
    "const failure = describe(err); if (isOld) return c.json({}, 500); return c.json({}, failure.status);",
  ].map((body) => ({
    code: `import { Hono } from "hono"; app.onError((err, c) => { ${body} });`,
    errors: [{ messageId: "onErrorMissingHttpException" }],
  })),
});

tester.run("safe-redirect (traced and checked targets)", getRule("safe-redirect"), {
  valid: [
    // A function of this file writes the start of the address.
    'function moved(path: string) { if (path === "/old") return "/new"; if (path.startsWith("/a")) return `/b${path.slice(2)}`; } export const get = (c) => { const next = moved(c.req.path); if (next) return c.redirect(next); };',
    'const target = (req: Request) => { const to = new URL("./", scope); to.search = new URL(req.url).search; return to; }; export const get = (req: Request) => Response.redirect(target(req).href, 302);',
    'function send(status: number, location: string) { return new Response(null, { status, headers: { Location: location } }); } export const get = (c) => (c.req.path === "/x" ? send(301, `/docs${c.req.path}`) : send(302, "https://example.com/login"));',
    'export const go = (redirectUrl: string) => { const url = new URL(redirectUrl, SITE); if (url.origin !== SITE) { window.location.href = "/"; } else { window.location.href = redirectUrl; } };',
    "export const go = (redirectUrl: string) => { if (new URL(redirectUrl, SITE).origin !== SITE) return; window.location.href = redirectUrl; };",
    'export const go = (next: string) => { const url = new URL(next, SITE); if (url.protocol !== "https:" || url.host !== HOST) return; window.location.href = url.href; };',
    'export const pay = async () => { let redirectUrl = ""; if (isNew) { const made = await create(); redirectUrl = made.checkoutUrl; } else { redirectUrl = (await renew()).url; } window.location.href = redirectUrl; };',
  ],
  invalid: [
    'function moved(c) { return c.req.query("next") ?? "/"; } export const get = (c) => c.redirect(moved(c));',
    'function moved(next: string) { if (isOld) return "/new"; return next; } export const get = (c) => c.redirect(moved(c.req.query("next")));',
    'const target = (next: string) => new URL(next, SITE); export const get = (c) => c.redirect(target(c.req.query("next")).href);',
    'function send(location: string) { return new Response(null, { headers: { Location: location } }); } export const get = (c) => (isOld ? send("/new") : send(c.req.query("next")));',
    // Its host is right, and it runs code.
    "export const go = (redirectUrl: string) => { if (new URL(redirectUrl, SITE).host !== HOST) return; window.location.href = redirectUrl; };",
    "export const go = (next: string) => { const url = new URL(next, SITE); if (url.host !== HOST) return; window.location.href = url.href; };",
    "export const go = (next: string) => { const url = new URL(next, SITE); if (!HOSTS.has(url.hostname)) return; window.location.assign(url.toString()); };",
    "export const go = (redirectUrl: string) => { if (new URL(redirectUrl, SITE).origin !== SITE) { window.location.href = redirectUrl; } };",
    "export const go = (redirectUrl: string, other: string) => { if (new URL(other, SITE).origin !== SITE) return; window.location.href = redirectUrl; };",
    "export const go = (redirectUrl: string, other: string) => { if (new URL(redirectUrl, SITE).origin !== other) return; window.location.href = redirectUrl; };",
    'export const pay = async (props) => { let redirectUrl = ""; if (isNew) { redirectUrl = (await create()).url; } else { redirectUrl = props.redirectUrl; } window.location.href = redirectUrl; };',
    'export const loop = (props) => { let next = ""; let returnTo = props.returnTo; next = returnTo; returnTo = next; window.location.href = next; };',
  ].map((code) => ({ code, errors: [{ messageId: "unsafeRedirect" }] })),
});

tester.run("react-effect-discipline (a late scroll and a kept timer)", getRule("react-effect-discipline"), {
  valid: [
    "useEffect(() => { setTimeout(() => { list.current?.scrollTo({ top: 0 }); }, 30); }, [rows]);",
    "useEffect(() => { if (open) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView()); }, [open]);",
    "function Steps() { useEffect(() => { timer.current = setTimeout(next, 1000); }, [step]); useEffect(() => { return () => { if (timer.current) clearTimeout(timer.current); }; }, []); }",
    "function Steps() { useEffect(() => { timer.current = setTimeout(next, 1000); }, [step]); useEffect(() => () => clearTimeout(timer.current), []); }",
  ],
  invalid: [
    // It throws when the element is gone, does more than scroll, or never stops.
    "useEffect(() => { setTimeout(() => document.getElementById(id).scrollIntoView(), 30); }, [id]);",
    "useEffect(() => { setTimeout(() => { list.current?.scrollTo(0, 0); setDone(true); }, 30); }, [rows]);",
    "useEffect(() => { setTimeout(() => {}, 30); }, [rows]);",
    "useEffect(() => { setInterval(() => list.current?.scrollTo(0, 0), 30); }, [rows]);",
    // Only a click stops it, another timer is stopped, or the ref keeps the last of many intervals.
    "function Steps() { useEffect(() => { timer.current = setTimeout(next, 1000); }, [step]); const stop = () => { clearTimeout(timer.current); }; }",
    "function Steps() { useEffect(() => { timer.current = setTimeout(next, 1000); }, [step]); useEffect(() => { clearTimeout(timer.current); }, []); }",
    "function Steps() { useEffect(() => { timer.current = setTimeout(next, 1000); }, [step]); useEffect(() => () => clearTimeout(other.current), []); }",
    "function Steps() { useEffect(() => { timer.current = setInterval(next, 1000); }, [step]); useEffect(() => () => clearInterval(timer.current), []); }",
  ].map((code) => ({ code, errors: [{ messageId: "missingCleanup" }] })),
});

tester.run("no-sensitive-output (a code under the name error)", getRule("no-sensitive-output"), {
  valid: [
    'app.get("/", async (c) => { try { await run(); } catch (e) { const error = e instanceof Late ? "LATE" : e instanceof ApiError ? e.code : null; return c.json({ error }); } });',
  ],
  invalid: [
    'app.get("/", async (c) => { try { await run(); } catch (e) { const error = e instanceof Late ? "LATE" : e; return c.json({ error }); } });',
    'app.get("/", async (c) => { try { await run(); } catch (e) { const error = e instanceof Late ? "LATE" : e.message; return c.json({ error }); } });',
    'app.get("/", async (c) => { try { await run(); } catch (error) { return c.json({ error }); } });',
    'app.get("/", async (c) => { const { error } = await run(); return c.json({ error }); });',
  ].map((code) => ({ code, errors: [{ messageId: "errorResponse" }] })),
});

tester.run("require-secure-cookie-flags (a fixed text)", getRule("require-secure-cookie-flags"), {
  valid: [
    'cookieStore.set(Cookies.LastButton, "otp", { expires });',
    'cookieStore.set("force_primary", "true", { httpOnly: false, sameSite: "lax" });',
    'setCookie(c, "locale", "en");',
    'const page = { headers: { "set-cookie": "seen=1; Path=/" } };',
  ],
  invalid: [
    // The value is a person's, or the name signs someone in.
    "cookieStore.set(Cookies.LastButton, button, { expires });",
    'cookieStore.set("session", "dev", { expires });',
    'cookieStore.set(Cookies.SessionId, "dev", { expires });',
    'cookieStore.set("csrf", "fixed", { expires });',
    'setSignedCookie(c, "cart", cartId, "secret", { path: "/" });',
    "setCookie(c, name, value);",
    'const page = { headers: { "set-cookie": "session=1; Path=/" } };',
    'const page = { headers: { "set-cookie": `seen=${id}; Path=/` } };',
  ].map((code) => ({ code, errors: [{ messageId: "missingFlags" }] })),
});

tester.run("design-system-footguns (an element that phones never show)", getRule("design-system-footguns"), {
  valid: ['const side = <aside className={cn("h-screen w-16 hidden md:flex", className)} />;'],
  invalid: [
    'const side = <aside className={cn("h-screen w-16 hidden data-open:flex md:p-4", className)} />;',
    'const side = <aside className={cn("h-screen", isOpen ? "flex" : "hidden", "md:flex")} />;',
    'const side = <div className="hidden data-open:block md:p-4"><aside className="h-screen" /></div>;',
  ].map((code) => ({ code, errors: [{ messageId: "footgunClass" }] })),
});

tester.run("require-fetch-deadline (the page's own files)", getRule("require-fetch-deadline"), {
  valid: [
    'const file = await fetch(chrome.runtime.getURL("build.json"), { cache: "no-store" });',
    "const suffix = `?v=${build}`; const url = `app_bg.wasm${suffix}`; const wasm = await fetch(url);",
    'await fetch(new URL("/logo.svg", import.meta.url));',
    'await fetch(new URL("/logo.svg", window.location.href));',
  ],
  invalid: [
    'await fetch(files.getURL("build.json"));',
    // The base picks the host.
    'await fetch(new URL("/users", API_URL));',
    'await fetch(new URL("users/1", env.API_URL));',
    "await fetch(`https${rest}`);",
    "await fetch(`${host}/users`);",
  ].map((code) => ({ code, errors: [{ messageId: "missingSignal" }] })),
});

const effectCase = (code: string) => `import { Effect } from "effect"; ${code}`;

tester.run("effect-error-channel (handled around, and batched)", getRule("effect-error-channel"), {
  valid: [
    'export const load = Effect.promise(() => Promise.all([import("./a.ts"), import("./b.ts")]));',
    "export const run = Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => load(), catch: (cause) => cause }); }).pipe(Effect.catch((error) => print(error)));",
    "export const run = Effect.gen(function* () { return yield* Effect.try({ try: () => load(), catch: (cause) => cause }); }).pipe(Effect.match({ onFailure: (error) => ({ issues: [String(error)] }), onSuccess: (value) => value }));",
    "export const drop = Effect.fn(function* (ids) { for (const batch of batches(ids)) { yield* db.delete(files).where(inArray(files.id, batch)); } });",
    "export const drop = Effect.fn(function* (ids) { for (const batch of batches(ids)) { yield* db.select().from(files).where(inArray(files.id, batch)); } });",
  ].map(effectCase),
  invalid: [
    [
      'export const load = Effect.promise(() => Promise.all([import("./a.ts"), fetch(url)]));',
      "rejectingPromise",
      "promiseConcurrencyInEffect",
    ],
    [
      "export const load = Effect.promise(() => Promise.all([import(name)]));",
      "rejectingPromise",
      "promiseConcurrencyInEffect",
    ],
    [
      "export const run = Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => load(), catch: (cause) => cause }); });",
      "untypedFail",
    ],
    // It takes the error and doesn't look, or takes only some errors.
    [
      "export const run = Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => load(), catch: (cause) => cause }); }).pipe(Effect.catch((error) => print()));",
      "untypedFail",
    ],
    [
      'export const run = Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => load(), catch: (cause) => cause }); }).pipe(Effect.catchTag("Late", (error) => print(error)));',
      "untypedFail",
    ],
    [
      "export const read = Effect.fn(function* (ids) { for (const id of ids) { yield* db.select().from(files).where(inArray(files.id, [id])); } });",
      "yieldInLoop",
    ],
    [
      "export const read = Effect.fn(function* (users) { for (const user of users) { yield* db.select().from(files).where(inArray(files.id, user.files)); } });",
      "yieldInLoop",
    ],
  ].map(([code = "", ...ids]) => ({ code: effectCase(code), errors: ids.map((messageId) => ({ messageId })) })),
});

tester.run("no-real-time-wait-in-tests (a mark on the real clock)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    "const left = windowMs - (Date.now() % windowMs); await new Promise((resolve) => setTimeout(resolve, left + 100));",
    "await Bun.sleep(60_000 - (Date.now() % 60_000));",
    "const ms = Date.now() % 60_000; await new Promise((resolve) => setTimeout(resolve, 60_000 - ms + 50));",
  ],
  invalid: [
    "const left = until - Date.now(); await new Promise((resolve) => setTimeout(resolve, left));",
    "await new Promise((resolve) => setTimeout(resolve, count % 2 ? 100 : 200));",
    "await new Promise((resolve) => setTimeout(resolve, 5000 + (Date.now() % 100)));",
    "await new Promise((resolve) => setTimeout(resolve, 5000 - (Date.now() % 1)));",
  ].map((code) => ({ code, errors: [{ messageId: "realTimeWait" }] })),
});

tester.run("drizzle-write-needs-where (a condition that every branch sets)", getRule("drizzle-write-needs-where"), {
  valid: [
    "if (f.id) { where = eq(users.id, f.id); } else { where = eq(users.id, me); }",
    "if (f.id) where = eq(users.id, f.id); else return;",
    'switch (f.by) { case "id": where = eq(users.id, f.id); break; case "me": case "self": where = eq(users.id, me); break; default: throw new Error("by"); }',
    "where ??= eq(users.id, me);",
    "where = eq(users.id, me); if (f.team) where = and(where, eq(users.team, f.team));",
    "if (f.id) where = eq(users.id, f.id); assert(where);",
    "if (f.id) where = eq(users.id, f.id); invariant(where !== undefined);",
    "try { where = build(f); } catch { return; }",
  ].map(
    (code) => `async function stop(db, f) { let where: SQL | undefined; ${code} await db.delete(users).where(where); }`,
  ),
  invalid: [
    "if (f.id) { where = eq(users.id, f.id); } else if (f.me) { where = eq(users.id, me); }",
    'switch (f.by) { case "id": where = eq(users.id, f.id); break; case "me": where = eq(users.id, me); break; }',
    'switch (f.by) { case "id": where = eq(users.id, f.id); break; default: log(f); }',
    'switch (f.by) { case "id": where = eq(users.id, f.id); break; default: }',
    "where = undefined;",
    "where = eq(users.id, me); if (f.all) where = undefined;",
    "where = f.id && eq(users.id, f.id);",
    "try { where = build(f); } catch { log(f); }",
    "const set = () => { where = eq(users.id, me); };",
    "assert(f);",
  ].map((code) => ({
    code: `async function stop(db, f) { let where: SQL | undefined; ${code} await db.delete(users).where(where); }`,
    errors: [{ messageId: "deleteMissingWhere" }],
  })),
});

/** `filters` in the delete, after `code` had its turn with the list. */
const withFilters = (code: string): string =>
  `export async function stop(db, f) { let filters: SQL[] = []; let others: SQL[] = []; if (f.id) filters.push(eq(users.id, f.id)); ${code} await db.delete(users).where(and(...filters)); }`;
const MINE = "eq(users.id, me)";
tester.run("drizzle-write-needs-where (an empty list gets its first filter)", getRule("drizzle-write-needs-where"), {
  valid: [
    // The way past each `if` is the one where the list has a filter already.
    `if (filters.length === 0) filters.push(${MINE});`,
    `if (0 === filters.length) { filters.push(${MINE}); }`,
    `if (!filters.length) filters.push(${MINE});`,
    `if (filters.length < 1) filters.push(${MINE});`,
    `if (filters.length <= 0) filters.unshift(${MINE});`,
    `if (filters.length === 0) filters = [${MINE}];`,
    `if (filters.length === 0) { log(f); filters.push(${MINE}); }`,
    `if (filters.length === 0 || f.mine) filters.push(${MINE});`,
    `if (filters.length > 0) {} else { filters.push(${MINE}); }`,
    `if (filters.length > 0) log(f); else filters.push(${MINE});`,
    `if (filters.length) { log(f); } else { filters = [${MINE}]; }`,
    `filters.length === 0 && filters.push(${MINE});`,
    `filters.length > 0 || filters.push(${MINE});`,
    `filters.length > 0 ? log(f) : filters.push(${MINE});`,
    `const isEmpty = filters.length === 0; if (isEmpty) filters.push(${MINE});`,
  ].map(withFilters),
  invalid: [
    // An empty list goes past these.
    `if (filters.length === 0 && f.ok) filters.push(${MINE});`,
    `if (filters.length > 0) filters.push(${MINE});`,
    `if (filters.length) filters.push(${MINE});`,
    `if (filters.length < 1) {} else { filters.push(${MINE}); }`,
    `if (filters.length > 1) {} else if (f.ok) { filters.push(${MINE}); }`,
    `filters.length > 0 && filters.push(${MINE});`,
    `filters.length === 0 || filters.push(${MINE});`,
    `filters.length > 0 ? filters.push(${MINE}) : log(f);`,
    `if (filters.length === 0) { if (f.ok) filters.push(${MINE}); }`,
    // It is empty again.
    `if (filters.length === 0) filters.push(${MINE}); filters.length = 0;`,
    `if (filters.length === 0) filters.push(${MINE}); filters.pop();`,
    `if (filters.length === 0) filters.push(${MINE}); filters = [];`,
    // Another list was asked, or got the filter.
    `if (others.length === 0) filters.push(${MINE});`,
    `if (filters.length === 0) others.push(${MINE});`,
    // The answer is older than what happened to the list.
    `const isEmpty = filters.length === 0; filters = []; if (isEmpty) filters.push(${MINE});`,
    `if (filters.length === 0) filters.push(undefined);`,
    // It has a length, so nothing is pushed.
    `filters.length ?? filters.push(${MINE});`,
  ].map((code) => ({ code: withFilters(code), errors: [{ messageId: "deleteMissingWhere" }] })),
});

// What a lookup finds is ours, also when the request says what to look for.
tester.run("safe-redirect (an address that is registered for the client)", getRule("safe-redirect"), {
  valid: [
    "app.get('/', async (req, res) => { const { redirect_uri, client_id } = req.query; const client = await Client.find({ id: client_id }); if (!client.redirectUris.includes(redirect_uri)) return res.status(400).end(); res.redirect(redirect_uri); });",
    "app.get('/', async (c) => { const next = c.req.query('next'); const client = await clients.find(c.req.query('client_id')); if (!client.redirectUris.includes(next)) return c.text('bad', 400); return c.redirect(next); });",
  ],
  invalid: [
    {
      code: "app.get('/', async (c) => { const next = c.req.query('next'); const all = c.req.query('all').split(','); if (!all.includes(next)) return c.text('bad', 400); return c.redirect(next); });",
      errors: 1,
    },
  ],
});

const SORTED = "if (!columns.includes(sort)) return; db.execute(sql.raw(`SELECT id FROM a ORDER BY ${sort}`)); });";
tester.run("no-raw-sql-sinks (a list that a lookup or a check of ours gives)", getRule("no-raw-sql-sinks"), {
  valid: [
    "const report = await reports.find({ where: { id: c.req.param('id') } }); const { columns } = report;",
    "const columns = catalog.entries(c.req.param('schema'));",
    "const columns = c.req.query('f').split(',').filter((f) => COLUMNS.has(f));",
  ].map((code) => `app.get('/', async (c) => { const sort = c.req.query('sort'); ${code} ${SORTED}`),
  invalid: [
    "const columns = c.req.query('f').split(',').filter((f) => f.length > 0);",
    "const columns = c.req.query('f').split(',').filter((f) => !COLUMNS.has(f));",
    "const columns = c.req.query('f').split(',').toSorted();",
    "const columns = Object.keys(await c.req.json());",
  ].map((code) => ({
    code: `app.get('/', async (c) => { const sort = c.req.query('sort'); ${code} ${SORTED}`,
    errors: 1,
  })),
});

tester.run("design-system-footguns (a frame, and a list of toasts)", getRule("design-system-footguns"), {
  valid: [
    { code: 'const view = <div className="h-screen" />;', filename: "/repo/app/routes/embed/form.tsx" },
    { code: 'const view = <div className="h-screen" />;', filename: "/repo/app/routes/embed+/form.tsx" },
    'const view = <ToastPrimitives.Viewport className="fixed top-0 flex max-h-screen w-full" />;',
  ],
  invalid: [
    { code: 'const view = <div className="h-screen" />;', filename: "/repo/app/routes/embedding.tsx", errors: 1 },
    { code: 'const view = <ToastViewport className="h-screen" />;', errors: 1 },
    { code: 'const view = <Sheet className="max-h-screen" />;', errors: 1 },
  ],
});

const FILTERS = 'import { and, type SQL } from "drizzle-orm"; export function find(...list: (SQL | undefined)[]) {';
tester.run("drizzle-sql-traps (a filter that only takes out what is missing)", getRule("drizzle-sql-traps"), {
  valid: [
    `${FILTERS} const all = [isNull(users.deletedAt), a, b]; return and(...all.filter(Boolean)); }`,
    `${FILTERS} const all = [isNull(users.deletedAt), a]; return and(...all.filter((c) => c !== undefined)); }`,
    `${FILTERS} const all = [isNull(users.deletedAt), a]; return and(...all.filter((c) => !!c)); }`,
    `${FILTERS} const all = [isNull(users.deletedAt), a]; return and(...all.filter((c): c is SQL => c != null)); }`,
    `${FILTERS} const known = list.filter((c) => c !== undefined) as SQL[]; if (known.length > 0) return and(...known); }`,
    'import { and, type SQL } from "drizzle-orm"; export const find = (...list: readonly [SQL, ...SQL[]]) => and(...list);',
    'import { and, type SQL } from "drizzle-orm"; export function find(list: [SQL, SQL]) { return and(...list); }',
  ],
  invalid: [
    `${FILTERS} return and(...list.filter(Boolean)); }`,
    `${FILTERS} return list.length > 0 ? and(...list.filter(Boolean)) : undefined; }`,
    `${FILTERS} const all = [isNull(users.deletedAt), a]; return and(...all.filter((c) => c.isActive)); }`,
    'import { and, type SQL } from "drizzle-orm"; export const find = (...list: readonly [...SQL[]]) => and(...list);',
    'import { and, type SQL } from "drizzle-orm"; export const find = (...list: [SQL | undefined, ...SQL[]]) => and(...list);',
    'import { and, type SQL } from "drizzle-orm"; export function find(list: [SQL, SQL]) { list.pop(); return and(...list); }',
  ].map((code) => ({ code, errors: [{ messageId: "spreadCondition" }] })),
});

const EFFECT = 'import { Effect } from "effect";';
tester.run("effect-error-channel (the end of a scope)", getRule("effect-error-channel"), {
  valid: [
    `${EFFECT} const open = Effect.gen(function* () { yield* Effect.addFinalizer(() => close(db).pipe(Effect.catch(() => Effect.void))); });`,
    `${EFFECT} const open = Effect.gen(function* () { yield* Effect.addFinalizer(() => close(db).pipe(Effect.ignore)); });`,
  ],
  invalid: [`${EFFECT} const saved = save(order).pipe(Effect.catchCause(() => Effect.void));`].map((code) => ({
    code,
    errors: 1,
  })),
});

// Their `transaction()` hands its callback no transaction: every query on the one connection runs inside it.
const PRUNE =
  "const prune = db.transaction((ids) => { for (const id of ids) db.run('DELETE FROM a WHERE id = ?', id); });";
tester.run("drizzle-no-outer-db-in-tx (a SQLite driver by itself)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    `import { Database } from "bun:sqlite"; const db = new Database("a.db"); ${PRUNE}`,
    `import Database from "bun:sqlite"; const db = new Database("a.db"); ${PRUNE}`,
    `import * as sqlite from "bun:sqlite"; const db = new sqlite.Database("a.db"); ${PRUNE}`,
    `import Database from "better-sqlite3"; const db = new Database("a.db", { readonly: false }); ${PRUNE}`,
    `const Database = require("better-sqlite3"); const db = new Database("a.db"); ${PRUNE}`,
  ],
  invalid: [
    'import { Database } from "bun:sqlite"; import { drizzle } from "drizzle-orm/bun-sqlite"; const db = drizzle(new Database("a.db"));',
    'import Database from "better-sqlite3"; const raw = new Database("a.db"); const db = drizzle({ client: raw });',
    'import { Database } from "./database.ts"; const db = new Database("a.db");',
    'import Database from "better-sqlite3";',
  ].map((code) => ({
    code: `${code} db.transaction((tx) => { db.insert(items).values(row).run(); });`,
    errors: [{ messageId: "outerDbInTx" }],
  })),
});

const BUN = 'import { Database } from "bun:sqlite"; import { drizzle } from "drizzle-orm/bun-sqlite";';
const store = (members: string): string =>
  `class Store { ${members} prune(ids) { this.db.transaction(() => { for (const id of ids) this.db.run("DELETE FROM a WHERE id = ?", id); })(); } }`;
tester.run("drizzle-no-outer-db-in-tx (a SQLite driver by its type or field)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    `import { Database } from "bun:sqlite"; export function open(db: Database) { ${PRUNE} }`,
    `import type { Database } from "bun:sqlite"; export const open = (db: Database) => { ${PRUNE} };`,
    `import type * as sqlite from "bun:sqlite"; export const open = (db: sqlite.Database) => { ${PRUNE} };`,
    `import Database from "better-sqlite3"; export function open(db: Database.Database) { ${PRUNE} }`,
    `import type { Database } from "better-sqlite3"; export function open(db: Database) { ${PRUNE} }`,
    `import type { Database } from "bun:sqlite"; const db: Database = connect("a.db"); ${PRUNE}`,
    `${BUN} ${store('db = new Database("a.db");')}`,
    `${BUN} ${store("db; constructor(path) { this.db = new Database(path); }")}`,
    `${BUN} ${store("private readonly db: Database; constructor(path) { this.db = connect(path); }")}`,
    `${BUN} ${store("constructor(private readonly db: Database) {}")}`,
    `${BUN} ${store("db; constructor(db: Database) { this.db = db; }")}`,
  ],
  invalid: [
    `import type { Database } from "./database.ts"; export function open(db: Database) { ${PRUNE} }`,
    `import type { Database } from "bun:sqlite"; export function open(db: Database) { return (db) => { ${PRUNE} }; }`,
    `${BUN} ${store("")}`,
    `${BUN} ${store('db = drizzle(new Database("a.db"));')}`,
    `${BUN} ${store('raw = new Database("a.db"); db = drizzle(this.raw);')}`,
    `${BUN} ${store("db; constructor(path) { this.db = new Database(path); this.db = drizzle(this.db); }")}`,
    `${BUN} ${store("db; constructor(path) { this.db = path ? new Database(path) : drizzle(path); }")}`,
    `${BUN} ${store("constructor(private readonly db: BunSQLiteDatabase) {}")}`,
    `${BUN} ${store("db; constructor(db) { this.db = db; }")}`,
    `${BUN} ${store("db; open() { return class { constructor(path) { this.db = new Database(path); } }; }")}`,
  ].map((code) => ({ code, errors: [{ messageId: "outerDbInTx" }] })),
});

const DISABLE = "// oxlint-disable-next-line no-eval --";
tester.run("disable-needs-reason (a reason in any language)", getRule("disable-needs-reason"), {
  valid: [
    "הספק שולח קוד ישן",
    "外部ライブラリの型が古いため",
    "공급자가 오래된 코드를 보냅니다",
    "Поставщик шлёт старый код",
    "المورد يرسل رمزا قديما",
    // A character says as much as a few letters.
    "型が不正",
    "类型有误",
    "第三方库的类型错误",
    "타입 틀림",
  ].flatMap((reason) => [
    `${DISABLE} ${reason}\neval(code);`,
    `// ${reason}\n// oxlint-disable-next-line no-eval\neval(code);`,
  ]),
  invalid: [
    "...",
    "---",
    "111111",
    "！！！！！！！！",
    "ああああああああ",
    "不要",
    "אבאבאבאב",
    "👩‍💻👩‍💻👩‍💻👩‍💻",
    // Numbers alone say nothing.
    "123456",
    "①②③④⑤⑥",
    "Ⅷ½¼¾",
    "Ⅷ½¼¾Ⅶ⅓⅔",
  ].map((reason) => ({ code: `${DISABLE} ${reason}\neval(code);`, errors: [{ messageId: "missingReason" }] })),
});

tester.run("env-only-in-config (what a terminal says about itself)", getRule("env-only-in-config"), {
  valid: ["SHELL", "TERM_PROGRAM", "TMUX", "XDG_CONFIG_HOME", "HOME"].map(
    (key) => `export const value = process.env.${key};`,
  ),
  invalid: ["SHELL_KEY", "TERMS_URL", "DATABASE_URL"].map((key) => ({
    code: `export const value = process.env.${key};`,
    errors: 1,
  })),
});

tester.run("no-confusable-identifiers (a table of letters)", getRule("no-confusable-identifiers"), {
  valid: [
    'const SUPERSCRIPTS = { \u03B1: "a", \u03B2: "b", \u03C3: "s" };',
    'const TURKISH = { \u0131: "i", \u011F: "g", \u015F: "s" };',
  ],
  invalid: [
    'const table = { \u0430: "a" };',
    'const table = { \u0430: "a", name: "b" };',
    'const table = { \u0131: "i", name: "b" };',
    'const table = { \u0131: "i", \u0436: "b" };',
    'const table = { \u0430: "a", \u0435: "b" };',
    'const table = { p\u0430ss: "a", \u0436: "b" };',
    'const \u0430 = { \u0436: "b" };',
  ].map((code) => ({ code, errors: code.includes("\u0435") ? 2 : 1 })),
});

const IN_PAGE = 'const saved = localStorage.getItem("token");';
tester.run("no-plain-secret-compare (a page asks itself)", getRule("no-plain-secret-compare"), {
  valid: [`${IN_PAGE} export const isSame = (token: string) => token === saved;`],
  invalid: [
    // A comment, a text and a variable of the server's own are no page.
    "// Reads the document. export const isSame = 1;\nexport const check = (token: string) => token === storedToken;",
    'const PAGE = "window.state = 1"; export const check = (token: string) => token === storedToken;',
    "const document = load(); document.open(); export const check = (token: string) => token === storedToken;",
    `${IN_PAGE} app.get("/", (c) => { if (c.req.query("token") === storedToken) return c.text("ok"); });`,
  ].map((code) => ({ code, errors: [{ messageId: "plainCompare" }] })),
});

tester.run("no-raw-html-sinks (where nothing runs)", getRule("no-raw-html-sinks"), {
  valid: [
    // Every part of it is written in the code.
    `host.innerHTML = \`<p>\${isOpen ? "<b></b>" : ""}</p>\`;`,
    'export const toText = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.textContent; };',
    'export const show = (html: string) => { const f = document.createElement("iframe"); f.setAttribute("sandbox", ""); f.srcdoc = html; };',
    'export const show = (html: string) => { const f = document.createElement("iframe"); f.sandbox = "allow-popups"; f.setAttribute("srcdoc", html); };',
  ],
  invalid: [
    'export const add = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; document.body.append(t.content); };',
    'export const make = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t; };',
    'export const toText = (html: string) => { const t = document.createElement("div"); t.innerHTML = html; return t.textContent; };',
    'export const show = (html: string) => { const f = document.createElement("iframe"); f.srcdoc = html; };',
    'export const show = (html: string) => { const f = document.createElement("iframe"); f.sandbox = "allow-scripts"; f.srcdoc = html; };',
    'export const show = (html: string) => { const f = document.createElement("iframe"); f.sandbox = ""; f.sandbox.add("allow-scripts"); f.srcdoc = html; };',
    'export const show = (html: string, rights: string) => { const f = document.createElement("iframe"); f.sandbox = rights; f.srcdoc = html; };',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-static-element-id (a chart that the page draws once)", getRule("no-static-element-id"), {
  valid: [
    'export const SalesChart = () => <svg><linearGradient id="fill" /></svg>;',
    { code: 'export const Hero = () => <clipPath id="a" />;', filename: "/repo/src/hero.tsx" },
  ],
  invalid: [
    { code: 'export const GithubIcon = () => <svg><clipPath id="a" /></svg>;', errors: 1 },
    { code: 'export const Github = () => <clipPath id="a" />;', filename: "/repo/src/icons.tsx", errors: 1 },
    { code: 'export const Bars = () => <svg>{bars.map((bar) => <mask key={bar} id="a" />)}</svg>;', errors: 1 },
  ],
});

tester.run("no-unguarded-throwing-builtin (text of our own)", getRule("no-unguarded-throwing-builtin"), {
  valid: [
    "JSON.parse(JSON.stringify(req.body));",
    "const text = JSON.stringify(req.body); const copy = JSON.parse(text);",
    "JSON.parse(withDates(JSON.stringify(req.body)));",
  ],
  invalid: [
    "JSON.parse(req.body);",
    // One place to put a `try` around.
    "JSON.parse(decodeURIComponent(req.body));",
    "save(decodeURIComponent(req.query.name));",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("react-no-leaked-render (a number that is text already)", getRule("react-no-leaked-render"), {
  valid: ["const view = <p>{formattedAmount && <b>{formattedAmount}</b>}</p>;"],
  invalid: [{ code: "const view = <p>{amount && <b>{amount}</b>}</p>;", errors: 1 }],
});

tester.run("require-catch-binding (a question that a throw answers)", getRule("require-catch-binding"), {
  valid: [
    "export function isDate(value: unknown) { try { return value instanceof Date; } catch { return false; } }",
    "export function isZone(zone: string) { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; } }",
    "let hasStore = true; try { localStorage.getItem('a'); } catch { hasStore = false; }",
    "export function size(value: unknown) { try { return JSON.stringify(value).length; } catch { return null; } }",
    "export function clean(path: string) { try { unlinkSync(path); return true; } catch { return false; } }",
  ],
  invalid: [
    "export async function save(order: unknown) { try { if (order instanceof Order) await store(order); } catch { refresh(); } }",
    "let list = []; try { list = load(); } catch { list = []; }",
    "try { answer = await fetch(url, { body: JSON.stringify(order) }); } catch { throw new Unavailable(); }",
    "try { socket.send(JSON.stringify(order)); } catch { close(); }",
    "try { save(order); } catch { left = order; count = 0; }",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("require-image-dimensions (a size that stands outside)", getRule("require-image-dimensions"), {
  valid: [
    { code: 'const page = <img src={logo} alt="Logo" />;', filename: "/repo/src/pdf/invoice.tsx" },
    'const page = <div><style>{".logo img { width: 80px; height: 80px }"}</style><img src={logo} alt="Logo" /></div>;',
    'const page = <div className="absolute inset-0"><img src={cover} alt="" /></div>;',
  ],
  invalid: [
    'const page = <div><style>{".logo { color: red }"}</style><img src={logo} alt="Logo" /></div>;',
    'const page = <div className="relative"><img src={cover} alt="" /></div>;',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("require-secure-cookie-flags (what a visitor chose)", getRule("require-secure-cookie-flags"), {
  valid: [
    'setCookie(c, "theme", theme);',
    'setCookie(c, "preferred_team", team);',
    'setCookie(c, "team_view", view, { ...cookieOptions, httpOnly: false });',
    "const PREFERRED_TEAM = pick(); res.headers.append('Set-Cookie', `${PREFERRED_TEAM}=${team}; Path=/`);",
  ],
  invalid: [
    'setCookie(c, "sid", session);',
    'setCookie(c, "theme_session", session);',
    'setCookie(c, "sid", session, { ...cookieOptions, httpOnly: false });',
    'setCookie(c, "team_view", view, { httpOnly: false });',
    "res.headers.append('Set-Cookie', `${SESSION}=${id}; Path=/`);",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("try-holds-only-io (a function for later)", getRule("try-holds-only-io"), {
  valid: [
    `${EFFECT} const open = Effect.tryPromise({ try: () => mount({ onSave: (next) => Effect.runPromise(save(next)) }), catch: (cause) => new MountError({ cause }) });`,
  ],
  invalid: [
    {
      code: `${EFFECT} const open = Effect.tryPromise({ try: () => Effect.runPromise(save(next)), catch: (cause) => new SaveError({ cause }) });`,
      errors: [{ messageId: "nestedRunInTry" }],
    },
  ],
});

tester.run("no-leaky-test-globals (put back, or the same for every test)", getRule("no-leaky-test-globals"), {
  valid: [
    'beforeEach(() => { zone = process.env.TZ; process.env.TZ = "UTC"; }); afterEach(() => { process.env.TZ = zone; }); test("a", run);',
    'afterEach(() => { delete window.config; }); test("a", () => { window.config = { salt: 1 }; });',
    'afterEach(() => { delete globalThis.config; }); test("a", () => { window.config = { salt: 1 }; });',
    'beforeEach(() => { delete process.env.CLOUD; }); test("a", () => { process.env.CLOUD = "1"; });',
    'test("a", () => { window.name = "off"; try { run(); } finally { window.name = ""; } });',
    'afterEach(() => { process.env = saved; }); test("a", () => { process.env.CLOUD = "1"; });',
    'afterEach(() => { for (const key of KEYS) { delete process.env[key]; } }); test("a", () => { process.env.CLOUD = "1"; });',
    'describe("a", () => { beforeAll(() => { process.env.TZ = "UTC"; }); afterAll(() => { delete process.env.TZ; }); test("b", run); });',
    'describe("all", () => { beforeAll(() => { process.env.PORT = port; }); test("a", run); test("b", run); });',
    'const clear = () => { for (const key of KEYS) delete process.env[key]; }; describe("a", () => { beforeEach(clear); test("b", () => { process.env.CLOUD = "1"; }); });',
    'function mock() { globalThis.fetch = fake; } function restore() { globalThis.fetch = original; } test("a", () => { mock(); try { run(); } finally { restore(); } });',
    // Vitest gives each file its own globals, and all of its tests get this one.
    'process.env.SECRET ??= "a"; test("a", run);',
    'vi.hoisted(() => { process.env.SECRET = "a"; }); test("a", run);',
    // A setup file.
    'import { afterEach } from "vitest"; window.scrollTo = () => {}; afterEach(cleanup);',
  ],
  invalid: [
    'test("a", () => { process.env.CLOUD = "1"; });',
    'afterEach(() => { delete process.env.TZ; }); test("a", () => { process.env.CLOUD = "1"; });',
    'afterAll(() => { delete process.env.CLOUD; }); test("a", () => { process.env.CLOUD = "1"; });',
    'process.env.CLOUD = ""; test("a", () => { process.env.CLOUD = "1"; });',
    'function mock() { globalThis.fetch = fake; } test("a", () => { mock(); run(); });',
    'test("a", () => { process.env.CLOUD = "1"; run(); delete process.env["OTHER"]; process.env.CLOUD = ""; });',
    // The tests of the other `describe` see it.
    'describe("a", () => { beforeEach(() => { process.env.CLOUD = "1"; }); test("b", run); }); describe("c", more);',
    'describe("a", () => { beforeEach(() => { process.env.CLOUD = "1"; }); test("b", run); }); test("c", run);',
    'describe("all", () => { describe("a", () => { beforeEach(() => { process.env.CLOUD = "1"; }); test("b", run); }); test("c", run); });',
  ].map((code) => ({ code, errors: code.includes("OTHER") ? 2 : 1 })),
});

tester.run("require-catch-binding (another answer is ready)", getRule("require-catch-binding"), {
  valid: [
    "function make(locale: string) { try { return build(locale); } catch { return build(undefined); } }",
    "function forms(zone: string) { try { return new Intl.PluralRules(zone).resolvedOptions(); } catch { return ['one', 'other']; } }",
    "function short(link: string) { try { const url = new URL(link); url.hash = ''; url.search = ''; return url.toString(); } catch { return '[url]'; } }",
    "async function copy() { try { await navigator.clipboard.writeText(url); setCopied(true); timer.current = setTimeout(reset, 2000); toast('Copied'); } catch { toast('Could not copy'); } }",
    "async function read(c) { try { const sent = zOrder.safeParse(await c.req.json()); if (!sent.success) return refuse(sent.error); order = sent.data; } catch { return fail('INVALID_REQUEST', 'The body is no JSON'); } }",
  ],
  invalid: [
    "async function read(c) { try { body = await c.req.json(); } catch { return c.json({ error: 'Something went wrong' }, 500); } }",
    "async function read(c) { try { body = await c.req.json(); await save(body); } catch { return c.json({ error: 'Invalid JSON' }, 400); } }",
    "function count() { try { return rows(); } catch { return 0; } }",
    "function list() { try { return rows(); } catch { return []; } }",
    "function name() { try { return rows(); } catch { return ''; } }",
    "function version() { try { return execSync('git describe'); } catch { return 'unknown'; } }",
    "async function user(id: string) { try { return await load(id); } catch { return GUEST(id); } }",
    "function isStopped(pid: number) { try { process.kill(pid, 0); return false; } catch { return true; } }",
    "function open() { try { const db = connect(); const row = db.first(); const text = db.text(row); check(text); return { text }; } catch { return { error: 'unavailable' }; } }",
    "async function copy() { try { await navigator.clipboard.writeText(url); await save(url); await send(url); } catch { toast('Could not copy'); } }",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-raw-sql-sinks (Prisma.sql binds)", getRule("no-raw-sql-sinks"), {
  valid: [
    "const rows = await prisma.$queryRaw(Prisma.sql`SELECT id FROM users WHERE team = ${teamId}`);",
    "const people = Prisma.sql`SELECT email FROM viewers WHERE team = ${teamId}`;",
  ],
  invalid: [
    "const rows = await prisma.$queryRawUnsafe(`SELECT id FROM users WHERE team = ${teamId}`);",
    "const rows = Prisma.raw(`SELECT id FROM users WHERE team = ${teamId}`);",
    "const text = dedent`SELECT id FROM users WHERE team = ${teamId}`;",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("safe-redirect (a target named as checked)", getRule("safe-redirect"), {
  valid: ["let safePath = null; if (isOurs(next)) { safePath = `${url.pathname}`; } c.redirect(safePath);"],
  invalid: [
    "const safePath = c.req.query('next'); c.redirect(safePath);",
    "let safePath = c.req.query('next'); c.redirect(safePath);",
    // The path of `https://x//evil.example` is `//evil.example`, which is another site again.
    "const target = new URL(c.req.query('next'), SITE); const safe = new URL(`${target.pathname}${target.search}`, SITE); c.redirect(safe);",
    "const safeNext = `${c.req.query('next')}`; c.redirect(safeNext);",
    "const safeUrl = new URL(c.req.query('next')); c.redirect(safeUrl);",
    "const unsafePath = `/${c.req.query('next')}`; c.redirect(unsafePath);",
    "const safetyUrl = new URL(c.req.query('next')); c.redirect(safetyUrl);",
    // A site that registered here can have picked `javascript:`.
    "useMutation({ onSuccess: (data) => { window.location.href = data.redirect_url; } });",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-dynamic-member-write (a table of any type)", getRule("no-dynamic-member-write"), {
  valid: [
    "const record: CsvRow = {}; for (const name of names) { record[name.trim()] = cells[name]; }",
    "const byId = rows.reduce((table, row) => { table[row.id.toString()] = row; return table; }, {});",
  ],
  invalid: [
    "function show(el: HTMLElement, name: string) { el[name] = value; }",
    "const byId = rows.reduce((node, row: string) => { node[row] = 1; return node; }, element);",
    "const tags: Tags = {}; const { name } = await c.req.json(); tags[name] = 1;",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("react-effect-discipline (a setter named like a timer)", getRule("react-effect-discipline"), {
  valid: [
    "const { period, setInterval } = useFilters(); useEffect(() => { setInterval(period); }, [period, setInterval]);",
  ],
  invalid: [{ code: "useEffect(() => { setInterval(tick, 1000); }, []);", errors: 1 }],
});

tester.run("hono-security-and-rpc (an answer kept for a moment)", getRule("hono-security-and-rpc"), {
  valid: [
    'import { Hono } from "hono"; app.onError((err, c) => { const answer = toResponse(err, c); answer.headers.set("X-Id", id); return answer; });',
  ],
  invalid: [
    {
      code: 'import { Hono } from "hono"; app.onError((err, c) => { const answer = c.json({ error: "Failed" }, 500); report(err, c); return answer; });',
      errors: 1,
    },
  ],
});

tester.run("require-image-dimensions (a box of its own size)", getRule("require-image-dimensions"), {
  valid: [
    'const icon = <div className="size-8 shrink-0 overflow-hidden rounded"><img src={src} alt="" /></div>;',
    'const icon = <div className="h-8 w-8 overflow-hidden"><img src={src} alt="" /></div>;',
  ],
  invalid: [
    'const icon = <div className="size-8"><img src={src} alt="" /></div>;',
    'const icon = <div className="h-8 overflow-hidden"><img src={src} alt="" /></div>;',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-unfailable-test (the claim is that nothing throws)", getRule("no-unfailable-test"), {
  valid: [
    'test("accepts an empty patch", () => { check({}); });',
    'test("does not throw on a missing name", () => { check({ name: undefined }); });',
  ],
  invalid: [
    'test("adds an order", () => { addOrder(order); });',
    'test("accepts an order", () => { expect(true).toBe(true); });',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("fetch-body-consumed (a page has no pool)", getRule("fetch-body-consumed"), {
  valid: [
    '"use client"; export const save = async () => { await fetch("/api/save", { method: "POST" }); };',
    'import { useState } from "react"; const save = async () => { const answer = await fetch("/api/save"); setOk(answer.ok); };',
  ],
  invalid: [
    { code: 'import { cache } from "react"; const ping = async () => { await fetch(url); };', errors: 1 },
    { code: "const ping = async () => { const answer = await fetch(url); return answer.ok; };", errors: 1 },
    // Solid draws terminal apps too.
    { code: 'import { createSignal } from "solid-js"; const save = async () => { await fetch(url); };', errors: 1 },
  ],
});

tester.run("no-plain-secret-compare (a file's own mark)", getRule("no-plain-secret-compare"), {
  valid: [
    'import { END_SIGNATURE } from "./format"; export const isEnd = (view: DataView, at: number) => view.getUint32(at, true) === END_SIGNATURE;',
    "const LOCAL_SIGNATURE = 0x04034b50; export const isLocal = (reader: Reader, at: number) => reader.u32(at) === LOCAL_SIGNATURE;",
  ],
  invalid: [
    'export const check = (req: Request) => req.headers.get("x-signature") === process.env.WEBHOOK_SIGNATURE;',
    'app.post("/", (c) => { if (c.req.header("x-signature") !== expectedSignature) return c.text("no", 401); });',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("safe-redirect (a check named for a link)", getRule("safe-redirect"), {
  valid: [
    "const run = (req) => { if (query.next && isValidInternalRedirect({ redirectPath: query.next, currentUrl: req.url })) return NextResponse.redirect(new URL(query.next, req.url)); };",
    'import { sameSitePath } from "./urls"; headers.set("Location", sameSitePath(c.req.query("callback")) ?? "/deleted");',
    // From our own origin, a path that doesn't start with `//` stays here.
    'const url = new URL(c.req.query("next"), SITE); if (url.origin !== SITE || url.pathname.startsWith("//")) return; c.redirect(`${url.pathname}${url.search}`);',
    'const sameSitePath = (value) => { const target = new URL(value, BASE); if (target.origin !== BASE || target.pathname.startsWith("//")) return null; return `${target.pathname}${target.search}`; }; headers.set("Location", sameSitePath(c.req.query("callback")) ?? "/deleted");',
    'const sameSiteUrl = (value) => { const target = new URL(value, BASE); return target.origin === BASE ? target.href : null; }; headers.set("Location", sameSiteUrl(c.req.query("callback")) ?? "/deleted");',
  ],
  invalid: [
    // `a:/\\evil.example` has no site, and its path `/\\evil.example` is one.
    'const path = new URL(c.req.query("next"), SITE).pathname; c.redirect(path.startsWith("//") ? "/" : path);',
    'const sameSitePath = (value) => { const target = new URL(value, BASE); if (target.pathname.startsWith("//")) return null; return `${target.pathname}${target.search}`; }; headers.set("Location", sameSitePath(c.req.query("callback")) ?? "/deleted");',
    // `https://shop.example//evil.example` has our origin, and its path is another site.
    'const sameSitePath = (value) => { const target = new URL(value, BASE); return target.origin === BASE ? `${target.pathname}${target.search}` : null; }; headers.set("Location", sameSitePath(c.req.query("callback")) ?? "/deleted");',
    'const url = new URL(c.req.query("next"), SITE); if (url.pathname.startsWith("/")) c.redirect(url.pathname);',
    'const next = c.req.query("next"); if (next.startsWith("//")) return; c.redirect(next);',
    // A well-formed address can be anybody's.
    "if (isValidUrl(c.req.query('next'))) c.redirect(c.req.query('next'));",
    "if (isValidInternalRedirect({ redirectPath: other })) c.redirect(c.req.query('next'));",
    "if (isInternalUser(next)) c.redirect(c.req.query('next'));",
    "const parsePath = (value) => value.trim(); c.redirect(parsePath(c.req.query('next')));",
  ].map((code) => ({ code, errors: 1 })),
});

const READ_BODY = "const body = await c.req.json();";
tester.run("no-dynamic-member-write (its own keys, and a response called req)", getRule("no-dynamic-member-write"), {
  valid: [
    `${READ_BODY} for (const [code, value] of Object.entries(body)) body[code] = value.trim();`,
    `${READ_BODY} for (const code of Object.keys(body)) body[code] = "";`,
    `${READ_BODY} for (const code in body) body[code] = "";`,
    "const read = async () => { const req = await fetch(URL_OF_API); return req.json(); }; const row: Row = {}; const fields = await read(); row[fields.name] = 1;",
  ],
  invalid: [
    `${READ_BODY} for (const [code, value] of Object.entries(body)) texts[code] = value;`,
    `${READ_BODY} for (const [code, value] of Object.entries(body)) body[value] = code;`,
    `${READ_BODY} for (const name of body.names) body[name] = 1;`,
    'app.post("/", async (c) => { const { req } = c; const body = await req.json(); const row: Row = {}; row[body.name] = 1; });',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-tls-verify-off (what a test expects)", getRule("no-tls-verify-off"), {
  valid: [
    "expect(connect).toHaveBeenCalledWith({ ssl: { rejectUnauthorized: false } });",
    'test.each([["no-verify", { rejectUnauthorized: false }]])("%s", check);',
  ],
  invalid: [
    { code: 'test("a", async () => { await connect({ ssl: { rejectUnauthorized: false } }); });', errors: 1 },
    { code: "expect(await connect({ ssl: { rejectUnauthorized: false } })).toBe(true);", errors: 1 },
  ],
});

tester.run("no-unfailable-test (a value that moved)", getRule("no-unfailable-test"), {
  valid: [
    'import { limiter } from "./limiter"; test("lets go", async () => { await run(); expect(limiter.inFlight).toBe(0); });',
  ],
  invalid: [
    'import { limits } from "./limits"; test("allows a hundred", () => { expect(limits.api).toEqual({ max: 100 }); });',
    'import { limits } from "./limits"; test("allows a hundred", async () => { await run(); expect(limits.name).toBe("api"); });',
    'import { limits } from "./limits"; test("allows a hundred", async () => { expect(limits.max).toBe(100); await run(); });',
    'import { Limits } from "./limits"; test("allows a hundred", async () => { await run(); expect(Limits.max).toBe(100); });',
    'import { limits } from "./limits"; test("allows a hundred", async () => { expect(limits.api).toEqual({ max: 100 }); await run(); });',
    'import { MAX } from "./limits"; test("allows a hundred", async () => { await run(); expect(MAX).toBe(100); });',
  ].map((code) => ({ code, errors: 1 })),
});

const CACHE = 'import { cache } from "./cache";';
const KINDS = 'import { kindEnum } from "./schema"; import { KINDS } from "./kinds";';
tester.run("no-unfailable-test (a call before it, and a list of another module)", getRule("no-unfailable-test"), {
  valid: [
    // The call may have changed the object.
    `${CACHE} test("keeps one", () => { cache.set("a", 1); expect(cache.size).toBe(1); });`,
    `${CACHE} test("keeps one", () => { cache.set("a", "b"); expect(cache.last).toBe("b"); });`,
    `${CACHE} test("keeps one", () => { cache.set("a", 1); expect(cache.keys).toEqual(["a"]); });`,
    `${CACHE} test("keeps one", () => { cache?.set("a", 1); expect(cache.stats.size).toBe(1); });`,
    `${CACHE} import { save } from "./save"; test("keeps one", () => { save("a"); expect(cache.size).toBe(1); });`,
    `${CACHE} import { save } from "./save"; test("keeps one", () => { save("a"); expect(cache.isDirty).toBe(true); });`,
    `${CACHE} import { save } from "./save"; test("keeps one", () => { save("a"); expect(cache.keys).toStrictEqual(["a"]); });`,
    `${CACHE} test("keeps one", () => { expect(cache.set("a", 1)).toBe(true); expect(cache.size).toBe(1); });`,
    // Two modules must agree, and a change to one of them breaks the test.
    `${KINDS} test("has every kind", () => { expect(kindEnum.enumValues).toEqual([...KINDS]); });`,
    `${KINDS} test("has every kind", () => { expect(kindEnum.enumValues).toEqual([KINDS.first, "other"]); });`,
    `${KINDS} test("has every kind", () => { expect(kindEnum).toMatchObject({ enumValues: KINDS }); });`,
  ],
  invalid: [
    // Nothing ran before it.
    `${CACHE} test("keeps one", () => { expect(cache.size).toBe(1); });`,
    `${CACHE} test("keeps one", () => { expect(cache.size).toBe(1); cache.set("a", 1); });`,
    `${CACHE} test("keeps one", () => { expect(cache.name).toBe("a"); expect(cache.size).toBe(1); });`,
    // A constant stays what it was, and so does a name when another object was called.
    'import { LIMITS } from "./limits"; test("allows a hundred", () => { run(); expect(LIMITS.max).toBe(100); });',
    'import { MAX } from "./limits"; test("allows a hundred", () => { run(); expect(MAX).toBe(100); });',
    'import { limits } from "./limits"; test("allows a hundred", () => { run(); expect(limits.name).toBe("api"); });',
    // The same module on both sides, or a name of this test.
    'import { kinds, FIRST } from "./kinds"; test("has every kind", () => { expect(kinds.all).toEqual([FIRST, "other"]); });',
    'import { kinds } from "./kinds"; test("has every kind", () => { expect(kinds.all).toEqual([kinds.first, "other"]); });',
    'import { kinds } from "./kinds"; const FIRST = "a"; test("has every kind", () => { expect(kinds.all).toEqual([FIRST, "other"]); });',
    // A key and a field only look like the import.
    `${KINDS} test("has every kind", () => { expect(kindEnum.enumValues).toEqual([{ KINDS: 1 }]); });`,
  ].map((code) => ({ code, errors: code.includes('"a"); expect(cache.size)') ? 2 : 1 })),
});

// A call that can change nothing of the import must not hide that the check restates it.
const LIMIT = 'import { limits } from "./limits"; import { vi } from "vitest";';
const restatedAfter = (call: string): string =>
  `${LIMIT} test("allows a hundred", () => { ${call}; expect(limits.max).toBe(100); });`;
tester.run("no-unfailable-test (a call that changes nothing before it)", getRule("no-unfailable-test"), {
  valid: [
    // Code that waited for the clock runs now.
    "vi.advanceTimersByTime(1000)",
    "vi.runAllTimers()",
    "jest.runOnlyPendingTimers()",
    // A getter reads the environment, a global or the clock again.
    'vi.stubEnv("MAX", "100")',
    'vi.stubGlobal("navigator", { deviceMemory: 100 })',
    "vi.useFakeTimers()",
    'vi.setSystemTime(new Date("2026-01-01"))',
    'vi.spyOn(Date, "now").mockReturnValue(5)',
    'vi.spyOn(limits, "max", "get").mockReturnValue(100)',
    "jest.useFakeTimers()",
    "jest.setSystemTime(0)",
    'jest.spyOn(limits, "max", "get")',
    // The code under test runs inside the call, or behind it.
    "console.log(run())",
    "vi.fn(run)()",
    "Object.values(loaders).forEach(run)",
    "Object.assign(limits, { max: 100 })",
    'Object.defineProperty(limits, "max", { value: 100 })',
    // A name of this file, and not the global.
    "const Number = run; Number(1)",
  ].map((call) => restatedAfter(call)),
  invalid: [
    'console.log("checks the limit")',
    "console.table(limits)",
    "expect.assertions(1)",
    "expect.hasAssertions()",
    "vi.fn()",
    "vi.clearAllMocks()",
    "jest.clearAllMocks()",
    "jest.setTimeout(1000)",
    "Math.max(1, 2)",
    'Number("1")',
    "String(1)",
    "Boolean(1)",
    "Array.from([1])",
    "Object.keys(limits)",
    "Object.assign({}, limits)",
    'JSON.stringify({ a: "b" })',
    'Symbol("a")',
    "Date.now()",
    'RegExp("a")',
  ].map((call) => ({ code: restatedAfter(call), errors: [{ messageId: "restated" }] })),
});

/** `passwordHash`, `password_hash` and `PASSWORD_HASH`. */
const spelled = (word: string): readonly string[] => [`${word}Hash`, `${word}_hash`, `${word.toUpperCase()}_HASH`];
const HASHES_OF_SECRETS = [
  ...["password", "pass", "pwd", "pin", "secret", "token", "passwd", "otp", "jwt", "passphrase"].flatMap(spelled),
  ...["bcrypt", "argon2", "scrypt"].flatMap(spelled),
  ...["apiKeyHash", "api_key_hash", "apikey_hash", "API_KEY_HASH"],
  ...["recoveryCodeHash", "recovery_code_hash", "RECOVERY_CODE_HASH"],
];
const PLAIN_HASHES = [
  "hash",
  "codeHash",
  "cache_key_hash",
  ...["commit", "content", "etag", "file", "git", "block"].flatMap(spelled),
];
tester.run("no-sensitive-output (the hash of a secret)", getRule("no-sensitive-output"), {
  valid: [
    ...PLAIN_HASHES.flatMap((name) => [`c.json({ ${name}: file.${name} });`, `logger.info({ ${name} }, "saved");`]),
    'c.json({ hasPasswordHash: user.passwordHash !== null, passwordHash: "is set by the server" });',
    'logger.info({ passwordHash: user.passwordHash !== null, passwordHashVersion: 2 }, "signed in");',
    "c.json({ hashAlgorithm, passwordHashedAt: user.passwordHashedAt });",
    // A log line may name a token by a hash that it makes.
    'logger.info({ tokenHash: hashToken(token) }, "used");',
    'logger.info({ passwordHash: redact(user.passwordHash), hash: user.avatarHash }, "saved");',
    // The project's own list replaces this one.
    { code: "c.json({ tokenHash: session.tokenHash });", options: [{ sensitiveWords: ["ssn"] }] },
  ],
  invalid: HASHES_OF_SECRETS.flatMap((name) => [
    `c.json({ ${name}: user.${name} });`,
    `c.json({ value: user.${name} });`,
    `res.json(user.${name});`,
    `logger.info({ ${name}: user.${name} }, "signed in");`,
    `logger.info(${name});`,
    `logger.info({ ${name}: hash }, "signed in");`,
    `logger.info({ password: user.${name} }, "signed in");`,
    `c.json({ user_${name}: user.user_${name} });`,
  ]).map((code) => ({ code, errors: [{ messageId: "sensitiveValue" }] })),
});

// The hash of a random token names it in a log and opens nothing, whether the line makes it or a const above.
tester.run("no-sensitive-output (a hash that a const makes)", getRule("no-sensitive-output"), {
  valid: [
    "const tokenHash = hashToken(token); logger.info({ tokenHash });",
    'const tokenHash = await hashToken(token); logger.info({ tokenHash }, "used");',
    "const tokenHash = sha256(token); logger.info({ tokenHash: tokenHash });",
    'const tokenHash = createHash("sha256").update(token).digest("hex"); logger.info(`used ${tokenHash}`);',
    "const apiKeyHash = crypto.hash(key); logger.info({ apiKeyHash });",
    "const jwt_hash = computeHash(jwt) as string; logger.info(jwt_hash);",
    "const hash = hashToken(token); logger.info({ tokenHash: hash });",
    "const tokenHash = hashToken(token); logger.info({ token: tokenHash });",
    "const tokenHash = hashToken(token); const fields = { tokenHash }; logger.info(fields);",
    "logger.info({ tokenHash: sha256(token) });",
    "logger.info({ token: await hashToken(token), apiKeyHash: crypto.hash(key) });",
    'logger.info({ passwordHash: redact(sha256(password)), password: "[redacted]" });',
  ],
  invalid: [
    // It comes from the store, so it is the one that a stolen log is compared with.
    "const tokenHash = user.tokenHash; logger.info({ tokenHash });",
    "const tokenHash = await getTokenHash(user); logger.info({ tokenHash });",
    "const tokenHash = await store.findHash(id); logger.info({ tokenHash });",
    "const { tokenHash } = hashToken(token); logger.info({ tokenHash });",
    "let tokenHash = hashToken(token); tokenHash = user.tokenHash; logger.info({ tokenHash });",
    "function log(tokenHash: string) { logger.info({ tokenHash }); }",
    // Whoever reads the log guesses what a person chose, or a code of a few digits.
    "const passwordHash = await bcrypt.hash(password, 12); logger.info({ passwordHash });",
    "const pinHash = sha256(pin); logger.info({ pinHash });",
    "const otpHash = sha256(otp); logger.info(otpHash);",
    "const hash = await hashPassword(password); logger.info({ passwordHash: hash });",
    "logger.info({ pinHash: sha256(pin) });",
    "logger.info({ passwordHash: sha256(pw) });",
    "logger.info({ otpHash: sha256(otp) });",
    "logger.info({ otp_hash: await crypto.hash(otp) });",
    'logger.info({ user: { passwordHash: createHash("sha256").update(pw).digest("hex") } });',
    "const fields = { argon2Hash: await argon2.hash(pw) }; logger.info(fields);",
    // The key says what it was made from.
    "logger.info({ password: await hashPassword(password) });",
    "const hash = sha256(password); logger.info({ user_password: hash });",
    // No visitor gets one.
    "const tokenHash = hashToken(token); c.json({ tokenHash });",
  ].map((code) => ({ code, errors: [{ messageId: "sensitiveValue" }] })),
});

tester.run("no-sensitive-output (what is no secret beside one)", getRule("no-sensitive-output"), {
  valid: [
    "logger.info(`Email: ${SEED_CREDENTIALS.manager.email}`);",
    "Sentry.captureException(cause, { tags: { ...(request && { path: request.path }) } });",
    'const refuse = (status: number, error: string) => Response.json({ error, code: "refused" }, { status });',
    'const refuse = (error: "expired" | "used") => Response.json({ error });',
  ],
  invalid: [
    "logger.info(`Password: ${SEED_CREDENTIALS.manager.password}`);",
    "logger.info(SEED_CREDENTIALS.manager);",
    "logger.info(request || fallback);",
    "const refuse = (error: unknown) => Response.json({ error });",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-json-parse-cast (a text in quotes)", getRule("no-json-parse-cast"), {
  valid: ['export const unescape = (raw: string) => JSON.parse(`"${raw}"`) as unknown as string;'],
  invalid: [
    'export const unescape = (raw: string) => JSON.parse(`"${raw}"`) as unknown as Settings;',
    "export const unescape = (raw: string) => JSON.parse(raw) as unknown as string;",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("disable-needs-reason (switched on again)", getRule("disable-needs-reason"), {
  valid: [
    "/* eslint-disable no-console -- the output under test */\nconsole.log(1);\n/* eslint-enable no-console */",
    "/* oxlint-disable no-console -- the output under test */\nconsole.log(1);\n/* oxlint-enable */",
  ],
  invalid: [
    "/* eslint-disable no-console -- the output under test */\nconsole.log(1);",
    "/* eslint-disable no-console -- the output under test */\nconsole.log(1);\n/* eslint-enable no-alert */",
    "/* eslint-disable no-console */\nconsole.log(1);\n/* eslint-enable no-console */",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("require-server-input-validation (only a schema reads it)", getRule("require-server-input-validation"), {
  valid: [
    '"use server"; export const authorize = async (params: any) => { const sent = zAuthorize.safeParse(params); return sent.success; };',
  ],
  invalid: [
    '"use server"; export const authorize = async (params: any) => { const sent = zAuthorize.safeParse(params); return load(params.id); };',
    '"use server"; export const authorize = async (params: Params) => load(params.id);',
    '"use server"; export const authorize = async (params: Params) => true;',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-leaky-test-globals (once for each global)", getRule("no-leaky-test-globals"), {
  valid: ['test("a", () => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; render(page); });'],
  invalid: [
    {
      code: 'test("a", () => { window.surveys = one; }); test("b", () => { window.surveys = two; window.layer = []; });',
      errors: 2,
    },
  ],
});

tester.run("no-weak-crypto (the list of leaked passwords)", getRule("no-weak-crypto"), {
  valid: [
    'import { createHash } from "node:crypto"; const sum = createHash("sha1").update(password).digest("hex"); await fetch(`https://api.pwnedpasswords.com/range/${sum.slice(0, 5)}`);',
  ],
  invalid: [
    {
      code: 'import { createHash } from "node:crypto"; const sum = createHash("sha1").update(password).digest("hex"); await save(sum);',
      errors: 1,
    },
    {
      code: 'import { createHash } from "node:crypto"; const sum = createHash("md5").update(password).digest("hex"); await fetch(`https://api.pwnedpasswords.com/range/${sum.slice(0, 5)}`);',
      errors: 1,
    },
  ],
});

tester.run("no-real-time-wait-in-tests (a stand-in that takes a while)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    'test("one at a time", async () => { const load = vi.fn(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); return 1; }); await runAll(load); });',
    'test("one at a time", async () => { api.load.mockImplementation(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); return 1; }); await runAll(api); });',
  ],
  invalid: [
    'test("one at a time", async () => { start(); await new Promise((resolve) => setTimeout(resolve, 50)); expect(done).toBe(true); });',
    'test("one at a time", async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); }); expect(done).toBe(true); });',
  ].map((code) => ({ code, errors: 1 })),
});

const PAUSE = "await new Promise((resolve) => setTimeout(resolve, 50));";
const inTest = (body: string): string => `test("runs", async () => { ${body} });`;
tester.run("no-real-time-wait-in-tests (waits that end for a reason)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    // A generator runs `Effect.promise` in place, so the pause is a part of the loop around it.
    'import { Effect } from "effect"; const ready = Effect.gen(function* () { while (!server.isUp()) yield* Effect.promise(() => Bun.sleep(1)); });',
    'import { Effect } from "effect"; const ready = Effect.gen(function* () { for (let n = 0; n < 99; n++) { if (yield* check) return; yield* Effect.promise(() => Bun.sleep(1)); } });',
    // A function that calls itself again after the pause is a loop.
    "async function remove(dir, tries = 30) { try { await rm(dir); } catch (error) { if (tries === 0) throw error; await Bun.sleep(100); return remove(dir, tries - 1); } }",
    "const fire = async (n) => { const row = await find(n); if (row.ok) return; await Bun.sleep(100); return fire(n + 1); };",
    'import { Effect } from "effect"; const settle = (done, left = 200) => Effect.suspend(() => { if (done()) return Effect.void; if (left === 0) return Effect.fail("late"); return Effect.promise(() => Bun.sleep(10)).pipe(Effect.andThen(settle(done, left - 1))); });',
    // It goes round only while the answer is to come back later.
    "async function api() { for (let n = 0; n < 3; n++) { const res = await fetch(url); if (res.status === 429) { if (n < 2) { await Bun.sleep(2000); continue; } throw new Error('busy'); } return res; } }",
    // A timer that someone clears, or that keeps nothing running, ends what took too long.
    "setTimeout(() => child.kill(), 5000).unref();",
    "const timer = setTimeout(() => child.kill(), 5000); const code = await child.exited; clearTimeout(timer);",
    'await new Promise((resolve) => { const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 2000); child.once("exit", () => { clearTimeout(timer); resolve(); }); });',
    // A stand-in of `node:test`.
    inTest(`t.mock.method(client, "query", async (text) => { ${PAUSE} return query(text); }); await run();`),
    // Nothing came in the meantime, or nothing ran between the two looks.
    inTest(`const before = app.requests.length; stop(); ${PAUSE} expect(app.requests).toHaveLength(before);`),
    inTest(`const before = calls.length; ${PAUSE} assert.equal(calls.length, before, "No call.");`),
    inTest(`stop(); expect(sent).toEqual([clear]); ${PAUSE} expect(sent).toEqual([clear]);`),
    inTest(`${PAUSE} assert.equal(settled, false);`),
    // Each call of the file's own sleep has one of these reasons.
    "const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); async function ready() { while (!(await isUp())) await pause(50); }",
    "function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); } const isLate = (work) => Promise.race([work.then(() => false), sleep(500).then(() => true)]);",
  ],
  invalid: [
    'import { Effect } from "effect"; const ready = Effect.gen(function* () { for (let n = 0; n < 9; n++) { yield* Effect.promise(() => Bun.sleep(1)); } });',
    "async function wait() { for (let n = 0; n < 3; n++) { if (n < 2) { await Bun.sleep(2000); continue; } return; } }",
    // It counts its calls, and asks nothing.
    "async function wait(left) { if (left === 0) return; await Bun.sleep(100); return wait(left - 1); }",
    "const timer = setTimeout(() => child.kill(), 5000); await child.exited;",
    // The test goes on when the timer runs. Stopping it in the end only tidies up.
    inTest(
      "const timer = setTimeout(() => job.finish(), 500); try { await job.isDone; } finally { clearTimeout(timer); }",
    ),
    "let timer; afterEach(() => clearTimeout(timer)); test('runs', async () => { timer = setTimeout(() => job.finish(), 500); await job.isDone; });",
    // Who gives up early still waited for the clock.
    'await new Promise((resolve, reject) => { const timer = setTimeout(resolve, 1500); signal.addEventListener("abort", () => { clearTimeout(timer); reject(); }); });',
    // A fixture is a part of the test.
    `const it = test.extend({ page: async ({ page }, use) => { ${PAUSE} await use(page); } });`,
    `exports.settle = async () => { ${PAUSE} };`,
    // Nothing here shows who calls it, or what the test looks at afterwards.
    inTest(`chrome.tabs.get = async (id) => { ${PAUSE} return get(id); }; await run();`),
    inTest(`await runJobs({ "mail.send": async () => { ${PAUSE} sent += 1; } });`),
    inTest(`client.method("query", async () => { ${PAUSE} return rows; }); await run();`),
    `test.each([{ name: "a", check: async () => { ${PAUSE} expect(job.isDone).toBe(true); } }])("$name", async ({ check }) => { job.start(); await check(); });`,
    // It was open, and has to open again.
    inTest(`expect(link.isOpen).toBe(true); link.drop(); ${PAUSE} expect(link.isOpen).toBe(true);`),
    inTest(`const before = link.isOpen; link.drop(); ${PAUSE} expect(link.isOpen).toBe(before);`),
    inTest(`job.start(); ${PAUSE} assert(!job.isRunning);`),
    // The time has a part that is always there.
    inTest("job.start(); await Bun.sleep(1000 + Math.random() * 100); expect(job.isDone).toBe(true);"),
    // `unref()` lets the process end. Whoever awaits the timer still waits for it.
    inTest("job.start(); await new Promise((done) => setTimeout(done, 500).unref()); expect(job.isDone).toBe(true);"),
    "const pause = (ms) => new Promise((done) => setTimeout(done, ms).unref()); test('runs', async () => { job.start(); await pause(500); expect(job.isDone).toBe(true); });",
    inTest(`expect(state).toBe("idle"); start(); ${PAUSE} expect(state).toBe("done");`),
    inTest(`const before = calls.length; ${PAUSE} expect(calls.length).toBe(before + 1);`),
    inTest(`const wanted = names.length; ${PAUSE} expect(calls.length).toBe(wanted);`),
    inTest(`${PAUSE} assert.equal(calls.length, 1);`),
    "const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); async function ready() { while (!(await isUp())) await pause(50); await pause(200); }",
    "export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); async function ready() { while (!(await isUp())) await pause(50); }",
    "const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); use(pause);",
  ].map((code) => ({ code, errors: 1 })),
});

const INSTALLED = "const scope = new URL(self.registration.scope);";
const MANUAL = [{ requireManualRedirect: true }];
tester.run("require-fetch-deadline (a page's own files)", getRule("require-fetch-deadline"), {
  valid: [
    `${INSTALLED} const WASM = new URL(\`app.wasm?v=\${build}\`, scope); await fetch(WASM);`,
    `${INSTALLED} const pageUrl = (isFresh) => isFresh ? new URL("index.html?b=1", scope) : new URL("index.html", scope); await fetch(pageUrl(true));`,
    "const url = build ? `i18n/${id}.json?b=${build}` : `i18n/${id}.json`; await fetch(url);",
    'await fetch(location.pathname, { headers: { Accept: "text/markdown" } });',
    // A service worker hands on what the page asked for.
    'self.addEventListener("fetch", (event) => { event.respondWith(fetch(event.request)); });',
    'self.addEventListener("fetch", (event) => { const { request } = event; event.respondWith((async () => await fetch(request))()); });',
    'self.addEventListener("fetch", (event) => { const request = event.request; event.respondWith(fetch(request)); });',
    'addEventListener("fetch", (event) => { event.respondWith(fetch(event.request)); });',
    // A `declare` gives the worker's own `self` a type, and no other value.
    'declare const self: ServiceWorkerGlobalScope; self.addEventListener("fetch", (event) => { event.respondWith(fetch(event.request)); });',
    'const worker = self as unknown as ServiceWorkerGlobalScope; worker.addEventListener("fetch", (event) => { event.respondWith(fetch(event.request)); });',
    `declare const self: ServiceWorkerGlobalScope; ${INSTALLED} await fetch(new URL("app.wasm", scope));`,
    "await fetch(document.location.href);",
    'await fetch(self.location.origin + "/users");',
  ],
  invalid: [
    `const scope = new URL(API_URL); await fetch(new URL("users", scope));`,
    // The caller's text can be a whole address.
    `${INSTALLED} const assetUrl = (path) => new URL(path, scope); await fetch(assetUrl(given));`,
    `${INSTALLED} const assetUrl = (path) => path ? new URL(path, scope) : API_URL; await fetch(assetUrl("a"));`,
    "const url = build ? `i18n/${id}.json` : API_URL; await fetch(url);",
    "await fetch(`${host}${location.pathname}`);",
    "await fetch(hook.location.href);",
    "export const call = async (location: Place) => await fetch(location.href);",
    "export const call = async (document: Place) => await fetch(document.location.href);",
    "export const call = async (window: Frame) => await fetch(window.location.pathname);",
    'class Shop { async list() { const self = this; return await fetch(self.location.origin + "/orders"); } }',
    "class Shop { async list() { const self = this; return await fetch(new URL('orders.json', self.registration.scope)); } }",
    "await fetch(new URL('users', hook.registration.scope));",
    // The visitor picks the base.
    "const base = new URL(target, location.href); await fetch(new URL('users', base));",
    // A name proves no address. A server can't even ask for a path, so these are other hosts.
    'import { apiPath } from "./config"; await fetch(apiPath);',
    'await fetch(buildPath("/users", id));',
    "export async function charge(basePath: string, id: string) { return await fetch(`${basePath}/charges/${id}`, { method: 'POST' }); }",
    "class Orders { constructor(private readonly basePath: string) {} async list() { const { basePath } = this; return await fetch(`${basePath}/orders`); } }",
    // Something on the page waits for the answer.
    '"use client"; export function Orders({ api }) { const [orders, setOrders] = useState(null); useEffect(() => { fetch(`${api}/orders`).then((answer) => answer.json()).then(setOrders); }, [api]); return orders === null ? <Spinner /> : <List orders={orders} />; }',
    '"use client"; export function save(url) { setBusy(true); fetch(url).finally(() => setBusy(false)); }',
    'if (typeof window !== "undefined") { fetch(SOUND).then((answer) => answer.arrayBuffer()).then(play); }',
    // No one shows that the library has a deadline, or that a library calls it.
    { code: "const tools = { fetch: (url: string, init: RequestInit) => fetch(url, init) };", options: MANUAL },
    {
      code: 'import { createClient } from "some-database"; export const db = createClient(URL, { fetch: (url: string, init: RequestInit) => fetch(url, init) });',
      options: MANUAL,
    },
    'await fetch(apiUrl("/files"));',
    'await fetch(formatPath("/api/files"));',
    'app.on("fetch", (event) => fetch(event.request));',
    'bus.addEventListener("fetch", (event) => fetch(event.request));',
    'class Bus { start() { const self = this; self.addEventListener("fetch", (event) => fetch(event.request)); } }',
    'import { addEventListener } from "./bus"; addEventListener("fetch", (event) => fetch(event.request));',
    'self.addEventListener("message", (event) => { event.waitUntil(fetch(event.data.url)); });',
    // On a server, a stalled request that nobody waits for keeps its socket.
    "export function warm(url) { void fetch(url); }",
    'if (typeof window !== "undefined") { void fetch(SOUND).catch(() => {}); }',
    '"use client"; export async function load(url) { const answer = await fetch(url); return answer.json(); }',
    '"use client"; export function load(url) { return fetch(url); }',
    {
      code: "export async function call(url: string, init: RequestInit) { return await fetch(url, init); }",
      options: MANUAL,
    },
    {
      code: "const call = (url: string, init: RequestInit) => fetch(url, init); await call(link, {}); export const options = { fetch: call };",
      options: MANUAL,
    },
    {
      code: "export const client = createClient({ fetch: async (url, init) => await fetch(url, { headers: init.headers }) });",
      options: MANUAL,
    },
  ].map((one) => ({ ...(typeof one === "string" ? { code: one } : one), errors: [{ messageId: "missingSignal" }] })),
});

tester.run("env-only-in-config (what no config module can hold)", getRule("env-only-in-config"), {
  valid: [
    ...["APPDATA", "LOCALAPPDATA", "ProgramFiles", "SystemRoot", "windir", "COMSPEC", "PathExt"],
    ...[
      "DISPLAY",
      "WAYLAND_DISPLAY",
      "SSH_TTY",
      "SSH_CONNECTION",
      "npm_execpath",
      "npm_config_user_agent",
      "TEMP",
      "PWD",
    ],
    // Next.js replaces it where it stands.
    "NEXT_RUNTIME",
  ]
    .map((key) => `export const value = process.env.${key};`)
    .concat(['const programs = process.env["ProgramFiles(x86)"];']),
  invalid: [
    // A switch of the project: `!process.env.CI` turns a check off.
    "export const isChecked = () => !process.env.CI;",
    "export const value = process.env.CI_TOKEN;",
    // The caller of a handler is a visitor, and a service has its settings in one place.
    "export const list = (req, res) => { const limit = req.query.limit ?? process.env.DEFAULT_LIMIT; res.json({ limit }); };",
    "export function connect(options) { return open(options.token ?? process.env.VENDOR_TOKEN); }",
    "export function connect(url = '') { return open(url || process.env.DATABASE_URL); }",
    "export const found = (method) => method.names.filter((name) => process.env[name]);",
    "export const value = process.env.SSH_KEY;",
    "export const value = process.env.NEXT_RUNTIME_URL;",
    "const saved = load(); export const token = saved.token ?? process.env.VENDOR_TOKEN;",
    "export const token = process.env.VENDOR_TOKEN ?? 'none';",
    "export function connect(options) { return open(process.env.VENDOR_TOKEN ?? options.token); }",
    "export function connect(options) { return options.isLive ? process.env.LIVE_TOKEN : process.env.TEST_TOKEN2; }",
    "export const need = (name) => { const value = process.env[name]; if (!value) throw new Error(name); return value; };",
    "export const found = ['A_KEY', 'B_KEY'].filter((name) => process.env[name]);",
    "const NAMES = ['A_KEY', 'B_KEY']; export const found = NAMES.filter((name) => process.env[name]);",
  ].map((code) => ({ code, errors: code.includes("TEST_TOKEN2") ? 2 : 1 })),
});

tester.run("no-shell-exec (the number of a process)", getRule("no-shell-exec"), {
  valid: [
    "import { exec, spawn } from 'node:child_process'; const child = spawn(program, args); exec(`taskkill /pid ${child.pid} /T /F`);",
    "import { execSync } from 'node:child_process'; execSync(`ps -o rss= -p ${process.pid}`);",
    "import { execSync } from 'node:child_process'; execSync(`ps -o rss= -p ${globalThis.process.pid}`);",
    "import process from 'node:process'; import { execSync } from 'node:child_process'; execSync(`ps -o rss= -p ${process.pid}`);",
  ],
  invalid: [
    "import { exec } from 'node:child_process'; app.post('/stop', (req) => { exec(`taskkill /pid ${req.body.pid} /T`); });",
    "import { exec } from 'node:child_process'; export const stop = (job: Job) => { exec(`taskkill /pid ${job.pid} /T`); };",
    // A name that someone else fills.
    "import { execSync } from 'node:child_process'; export async function POST(req) { const { process } = await req.json(); execSync(`kill -9 ${process.pid}`); }",
    "import { execSync } from 'node:child_process'; export async function POST(req) { const process = await req.json(); execSync(`kill -9 ${process.pid}`); }",
    "import { execSync } from 'node:child_process'; export function stopAll(processes) { for (const process of processes) execSync(`kill -9 ${process.pid}`); }",
    "import { execSync } from 'node:child_process'; export const stop = (process: { pid: string }) => execSync(`kill ${process.pid}`);",
    "import { execSync } from 'node:child_process'; import type { ChildProcess } from './schema'; export const stop = (child: ChildProcess) => execSync(`kill ${child.pid}`);",
    "import { exec, spawn } from 'node:child_process'; const child = spawn(program, args); exec(`taskkill /pid ${child.pid} ${flags}`);",
    "import { exec, spawn } from 'node:child_process'; const child = spawn(program, args); exec(`echo ${child.spawnfile}`);",
  ].map((code) => ({ code, errors: 1 })),
});

const envRead = (code: string, source: string) => ({ code, errors: [{ messageId: "envAccess", data: { source } }] });
tester.run("env-only-in-config (one report for one read)", getRule("env-only-in-config"), {
  valid: [
    "spawn(command, { env: { ...process.env! } });",
    "spawn(command, { env: { ...(process.env as Env)! } });",
    "spawn(command, { env: { ...(<Env>process.env) } });",
  ].map((code) => ({ code, filename: "src/run.ts" })),
  invalid: [
    envRead('import proc from "node:process"; const { env } = proc;', "proc.env"),
    envRead('import * as proc from "node:process"; const { env: vars } = proc;', "proc.env"),
    envRead('import proc from "node:process"; const { env = {} } = proc;', "proc.env"),
    envRead('import process from "node:process"; const { env } = process;', "process.env"),
    envRead('const { env } = require("node:process");', "env"),
    envRead("const { env } = process;", "process.env"),
    envRead("const { env } = Bun;", "Bun.env"),
    envRead("const { env } = globalThis.Deno;", "Deno.env"),
  ].map((one) => ({ ...one, filename: "src/run.ts" })),
});

// Nobody can time what a page compares for its own visitor, also when it takes the value from its address.
const inPage = (code: string): string => `const params = new URLSearchParams(window.location.search); ${code}`;
tester.run("no-plain-secret-compare (a page and its own state)", getRule("no-plain-secret-compare"), {
  valid: [
    inPage("export const isSame = (state: State, event: AuthEvent) => state.authHeader === event.authHeader;"),
    inPage(
      'function isSame(state, event) { const sent = typeof event.authHeader === "string" ? event.authHeader : ""; return state.authHeader === sent; } export const same = isSame({ authHeader: params.get("auth") }, next);',
    ),
    inPage('export const isSame = () => params.get("token") === state.token;'),
    'export const isSame = () => new URL(window.location.href).searchParams.get("token") === state.token;',
    'const query = new URL(window.location.href).searchParams; export const isSame = () => query.get("token") === state.token;',
    'const searchParams = new URLSearchParams(location.search); export const isSame = () => window.name !== "" && searchParams.get("token") === state.token;',
    'export function Page() { const [searchParams] = useSearchParams(); return window.name !== "" && searchParams.get("token") === state.token; }',
    'export function Page() { const { hash: token } = useLocation(); return window.name !== "" && token === state.token; }',
    'export function check(form) { const formData = new FormData(form); return window.name !== "" && formData.get("token") === state.token; }',
  ],
  invalid: [
    // A helper that a server and a page share.
    'export const lang = () => document.documentElement.lang; export const isKnown = (c: Context, session: Session) => getCookie(c, "session_token") === session.token;',
    "export const width = () => window.innerWidth; export const isKnown = async (session: Session) => (await cookies()).get('token')?.value === session.token;",
    'export const width = () => window.innerWidth; export const isKnown = (request: Request, session: Session) => new URL(request.url).searchParams.get("token") === session.token;',
    'export const width = () => window.innerWidth; export const isKnown = (request: NextRequest, session: Session) => request.nextUrl.searchParams.get("token") === session.token;',
    'export const width = () => window.innerWidth; export const isKnown = (request: Request, session: Session) => { const { searchParams } = new URL(request.url); return searchParams.get("token") === session.token; };',
    inPage("export const isAdmin = (req: Request) => req.headers.get('x-token') === config.adminToken;"),
    inPage("export const isAdmin = (token: string) => token === process.env.ADMIN_TOKEN;"),
  ].map((code) => ({ code, errors: [{ messageId: "plainCompare" }] })),
});

const readsPath = "export const file = (request: Request) => decodeURIComponent(new URL(request.url).pathname);";
tester.run("no-unguarded-throwing-builtin (a script's own server)", getRule("no-unguarded-throwing-builtin"), {
  valid: ["apps/desktop/engine/scripts/serve.ts", "tools/script/serve.ts"].map((filename) => ({
    code: readsPath,
    filename,
  })),
  // Astro keeps browser code in `src/scripts`, and `app/scripts/` can be a page.
  invalid: ["src/scripts/menu.ts", "web/app/scripts/page.tsx", "src/routes/scripts/list.ts", "src/serve.ts"].map(
    (filename) => ({
      code: readsPath,
      filename,
      errors: [{ messageId: "unguarded", data: { name: "decodeURIComponent" } }],
    }),
  ),
});

const reported = (messageId: string, codes: readonly string[]) =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

const queryClientRule = getRule("use-tanstack-query-stable-client");
tester.run("use-tanstack-query-stable-client (a server renders it once)", queryClientRule, {
  valid: [
    "export default async function Page() { const client = new QueryClient(); await client.prefetchQuery(posts); return <Posts state={dehydrate(client)} />; }",
    "const Page = async () => { const client = new QueryClient(); return <Posts state={dehydrate(client)} />; };",
  ],
  invalid: reported("unstableClient", [
    "export default function Page() { const client = new QueryClient(); return <Posts client={client} />; }",
    // The function inside is async, and the component isn't.
  ]),
});

const REUSED =
  "const reads = new Map(); async function read(key, load) { const hit = reads.get(key); if (hit) { reads.set(key, hit); return hit.value; } const value = await load(); reads.set(key, { value }); return value; }";
tester.run("safe-redirect (a cache whose key the request made)", getRule("safe-redirect"), {
  valid: [
    `${REUSED} export async function GET(request) { const id = new URL(request.url).searchParams.get("id"); const row = await read(id, () => db.prepare(ONE).bind(id).first()); return Response.redirect(row.url); }`,
  ],
  invalid: reported("unsafeRedirect", [
    `${REUSED} export async function GET(request) { const next = new URL(request.url).searchParams.get("next"); const row = await read("next", () => ({ url: next })); return Response.redirect(row.url); }`,
    'const seen = new Map(); export function GET(request) { const next = new URL(request.url).searchParams.get("next"); seen.set(next, seen.get(next)); const [first] = seen.keys(); return Response.redirect(first); }',
    'const seen = new Map(); export function GET(request) { const next = new URL(request.url).searchParams.get("next"); seen.set("a", next); seen.set("a", seen.get("a")); return Response.redirect(seen.get("a")); }',
  ]),
});

tester.run("safe-redirect (an address that is written out)", getRule("safe-redirect"), {
  valid: [
    'window.location.href = "mailto:help@example.com";',
    'window.location.href = "tel:+15550100";',
    'window.location.href = "?tab=billing";',
    'window.location.href = "#billing";',
    'c.redirect("https://app.example.com:8443/teams");',
    'c.redirect("https://localhost:3000");',
    'c.redirect("https://app.example.com?tab=billing");',
  ],
  invalid: reported("unsafeRedirect", [
    'window.location.href = "javascript:alert(1)";',
    'c.redirect("//evil.example");',
    'c.redirect("https://app.example.com:8443@evil.example");',
    'c.redirect("https://app.example.com:pass@evil.example/teams");',
    'c.redirect("http://app.example.com:8080/teams");',
    "c.redirect(`https://app.example.com:${c.req.query('port')}`);",
  ]),
});

tester.run("database-clock (consts, another set, and createdAt)", getRule("database-clock"), {
  valid: [
    "cache.set({ expiresAt: new Date() });",
    "new Map().set({ expiresAt: new Date() }, row);",
    "form.update().set({ sentAt: new Date() });",
    "const row = { startedAt: new Date() }; Object.values(row);",
    "new Sheet().values({ sentAt: new Date() });",
    "const sheet = sheet.rows(); sheet.values({ sentAt: new Date() });",
    'timestamp("createdAt").notNull().defaultNow();',
    "const now = await readClock(tx); await tx.update(orders).set({ paidAt: now });",
    "const now = new Date(paid); await db.update(orders).set({ paidAt: now });",
  ],
  invalid: [
    ...reported("appClock", [
      "const now = new Date(); await db.update(orders).set({ paidAt: now });",
      "const paidAt = isPaid ? new Date() : null; await db.update(orders).set({ paidAt });",
      "const now = new Date(); await db.update(orders).set({ paidAt: given ?? now });",
      "const row = { id, paidAt: new Date() }; await db.insert(orders).values(row);",
      "const row = { id, paidAt: new Date() }; await db.insert(orders).values([row]);",
      "const changes = { paidAt: new Date() }; await db.with(recent).update(orders).set(changes);",
      "const query = db.update(orders); await query.set({ paidAt: new Date() });",
      "const query = db.insert(orders); await query.values({ paidAt: new Date() });",
      "await db.insert(orders).overridingSystemValue().values({ paidAt: new Date() });",
      // One mistake, and one report.
      "const now = new Date(); await db.insert(orders).values({ createdAt: now, updatedAt: now });",
      "const row = { paidAt: new Date() }; await db.insert(orders).values(row).onConflictDoUpdate({ target: orders.id, set: row });",
    ]),
    ...reported("txStartClock", ["const now = sql`now()`; await db.update(orders).set({ paidAt: now });"]),
    ...reported("nonCreationDefaultNow", ['timestamp("updatedAt").notNull().defaultNow();']),
  ],
});

const builtinRule = getRule("no-unguarded-throwing-builtin");
tester.run("no-unguarded-throwing-builtin (more loops, and more ways to read a store)", builtinRule, {
  valid: [
    "try { req.query.names.forEach((name) => { save(decodeURIComponent(req.query[name])); }); } catch (error) { refuse(error); }",
    "try { names.reduceRight((all, name) => all + decodeURIComponent(req.query[name]), ''); } catch (error) { refuse(error); }",
    'JSON.parse(localStorageMock["cart"]);',
  ],
  invalid: reported("unguarded", [
    'JSON.parse(localStorage?.getItem("cart") ?? "[]");',
    'JSON.parse(localStorage["cart"]);',
    'const text = localStorage?.["cart"]; JSON.parse(text);',
    'JSON.parse(window.localStorage!.getItem("cart")!);',
    // A later run, which the `try` is no longer around.
    "try { setTimeout(() => { save(decodeURIComponent(req.query.name)); }, 1); } catch (error) { refuse(error); }",
  ]),
});

const zodFile = (code: string): string => `import { z } from "zod";\n${code}`;
const NAMESPACE = 'import * as t from "drizzle-orm/pg-core";\n';
const NAMED = 'import { pgTable, pgTableCreator } from "drizzle-orm/pg-core";\n';
const schemaFile = (code: string) => ({ code, filename: "src/db/schema.ts" });
tester.run("schema-table-exports (a namespace, and a list of exports)", getRule("schema-table-exports"), {
  valid: [
    `${NAMESPACE}export const teams = t.pgTable("teams", { id: t.uuid() });`,
    `${NAMESPACE}export const teams = t.pgTable.withRLS("teams", {});`,
    `${NAMESPACE}export const auth = t.pgSchema("auth"); export const teams = auth.table("teams", {});`,
    `${NAMESPACE}export const createTable = t.pgTableCreator((name) => name); export const teams = createTable("teams", {});`,
    `${NAMED}const teams = pgTable("teams", {}); const users = pgTable("users", {}); export { teams, users as people };`,
    `${NAMED}export { teams }; const createTable = pgTableCreator((name) => name); const teams = createTable("teams", {});`,
    `${NAMED}const teams = pgTable("teams", {}); type Team = typeof teams.$inferSelect; interface Row { id: string } export { teams, type Team, Row };`,
  ].map((code) => schemaFile(code)),
  invalid: reported("nonTableExport", [
    `${NAMESPACE}export const id = t.uuid("id");`,
    `${NAMESPACE}export const rows = t.pgTable("teams", {}).select();`,
    'import * as t from "./tools.ts";\nexport const teams = t.pgTable("teams", {});',
    `${NAMED}const teams = pgTable("teams", {}); const find = () => 1; export { teams, find };`,
    `${NAMED}function find() { return 1; } export { find };`,
    `${NAMED}export { missing };`,
    'import { find } from "../queries.ts";\nexport { find };',
  ]).map((given) => ({ ...given, filename: "src/db/schema.ts" })),
});

const THREE = "const one = 1; const two = 2; const three = 3;";
const junkFile = (code: string) => ({ code, filename: "/repo/src/billing/utils.ts" });
tester.run("no-junk-drawer-folders (types that a list exports)", getRule("no-junk-drawer-folders"), {
  valid: [
    "type A = 1; type B = 2; type C = 3; export type { A, B, C };",
    "type A = 1; type B = 2; type C = 3; export { type A, type B, type C };",
    `${THREE} type C = 3; export { one, two, type C };`,
  ].map((code) => junkFile(code)),
  invalid: reported("junkFile", [
    `${THREE} export { one, two, three };`,
    `${THREE} type C = 3; export { one, two, three, type C };`,
  ]).map((given) => ({ ...given, filename: "/repo/src/billing/utils.ts" })),
});

tester.run("no-confusable-identifiers (a letter of a formula)", getRule("no-confusable-identifiers"), {
  valid: [
    "const \u0394t = 1;",
    "const \u03B8max = 1;",
    "const max\u03B8_2 = 1;",
    "const $\u03BB1 = 1;",
    "class Wave { #\u03C9min = 1; }",
    "const \u0394time = 1;",
    "const \u03B50 = 1;",
    "const \u03C4_max = 1;",
    "const x\u03B8 = 1;",
  ],
  invalid: reported("confusable", [
    // These look like o, y, a, v and p.
    "const \u03C3rder = 1;",
    "const \u03B3ear = 1;",
    "const \u0394\u03B1mount = 1;",
    "const \u03BDalue = 1;",
    "const \u03C1age = 1;",
    // Any letter of a Greek alphabet reads as a Latin one inside a word.
    "const us\u03B5r = 1;",
    "const \u03C4oken = 1;",
    "const toke\u03B7 = 1;",
    "const stat\u03BCs = 1;",
    "const max\u03C4oken = 1;",
    // A Cyrillic letter, and a Latin one that isn't ASCII, beside the letter of a formula.
    "const \u0394\u0430t = 1;",
    "const \u0394\u0251t = 1;",
  ]),
});

const nextResponse = 'import { NextResponse } from "next/server";\n';
tester.run("nextjs-security (headers that are written out)", getRule("nextjs-security"), {
  valid: [
    'export const proxy = () => NextResponse.next({ headers: { "x-robots-tag": "noindex", "X-Frame-Options": "DENY" } });',
    'const HEADERS = { "x-robots-tag": "noindex" };\nexport const proxy = () => NextResponse.next({ headers: HEADERS });',
    'const TAG = "noindex";\nexport const proxy = () => NextResponse.next({ headers: { "x-robots-tag": TAG } });',
    'const H = { "x-a": "b" };\nconst G = H;\nexport const proxy = () => NextResponse.next({ headers: G });',
  ].map((code) => nextResponse + code),
  invalid: reported(
    "responseHeaders",
    [
      'export const proxy = (request) => NextResponse.next({ headers: { "x-user": request.headers.get("x-user") } });',
      'export const proxy = (request) => NextResponse.next({ headers: { "x-a": "b", ...request.headers } });',
      'export const proxy = (name) => NextResponse.next({ headers: { [name]: "b" } });',
      // Next sets this one itself.
      'export const proxy = () => NextResponse.next({ headers: { "Content-Type": "text/html" } });',
      'export const proxy = (request) => { const headers = { "x-a": "b" }; headers.cookie = request.headers.get("cookie"); return NextResponse.next({ headers }); };',
      'export const proxy = (request) => { const headers = { "x-a": "b" }; Object.assign(headers, all(request)); return NextResponse.next({ headers }); };',
      // The same object under another name.
      'export const proxy = (request) => { const H = { "x-a": "b" }; const G = H; G.cookie = request.headers.get("cookie"); return NextResponse.next({ headers: H }); };',
      'export const proxy = (request) => { const H = { "x-a": "b" }; const G = H; H.cookie = request.headers.get("cookie"); return NextResponse.next({ headers: G }); };',
      'export const proxy = (request) => { const init = { headers: { "x-a": "b" } }; init.headers = request.headers; return NextResponse.next(init); };',
    ].map((code) => nextResponse + code),
  ),
});

const PIPE = 'import { Effect, pipe } from "effect";';
tester.run("effect-error-channel (pipe as a function)", getRule("effect-error-channel"), {
  valid: [
    `${PIPE} const user = pipe(Effect.tryPromise(() => load(id)), Effect.mapError((cause) => new LoadError({ cause })));`,
    `${PIPE} const user = pipe(Effect.tryPromise(() => load(id)), Effect.timeout(1000), Effect.orDie);`,
    `${PIPE} const user = pipe(Effect.try(() => read(text)), Effect.catch((error) => Effect.logError(error)));`,
  ],
  invalid: reported("missingCatchMapper", [
    `${PIPE} const user = pipe(Effect.tryPromise(() => load(id)), Effect.map(toView));`,
    // The step before it can't handle its failure.
    `${PIPE} const user = pipe(first, Effect.mapError(toError), Effect.andThen(Effect.tryPromise(() => load(id))));`,
    // In a method's pipe the first argument is a step, and the next one handles another value's failure.
    `${PIPE} const user = first.pipe(Effect.tryPromise(() => load(id)), Effect.mapError(toError));`,
  ]),
});

tester.run("effect-error-channel (a runner at the end of a pipe)", getRule("effect-error-channel"), {
  valid: [
    `${PIPE} Effect.succeed(1).pipe(Effect.runPromise);`,
    `${PIPE} Effect.succeed(1).pipe(Effect.asVoid).pipe(Effect.runFork);`,
    `${PIPE} Effect.succeed(1).pipe(Effect.runPromiseWith(services));`,
    `${PIPE} Effect.succeed(1).pipe(runtime.runPromise);`,
    `${PIPE} Effect.succeed(1).pipe(Effect.provide(live), NodeRuntime.runMain);`,
    `${PIPE} it("adds", () => Effect.succeed(1).pipe(Effect.runPromise));`,
    `${PIPE} it("adds", () => { return Effect.succeed(1).pipe(Effect.runPromise); });`,
    `${PIPE} const run = Effect.gen(function* () { onClose(() => Effect.succeed(1).pipe(Effect.runSync)); });`,
  ],
  invalid: [
    ...reported("floatingEffect", [
      `${PIPE} Effect.succeed(1).pipe(Effect.asVoid);`,
      `${PIPE} Effect.succeed(1).pipe(Effect.map(Effect.runSync));`,
    ]),
    ...reported("testReturnsEffect", [
      `${PIPE} it("adds", () => Effect.succeed(1).pipe(Effect.asVoid));`,
      `${PIPE} it("adds", () => { return Effect.succeed(1).pipe(Effect.asVoid); });`,
    ]),
    // It runs, in a runtime of its own.
    ...reported("nestedRun", [
      `${PIPE} const run = Effect.gen(function* () { return Effect.succeed(1).pipe(Effect.runPromise); });`,
      `${PIPE} const run = Effect.gen(function* () { Effect.succeed(1).pipe(Effect.runFork); });`,
    ]),
  ],
});

tester.run("no-unfailable-test (a query that throws)", getRule("no-unfailable-test"), {
  valid: [
    'it("lists what is paid", () => { render(<Orders status="paid" />); screen.getByText("First order"); });',
    'it("lists what is paid", () => { render(<Orders />); within(screen.getByRole("list")).getAllByRole("listitem"); });',
    'it("lists what is paid", () => { const { getByText } = render(<Orders />); getByText("First order"); });',
    'it("lists what is paid", () => { const view = render(<Orders />); view.getByLabelText("Status"); });',
    'it("opens an order", () => { cy.contains("First order"); });',
    'import { screen } from "@testing-library/react"; it("lists what is paid", () => { open(); screen.getByText("First order"); });',
    'it("lists what is paid", () => { const screen = render(<Orders />); screen.getByText("First order"); });',
  ],
  invalid: [
    'it("lists what is paid", () => { render(<Orders />); screen.queryByText("First order"); });',
    'it("lists what is paid", () => { render(<Orders />); screen.debug(); });',
    // Playwright's locator asks nothing by itself.
    'test("lists what is paid", ({ page }) => { page.getByText("First order"); });',
    'test("lists what is paid", ({ page }) => { const screen = page.locator("#orders"); screen.getByText("First order"); });',
    'it("opens an order", () => { cy.intercept("/orders"); cy.viewport(320, 480); cy.log("open"); });',
    'test("takes a number", () => {\n  // @ts-ignore\n  load("one");\n});',
    // The comment is about one argument, and nothing looks at the basket.
    'test("adds the item", () => { const basket = new Basket();\n  // @ts-expect-error a part of the item is enough\n  basket.add({ id: 1 });\n});',
    'test("empties the basket", () => { const basket = new Basket();\n  // @ts-expect-error private\n  basket.items = [1, 2];\n  basket.clear();\n});',
    // It finds the button, and never asks what the click did.
    'test("deletes the order", () => { const onDelete = vi.fn(); render(<Order onDelete={onDelete} />); fireEvent.click(screen.getByText("Delete")); });',
    'test("sends the form", () => { const { getByRole } = render(<Order />); fireEvent.click(getByRole("button")); });',
  ].map((code) => ({ code, errors: noAssertion })),
});

const LATEST = "const latest = useRef(0);";
tester.run("no-plain-secret-compare (a count, and a mark of a library)", getRule("no-plain-secret-compare"), {
  valid: [
    `${LATEST} async function open(load: () => Promise<Order>) { const token = ++latest.current; const order = await load(); if (token !== latest.current) return; show(order); }`,
    `${LATEST} async function open() { latest.current += 1; const token = latest.current; await wait(); if (token === latest.current) done(); }`,
    'import { skipToken } from "@tanstack/react-query"; export const isOn = (input: unknown) => input !== skipToken;',
    'import * as query from "@tanstack/query-core"; export const isOn = (input: unknown) => input !== query.skipToken;',
  ],
  invalid: reported("plainCompare", [
    "export function check(token: string) { return token !== store.token; }",
    // Whoever holds this token skips a check.
    'export const isFree = (req: Request) => req.headers.get("x-skip-token") === process.env.RATE_LIMIT_SKIP_TOKEN;',
    'import { env } from "./env"; export const isFree = (req: Request) => req.headers.get("x-skip-token") === env.CAPTCHA_SKIP_TOKEN;',
    'import { skipToken } from "./tokens"; export const isFree = (req: Request) => req.headers.get("x-skip-token") === skipToken;',
    // The guess is replaced, and not the secret.
    "export async function renew(req: Request, session: Session) { let refreshToken = (await req.json()).refreshToken; if (refreshToken !== session.refreshToken) { refreshToken = session.refreshToken; throw new Denied(); } return sign(session); }",
    "class Chat { connect(accessToken: string) { if (this.accessToken !== accessToken) { this.failures += 1; throw new Denied(); } return this.client; } }",
    "class Chat { connect(accessToken: string) { if (this.accessToken === accessToken) { this.accessToken = accessToken; } return this.client; } }",
  ]),
});

tester.run("no-raw-sql-sinks (a random ID)", getRule("no-raw-sql-sinks"), {
  valid: [
    "import { randomUUID } from \"node:crypto\"; export function up(db) { const id = randomUUID(); db.query(`INSERT INTO settings (id) VALUES ('${id}')`); }",
    "export function up(db) { db.query(`INSERT INTO settings (id) VALUES ('${crypto.randomUUID()}')`); }",
  ],
  invalid: [
    "import { nextId } from \"./ids\"; export function up(db) { const id = nextId(); db.query(`INSERT INTO settings (id) VALUES ('${id}')`); }",
    "import plan from \"./plan\"; export function up(db) { db.query(`INSERT INTO plans (name) VALUES ('${plan.name}')`); }",
    "const plan = require(file); exports.up = (db) => db.query(`DELETE FROM plans WHERE name = '${plan.name}'`);",
    "import { randomUUID } from \"./ids\"; export function up(db) { const id = randomUUID(); db.query(`INSERT INTO settings (id) VALUES ('${id}')`); }",
    // Another part of the program can write the file.
    'import { writeFileSync } from "node:fs"; export async function POST(req) { writeFileSync("./view.json", await req.text()); } export const load = (db) => { const view = require("./view.json"); return db.execute(sql.raw(`SELECT * FROM ${view.table}`)); };',
    "export async function POST(req) { const { process } = await req.json(); return pool.query(`SELECT pg_terminate_backend(${process.pid})`); }",
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-sensitive-output (an error of our own)", getRule("no-sensitive-output"), {
  valid: [
    'app.use((req, res) => { const error = new SessionEndedError("Sign in again."); res.status(401).json({ error: error.message }); });',
    "app.use((req, res) => { const error = new SessionEndedError(401, `Sign in again.`); res.status(401).json(error); });",
    // What changes is no part of the answer.
    'app.use((req, res) => { const error = new SessionEndedError("Sign in again."); error.status = 401; res.status(401).json({ error: error.message }); });',
    'export const POST = async (c) => { try { await save(); } catch (err) { if (!(err instanceof AppError)) throw err; err.requestId = c.get("requestId"); return c.json({ error: err.message }, 400); } };',
  ],
  invalid: [
    {
      code: "const tokenMessage = await load(); logger.warn(tokenMessage);",
      errors: [{ messageId: "sensitiveValue" }],
    },
    { code: 'const secretText = "abc"; logger.warn(secretText);', errors: [{ messageId: "sensitiveValue" }] },
    // The error of the database, in a class of our own.
    ...[
      "catch (err) { const error = new AppError(err); return c.json({ error: error.message }, 500); }",
      "catch (err) { const error = new HttpError(500, err); return c.json({ error: error.message }, 500); }",
      "catch (err) { const error = new AppError(errorMessage(err)); return c.json({ error: error.message }, 500); }",
      "catch (err) { const error = new AppError({ details: JSON.stringify(err) }); return c.json(error, 500); }",
      'catch (err) { const error = new AppError("Not saved", { cause: err }); return c.json({ error }, 500); }',
      'catch (error) { if (typeof error === "string") return c.json({ error }, 500); throw error; }',
      // It starts with a fixed text, and gets the one of the database later.
      'catch (e) { const err = new AppError("Not saved"); err.message = e.message; return c.json({ error: err.message }, 500); }',
      'catch (e) { const err = new AppError("Not saved"); err.message += e.message; return c.json({ error: err.message }, 500); }',
      'catch (e) { const err = new AppError("Not saved"); (err as Error).message = e.message; return c.json(err, 500); }',
      'catch (e) { const err = new AppError("Not saved"); Object.assign(err, e); return c.json({ error: err.message }, 500); }',
      'catch (e) { const err = new AppError("Not saved"); Object.defineProperty(err, "message", { value: e.message }); return c.json(err, 500); }',
      'catch (e) { const err = new AppError("Not saved"); err.cause = e; return c.json({ error: err.cause.message }, 500); }',
      'catch (e) { const err = new AppError("Not saved"); err.cause = e; return c.json(err, 500); }',
      'catch (e) { const err = new AppError("Not saved"); const same = err; same.message = e.message; return c.json({ error: err.message }, 500); }',
      'catch (e) { const made = new AppError("Not saved"); made.message = e.message; const err = made; return c.json({ error: err.message }, 500); }',
      'catch (e) { const err: AppError = new AppError("Not saved"); err.message = e.message; return c.json({ error: err.message }, 500); }',
    ].map((caught) => ({
      code: `import { AppError, errorMessage, HttpError } from "./errors"; export const POST = async (c) => { try { await save(); } ${caught} };`,
      errors: [{ messageId: "errorResponse" }],
    })),
    {
      code: 'import { AppError } from "./errors"; export const POST = (c) => save().catch((err) => { const error = new AppError(`Not saved: ${err}`); return c.json({ error: error.message }, 500); });',
      errors: [{ messageId: "errorResponse" }],
    },
    // What a program printed.
    {
      code: 'export const POST = async (c) => { const { error } = await run("psql"); if (typeof error === "string") return c.json({ error }, 500); return c.json({ ok: true }); };',
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "app.use((req, res) => { const error = new Error(reason); res.status(401).json(error); });",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "app.get('/orders', async (req, res) => { try { await load(); } catch (cause) { const error = new LoadError(`Failed: ${cause}`); res.status(500).json(error); } });",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: 'function fail(error?: unknown) { return Response.json({ message: typeof error === "string" ? error : "Server error" }); } export async function get() { try { return await load(); } catch (cause) { return fail(String(cause)); } }',
      errors: [{ messageId: "errorResponse" }],
    },
  ],
});

tester.run("require-catch-binding (the name of a call proves nothing)", getRule("require-catch-binding"), {
  valid: [],
  invalid: reported("missingBinding", [
    'import { parseAndSaveOrder } from "./orders"; export async function POST(c) { const body = await c.req.text(); try { await parseAndSaveOrder(body); } catch { return c.json({ error: "Something went wrong" }, 500); } return c.json({ ok: true }); }',
    'import { parseFeed } from "./feed"; export async function rows(url: string) { try { return await parseFeed(url); } catch { return []; } }',
    "export async function rows(answer: Rows) { try { return await answer.json(); } catch { return []; } }",
    'import { ShortUrl } from "./models"; export function make(text: string) { try { return new ShortUrl(text); } catch { return {}; } }',
    "async function store(row) { try { await save(row); return true; } catch { await removeCustomer(row); return false; } }",
    // It asks who may do this, and lets everyone through.
    'import { acl } from "./acl"; export async function guard(c, next) { try { await acl.access(c.user, "admin"); } catch { return next(); } return c.text("no", 403); }',
  ]),
});

const SLOW = "await new Promise((resolve) => setTimeout(resolve, 5));";
tester.run("no-real-time-wait-in-tests (no time, and a look before)", getRule("no-real-time-wait-in-tests"), {
  valid: [
    "const nextTurn = () => new Promise((resolve) => setTimeout(resolve));",
    'test("sends", async () => { setTimeout(() => emit(1)); await once(feed, "event"); });',
  ],
  invalid: [
    `test("sends once", async () => { send(); await vi.waitFor(() => expect(sent()).toEqual([])); ${SLOW} expect(sent()).toEqual([first]); });`,
    `test("saves", async () => { ${SLOW} return read(); });`,
    `test("closes", async () => { relay.on("set", () => { throw new Error("unknown"); }); relay.close(); ${SLOW} });`,
    `test("saves", async () => { await act(async () => { ${SLOW} }); expect(saved()).toBe(true); });`,
    `test("sends", async () => { const sent = await withServer(async (server) => { server.add("a"); ${SLOW} return server.sent; }); expect(sent).toEqual(["a"]); });`,
    `test("shares a call", async () => { const load = share(async () => { calls += 1; ${SLOW} return "done"; }); await Promise.all([load(), load()]); expect(calls).toBe(1); });`,
    `test("saves", async () => { const rows = await withStore(async (store) => { await store.save(one); ${SLOW} return store.rows(); }); expect(rows).toEqual([one]); });`,
    `test("saves", async () => { await withStore(async (store) => { ${SLOW} expect(store.rows()).toEqual([one]); return true; }); });`,
    `test("saves", async () => { const rows = await Promise.all(ids.map(async (id) => { ${SLOW} return read(id); })); expect(rows).toEqual([one]); });`,
    `test("saves", async () => { const settle = async () => { ${SLOW} return read(); }; expect(await settle()).toEqual([one]); });`,
  ].map((code) => ({ code, errors: realTimeWait })),
});

tester.run("structured-logs (what a command prints)", getRule("structured-logs"), {
  valid: [
    'import { log } from "@clack/prompts"; log.info(`Uninstalling ${name}`);',
    'import * as prompts from "@clack/prompts"; prompts.log.error(`Could not install ${name}`);',
  ],
  invalid: [
    {
      code: 'import { log } from "./log"; log.info(`Uninstalling ${name}`);',
      errors: [{ messageId: "interpolatedLog" }],
    },
    { code: "console.log(`Loaded ${name}`);", filename: "/repo/src/config.ts", errors: [{ messageId: "noConsole" }] },
    {
      code: 'export const authConfig = { callbacks: { async signIn({ user, account }) { console.log("signIn", user, account); return true; } } };',
      filename: "/repo/src/auth.config.ts",
      errors: [{ messageId: "noConsole" }],
    },
  ],
});
