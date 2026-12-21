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
