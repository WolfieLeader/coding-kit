import { createTester, getRule } from "./rule-tester.ts";

const tsTester = createTester("ts");

const tsxTester = createTester("tsx");

// 1. no-local-date-string
tsTester.run("no-local-date-string", getRule("no-local-date-string"), {
  valid: [
    'const d = "2026-01-01";',
    'const d = "2026-01-01T10:00:00Z";',
    'const d = "2026-01-01T10:00:00.123Z";',
    'const d = "2026-01-01T10:00+02:00";',
    'const d = "2026-01-01T10:00:00-05:30";',
    'const d = new Date("2026-01-01");',
    'const d = new Date("2026-01-01T10:00:00Z");',
    'const ts = Date.parse("2026-01-01T10:00:00+00:00");',
    "const d = new Date(1700000000000);",
    "const d = new Date(2026, 0, 1);",
    "const d = new Date();",
    "const d = new Date(input);",
    'const msg = "hello world";',
    // Wall-clock strings not passed directly to Date (e.g. helper appends explicit offset) are allowed:
    'const toUtc = (s: string) => new Date(`${s}+02:00`); const ok = toUtc("2026-06-15T10:30:00");',
    'const wallClock = "2026-06-15T10:30:00";',
  ],
  invalid: [
    {
      code: 'const d = new Date("2026-01-01T10:00");',
      errors: [{ messageId: "local", data: { text: "2026-01-01T10:00" } }],
    },
    {
      code: 'const ts = Date.parse("2026-01-01 10:00:00");',
      errors: [{ messageId: "local", data: { text: "2026-01-01 10:00:00" } }],
    },
    {
      code: "const raw = `2026-01-01T10:00:00.500`; const d = new Date(raw);",
      errors: [{ messageId: "local", data: { text: "2026-01-01T10:00:00.500" } }],
    },
    {
      code: 'const d = new Date("Jan 1, 2026");',
      errors: [{ messageId: "parsed", data: { text: "Jan 1, 2026" } }],
    },
    {
      code: 'const ts = Date.parse("2026/01/01");',
      errors: [{ messageId: "parsed", data: { text: "2026/01/01" } }],
    },
  ],
});

// 2. no-unfailable-test
tsTester.run("no-unfailable-test", getRule("no-unfailable-test"), {
  valid: [
    'import { computePort } from "./server"; expect(computePort()).toBe(8080);',
    'import { config } from "./config"; expect(getActivePort()).toBe(config.port);',
    'import { defaults } from "./config"; expect(defaults.port).toBe(otherValue);',
    'const actual = formatPrice(100); expect(actual).toBe("$1.00");',
    "expect(items).toHaveLength(3);",
    // The value is the test's own, named like an import.
    'import { order } from "./order"; it("adds", () => { const order = add(); expect(order).toBe(1); });',
    // A helper of this file checks, directly or through another one.
    'function adds(n: number) { expect(add(n)).toBe(1); }\nconst both = () => { adds(1); adds(2); };\nit("adds", () => { both(); });',
    // The wait throws when the page never gets there.
    'test("signs in", async ({ page }) => { await page.waitForURL("/home"); });',
  ],
  invalid: [
    {
      code: 'const run = (n: number) => { if (n > 0) run(n - 1); };\nit("runs", () => { run(3); });',
      errors: [{ messageId: "noAssertion" }],
    },
    {
      code: "expect(true).toBe(true);",
      errors: [{ messageId: "constant" }],
    },
    {
      code: 'expect("ok").toEqual("ok");',
      errors: [{ messageId: "constant" }],
    },
    {
      code: "expect(`static`).not.toBe('other');",
      errors: [{ messageId: "constant" }],
    },
    {
      code: 'import { config } from "./config"; expect(config.port).toBe(8080);',
      errors: [{ messageId: "restated", data: { name: "config.port" } }],
    },
    {
      code: 'import { DEFAULT_HEADERS } from "./http"; expect(DEFAULT_HEADERS).toEqual({ accept: "json" });',
      errors: [{ messageId: "restated", data: { name: "DEFAULT_HEADERS" } }],
    },
  ],
});

// 3. require-fetch-deadline
tsTester.run("require-fetch-deadline", getRule("require-fetch-deadline"), {
  valid: [
    'fetch("https://api.example.com", { signal: AbortSignal.timeout(5000) });',
    'fetch(url, { method: "POST", body, signal });',
    'fetch(url, { ...init, method: "POST" });',
    "fetch(url, requestInit);",
    "globalThis.fetch(url, { signal: controller.signal });",
    "fetch(new Request(url, { signal: AbortSignal.timeout(3000) }));",
    'cache.fetch("key");',
    "db.fetch(query);",
    "function load(fetch: (u: string) => Promise<void>) { return fetch(url); }",
  ],
  invalid: [
    {
      code: 'fetch("https://api.example.com");',
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: 'fetch(url, { method: "POST", body: JSON.stringify(payload) });',
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: 'fetch(url, { method: "GET" } as RequestInit);',
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "globalThis.fetch(url);",
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "fetch(url, undefined);",
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "fetch(url, { signal: null });",
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "fetch(url, { signal: undefined });",
      errors: [{ messageId: "missingSignal" }],
    },
    {
      code: "fetch(url, { ...init, signal: null });",
      errors: [{ messageId: "missingSignal" }],
    },
  ],
});

// 4. no-plain-secret-compare
tsTester.run("no-plain-secret-compare", getRule("no-plain-secret-compare"), {
  valid: [
    "if (token === null) {}",
    "if (secret === undefined) {}",
    'if (apiKey === "") {}',
    'if (password !== "") {}',
    'if (typeof token === "string") {}',
    "if (maxTokens === 4096) {}",
    "if (nextPageToken === prevPageToken) {}",
    'if (tokenType === "bearer") {}',
    'if (secretName === "db_password") {}',
    'if (apiKeyPrefix === "pk_live_") {}',
    "if (password.length === 32) {}",
    "if (designToken === otherToken) {}",
    'if (username === "alice") {}',
    // Anyone can compute a checksum; an HMAC's digest is reported by its createHmac.
    "if (actualDigest != expectedDigest) {}",
  ],
  invalid: [
    {
      code: "if (secret === expectedSecret) {}",
      errors: [{ messageId: "plainCompare", data: { name: "secret", operator: "===" } }],
    },
    {
      code: "if (req.headers.authHeader !== expected) {}",
      errors: [{ messageId: "plainCompare", data: { name: "authHeader", operator: "!==" } }],
    },
    {
      code: "if (computedHmac == headerSignature) {}",
      errors: [{ messageId: "plainCompare", data: { name: "computedHmac", operator: "==" } }],
    },
    {
      code: 'if (user.password === "hunter2") {}',
      errors: [{ messageId: "plainCompare", data: { name: "password", operator: "===" } }],
    },
    {
      code: "if (provided === storedApiKey) {}",
      errors: [{ messageId: "plainCompare", data: { name: "storedApiKey", operator: "===" } }],
    },
    {
      code: "if (csrfToken === incoming) {}",
      errors: [{ messageId: "plainCompare", data: { name: "csrfToken", operator: "===" } }],
    },
  ],
});

// 5. no-dynamic-regexp
tsTester.run("no-dynamic-regexp", getRule("no-dynamic-regexp"), {
  valid: [
    "const re = /^[a-z]+$/i;",
    'const re = new RegExp("^[a-z]+$", "i");',
    "const re = new RegExp(`^foo$`);",
    'const re = RegExp("foo" + "bar", "g");',
    "const re = new RegExp(/abc/, 'g');",
    "const re = new RegExp();",
    // A RegExp value or a static string is not built from input.
    "export const f = (s: string, re: RegExp) => s.match(re) ?? s.search(EMAIL_RE) ?? s.matchAll(/a/g);",
    'export const g = (s: string) => s.match("^a+$") ?? s.search(`x`);',
    "const RE = /^a/; export const h = (s: string) => s.match(RE);",
    // Not String.prototype: Effect's matchers and search libraries take no pattern.
    "export const i = Option.match(value, { onNone: () => 0, onSome: (n) => n });",
    "export const j = pipe(value, Effect.match({ onFailure: () => 0, onSuccess: (n) => n }));",
    "export const k = (q: string) => fuse.search(q);",
    'export const l = (q: string) => s.match(q, "extra");',
    // Only a provably string receiver compiles its argument: caches, routers and search indexes take plain strings.
    "export const m = (url: string, id: string) => [caches.match(url), caches.match(`/api/${id}`)];",
    "export const n = (id: string) => router.match(`/items/${id}`);",
    "export const o = (q: string) => fuse.search(`${q} tag`);",
    "export const p = (s: unknown, q: string) => s.match(q);",
  ],
  invalid: [
    {
      code: "export const f = (s: string, q: string) => s.match(q);",
      errors: [{ messageId: "dynamicStringPattern", data: { method: "match" } }],
    },
    {
      code: "export const f = (s: string, q: string) => [...s.matchAll(q)];",
      errors: [{ messageId: "dynamicStringPattern", data: { method: "matchAll" } }],
    },
    {
      code: "export const f = (s: string, q: string) => s.search(`^${q}`);",
      errors: [{ messageId: "dynamicStringPattern", data: { method: "search" } }],
    },
    {
      code: 'export const f = (s: string, q: unknown) => { const p = "^" + q; return s.match(p); };',
      errors: [{ messageId: "dynamicStringPattern", data: { method: "match" } }],
    },
    {
      code: 'export const f = (q: string) => ["a-b".match(q), `${q}`.search(q)];',
      errors: [{ messageId: "dynamicStringPattern" }, { messageId: "dynamicStringPattern" }],
    },
    {
      code: "export const f = (x: number, q: string) => [String(x).match(`^${q}`), x.toString().matchAll(q)];",
      errors: [{ messageId: "dynamicStringPattern" }, { messageId: "dynamicStringPattern" }],
    },
    {
      code: "export const f = (s: string, q: string) => [s.search(q), s.trim().toLowerCase().match(q)];",
      errors: [{ messageId: "dynamicStringPattern" }, { messageId: "dynamicStringPattern" }],
    },
    {
      code: "const re = new RegExp(userInput);",
      errors: [{ messageId: "dynamic" }],
    },
    {
      code: 'const re = RegExp(pattern, "i");',
      errors: [{ messageId: "dynamic" }],
    },
    {
      code: "const re = new RegExp(`^${prefix}.*$`);",
      errors: [{ messageId: "dynamic" }],
    },
    {
      code: 'const re = new RegExp("^" + input);',
      errors: [{ messageId: "dynamic" }],
    },
    {
      code: "const re = globalThis.RegExp(raw);",
      errors: [{ messageId: "dynamic" }],
    },
  ],
});

