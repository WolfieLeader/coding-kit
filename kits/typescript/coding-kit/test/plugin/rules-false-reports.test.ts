import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import plugin from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

function getRule(name: string) {
  const rule = plugin.rules[name];
  if (rule === undefined) throw new Error(`missing rule: ${name}`);
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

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
  ].map((expression) => ({
    code: `const el = <button disabled={${expression}}>Go</button>;`,
    errors: [{ messageId: "pendingDisabled" }],
  })),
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
    'import { Effect } from "effect"; export const prog = Effect.ignore(eff, { log: "Warn" });',
    'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignore({ log: true }));',
    'import { Effect } from "effect"; export const prog = Effect.ignoreCause(eff, { log: "Error" });',
    'import { Effect } from "effect"; export const prog = eff.pipe(Effect.tapCause(Effect.logError), Effect.ignoreCause);',
    'import { Effect } from "effect"; export const prog = Effect.all([loadUser, loadCart], { concurrency: "unbounded" });',
    'import { Effect } from "effect"; export const prog = Effect.all({ user: loadUser, cart: loadCart }, { concurrency: "unbounded" });',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.ignore(eff, { log: false });',
      errors: [{ messageId: "swallowedError", data: { method: "ignore" } }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.ignoreCause(eff);',
      errors: [{ messageId: "swallowedError", data: { method: "ignoreCause" } }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = eff.pipe(Effect.ignoreCause);',
      errors: [{ messageId: "swallowedError", data: { method: "ignoreCause" } }],
    },
    {
      code: 'import { Effect } from "effect"; export const prog = Effect.all([first, ...rest], { concurrency: "unbounded" });',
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
  ],
  invalid: [
    {
      code: 'import { eq } from "drizzle-orm"; const sq = db.select().from(users).as("sq"); await db.select().from(sq);',
      errors: [{ messageId: "selectStar", data: { name: "select" } }],
    },
    {
      code: 'import { eq } from "drizzle-orm"; const sq = db.select({ id: a.id }).from(a).as("sq"); await db.select().from(sq).innerJoin(users, eq(users.id, sq.id));',
      errors: [{ messageId: "selectStar", data: { name: "select" } }],
    },
    {
      code: 'import { eq } from "drizzle-orm"; await db.select({ u: users }).from(users);',
      errors: [{ messageId: "columnsHidden", data: { name: "select" } }],
    },
    {
      code: 'import { eq } from "drizzle-orm"; await db.select({ id: a.id, u: users }).from(a).leftJoin(users, eq(users.id, a.id));',
      errors: [{ messageId: "columnsHidden", data: { name: "select" } }],
    },
    {
      code: "db.query.users.findMany({ columns: { password: false } });",
      errors: [{ messageId: "columnsHidden", data: { name: "findMany" } }],
    },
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
  valid: [{ code: "let owner = 0; export const acquire = () => { owner += 1; };", filename: "formal/lock.tla.ts" }],
  invalid: [
    {
      code: "let owner = 0; export const acquire = () => { owner += 1; };",
      filename: "src/lock.ts",
      errors: [{ messageId: "topLevelLet" }],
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
      "this.token === this.expected",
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
      'const isAdmin = (token) => token === "super-secret-admin-token";',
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
  ],
  invalid: [
    { code: 'test("runs", () => { compute(); });', errors: noAssertion },
    { code: 'test.only("runs", () => { compute(); });', errors: noAssertion },
    // @effect/vitest's own ways to declare a test.
    { code: 'it.effect("runs", () => compute());', errors: noAssertion },
    { code: 'it.live("runs", () => compute());', errors: noAssertion },
    { code: 'it.concurrent("runs", async () => { await compute(); });', errors: noAssertion },
    { code: 'test.describe("cart", () => { test("adds", () => { add(); }); });', errors: noAssertion },
  ],
});

const leakyGlobal = [{ messageId: "leakyGlobal" }];
tester.run("no-leaky-test-globals (other test runners)", getRule("no-leaky-test-globals"), {
  valid: ["bun:test", "node:test", "@playwright/test", "@jest/globals"].map(
    (runner) => `import { test } from "${runner}"; process.env.API_URL = "x"; globalThis.fetch = fake;`,
  ),
  invalid: [
    { code: 'import { test } from "vitest"; process.env.API_URL = "x";', errors: leakyGlobal },
    { code: 'import { load } from "./load"; process.env.API_URL = "x";', errors: leakyGlobal },
    {
      code: 'import { test } from "vitest"; import { chromium } from "@playwright/test"; globalThis.fetch = fake;',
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
    "rows[y * width + x] = 1;",
    "parts[parts.length - 1] = last;",
    "function put(list: string[], at: number) { list[at] = value; }",
    "const at = 4; out[at] = 1;",
    "bins[Math.floor(x)] += 1;",
    "const next = list.map((item, index) => { copy[index] = item; return item; });",
    // Ends in a digit, so it names no property that matters.
    "rgb[at + 1] = 0;",
  ],
  invalid: [
    { code: "el[a + b] = 1;", errors: dynamicWrite },
    { code: "function put(key: string) { el[key + key] = 1; }", errors: dynamicWrite },
    { code: "roles.map((role, name) => { el[name] = role; });", errors: dynamicWrite },
    { code: "let key = 0; key = name; el[key] = 1;", errors: dynamicWrite },
    { code: "let i = 0; i += name; el[i] = 1;", errors: dynamicWrite },
    { code: "function put(at: string) { el[at] = value; }", errors: dynamicWrite },
    { code: "function put(at: number | string) { el[at] = value; }", errors: dynamicWrite },
    { code: "function put(at: number) { at = name; el[at] = value; }", errors: dynamicWrite },
    // A Map's `forEach` passes the key second.
    { code: "props.forEach((value, key) => { el[key] = value; });", errors: dynamicWrite },
    { code: "for (const key in props) el[key] = props[key];", errors: dynamicWrite },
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
  ],
  invalid: [
    { code: 'logger.info({ userPassword }, "login");', errors: sensitiveField },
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
  ],
  invalid: [
    { code: 'test("opens", async ({ page }) => { await page.waitForTimeout(500); });', errors: noAssertion },
    // Cloudflare's `ctx.waitUntil` keeps a Worker alive.
    { code: 'test("saves", () => { ctx.waitUntil(save()); });', errors: noAssertion },
  ],
});