// 6. safe-redirect
tsTester.run("safe-redirect", getRule("safe-redirect"), {
  valid: [
    'Response.redirect("/login");',
    'Response.redirect(new URL("/dashboard", request.url));',
    'c.redirect("/settings", 302);',
    'res.redirect(302, "/home");',
    'return Astro.redirect("/login", 303);',
    "res.redirect(safeRedirectUrl(nextUrl));",
    "c.redirect(validateRedirectTarget(req.query.next));",
    'window.location.href = "/checkout";',
    "window.location.href = safeRedirectUrl(target);",
    'window.location.assign("/profile");',
    'const title = "not a redirect";',
  ],
  invalid: [
    {
      code: "Response.redirect(nextUrl);",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'c.redirect("//evil.example/phish");',
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "res.redirect(302, req.query.next);",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "window.location.href = returnTo;",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "Response.redirect(new URL(req.query.path, request.url));",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "c.redirect(`/${nextPath}`);",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'window.location.replace("//untrusted.example");',
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'const next = Astro.url.searchParams.get("next") ?? "/"; return Astro.redirect(next);',
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

// 7. no-real-time-wait-in-tests
tsTester.run("no-real-time-wait-in-tests", getRule("no-real-time-wait-in-tests"), {
  valid: [
    "vi.useFakeTimers();",
    "vi.advanceTimersByTime(500);",
    'await TestClock.adjust("5 seconds");',
    'await page.waitForSelector("[data-ready]");',
    "await expect.poll(() => status).toBe('ready');",
    "test.setTimeout(15_000);",
    "socket.setTimeout(5_000);",
    "function custom(setTimeout: (n: number) => void) { setTimeout(10); }",
    // It samples while the test runs; nothing waits for it.
    "setInterval(check, 50);",
    // No time passes.
    "await new Promise((r) => setTimeout(r, 0));",
    // A limit on a wait.
    "await Promise.race([ready, new Promise((_, reject) => setTimeout(reject, 5000))]);",
    "setTimeout(() => controller.abort(), 5000);",
    // A pause between two looks.
    "async function until() { for (let i = 0; i < 50; i += 1) { if (ready()) return; await new Promise((r) => setTimeout(r, 10)); } }",
    "async function wait() { do { await new Promise((r) => setTimeout(r, 10)); } while (!state.ready); }",
  ],
  invalid: [
    {
      // The break ends the switch, and not the loop.
      code: "for (const step of steps) { switch (step) { default: break; } await new Promise((r) => setTimeout(r, 10)); }",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: "for (const step of steps) { step(); await new Promise((r) => setTimeout(r, 10)); }",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      // The loop inside the test ends early, not the one around the wait.
      code: "while (true) { items.find((x) => { return x; }); await new Promise((r) => setTimeout(r, 10)); }",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: "setTimeout(done, 100);",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: "await page.waitForTimeout(1000);",
      errors: [{ messageId: "realTimeWait", data: { name: "waitForTimeout" } }],
    },
    {
      code: "await new Promise((r) => setTimeout(r, 250));",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: "globalThis.setTimeout(cb, 10);",
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; await delay(100);',
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
    {
      code: 'import * as timers from "node:timers/promises"; await timers.setTimeout(100);',
      errors: [{ messageId: "realTimeWait", data: { name: "setTimeout" } }],
    },
  ],
});

// 8. no-module-state
tsTester.run("no-module-state", getRule("no-module-state"), {
  valid: [
    'const API_VERSION = "v1";',
    "const MAX_RETRIES = 3;",
    "const EMAIL_RE = /^[^@]+@[^@]+$/;",
    "const TOKEN_SYM = Symbol('token');",
    "const DEFAULT_CONFIG = { timeoutMs: 5000, retries: 3 };",
    'const ALLOWED_ROLES = ["admin", "member"];',
    "const EMPTY_LIST = [] as const;",
    "const EMPTY_MAP = Object.freeze({});",
    "const handler = (x: number) => x + 1;",
    "class Service { cache = new Map(); }",
    "function handleRequest() { let count = 0; const seen = new Set(); const list = []; const obj = {}; return { count, seen, list, obj }; }",
    // A count, a queue and a weak collection keep nothing about one caller.
    "let requestCount = 0; export function handle(req) { requestCount += 1; }",
    "const queue: string[] = []; export function add(job) { queue.push(job); } export function next() { return queue.shift(); }",
    "const refs = new WeakMap(); export function track(user) { refs.set(user, 1); }",
    // Entries leave when the caller does.
    "const open = new Map(); export function join(userId, s) { open.set(userId, s); } export function leave(userId) { open.delete(userId); }",
  ],
  invalid: [
    {
      code: "export let activeUser: string | null = null; export function handle(req) { activeUser = req.user; }",
      errors: [{ messageId: "callData", data: { name: "activeUser" } }],
    },
    {
      code: "const sessionCache = new Map<string, string>(); export function get(sessionId, value) { sessionCache.set(sessionId, value); }",
      errors: [{ messageId: "grows", data: { name: "sessionCache" } }],
    },
    {
      code: "const log: string[] = []; export function handle(req) { log.push(req.user.email); }",
      errors: [{ messageId: "grows", data: { name: "log" } }],
    },
  ],
});

// 9. env-only-in-config
tsTester.run("env-only-in-config", getRule("env-only-in-config"), {
  valid: [
    "const url = import.meta.url;",
    "const dir = process.cwd();",
    "const ver = Bun.version;",
    "const args = Deno.args;",
    "const mode = appConfig.env;",
    "function load(env: Record<string, string>) { return env.PORT; }",
  ],
  invalid: [
    {
      code: "const port = process.env.PORT;",
      errors: [{ messageId: "envAccess", data: { source: "process.env" } }],
    },
    {
      code: 'const key = Bun.env["API_KEY"];',
      errors: [{ messageId: "envAccess", data: { source: "Bun.env" } }],
    },
    {
      code: 'const dbUrl = Deno.env.get("DATABASE_URL");',
      errors: [{ messageId: "envAccess", data: { source: "Deno.env" } }],
    },
    {
      code: "const apiUrl = import.meta.env.VITE_API_URL;",
      errors: [{ messageId: "envAccess", data: { source: "import.meta.env" } }],
    },
    {
      code: "const { NODE_ENV } = globalThis.process.env;",
      errors: [{ messageId: "envAccess", data: { source: "process.env" } }],
    },
  ],
});

// Astro inlines `import.meta.env` values into the build output; its typed config module is `astro:env`.
tsTester.run("env-only-in-config (astro)", getRule("env-only-in-config"), {
  valid: [
    {
      code: 'import { API_SECRET } from "astro:env/server"; const auth = `Bearer ${API_SECRET}`;',
      options: [{ astro: true }],
    },
    { code: "const site = import.meta.env.SITE; const base = import.meta.env.BASE_URL;", options: [{ astro: true }] },
  ],
  invalid: [
    {
      code: "const key = import.meta.env.STRIPE_SECRET_KEY;",
      options: [{ astro: true }],
      errors: [{ messageId: "astroEnvAccess", data: { source: "import.meta.env" } }],
    },
    {
      code: "const key = process.env.STRIPE_SECRET_KEY;",
      options: [{ astro: true }],
      errors: [{ messageId: "astroEnvAccess", data: { source: "process.env" } }],
    },
    {
      code: "const site = import.meta.env.SITE;",
      errors: [{ messageId: "envAccess", data: { source: "import.meta.env" } }],
    },
  ],
});

// 10. drizzle-write-needs-where
tsTester.run("drizzle-write-needs-where", getRule("drizzle-write-needs-where"), {
  valid: [
    "await db.update(users).set({ active: false }).where(eq(users.id, userId));",
    "await tx.update(users).set({ name }).where(eq(users.id, id)).returning();",
    "await db.delete(sessions).where(eq(sessions.userId, userId));",
    "await ctx.db.delete(tokens).where(lt(tokens.expiresAt, now)).returning();",
    'crypto.createHash("sha256").update(payload).digest("hex");',
    "seenIds.delete(id);",
    "cacheMap.delete(key);",
    'headers.delete("authorization");',
    'app.delete("/items/:id", deleteItemHandler);',
  ],
  invalid: [
    {
      code: "await db.update(users).set({ active: false });",
      errors: [{ messageId: "updateMissingWhere" }],
    },
    {
      code: "await tx.update(users).set({ role: 'member' }).returning();",
      errors: [{ messageId: "updateMissingWhere" }],
    },
    {
      code: "await db.delete(users);",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    {
      code: "await tx.delete(sessions).returning();",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
    {
      code: "await ctx.writeDb.delete(orders);",
      errors: [{ messageId: "deleteMissingWhere" }],
    },
  ],
});

// 11. no-raw-sql-sinks
tsTester.run("no-raw-sql-sinks", getRule("no-raw-sql-sinks"), {
  valid: [
    'const order = sql.raw("ASC");',
    "const ts = sql.raw(`CURRENT_TIMESTAMP`);",
    "const q = sql`SELECT * FROM users WHERE id = ${userId}`;",
    "const msg = `Select ${count} items from the list`;",
    "const msg = `Update ${userName}'s profile settings`;",
    'const q = "SELECT * FROM users WHERE active = true";',
  ],
  invalid: [
    {
      code: "const fragment = sql.raw(userInput);",
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: "const fragment = sql.raw(`ORDER BY ${column}`);",
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: 'const fragment = sql.raw("SELECT " + col);',
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: "const q = `SELECT * FROM users WHERE id = ${userId}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `DELETE FROM sessions WHERE user_id = ${uid}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "const q = `INSERT INTO audit_log (msg) VALUES (${msg})`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
    {
      code: "await pool.query(`UPDATE users SET name = ${name}`);",
      errors: [{ messageId: "interpolatedSql" }],
    },
  ],
});

// 12. effect-pipe
tsTester.run("effect-pipe", getRule("effect-pipe"), {
  valid: [
    'import { Effect, pipe } from "effect"; const program = fetchUser(id).pipe(Effect.flatMap(loadOrders), Effect.map(formatSummary));',
    'import { Effect, pipe } from "effect"; const program = pipe(fetchUser(id), Effect.flatMap(loadOrders), Effect.map(formatSummary));',
    'import { Effect, pipe } from "effect"; const program = Effect.gen(function* () { const u = yield* fetchUser(id); return u.name; });',
    'import { Effect, pipe } from "effect"; const single = Effect.map(Effect.succeed(1), (n) => n + 1);',
    'import { Effect, pipe } from "effect"; const both = Effect.all([Effect.succeed(1), Effect.succeed(2)]);',
    'import { Effect, pipe } from "effect"; const forwarded = pipe(...steps);',
    "const pipe = (stream) => ({ type: 'overlapped', stream }); const stdio = [pipe(stdin), pipe(stdout)];",
    'import { pipe } from "./gpu.ts"; const pass = pipe(shader);',
    'import { pipe } from "effect"; const build = (pipe) => pipe(shader);',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; const program = Effect.map(Effect.flatMap(a, f), g);',
      errors: [{ messageId: "nestedCombinator", data: { outer: "map", inner: "flatMap" } }],
    },
    {
      code: 'import * as Effect from "effect/Effect"; const program = Effect.tap(Effect.map(Effect.flatMap(a, f), g), h);',
      errors: [{ messageId: "nestedCombinator", data: { outer: "tap", inner: "map" } }],
    },
    {
      code: 'import { pipe } from "effect"; const noop = pipe(value);',
      output: 'import { pipe } from "effect"; const noop = value;',
      errors: [{ messageId: "trivialPipe" }],
    },
    {
      code: 'import { pipe as flow } from "effect/Function"; const noop = flow(value);',
      output: 'import { pipe as flow } from "effect/Function"; const noop = value;',
      errors: [{ messageId: "trivialPipe" }],
    },
    {
      code: 'import { pipe } from "effect"; const empty = pipe();',
      errors: [{ messageId: "trivialPipe" }],
    },
    {
      code: 'import { Effect } from "effect"; const noop = eff.pipe();',
      output: 'import { Effect } from "effect"; const noop = eff;',
      errors: [{ messageId: "trivialMethodPipe" }],
    },
    {
      code: 'import { Effect } from "effect"; const res = Effect.runPromise(Effect.scoped(program));',
      output: 'import { Effect } from "effect"; const res = program.pipe(Effect.scoped, Effect.runPromise);',
      errors: [{ messageId: "nestedUnaryPipe" }],
    },
    {
      code: 'import { Option } from "effect"; const val = Option.getOrNull(Option.flatten(opt));',
      output: 'import { Option } from "effect"; const val = opt.pipe(Option.flatten, Option.getOrNull);',
      errors: [{ messageId: "nestedUnaryPipe" }],
    },
    {
      code: 'import { Exit } from "effect"; const ok = Exit.isSuccess(Exit.asVoid(ex));',
      output: 'import { Exit } from "effect"; const ok = ex.pipe(Exit.asVoid, Exit.isSuccess);',
      errors: [{ messageId: "nestedUnaryPipe" }],
    },
    {
      code: 'import { Effect } from "effect"; const res = Effect.runPromise(Effect.orDie(program.pipe(Effect.asVoid)));',
      output:
        'import { Effect } from "effect"; const res = program.pipe(Effect.asVoid, Effect.orDie, Effect.runPromise);',
      errors: [{ messageId: "nestedUnaryPipe" }],
    },
  ],
});

// 13. effect-error-channel
tsTester.run("effect-error-channel", getRule("effect-error-channel"), {
  valid: [
    "const parsed = Effect.try({ try: () => JSON.parse(raw), catch: (cause) => new ParseError({ cause }) });",
    "const res = Effect.tryPromise({ try: () => fetch(url, { signal }), catch: (cause) => new HttpError({ cause }) });",
    "const handled = eff.pipe(Effect.catchAll((err) => Effect.logError(err)));",
    "const recovered = eff.pipe(Effect.catchAll(() => Effect.succeed([])));",
    "const logged = eff.pipe(Effect.catchAll((err) => { logger.error({ err }, 'failed'); return Effect.void; }));",
    "const spreadOpts = Effect.try({ ...baseTryOptions });",
    'const fatal = Effect.die(new Error("invariant violated"));',
  ],
  invalid: [
    {
      code: "const parsed = Effect.try(() => JSON.parse(raw));",
      errors: [{ messageId: "missingCatchMapper", data: { method: "try" } }],
    },
    {
      code: "const res = Effect.tryPromise(() => fetch(url, { signal }));",
      errors: [{ messageId: "missingCatchMapper", data: { method: "tryPromise" } }],
    },
    {
      code: "const res = Effect.tryPromise({ try: () => fetch(url, { signal }) });",
      errors: [{ messageId: "missingCatchMapper", data: { method: "tryPromise" } }],
    },
    {
      code: "const silent = eff.pipe(Effect.catchAll(() => Effect.void));",
      errors: [{ messageId: "swallowedError", data: { method: "catchAll" } }],
    },
    {
      code: "const silent = Effect.catchAll(eff, () => { return Effect.void; });",
      errors: [{ messageId: "swallowedError", data: { method: "catchAll" } }],
    },
    {
      code: "const silent = eff.pipe(Effect.catch(() => Effect.succeed(undefined)));",
      errors: [{ messageId: "swallowedError", data: { method: "catch" } }],
    },
    {
      code: 'const badDie = Effect.die("unexpected state");',
      errors: [{ messageId: "dieString" }],
    },
    {
      code: "const badDieTpl = Effect.die(`bad id ${id}`);",
      errors: [{ messageId: "dieString" }],
    },
  ],
});

// 14. structured-logs
tsTester.run("structured-logs", getRule("structured-logs"), {
  valid: [
    'logger.info("server started");',
    'logger.info({ userId: id }, "user created");',
    'logger.error({ err, orderId }, "payment failed");',
    'this.logger.warn("retrying request", { attempt });',
    'Effect.logInfo("worker ready");',
    "const val = Math.log(x + y);",
  ],
  invalid: [
    {
      code: 'console.log("hello");',
      errors: [{ messageId: "noConsole", data: { method: "log" } }],
    },
    {
      code: 'console.error("failed", err);',
      errors: [{ messageId: "noConsole", data: { method: "error" } }],
    },
    {
      code: 'globalThis.console.warn("slow");',
      errors: [{ messageId: "noConsole", data: { method: "warn" } }],
    },
    {
      code: "logger.info(`user ${id} signed in`);",
      errors: [{ messageId: "interpolatedLog" }],
    },
    {
      code: 'logger.error("failed for " + userId);',
      errors: [{ messageId: "interpolatedLog" }],
    },
    {
      code: "ctx.log.warn({ attempt }, `retry ${attempt}`);",
      errors: [{ messageId: "interpolatedLog" }],
    },
    {
      code: "Effect.logInfo(`processed ${count} items`);",
      errors: [{ messageId: "interpolatedLog" }],
    },
  ],
});

// 15. require-catch-binding
tsTester.run("require-catch-binding", getRule("require-catch-binding"), {
  valid: [
    "try { work(); } catch (err) { throw err; }",
    'try { work(); } catch (err) { throw new Error("work failed", { cause: err }); }',
    "try { work(); } catch (err) { return { ok: false, error: err }; }",
    'try { work(); } catch (err) { logger.error({ err }, "work failed"); return null; }',
    "try { work(); } catch (err) { if (err instanceof NotFoundError) return null; throw err; }",
    // It asks whether something works, and the answer is no.
    "function parse(text) { try { return new URL(text); } catch { return null; } }",
  ],
  invalid: [
    {
      code: "try { work(); } catch {}",
      errors: [{ messageId: "emptyCatch" }],
    },
    {
      code: "try { work(); } catch (err) {}",
      errors: [{ messageId: "emptyCatch" }],
    },
    {
      code: "try { work(); } catch { return []; }",
      errors: [{ messageId: "missingBinding" }],
    },
    {
      code: "try { work(); } catch (err) { return null; }",
      errors: [{ messageId: "unusedBinding", data: { name: "err" } }],
    },
    {
      code: "try { work(); } catch (_err) { void _err; }",
      errors: [{ messageId: "unusedBinding", data: { name: "_err" } }],
    },
    {
      code: "try { work(); } catch (err) { const obj = { err: 1 }; return obj.err; }",
      errors: [{ messageId: "unusedBinding", data: { name: "err" } }],
    },
  ],
});

// 16. no-junk-drawer-folders
tsTester.run("no-junk-drawer-folders", getRule("no-junk-drawer-folders"), {
  valid: [
    'import { formatInvoice } from "./billing/invoice.ts";',
    'import { verifySession } from "@/auth/session";',
    'import { promisify } from "node:util";',
    'import { helper } from "@babel/helpers";',
    'import { parseDate } from "./dates/parse.ts";',
    'import { cn } from "./ui/classnames.ts";',
    // The file is reported once, where it can be renamed, and not in every file that imports it.
    'import { format } from "../helpers";',
    'import { cn } from "@/lib/utils";',
    // A general helper knows nothing about the app.
    {
      code: "import { clsx } from 'clsx'; import { b } from './b.ts'; export const cn = 1;",
      filename: "src/utils/cn.ts",
    },
    // In a client and server split, `shared` says who uses the code. A package can be published as `util`.
    { code: "import { a } from '../a.ts'; export const wire = 1;", filename: "src/shared/wire.ts" },
    { code: "import { a } from '../a.ts'; export const lazy = 1;", filename: "packages/util/src/lazy.ts" },
    // The folder above already says what these helpers are about.
    { code: "import { a } from '../../a.ts'; export const media = 1;", filename: "src/protocols/utils/media.ts" },
    // One function shares its folder's subject, and types or another file's exports are not code that collects here.
    { code: "export function readLines() {}", filename: "src/import/utils.ts" },
    {
      code: "export const a = 1; export type B = 1; export interface C {} export { d, e } from './d.ts'; export * from './f.ts';",
      filename: "src/import/utils/index.ts",
    },
  ],
  invalid: [
    {
      code: "import type { Invoice } from '../billing/invoice.ts'; export const total = (invoice: Invoice) => 1;",
      filename: "src/utils/total.ts",
      errors: [{ messageId: "junkFolder", data: { name: "utils", source: "../billing/invoice.ts" } }],
    },
    {
      code: "import { db } from '@/db'; export const plans = 1;",
      filename: "src/helpers/plans.ts",
      errors: [{ messageId: "junkFolder", data: { name: "helpers", source: "@/db" } }],
    },
    {
      code: "export const a = 1; export function b() {} class C {} export { C };",
      filename: "src/billing/utils.ts",
      errors: [{ messageId: "junkFile", data: { name: "utils.ts" } }],
    },
    {
      code: "export const a = 1, b = 2; export default function c() {}",
      filename: "src/helpers/index.ts",
      errors: [{ messageId: "junkFile", data: { name: "helpers/index.ts" } }],
    },
  ],
});

// 17. react-effect-discipline
tsxTester.run("react-effect-discipline", getRule("react-effect-discipline"), {
  valid: [
    "useEffect(() => { document.title = title; }, [title]);",
    "useEffect(() => { const onResize = () => setWidth(window.innerWidth); window.addEventListener('resize', onResize); return () => window.removeEventListener('resize', onResize); }, []);",
    "useEffect(() => { if (isOpen) { setFocused(true); } }, [isOpen]);",
    "React.useEffect(() => { const sub = store.subscribe(setState); return () => sub.unsubscribe(); }, [store]);",
    "useEffect(() => { const ws = new WebSocket(wsUrl); return () => ws.close(); }, [wsUrl]);",
    // The same title again changes nothing.
    "useEffect(() => { document.title = title; });",
  ],
  invalid: [
    {
      // Each render sets the state, which renders again.
      code: "useEffect(() => { setTotal(items.length); });",
      errors: [{ messageId: "missingDeps" }],
    },
    {
      code: "useEffect(() => { fetch(url).then((r) => r.json()).then(setData); }, [url]);",
      errors: [{ messageId: "fetchInEffect" }],
    },
    {
      code: "useEffect(() => { window.addEventListener('resize', onResize); }, []);",
      errors: [{ messageId: "missingCleanup", data: { name: "addEventListener" } }],
    },
    {
      code: "useEffect(() => { const obs = new ResizeObserver(cb); obs.observe(el); }, [el]);",
      errors: [{ messageId: "missingCleanup", data: { name: "ResizeObserver" } }],
    },
  ],
});

// 18. no-zoom-lock
tsxTester.run("no-zoom-lock", getRule("no-zoom-lock"), {
  valid: [
    'const el = <meta name="viewport" content="width=device-width, initial-scale=1" />;',
    'const el = <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />;',
    'const el = <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=10" />;',
    'const el = <meta name="description" content="maximum-scale=1 demo text" />;',
    'const viewport = "width=device-width, initial-scale=1";',
  ],
  invalid: [
    {
      code: 'const el = <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no" />;',
      errors: [{ messageId: "zoomLock", data: { directive: "user-scalable=no" } }],
    },
    {
      code: 'const el = <meta name="viewport" content="width=device-width, user-scalable=0" />;',
      errors: [{ messageId: "zoomLock", data: { directive: "user-scalable=0" } }],
    },
    {
      code: 'const el = <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />;',
      errors: [{ messageId: "zoomLock", data: { directive: "maximum-scale=1" } }],
    },
    {
      code: 'const el = <meta name="viewport" content={"width=device-width, maximum-scale=1.0"} />;',
      errors: [{ messageId: "zoomLock", data: { directive: "maximum-scale=1.0" } }],
    },
    {
      code: 'export const viewport = "width=device-width, initial-scale=1, maximum-scale=1";',
      errors: [{ messageId: "zoomLock", data: { directive: "maximum-scale=1" } }],
    },
    {
      code: 'const html = `<meta name="viewport" content="width=device-width, user-scalable=no">`;',
      errors: [{ messageId: "zoomLock", data: { directive: "user-scalable=no" } }],
    },
  ],
});

// 19. no-json-parse-cast
tsTester.run("no-json-parse-cast", getRule("no-json-parse-cast"), {
  valid: [
    "const raw: unknown = JSON.parse(input);",
    "const raw = JSON.parse(input) as unknown;",
    "const parsed = schema.parse(JSON.parse(input));",
    "const x = value as User;",
    // The program wrote the text itself, from the same type.
    "import { totals } from './totals'; for (const [key] of totals) { const [team, day] = JSON.parse(key) as [string, string]; }",
    "export const copy = (user: User) => JSON.parse(JSON.stringify(user)) as User;",
  ],
  invalid: [
    {
      code: "const data = JSON.parse(input) as User;",
      errors: [{ messageId: "unsafeCast" }],
    },
    {
      code: "const data = (JSON.parse(input)) as Record<string, string>;",
      errors: [{ messageId: "unsafeCast" }],
    },
    {
      code: "const data = JSON.parse(input) as unknown as User;",
      errors: [{ messageId: "unsafeCast" }],
    },
    {
      code: "const data = globalThis.JSON.parse(input) as Config;",
      errors: [{ messageId: "unsafeCast" }],
    },
    // An older release, another program or a stranger wrote the text.
    ...[
      "const config = JSON.parse(await readFile(path, 'utf8')) as Config;",
      "const saved = localStorage.getItem('settings'); const settings = JSON.parse(saved) as Settings;",
      "socket.onmessage = (event) => apply(JSON.parse(event.data) as Update);",
      "export const read = (value: string) => JSON.parse(value) as Row;",
      "app.get('/', (c) => list(JSON.parse(c.req.query('filter')) as Filter));",
    ].map((code) => ({ code, errors: [{ messageId: "unsafeCast" }] })),
  ],
});

// 20. drizzle-no-outer-db-in-tx
tsTester.run("drizzle-no-outer-db-in-tx", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [
    "await db.transaction(async (tx) => { await tx.insert(items).values(row); });",
    "await db.transaction(async (tx) => { await tx.query.items.findMany(); });",
    "await db.transaction(async (db) => { await db.insert(items).values(row); });",
    "await db.insert(items).values(row);",
    "await ctx.db.transaction(async (tx) => { await tx.update(items).set({ active: true }).where(eq(items.id, id)); });",
  ],
  invalid: [
    {
      code: "await db.transaction(async (tx) => { await db.insert(items).values(row); });",
      errors: [{ messageId: "outerDbInTx", data: { outer: "db", tx: "tx" } }],
    },
    {
      code: "await db.transaction(async (tx) => { await db.query.items.findFirst(); });",
      errors: [{ messageId: "outerDbInTx", data: { outer: "db", tx: "tx" } }],
    },
    {
      code: "await ctx.db.transaction(async (tx) => { await ctx.db.delete(items).where(eq(items.id, id)); });",
      errors: [{ messageId: "outerDbInTx", data: { outer: "ctx.db", tx: "tx" } }],
    },
    {
      code: "await db.transaction(async (tx) => { await tx.transaction(async (tx2) => { await tx.insert(items).values(row); }); });",
      errors: [{ messageId: "outerDbInTx", data: { outer: "tx", tx: "tx2" } }],
    },
  ],
});

// 21. structured-logs sensitive fields & raw headers (slogsafe extension)
tsTester.run("structured-logs sensitive fields", getRule("structured-logs"), {
  valid: [
    'logger.info({ userId, status: 200 }, "request handled");',
    'logger.info({ password: Redacted.make(pwd) }, "redacted");',
    'logger.info({ token: "[REDACTED]" }, "redacted");',
    'logger.info({ contentType: req.headers["content-type"] }, "picked header");',
    'logger.info({ token: hashToken(token), password: redact(password) }, "hidden");',
    'logger.info({ path: new URL(c.req.url).pathname, url: config.url }, "path");',
    "Effect.logInfo({ token: Redacted.make(t) });",
  ],
  invalid: [
    {
      code: 'logger.info({ password }, "login attempt");',
      errors: [{ messageId: "sensitiveField", data: { field: "password" } }],
    },
    {
      code: 'logger.warn({ api_key: key }, "auth failed");',
      errors: [{ messageId: "sensitiveField", data: { field: "api_key" } }],
    },
    {
      code: 'logger.info({ headers: req.headers }, "incoming");',
      errors: [{ messageId: "rawHeaders" }],
    },
    {
      code: 'logger.info({ url: c.req.url, from: req.originalUrl }, "incoming");',
      errors: [{ messageId: "rawUrl" }, { messageId: "rawUrl" }],
    },
    {
      code: "Effect.logInfo({ authorization: header });",
      errors: [{ messageId: "sensitiveField", data: { field: "authorization" } }],
    },
  ],
});

// 22. disable-needs-reason
tsTester.run("disable-needs-reason", getRule("disable-needs-reason"), {
  valid: [
    "// oxlint-disable-next-line no-console -- CLI banner intentionally writes to stdout\nconsole.log('hi');",
    "/* eslint-disable-next-line no-bitwise -- binary wire protocol header mask */\nconst x = a & b;",
    "// Regular comment mentioning eslint-disable in prose is ignored",
  ],
  invalid: [
    {
      code: "// oxlint-disable-next-line no-console\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "// eslint-disable-next-line no-console -- fix\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "/* oxlint-disable no-console -- file-wide suppress */\nconsole.log('hi');",
      errors: [{ messageId: "restOfFileDisable" }],
    },
    {
      code: "// oxlint-disable-next-line coding-kit/no-tls-verify-off -- dev proxy\nvoid 0;",
      errors: [{ messageId: "lockedRule", data: { rule: "coding-kit/no-tls-verify-off" } }],
    },
    {
      // Oxlint ends the rule list at the first `--`, spaced or not, so this still silences no-shell-exec.
      code: "// oxlint-disable-next-line coding-kit/no-shell-exec-- -- the input comes from a fixed allowlist\nvoid 0;",
      errors: [{ messageId: "lockedRule", data: { rule: "coding-kit/no-shell-exec" } }],
    },
    {
      code: "// oxlint-disable-next-line coding-kit/no-shell-exec--the input comes from a fixed allowlist\nvoid 0;",
      errors: [{ messageId: "lockedRule", data: { rule: "coding-kit/no-shell-exec" } }],
    },
    {
      code: "// normal comment when opt-in comment policy enabled\nconst a = 1;",
      options: [{ disallowNonDirectiveComments: true }],
      errors: [{ messageId: "nonDirectiveComment" }],
    },
    {
      code: "// oxlint-disable-next-line coding-kit/disable-needs-reason -- trying to bypass\nconst x = 1;",
      errors: [{ messageId: "selfSuppress" }],
    },
    {
      // A blanket disable hides a report on its own place, so the report lands on the end of the file.
      code: "/* oxlint-disable -- blanket disabling all rules */\nconst x = 1;",
      errors: [{ messageId: "blanketDisable", data: { line: "1" }, line: 2, column: 12 }],
    },
    ...[
      "/* oxlint-disable */",
      "/* eslint-disable */",
      "// oxlint-disable",
      "/* oxlint-disable , */",
      "/* oxlint-disable - this code is generated */",
      "/* oxlint-disable - */",
      "/* oxlint-disable-line */",
    ].map((comment) => ({
      code: `const x = 1;\n${comment}\nconst y = 2;`,
      errors: [{ messageId: "blanketDisable", data: { line: "2" }, line: 3, column: 12 }],
    })),
    {
      code: "// oxlint-disable-next-line\nconst x = 1;",
      errors: [{ messageId: "blanketDisable", data: { line: "1" }, line: 1, column: 0 }],
    },
    {
      code: "/* eslint-disable */\nexport default eval('1');",
      filename: "env.d.ts",
      errors: [{ messageId: "blanketDisable" }],
    },
    {
      code: "/* oxlint-disable\u0085*/\nconst x = 1;",
      errors: [{ messageId: "blanketDisable", data: { line: "1" }, line: 2, column: 12 }],
    },
    {
      code: "// oxlint-disable-next-line no-console\u0085coding-kit/no-shell-exec -- split by NEL whitespace\nvoid 0;",
      errors: [{ messageId: "lockedRule", data: { rule: "coding-kit/no-shell-exec" } }],
    },
    {
      code: "// oxlint-disable-next-line\ninterface Env { KV: string }",
      filename: "env.d.ts",
      errors: [{ messageId: "blanketDisable" }],
    },
    {
      code: "/* eslint-disable */\nconst x = 1;",
      filename: "env.gen.ts",
      errors: [{ messageId: "blanketDisable" }],
    },
    {
      code: "// oxlint-disable-next-line no-console - the CLI prints its banner\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "// oxlint-disable-next-line no-console--not-a-reason\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "// oxlint-disable-next-line no-console -- ------\nconsole.log('hi');",
      errors: [{ messageId: "missingReason" }],
    },
  ],
});

// 23. no-invisible-characters
tsTester.run("no-invisible-characters", getRule("no-invisible-characters"), {
  valid: [
    '\uFEFFexport const ok = "hello";',
    'export const emoji = "👩\u200D💻";',
    'export const vs = "☀\uFE0F";',
    'export const zwnj = "می\u200Cخواهم";',
    'export const escaped = "\\u202E";',
    // The flag of Scotland, and a place where a Lao line may break.
    'export const flag = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";',
    'export const lao = "\u0EAA\u200B\u0E9A";',
  ],
  invalid: [
    {
      // Oxlint ends a line at U+2028 too, so the report must land on its line 2.
      code: 'const a = `\u2028`; const zwsp = "a\u200Bb";',
      errors: [{ messageId: "invisibleChar", line: 2, column: 18 }],
    },
    {
      // Tag letters after a flag that is not a region's.
      code: 'const flag = "\u{1F3F4}\u{E0067}";',
      errors: [{ messageId: "invisibleChar" }],
    },
    {
      code: 'const role = "user\u202Eadmin";',
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+202E" } }],
    },
    {
      code: 'const zwsp = "a\u200Bb";',
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+200B" } }],
    },
    {
      code: 'const tag = "x\u{E0001}y";',
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+E0001" } }],
    },
    {
      code: "const a = 1;\n\uFEFFconst b = 2;",
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+FEFF" } }],
    },
    {
      code: "const { timeout, \u3164 } = req.query;",
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+3164" } }],
    },
    {
      code: 'const smuggled = "a\uFE00\uFE01b";',
      errors: [{ messageId: "invisibleChar", data: { codePoint: "U+FE00" } }],
    },
  ],
});

// 24. no-case-mismatched-compare
tsTester.run("no-case-mismatched-compare", getRule("no-case-mismatched-compare"), {
  valid: [
    'if (ext.toLowerCase() === ".png") {}',
    'if (code.toUpperCase() === "USD") {}',
    'if (name.toLowerCase().startsWith("pre")) {}',
    'if (word.toLocaleLowerCase("tr") === "\u0130") {}',
    "if (ext.toLowerCase() === expected) {}",
  ],
  invalid: [
    {
      code: 'if (ext.toLowerCase() === ".PNG") {}',
      errors: [{ messageId: "mismatchedCase", data: { direction: "lower" } }],
    },
    {
      code: 'if ("Admin" === role.toLowerCase()) {}',
      errors: [{ messageId: "mismatchedCase", data: { direction: "lower" } }],
    },
    {
      code: 'if (code.toUpperCase() !== "usd") {}',
      errors: [{ messageId: "mismatchedCase", data: { direction: "upper" } }],
    },
    {
      code: 'if (path.toLowerCase().endsWith(".TSX")) {}',
      errors: [{ messageId: "mismatchedCase", data: { direction: "lower" } }],
    },
  ],
});

// 25. safe-file-mode
tsTester.run("safe-file-mode", getRule("safe-file-mode"), {
  valid: [
    'import { chmodSync, fchmodSync, mkdirSync, writeFileSync } from "node:fs";\nchmodSync("a", 0o755); fchmodSync(3, 0o600); mkdirSync("d", { mode: 0o700 }); writeFileSync("f", "x", { mode: 0o644 });',
    'import fs from "node:fs";\nfs.openSync("a", "w", 0o600);',
    'db.open("a", "b", 755);',
    'import { fchmod } from "node:fs";\nfchmod(42, 0o600, cb);',
    'import { chmodSync } from "node:fs";\nchmodSync("a", 0o775); chmodSync("b", "755");',
    'import { mkdirSync, writeFileSync } from "node:fs";\nmkdirSync("d", { mode: 0o777 }); writeFileSync("f", "x", { mode: 0o666 });',
    'import { chmodSync } from "node:fs";\nchmodSync("/srv/drop", 0o1777);',
  ],
  invalid: [
    {
      code: 'import { chmodSync } from "node:fs";\nchmodSync("a", 755);',
      errors: [{ messageId: "nonOctalMode", data: { raw: "755" } }],
    },
    {
      code: 'import { fchmodSync } from "node:fs";\nfchmodSync(3, 600);',
      errors: [{ messageId: "nonOctalMode", data: { raw: "600" } }],
    },
    {
      code: 'import fs from "node:fs";\nfs.promises.mkdir("d", { mode: 755 });',
      errors: [{ messageId: "nonOctalMode", data: { raw: "755" } }],
    },
    {
      code: 'import { writeFileSync } from "node:fs";\nwriteFileSync("f", "x", { mode: 0x1ed });',
      errors: [{ messageId: "nonOctalMode", data: { raw: "0x1ed" } }],
    },
    {
      code: 'const fs = require("node:fs");\nfs.openSync("a", "w", 644);',
      errors: [{ messageId: "nonOctalMode", data: { raw: "644" } }],
    },
    {
      code: 'import { chmodSync } from "node:fs";\nchmodSync("a", 0o777);',
      errors: [{ messageId: "worldWritableMode", data: { mode: "0o777" } }],
    },
    {
      code: 'import fs from "node:fs";\nawait fs.promises.chmod("a", 0o666);',
      errors: [{ messageId: "worldWritableMode", data: { mode: "0o666" } }],
    },
    {
      code: 'import { chmodSync } from "node:fs";\nchmodSync("a", "777");',
      errors: [{ messageId: "worldWritableMode", data: { mode: "0o777" } }],
    },
    {
      code: 'import { fchmodSync } from "node:fs";\nconst MODE = 0o646;\nfchmodSync(3, MODE);',
      errors: [{ messageId: "worldWritableMode", data: { mode: "0o646" } }],
    },
  ],
});

// 26. no-leaked-interval
tsTester.run("no-leaked-interval", getRule("no-leaked-interval"), {
  valid: [
    "const timer = setInterval(tick, 1000);",
    "const start = () => setInterval(tick, 1000);",
    "setInterval(tick, 1000).unref();",
    "function run(setInterval: (fn: () => void, ms: number) => void) { setInterval(tick, 1000); }",
  ],
  invalid: [
    {
      code: "setInterval(tick, 1000);",
      errors: [{ messageId: "leakedInterval" }],
    },
    {
      code: "globalThis.setInterval(() => poll(), 5000);",
      errors: [{ messageId: "leakedInterval" }],
    },
  ],
});

// 27. no-leaky-test-globals
tsTester.run("no-leaky-test-globals", getRule("no-leaky-test-globals"), {
  valid: [
    'vi.stubEnv("API_URL", "http://localhost");',
    'vi.stubGlobal("fetch", mockFetch);',
    "function test() { const window = { title: '' }; window.title = 'ok'; }",
    "function test() { const self = { count: 0 }; self.count = 1; }",
    "function test(process: { env: Record<string, string> }) { process.env.FOO = 'bar'; }",
  ],
  invalid: [
    {
      code: 'test("a", () => { process.env.API_URL = "http://localhost"; });',
      errors: [{ messageId: "leakyGlobal", data: { target: "process.env" } }],
    },
    {
      code: "test('a', () => { delete process.env.API_URL; });",
      errors: [{ messageId: "leakyGlobal", data: { target: "process.env" } }],
    },
    {
      code: "test('a', () => { globalThis.fetch = mockFetch; });",
      errors: [{ messageId: "leakyGlobal", data: { target: "globalThis" } }],
    },
    {
      code: "test('a', () => { window.location = fake; });",
      errors: [{ messageId: "leakyGlobal", data: { target: "window" } }],
    },
  ],
});

// 28. no-tls-verify-off
tsTester.run("no-tls-verify-off", getRule("no-tls-verify-off"), {
  valid: [
    "const opts = { rejectUnauthorized: true };",
    'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";',
    "const opts = { checkServerIdentity: (host, cert) => verifyPin(host, cert) };",
  ],
  invalid: [
    {
      code: "const opts = { rejectUnauthorized: false };",
      errors: [{ messageId: "rejectUnauthorizedFalse" }],
    },
    {
      code: 'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: "const opts = { checkServerIdentity: () => undefined };",
      errors: [{ messageId: "noopServerIdentity" }],
    },
    {
      code: "const opts = { checkServerIdentity: () => { return; } };",
      errors: [{ messageId: "noopServerIdentity" }],
    },
    {
      code: "const opts = { checkServerIdentity: () => false };",
      errors: [{ messageId: "noopServerIdentity" }],
    },
    {
      code: 'import { env } from "node:process";\nenv.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: 'globalThis.process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: 'import proc from "node:process";\nproc.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: 'const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: "0" };',
      errors: [{ messageId: "tlsEnvDisabled" }],
    },
    {
      code: "tlsOpts.rejectUnauthorized = false;",
      errors: [{ messageId: "rejectUnauthorizedFalse" }],
    },
  ],
});

// 29. no-shell-exec
tsTester.run("no-shell-exec", getRule("no-shell-exec"), {
  valid: [
    'import { execFileSync, spawn } from "node:child_process";\nexecFileSync("git", ["status"]); spawn("git", ["status"], { shell: false });',
    'import { spawn } from "node:child_process";\nspawn("sh", ["-c", "echo ok"]);',
    'import { spawn } from "node:child_process";\nspawn("sh", ["-c", \'echo "$1"\', "_", userInput]);',
    'import { exec } from "node:child_process";\nfunction run(exec: (cmd: string) => void) { exec("ls"); }',
    'const { exec } = require("node:child_process");\nfunction run(exec: (cmd: string) => void) { exec("ls"); }',
    'const match = /foo/.exec("foobar");',
  ],
  invalid: [
    {
      code: 'import { exec } from "node:child_process";\nexec(command);',
      errors: [{ messageId: "noExec", data: { method: "exec" } }],
    },
    {
      code: 'import cp from "node:child_process";\ncp.execSync(command);',
      errors: [{ messageId: "noExec", data: { method: "execSync" } }],
    },
    {
      code: 'import { exec } from "node:child_process";\nimport { promisify } from "node:util";\nconst execAsync = promisify(exec);\nexecAsync(command);',
      errors: [{ messageId: "noExec", data: { method: "exec" } }],
    },
    {
      code: 'require("child_process").execSync("ls " + user);',
      errors: [{ messageId: "noExec", data: { method: "execSync" } }],
    },
    {
      code: 'const exec = require("node:child_process").exec;\nexec(command);',
      errors: [{ messageId: "noExec", data: { method: "exec" } }],
    },
    {
      code: 'export async function f() { const { exec } = await import("node:child_process"); exec(command); }',
      errors: [{ messageId: "noExec", data: { method: "exec" } }],
    },
    {
      code: 'import { spawnSync } from "node:child_process";\nspawnSync("git", ["status"], { shell: true });',
      errors: [{ messageId: "noShellOption", data: { method: "spawnSync" } }],
    },
    {
      code: 'import { spawn } from "node:child_process";\nspawn("git", ["status"], { shell: process.platform === "win32" });',
      errors: [{ messageId: "noShellOption", data: { method: "spawn" } }],
    },
    {
      code: 'import { spawn } from "node:child_process";\nspawn("sh", ["-c", cmd]);',
      errors: [{ messageId: "noDynamicShell", data: { method: "spawn" } }],
    },
    {
      code: 'import { spawn } from "node:child_process";\nspawn("/usr/bin/zsh", ["-lc", cmd]);',
      errors: [{ messageId: "noDynamicShell", data: { method: "spawn" } }],
    },
    {
      code: 'const { execFile } = require("child_process");\nexecFile("git", ["status"], { shell: "/bin/sh" });',
      errors: [{ messageId: "noShellOption", data: { method: "execFile" } }],
    },
  ],
});

// 30. bounded-decompress
tsTester.run("bounded-decompress", getRule("bounded-decompress"), {
  valid: [
    'import { gunzipSync, createGunzip } from "node:zlib";\ngunzipSync(buf, { maxOutputLength: 1024 * 1024 }); src.pipe(createGunzip()).pipe(limitBytes);',
    'import { gunzipSync } from "node:zlib";\nconst ZLIB_OPTS = { maxOutputLength: 1024 }; gunzipSync(buf, ZLIB_OPTS);',
    'import { gunzip } from "node:zlib";\ngunzip(buf, { maxOutputLength: 1024 }, cb);',
    'import zlib from "node:zlib";\nconst gunzipAsync = util.promisify(zlib.gunzip);\ngunzipAsync(buf, { maxOutputLength: 1024 });',
    "custom.gunzipSync(buf);",
  ],
  invalid: [
    {
      code: 'import { gunzipSync } from "node:zlib";\ngunzipSync(buf);',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzipSync" } }],
    },
    {
      code: 'import { gunzipSync } from "node:zlib";\ngunzipSync(buf, { maxOutputLength: Infinity });',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzipSync" } }],
    },
    {
      code: 'import { gunzipSync } from "node:zlib";\ngunzipSync(buf, { maxOutputLength: Number.POSITIVE_INFINITY });',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzipSync" } }],
    },
    {
      code: 'require("node:zlib").gunzipSync(buf);',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzipSync" } }],
    },
    {
      code: 'export async function f(b: Buffer) { const { gunzipSync } = await import("node:zlib"); return gunzipSync(b); }',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzipSync" } }],
    },
    {
      code: 'import zlib from "node:zlib";\nconst gunzipAsync = util.promisify(zlib.gunzip);\ngunzipAsync(buf);',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzip" } }],
    },
    {
      code: 'import { gunzip } from "node:zlib";\ngunzip(buf, cb);',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzip" } }],
    },
    {
      code: 'import { gunzip } from "node:zlib";\ngunzip(buf, (err, out) => out);',
      errors: [{ messageId: "unboundedDecompress", data: { method: "gunzip" } }],
    },
    {
      code: 'const zlib = require("node:zlib");\nzlib.inflateSync(buf, { chunkSize: 16384 });',
      errors: [{ messageId: "unboundedDecompress", data: { method: "inflateSync" } }],
    },
  ],
});

// 31. shutdown-handles-sigterm
tsTester.run("shutdown-handles-sigterm", getRule("shutdown-handles-sigterm"), {
  valid: [
    'process.on("SIGINT", shutdown); process.on("SIGTERM", shutdown);',
    'process.once("SIGTERM", shutdown);',
    'emitter.on("SIGINT", handler);',
  ],
  invalid: [
    {
      code: 'process.on("SIGINT", shutdown);',
      errors: [{ messageId: "missingSigterm" }],
    },
    {
      code: 'process.once("SIGINT", shutdown);',
      errors: [{ messageId: "missingSigterm" }],
    },
  ],
});

// 32. safe-telemetry-keys
tsTester.run("safe-telemetry-keys", getRule("safe-telemetry-keys"), {
  valid: [
    'span.setAttribute("http.route", "/users/:id");',
    'span.setAttribute("user_id", uid);',
    'Effect.withSpan("checkout", { attributes: { "user.id": uid } });',
    'span.setAttributes({ region: "us-east", status: "ok" });',
    'requestCounter.inc({ method: "GET", status: "200" });',
    'cache.set("user_id", id);',
    'headers.set("email", value);',
    'span.setAttribute("email.verified", String(ok));',
    'span.setAttribute("server.ip", host);',
    'span.setAttribute("token.usage", used);',
    'requestCounter.inc({ grid: "a" });',
  ],
  invalid: [
    {
      code: 'span.setAttribute("customer.phoneNumber", phone);',
      errors: [{ messageId: "highCardinalityKey", data: { key: "customer.phoneNumber" } }],
    },
    {
      code: 'span.setAttribute("client.address", ip);',
      errors: [{ messageId: "highCardinalityKey", data: { key: "client.address" } }],
    },
    {
      code: "requestCounter.inc({ userid: id });",
      errors: [{ messageId: "highCardinalityKey", data: { key: "userid" } }],
    },
    {
      code: 'span.setAttribute("email", userEmail);',
      errors: [{ messageId: "highCardinalityKey", data: { key: "email" } }],
    },
    {
      code: 'span.setAttributes({ email: user.email, status: "ok" });',
      errors: [{ messageId: "highCardinalityKey", data: { key: "email" } }],
    },
    {
      code: 'Effect.withSpan("checkout", { attributes: { "user.email": userEmail } });',
      errors: [{ messageId: "highCardinalityKey", data: { key: "user.email" } }],
    },
    {
      code: "httpCounter.inc({ requestId: id });",
      errors: [{ messageId: "highCardinalityKey", data: { key: "requestId" } }],
    },
    {
      code: 'metric.tagged("user_id", uid);',
      errors: [{ messageId: "highCardinalityKey", data: { key: "user_id" } }],
    },
  ],
});

// 33. no-write-only-collection
tsTester.run("no-write-only-collection", getRule("no-write-only-collection"), {
  valid: [
    "function f(xs: number[]) { const out: number[] = []; for (const x of xs) out.push(x); return out; }",
    "function f() { const seen = new Set<string>(); seen.add('a'); return seen.size; }",
    "function f(sink: (m: Map<string, number>) => void) { const m = new Map<string, number>(); m.set('a', 1); sink(m); }",
    "function f() { const _ignored: number[] = []; _ignored.push(1); }",
  ],
  invalid: [
    {
      code: "function f(xs: number[]) { const collected: number[] = []; for (const x of xs) { collected.push(x); } }",
      errors: [{ messageId: "writeOnlyCollection", data: { name: "collected" } }],
    },
    {
      code: "function f() { const seen = new Set<string>(); seen.add('a'); seen.delete('b'); }",
      errors: [{ messageId: "writeOnlyCollection", data: { name: "seen" } }],
    },
    {
      code: "function f() { const cache = new Map<string, number>(); cache.set('a', 1); }",
      errors: [{ messageId: "writeOnlyCollection", data: { name: "cache" } }],
    },
  ],
});

// 34. no-constant-lookup
tsTester.run("no-constant-lookup", getRule("no-constant-lookup"), {
  valid: [
    "const key = { id: 1 }; list.includes(key);",
    "prisma.user.delete({ where: { id: 1 } });",
    "httpClient.get({ url: '/health' });",
    "if (arr.length === 0) {}",
    "if (arr.length > 0) {}",
    "if (arr.indexOf(x) !== -1) {}",
    "if (arr.indexOf(x) >= 0) {}",
  ],
  invalid: [
    {
      code: "list.includes({ id: 1 });",
      errors: [{ messageId: "freshLiteralLookup", data: { method: "includes" } }],
    },
    {
      code: "list.indexOf([1, 2]);",
      errors: [{ messageId: "freshLiteralLookup", data: { method: "indexOf" } }],
    },
    {
      code: "if (arr.length < 0) {}",
      errors: [{ messageId: "absurdLengthCompare", data: { op: "<" } }],
    },
    {
      code: "if (arr.length >= 0) {}",
      errors: [{ messageId: "absurdLengthCompare", data: { op: ">=" } }],
    },
    {
      code: "if (arr.indexOf(x) >= -1) {}",
      errors: [{ messageId: "absurdIndexOfCompare", data: { op: ">=" } }],
    },
    {
      code: "if (0 > arr.size) {}",
      errors: [{ messageId: "absurdLengthCompare", data: { op: ">" } }],
    },
  ],
});

// 35. no-type-predicates
tsTester.run("no-type-predicates", getRule("no-type-predicates"), {
  valid: [
    "function parseUser(x: unknown) { return userSchema.safeParse(x); }",
    {
      code: "export function isAstNode(x: unknown): x is { type: string } { return typeof x === 'object' && x !== null; }",
      filename: "src/core/parser.ts",
      options: [{ allowPaths: ["src/core"] }],
    },
  ],
  invalid: [
    {
      code: "function isUser(x: unknown): x is { id: string } { return Boolean(x); }",
      errors: [{ messageId: "typePredicate" }],
    },
    {
      code: "function assertUser(x: unknown): asserts x is { id: string } { if (!x) throw new Error(); }",
      errors: [{ messageId: "typePredicate" }],
    },
  ],
});

// 36. no-unguarded-throwing-builtin
tsTester.run("no-unguarded-throwing-builtin", getRule("no-unguarded-throwing-builtin"), {
  valid: [
    'const fixed = JSON.parse("{}");',
    "const fixedBig = BigInt(42);",
    "try { JSON.parse(raw); } catch (e) { handle(e); }",
    "Effect.try({ try: () => JSON.parse(raw), catch: (cause) => new ParseError({ cause }) });",
    "Effect.tryPromise({ try: async () => decodeURIComponent(raw), catch: (cause) => new DecodeError({ cause }) });",
    "function f(JSON: { parse(s: string): unknown }) { return JSON.parse(raw); }",
    // Another file decides what the text is.
    "import { text } from './seed'; const data = JSON.parse(text);",
    "const n = BigInt(input);",
  ],
  invalid: [
    {
      code: "const data = JSON.parse(await req.text());",
      errors: [{ messageId: "unguarded", data: { name: "JSON.parse" } }],
    },
    {
      code: "const decoded = decodeURIComponent(req.query.name);",
      errors: [{ messageId: "unguarded", data: { name: "decodeURIComponent" } }],
    },
    {
      code: "const bytes = atob(req.headers.get('x-key'));",
      errors: [{ messageId: "unguarded", data: { name: "atob" } }],
    },
    {
      code: "const n = BigInt(req.query.amount);",
      errors: [{ messageId: "unguarded", data: { name: "BigInt" } }],
    },
    {
      code: "const parsed = items.map(JSON.parse);",
      errors: [{ messageId: "unguarded", data: { name: "JSON.parse" } }],
    },
  ],
});

// 37. try-holds-only-io
tsTester.run("try-holds-only-io", getRule("try-holds-only-io"), {
  valid: [
    "Effect.tryPromise({ try: () => fetch(url, { signal }), catch: (cause) => new NetError({ cause }) }).pipe(Effect.map((r) => userSchema.parse(r)));",
    "Effect.tryPromise({ try: async () => JSON.parse(await res.text()), catch: (cause) => new ParseError({ cause }) });",
  ],
  invalid: [
    {
      code: "Effect.tryPromise({ try: async () => userSchema.parse(await res.json()), catch: (cause) => new DbError({ cause }) });",
      errors: [{ messageId: "parsedInTry", data: { name: "parse" } }],
    },
    {
      code: "Effect.tryPromise({ try: () => Effect.runPromise(inner), catch: (cause) => new DbError({ cause }) });",
      errors: [{ messageId: "nestedRunInTry", data: { name: "runPromise" } }],
    },
  ],
});

// 38. drizzle-sql-traps
tsTester.run("drizzle-sql-traps", getRule("drizzle-sql-traps"), {
  valid: [
    'import { and, eq } from "drizzle-orm";\nand(eq(users.id, id), eq(users.active, true));',
    "const combined = and(...nonDrizzleList);",
  ],
  invalid: [
    {
      code: 'import { and } from "drizzle-orm";\nand(...filters);',
      errors: [{ messageId: "spreadCondition", data: { name: "and" } }],
    },
    {
      code: 'import * as d from "drizzle-orm";\nd.or(...predicates);',
      errors: [{ messageId: "spreadCondition", data: { name: "or" } }],
    },
  ],
});

// 39. require-select-columns
tsTester.run("require-select-columns", getRule("require-select-columns"), {
  valid: [
    'import { eq } from "drizzle-orm";\nawait db.select({ id: users.id }).from(users).where(eq(users.id, id));',
    'import { eq } from "drizzle-orm";\nawait db.selectDistinctOn([users.email], { id: users.id }).from(users);',
    'await qb.select("u.id").from("users", "u");',
    // Another line picks the columns.
    'import { eq } from "drizzle-orm";\nawait db.select({ ...cols }).from(users);',
  ],
  invalid: [
    {
      code: 'import { eq } from "drizzle-orm";\nawait db.select().from(users).where(eq(users.id, id));',
      errors: [{ messageId: "noColumns", data: { name: "select" } }],
    },
    {
      code: 'import { getTableColumns } from "drizzle-orm";\nawait db.select(getTableColumns(users)).from(users);',
      errors: [{ messageId: "noColumns", data: { name: "select" } }],
    },
  ],
});

// 40. no-dynamic-member-write
tsTester.run("no-dynamic-member-write", getRule("no-dynamic-member-write"), {
  valid: [
    'obj.title = "ok";',
    'obj["title"] = "ok";',
    "arr[0] = value;",
    {
      code: "el[prop] = val;",
      filename: "src/core/dom/apply.ts",
      options: [{ allowPaths: ["src/core/dom"] }],
    },
  ],
  invalid: [
    {
      code: "el[prop] = val;",
      errors: [{ messageId: "dynamicWrite" }],
    },
    {
      code: "([obj[key]] = [1]);",
      errors: [{ messageId: "dynamicWrite" }],
    },
  ],
});

// 41. no-static-element-id
tsxTester.run("no-static-element-id", getRule("no-static-element-id"), {
  valid: ["const el = <input id={fieldId} />;", "const el = <input id={`field-${suffix}`} />;"],
  invalid: [
    {
      code: 'const Logo = () => <clipPath id="mask" />;',
      errors: [{ messageId: "staticId" }],
    },
    {
      code: 'const el = rows.map((row) => <div key={row.id} id={"static-modal"} />);',
      errors: [{ messageId: "staticId" }],
    },
  ],
});

// 42. no-pending-disabled
tsxTester.run("no-pending-disabled", getRule("no-pending-disabled"), {
  valid: [
    "const el = <button disabled={!isValid}>Save</button>;",
    "const el = <button aria-busy={isPending}>Save</button>;",
  ],
  invalid: [
    {
      code: "const el = <button onClick={() => save(form)} disabled={isPending}>Save</button>;",
      errors: [{ messageId: "pendingDisabled" }],
    },
    {
      code: 'const el = <button type="submit" disabled={mutation.isLoading || !ready}>Save</button>;',
      errors: [{ messageId: "pendingDisabled" }],
    },
    {
      code: 'const el = <fieldset disabled={isPending}><button type="submit">Save</button></fieldset>;',
      errors: [{ messageId: "pendingDisabled" }],
    },
    {
      // The caret jumps out of the field while the user types.
      code: 'const el = <form><input name="title" disabled={isPending} /></form>;',
      errors: [{ messageId: "pendingDisabled" }],
    },
  ],
});

// 43. slow-test-reason
tsTester.run("slow-test-reason", getRule("slow-test-reason"), {
  valid: ['test.slow(true, "exercises multi-step signup with real database");', "socket.setTimeout(5000);"],
  invalid: [
    {
      code: "test.slow();",
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: 'test.slow(true, "slow");',
      errors: [{ messageId: "missingReason" }],
    },
    {
      code: "test.setTimeout(60_000);",
      errors: [{ messageId: "setTimeoutDisallowed" }],
    },
  ],
});

// 44. fetch-body-consumed
tsTester.run("fetch-body-consumed", getRule("fetch-body-consumed"), {
  valid: [
    "const res = await fetch(url, { signal }); const body = await res.json();",
    "const res = await fetch(url, { signal }); await res.body?.cancel();",
    'const res = await fetch(url, { method: "HEAD", signal }); return res.status;',
    "const { text } = await fetch(url, { signal });",
    "function f(fetch: (u: string) => Promise<void>) { return async () => { await fetch(url); }; }",
  ],
  invalid: [
    {
      code: 'async function f() { await fetch("https://example.com"); }',
      errors: [{ messageId: "unread" }],
    },
    {
      code: 'async function f() { const res = await fetch("https://example.com"); return res.status; }',
      errors: [{ messageId: "unread" }],
    },
    {
      code: 'async function f() { const { headers } = await fetch("https://example.com"); return headers; }',
      errors: [{ messageId: "unread" }],
    },
  ],
});

// 45. Hardened existing rules (require-fetch-deadline redirect, effect-error-channel v4, no-raw-sql-sinks, no-module-state, no-real-time-wait-in-tests, safe-redirect, no-unfailable-test)
tsTester.run("hardened require-fetch-deadline", getRule("require-fetch-deadline"), {
  valid: [
    {
      code: 'fetch(url, { ...init, signal: AbortSignal.timeout(5000), redirect: "manual" });',
      options: [{ requireManualRedirect: true }],
    },
    {
      // "error" never follows a redirect: the fetch rejects instead.
      code: 'fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });',
      options: [{ requireManualRedirect: true }],
    },
  ],
  invalid: [
    {
      code: "fetch(url, { signal: AbortSignal.timeout(5000) });",
      options: [{ requireManualRedirect: true }],
      errors: [{ messageId: "redirectNotManual" }],
    },
    {
      code: 'fetch(url, { signal: AbortSignal.timeout(5000), redirect: "follow" });',
      options: [{ requireManualRedirect: true }],
      errors: [{ messageId: "redirectNotManual" }],
    },
    {
      code: 'fetch(url, { signal: AbortSignal.timeout(5000), redirect: "manual", ...init });',
      options: [{ requireManualRedirect: true }],
      errors: [{ messageId: "spreadAfter" }],
    },
  ],
});

tsTester.run("hardened effect-error-channel", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect";\nconst p = Effect.forEach(items, (x) => work(x), { concurrency: 4 });',
    'import { Effect } from "effect";\nconst p = Effect.gen(function* () { return yield* Effect.fail(new NotFoundError()); });',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect";\nclass MyErr extends Error {}\nconst p = Effect.fail(new MyErr());',
      errors: [{ messageId: "errorClass", data: { name: "Error" } }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.fail("boom");',
      errors: [{ messageId: "untypedFail", data: { kind: "a raw literal" } }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.gen(function* () { throw new Error("bad"); });',
      errors: [{ messageId: "throwInGenerator" }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.gen(function* () { for (const x of items) { yield* http.get(x); } });',
      errors: [{ messageId: "yieldInLoop" }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.forEach(items, (id) => http.get(id), { concurrency: "unbounded" });',
      errors: [{ messageId: "unboundedConcurrency", data: { method: "forEach" } }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.all(items.map((x) => work(x)));',
      errors: [{ messageId: "allOfMap" }],
    },
    {
      code: 'import { Effect } from "effect";\nconst p = Effect.promise(() => fetch(url));',
      errors: [{ messageId: "rejectingPromise", data: { name: "fetch" } }],
    },
    {
      code: 'import { Effect } from "effect";\nit("runs", () => Effect.succeed(1));',
      errors: [{ messageId: "testReturnsEffect" }],
    },
  ],
});

tsTester.run("hardened no-real-time-wait-in-tests", getRule("no-real-time-wait-in-tests"), {
  valid: ['await page.goto("/home", { waitUntil: "domcontentloaded" });'],
  invalid: [
    {
      code: 'await page.goto("/home", { waitUntil: "networkidle" });',
      errors: [{ messageId: "networkIdle" }],
    },
  ],
});

tsTester.run("hardened safe-redirect", getRule("safe-redirect"), {
  valid: [
    "c.redirect(`/users/${id}`);",
    {
      code: "c.redirect(buildSafeUrl(next));",
      options: [{ allow: ["buildSafeUrl"] }],
    },
  ],
  invalid: [
    {
      code: "c.redirect(`/${c.req.query('path')}`);",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: "new Response(null, { headers: { Location: req.query.url } });",
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'headers.set("Location", req.query.url);',
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

tsTester.run("hardened no-unfailable-test", getRule("no-unfailable-test"), {
  valid: ['test("computes total", () => { expect(total(1, 2)).toBe(3); });', 'test.todo("future case");'],
  invalid: [
    {
      code: 'test("does nothing", () => { compute(); });',
      errors: [{ messageId: "noAssertion" }],
    },
  ],
});

// 46. Security review regression cases across hardened and new rules
tsTester.run("security review regressions: safe-redirect", getRule("safe-redirect"), {
  valid: [
    'const params = new URLSearchParams(); params.set("location", city);',
    'const form = new FormData(); form.append("location", city);',
    'Response.redirect(new URL("/ok", req.url));',
  ],
  invalid: [
    { code: 'Response.redirect("/\\t/evil.com");', errors: [{ messageId: "unsafeRedirect" }] },
    { code: "c.redirect(`/\\t${nextPath}`);", errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'res.setHeader("Location", req.query.url);', errors: [{ messageId: "unsafeRedirect" }] },
    { code: "res.writeHead(302, { Location: req.query.url });", errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'new Headers([["Location", req.query.url]]);', errors: [{ messageId: "unsafeRedirect" }] },
    { code: "top.location.href = req.query.url;", errors: [{ messageId: "unsafeRedirect" }] },
    { code: "parent.location = req.query.url;", errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'Response.redirect(new URL("/ok", req.query.base));', errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'res.redirect(req.query.next || "/dashboard");', errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'c.redirect(next ?? "/");', errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'res.redirect(ok ? req.query.url : "/home");', errors: [{ messageId: "unsafeRedirect" }] },
    { code: 'window.location.href = req.query.url || "/home";', errors: [{ messageId: "unsafeRedirect" }] },
  ],
});

tsTester.run("security review regressions: no-raw-sql-sinks", getRule("no-raw-sql-sinks"), {
  valid: [
    'import { eq } from "drizzle-orm"; job.execute(42); cmd.execute(true);',
    'import { drizzle } from "drizzle-orm/postgres-js"; client.query("SELECT 1");',
  ],
  invalid: [
    {
      code: 'import { drizzle } from "drizzle-orm/postgres-js"; client.query("SELECT * FROM users WHERE id = " + id);',
      errors: [{ messageId: "dynamicDriverQuery" }],
    },
    {
      code: 'import { Pool } from "pg"; pool.query({ text: "SELECT * FROM users WHERE id = " + id });',
      errors: [{ messageId: "dynamicDriverQuery" }],
    },
    {
      code: 'import { sql } from "drizzle-orm"; const { "raw": r } = sql; r(userInput);',
      errors: [{ messageId: "dynamicRawSql" }],
    },
    {
      code: 'import { sql } from "drizzle-orm"; const idFn = sql.identifier; idFn(col);',
      errors: [{ messageId: "dynamicIdentifier" }],
    },
    {
      code: 'import { sql } from "drizzle-orm"; drizzle.sql.identifier(col);',
      errors: [{ messageId: "dynamicIdentifier" }],
    },
    {
      code: "const q = `update users set admin = ${v}`;",
      errors: [{ messageId: "interpolatedSql" }],
    },
  ],
});

tsTester.run("security review regressions: require-select-columns", getRule("require-select-columns"), {
  valid: [
    'import { eq } from "drizzle-orm"; helper(widget.select()).from(src);',
    // The query around it decides which columns the database reads.
    'import { exists } from "drizzle-orm"; await db.select({ id: a.id }).from(a).where(exists(db.select().from(b)));',
    'import { eq } from "drizzle-orm"; const recent = db.$with("recent").as(db.select().from(users)); const [{ id }] = await db.with(recent).select({ id: recent.id }).from(recent);',
  ],
  invalid: [
    {
      code: 'import { db } from "./db"; db.select().from(users);',
      errors: [{ messageId: "noColumns" }],
    },
    {
      code: 'import { eq } from "drizzle-orm"; db.select()!.from(users);',
      errors: [{ messageId: "noColumns" }],
    },
  ],
});

tsTester.run(
  "security review regressions: throwing builtin, dynamic write, type predicates, fetch, drizzle",
  getRule("no-unguarded-throwing-builtin"),
  {
    valid: [],
    invalid: [
      {
        code: "try { items.map(async () => JSON.parse(req.body)); } catch (e) { handle(e); }",
        errors: [{ messageId: "unguarded" }],
      },
    ],
  },
);

tsTester.run("security review regressions: no-dynamic-member-write", getRule("no-dynamic-member-write"), {
  valid: [
    {
      code: "el[prop] = val;",
      filename: "src/core/dom/apply.ts",
      options: [{ allowPaths: ["src/core/dom/apply.ts"] }],
    },
  ],
  invalid: [
    { code: "el[prop]! = val;", errors: [{ messageId: "dynamicWrite" }] },
    { code: "obj[prop]++;", errors: [{ messageId: "dynamicWrite" }] },
    { code: "for (el[prop] of [val]) {}", errors: [{ messageId: "dynamicWrite" }] },
    {
      code: "el[prop] = val;",
      filename: "src/app/page.ts",
      options: [{ allowPaths: ["core"] }],
      errors: [{ messageId: "dynamicWrite" }],
    },
  ],
});

tsTester.run("security review regressions: no-type-predicates", getRule("no-type-predicates"), {
  valid: [
    {
      code: "export function isRow(x: unknown): x is { id: string } { return Boolean(x); }",
      filename: "src/core/parser.ts",
      options: [{ allowPaths: ["src/core/parser.ts"] }],
    },
  ],
  invalid: [
    {
      code: "export function isRow(x: unknown): x is { id: string } { return Boolean(x); }",
      filename: "/workspace/core/my-app/src/app.ts",
      options: [{ allowPaths: ["core"] }],
      errors: [{ messageId: "typePredicate" }],
    },
  ],
});

tsTester.run("security review regressions: fetch-body-consumed", getRule("fetch-body-consumed"), {
  valid: ['const res = await fetch(new Request(url, { method: "HEAD", signal })); return res.status;'],
  invalid: [],
});

tsTester.run("security review regressions: drizzle-sql-traps", getRule("drizzle-sql-traps"), {
  valid: [],
  invalid: [
    {
      code: 'const { and } = require("drizzle-orm"); and(...filters);',
      errors: [{ messageId: "spreadCondition" }],
    },
  ],
});
