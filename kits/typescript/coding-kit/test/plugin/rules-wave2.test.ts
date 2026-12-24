import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "tsx",
    },
  },
});

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

// 1. throw-route-answers
tsTester.run("throw-route-answers", getRule("throw-route-answers"), {
  valid: [
    'import { notFound, redirect } from "@tanstack/react-router"; function load() { throw notFound(); }',
    'import { redirect } from "@tanstack/router-core"; function load() { throw redirect({ to: "/login" }); }',
    'import { redirect } from "@tanstack/react-router"; function load() { return redirect({ to: "/login" }); }',
    'import { redirect } from "@tanstack/react-router"; function load() { redirect({ to: "/login", throw: true }); }',
    "function redirect() { return 1; } redirect();",
  ],
  invalid: [
    {
      code: 'import { redirect } from "@tanstack/react-router"; function load() { redirect({ to: "/login" }); }',
      output:
        'import { redirect } from "@tanstack/react-router"; function load() { throw redirect({ to: "/login" }); }',
      errors: [{ messageId: "discarded" }],
    },
    {
      code: 'import { notFound } from "@tanstack/react-router"; function load() { return notFound(); }',
      options: [{ requireThrow: true }],
      output: 'import { notFound } from "@tanstack/react-router"; function load() { throw notFound(); }',
      errors: [{ messageId: "mustThrow" }],
    },
    {
      // Inside a try block, requireThrow reports without applying a behavior-changing autofix.
      code: 'import { redirect } from "@tanstack/react-router"; function load() { try { return redirect({ to: "/login" }); } catch { return null; } }',
      options: [{ requireThrow: true }],
      errors: [{ messageId: "mustThrow" }],
    },
  ],
});

// 3. no-weak-crypto
tsTester.run("no-weak-crypto", getRule("no-weak-crypto"), {
  valid: [
    'import { createHash, createCipheriv, randomBytes } from "node:crypto"; createHash("sha256"); createCipheriv("aes-256-gcm", key, randomBytes(12));',
    'await crypto.subtle.digest("SHA-256", data);',
    // A cache key and an ETag need no strength.
    'import { createHash } from "node:crypto"; const etag = createHash("md5").update(body).digest("hex");',
    'const cacheKey = await crypto.subtle.digest("SHA-1", data);',
  ],
  invalid: [
    {
      code: 'import { createHash } from "node:crypto"; const passwordHash = createHash("md5").update(password).digest("hex");',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createCipheriv } from "node:crypto"; createCipheriv("aes-256-ecb", key, iv);',
      errors: [{ messageId: "weakCipher" }],
    },
    {
      code: 'import { createCipheriv } from "node:crypto"; createCipheriv("aes-256-gcm", key, Buffer.alloc(12));',
      errors: [{ messageId: "staticIv" }],
    },
    {
      code: 'const token = await crypto.subtle.digest("SHA-1", data);',
      errors: [{ messageId: "weakHash" }],
    },
  ],
});

// 4. require-secure-cookie-flags
tsTester.run("require-secure-cookie-flags", getRule("require-secure-cookie-flags"), {
  valid: [
    'setCookie(c, "sid", val, { httpOnly: true, secure: true, sameSite: "Lax" });',
    'setCookie(c, "csrf", val, { httpOnly: false, secure: true, sameSite: "Strict" });',
    'setCookie(c, "sid", "", { maxAge: 0 });',
    'headers.append("Set-Cookie", "sid=abc; HttpOnly; Secure; SameSite=Strict");',
    'headers.append("Set-Cookie", "sid=; Max-Age=0");',
    'Astro.cookies.set("sid", val, { httpOnly: true, secure: true, sameSite: "lax", path: "/" });',
    'context.cookies.set("sid", "", { maxAge: 0 });',
    'request.cookies.set("theme", "dark");',
  ],
  invalid: [
    {
      code: 'setCookie(c, "sid", val);',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'Astro.cookies.set("sid", val);',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'context.cookies.set("sid", val, { path: "/" });',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'setCookie(c, "sid", val, { httpOnly: true });',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'headers.set("Set-Cookie", `sid=${token}; Path=/`);',
      errors: [{ messageId: "missingFlags" }],
    },
  ],
});

// 5. no-confusable-identifiers
tsTester.run("no-confusable-identifiers", getRule("no-confusable-identifiers"), {
  valid: ["const userRole = 'admin';", "const приветствие = 'ok';"],
  invalid: [
    {
      code: "const p\u0430ssword = 'x';",
      errors: [{ messageId: "confusable" }],
    },
    {
      code: "const \u0430\u0441 = 1;",
      errors: [{ messageId: "confusable" }],
    },
  ],
});

// 6. no-unconditional-self-recursion
tsTester.run("no-unconditional-self-recursion", getRule("no-unconditional-self-recursion"), {
  valid: [
    "function fact(n: number): number { if (n <= 1) return 1; return n * fact(n - 1); }",
    'export async function randomUUID() { const { randomUUID } = await import("uncrypto"); return randomUUID(); }',
    "function depth(node?: Node): number { return node === undefined ? 0 : depth(node.parent) + 1; }",
    "function last(node: Node): boolean { return node.isLast || last(node.next); }",
  ],
  invalid: [
    {
      code: "function loop(x: number): number { return loop(x + 1); }",
      errors: [{ messageId: "unconditionalRecursion" }],
    },
    {
      code: "const spin = () => spin();",
      errors: [{ messageId: "unconditionalRecursion" }],
    },
    {
      code: "function depth(node: Node): number { return depth(node.parent) + 1; }",
      errors: [{ messageId: "unconditionalRecursion" }],
    },
  ],
});

// 7. no-sensitive-output
tsTester.run("no-sensitive-output", getRule("no-sensitive-output"), {
  valid: [
    'logger.info({ userId, maxTokens, isAuthenticated, tokenCount }, "ok");',
    "c.json({ ok: true, chatMessage: chat.message });",
    'logger.info({ secret: Redacted.make(val) }, "wrapped");',
  ],
  invalid: [
    {
      code: 'logger.info({ env }, "boot");',
      errors: [{ messageId: "wholeEnv" }],
    },
    {
      code: 'logger.info({ key: env.STRIPE_SECRET }, "boot");',
      errors: [{ messageId: "envSecret" }],
    },
    {
      code: 'logger.error({ req }, "failed");',
      errors: [{ messageId: "wholeRequest" }],
    },
    {
      code: "c.json({ detail: err.message }, 500);",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: 'logger.info({ accessToken }, "auth");',
      errors: [{ messageId: "sensitiveValue" }],
    },
  ],
});

// 8. use-tanstack-query-stable-client
tsTester.run("use-tanstack-query-stable-client", getRule("use-tanstack-query-stable-client"), {
  valid: [
    "const client = new QueryClient();",
    "function App() { const [client] = useState(() => new QueryClient()); return client; }",
  ],
  invalid: [
    {
      code: "function App() { const client = new QueryClient(); return client; }",
      errors: [{ messageId: "unstableClient" }],
    },
  ],
});

// 9. no-tanstack-query-void-query-fn
tsTester.run("no-tanstack-query-void-query-fn", getRule("no-tanstack-query-void-query-fn"), {
  valid: [
    'useQuery({ queryKey: ["users"], queryFn: async () => fetchUsers() });',
    'queryOptions({ queryKey: ["a"], queryFn: () => null });',
  ],
  invalid: [
    {
      code: 'useQuery({ queryKey: ["users"], queryFn: () => { doSideEffect(); } });',
      errors: [{ messageId: "voidQueryFn" }],
    },
    {
      code: 'queryOptions({ queryKey: ["a"], queryFn: () => undefined });',
      errors: [{ messageId: "voidQueryFn" }],
    },
  ],
});

// 10. design-system-footguns
tsTester.run("design-system-footguns", getRule("design-system-footguns"), {
  valid: [
    '<div className="transition-colors min-h-dvh overflow-x-clip" />;',
    // More than one kind of property changes, so no single class covers it.
    '<div className="transition-all hover:bg-muted hover:scale-105" />;',
    // On a desktop `100vh` is the visible height.
    '<aside className="hidden lg:block"><div className="h-screen" /></aside>;',
    // A long page is taller than either.
    '<div className="min-h-screen overflow-x-hidden" />;',
    '<div className="flex items-center lg:min-h-screen" />;',
    {
      code: '<div className="ms-4 text-start left-1/2 -translate-x-1/2" />;',
      options: [{ enforceLogical: true }],
    },
  ],
  invalid: [
    {
      code: '<div className="transition-all hover:bg-muted" />;',
      errors: [{ messageId: "wideTransition" }],
    },
    {
      code: '<main className="grid min-h-screen place-items-center" />;',
      errors: [{ messageId: "footgunClass" }],
    },
    {
      code: '<div className={cn("h-screen", className)} />;',
      errors: [{ messageId: "footgunClass" }],
    },
    {
      // A project's own ban holds at every width.
      code: '<div className="lg:overflow-x-hidden" />;',
      options: [
        {
          extraBannedClasses: { "overflow-x-hidden": { why: "makes a scroll container", instead: "overflow-x-clip" } },
        },
      ],
      errors: [{ messageId: "footgunClass" }],
    },
    {
      code: '<div className="ml-4 text-left z-50" />;',
      options: [{ enforceLogical: true, banNumericZIndex: true }],
      errors: [{ messageId: "physicalClass" }, { messageId: "physicalClass" }, { messageId: "numericZIndex" }],
    },
  ],
});

// 11. no-redacted-value
tsTester.run("no-redacted-value", getRule("no-redacted-value"), {
  valid: [
    'import { Redacted } from "effect"; const s = Redacted.make("secret");',
    {
      code: 'import { Redacted } from "effect"; const raw = Redacted.value(secret);',
      filename: "src/core/stripe.ts",
      options: [{ allowPaths: ["src/core"] }],
    },
  ],
  invalid: [
    {
      code: 'import { Redacted } from "effect"; const raw = Redacted.value(secret);',
      errors: [{ messageId: "reveal" }],
    },
    {
      code: 'import { value } from "effect/Redacted"; value(secret);',
      errors: [{ messageId: "reveal" }],
    },
    {
      code: 'const mod = await import("effect/Redacted");',
      errors: [{ messageId: "dynamic" }],
    },
  ],
});

// 12. no-append-only-writes
tsTester.run("no-append-only-writes", getRule("no-append-only-writes"), {
  valid: [
    {
      code: "await db.insert(auditEvents).values({ id: 1 }).onConflictDoNothing();",
      options: [{ tables: ["auditEvents"] }],
    },
    {
      code: "const q = sql`SELECT 'UPDATE audit_events'`;",
      options: [{ tables: ["auditEvents"] }],
    },
  ],
  invalid: [
    {
      code: "await db.delete(auditEvents).where(eq(auditEvents.id, id));",
      options: [{ tables: ["auditEvents"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
    {
      code: "await db.insert(auditEvents).values({ id: 1 }).onConflictDoUpdate({ target: auditEvents.id, set: {} });",
      options: [{ tables: ["auditEvents"] }],
      errors: [{ messageId: "immutableUpsert" }],
    },
    {
      code: "const q = sql`DELETE FROM audit_events WHERE id = ${id}`;",
      options: [{ tables: ["auditEvents"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
  ],
});

// 13. database-clock
tsTester.run("database-clock", getRule("database-clock"), {
  valid: [
    'const t = timestamp("created_at").defaultNow();',
    "const dto = { expiresAt: new Date() };",
    "await db.insert(jobs).values({ updatedAt: dbNow });",
  ],
  invalid: [
    {
      code: 'const t = timestamp("updated_at").defaultNow();',
      errors: [{ messageId: "nonCreationDefaultNow" }],
    },
    {
      code: "await db.insert(jobs).values({ updatedAt: new Date() });",
      errors: [{ messageId: "appClock" }],
    },
    {
      code: "await db.update(jobs).set({ updatedAt: sql`now()` });",
      errors: [{ messageId: "txStartClock" }],
    },
  ],
});

// 14. schema-table-exports
tsTester.run("schema-table-exports", getRule("schema-table-exports"), {
  valid: [
    'import { pgTable, text } from "drizzle-orm/pg-core"; export const users = pgTable("users", { id: text("id") }); export type User = typeof users.$inferSelect;',
    {
      code: "export const idCol = () => text('id');",
      filename: "src/db/schema/columns.ts",
    },
  ],
  invalid: [
    {
      code: 'import { pgTable } from "drizzle-orm/pg-core"; export function findUser() { return 1; }',
      errors: [{ messageId: "nonTableExport" }],
    },
    {
      code: "export default { bad: true };",
      errors: [{ messageId: "defaultExport" }],
    },
  ],
});

// 15. deep-module-boundaries
tsTester.run("deep-module-boundaries", getRule("deep-module-boundaries"), {
  valid: [
    {
      code: 'import { charge } from "../billing/index.ts";',
      filename: "src/modules/orders/service.ts",
      options: [{ roots: ["src/modules"] }],
    },
  ],
  invalid: [
    {
      code: 'import { helper } from "../billing/internal/calc.ts";',
      filename: "src/modules/orders/service.ts",
      options: [{ roots: ["src/modules"] }],
      errors: [{ messageId: "internalImport" }],
    },
    {
      code: 'export * from "./internal/calc.ts";',
      filename: "src/modules/billing/index.ts",
      options: [{ roots: ["src/modules"] }],
      errors: [{ messageId: "reexportAllInternal" }],
    },
    {
      code: 'import { helper } from "../internal/calc.ts";',
      filename: "src/modules/billing/tests/billing.test.ts",
      options: [{ roots: ["src/modules"] }],
      errors: [{ messageId: "testInternalImport" }],
    },
  ],
});

// 16. no-style-assertions
tsTester.run("no-style-assertions", getRule("no-style-assertions"), {
  valid: [
    'expect(button).toHaveAccessibleName("Save");',
    'expect(orderId).toContain("order-abc");',
    'expect(text).toContain("hidden");',
  ],
  invalid: [
    {
      code: 'expect(el).toHaveClass("bg-primary");',
      errors: [{ messageId: "styleAssertion" }],
    },
    {
      code: 'expect(html).toContain("flex bg-red-500 p-4");',
      errors: [{ messageId: "styleAssertion" }],
    },
    {
      code: 'expect(css).toMatch("@keyframes spin");',
      errors: [{ messageId: "styleAssertion" }],
    },
  ],
});

// 17. no-inline-styles
tsTester.run("no-inline-styles", getRule("no-inline-styles"), {
  valid: ['<div style={{ "--progress": "50%" }} />;', "<div style={props.style} />;"],
  invalid: [
    {
      code: '<div style={{ color: "red" }} />;',
      errors: [{ messageId: "inlineStyle" }],
    },
    {
      code: "<div style={computedStyle} />;",
      errors: [{ messageId: "dynamicStyle" }],
    },
  ],
});

// 18. no-raw-colors
tsTester.run("no-raw-colors", getRule("no-raw-colors"), {
  valid: ['<div className="bg-surface text-foreground border-border" />;'],
  invalid: [
    {
      code: '<div className="bg-red-500 text-white" />;',
      errors: [{ messageId: "rawColor" }, { messageId: "rawColor" }],
    },
    {
      code: '<div className={cn("bg-[#ff00aa]")} />;',
      errors: [{ messageId: "rawColor" }],
    },
  ],
});

// 19. no-arbitrary-values
tsTester.run("no-arbitrary-values", getRule("no-arbitrary-values"), {
  valid: [
    '<div className="w-[var(--sidebar-width)] p-[--spacing(4)] [--offset:0px]" />;',
    {
      code: '<div className="grid-cols-[auto_1fr]" />;',
      options: [{ allowKeywordProperties: true }],
    },
  ],
  invalid: [
    {
      code: '<div className="w-[347px] scale-[0.92]" />;',
      errors: [{ messageId: "arbitraryValue" }, { messageId: "arbitraryValue" }],
    },
  ],
});

// 20. require-openapi-routes
tsTester.run("require-openapi-routes", getRule("require-openapi-routes"), {
  valid: [
    'import { createRoute } from "@hono/zod-openapi"; createRoute({ method: "post", path: "/users", request: { body: { required: true, content: {} } }, responses: {} });',
    'const m = new Map<string, number>(); m.get("/not-hono");',
  ],
  invalid: [
    {
      code: 'import { OpenAPIHono } from "@hono/zod-openapi"; app.get("/users", (c) => c.json([]));',
      errors: [{ messageId: "rawVerb" }],
    },
    {
      code: 'import { OpenAPIHono } from "@hono/zod-openapi"; const body = await c.req.json();',
      errors: [{ messageId: "rawRead" }],
    },
    {
      code: 'import { createRoute } from "@hono/zod-openapi"; createRoute({ method: "post", path: "/users", request: { body: { content: {} } }, responses: {} });',
      errors: [{ messageId: "missingBodyRequired" }],
    },
  ],
});

// 21. Enhanced effect-error-channel depth parity
tsTester.run("effect-error-channel wave-2 depth parity", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; const p = Effect.gen(function* () { for (const x of yield* getItems()) { if (x.done) return yield* stop(); } });',
    'import { Effect } from "effect"; const p = Effect.gen(function* () { yield* Effect.fail(new MyErr()).pipe(Effect.catchAll(() => Effect.succeed(1))); });',
    // The compiler reports these two (`globalErrorInEffectFailure`).
    'import { Effect } from "effect"; const x = Effect.failSync(() => new Error("boom"));',
    'import { Effect } from "effect"; const x = Effect.tryPromise({ try: load, catch: () => new Error("boom") });',
    // No Effect here fails with it.
    'import { Effect } from "effect"; export class Stopped extends Error {}',
    // The callback may run after the generator is done, in code that knows no Effect.
    'import { Effect } from "effect"; const p = Effect.gen(function* () { emitter.on("tick", () => Effect.runSync(tick)); });',
  ],
  invalid: [
    {
      code: 'import { Effect as E } from "effect"; const p = E.gen(function* () { return E.succeed(1); });',
      errors: [{ messageId: "returnEffectInGenerator" }],
    },
    {
      code: 'import { Effect } from "effect"; Effect.succeed(1).pipe(Effect.map((x) => { throw new Error(String(x)); }));',
      errors: [{ messageId: "floatingEffect" }, { messageId: "throwInCallback" }],
    },
    {
      code: 'import { Effect } from "effect"; const x = Effect.failSync(() => "boom");',
      errors: [{ messageId: "untypedFail" }],
    },
    {
      code: 'import { Effect } from "effect"; const x = Effect.try({ try: () => 1, catch: (e) => e });',
      errors: [{ messageId: "untypedFail" }],
    },
    {
      code: 'import { Effect } from "effect"; const x = Effect.onExit((exit) => Exit.isSuccess(exit) ? Effect.void : Effect.log("fail"));',
      errors: [{ messageId: "onExitOnlyOnFailure" }],
    },
    {
      code: 'import { Effect } from "effect"; const Boom = class extends Error {}; const p = Effect.fail(new Boom());',
      errors: [{ messageId: "errorClass" }],
    },
    {
      code: 'import { Effect } from "effect"; const p = Effect.gen(function* () { return Effect.runSync(Effect.succeed(1)); });',
      errors: [{ messageId: "nestedRun" }],
    },
    {
      code: 'import { Effect } from "effect"; const p = Effect.gen(function* () { for (const a of xs) { for (const b of yield* http.get(a)) { console.log(b); } } });',
      errors: [{ messageId: "yieldInLoop" }],
    },
    {
      code: 'import { Effect } from "effect"; const x = Effect.onExit(eff, (exit) => Exit.isSuccess(exit) ? Effect.void : cleanup(exit));',
      errors: [{ messageId: "onExitOnlyOnFailure" }],
    },
  ],
});

// Security & correctness regression cases from fresh-context review
tsTester.run("effect-error-channel-regressions", getRule("effect-error-channel"), {
  valid: [
    'import { Effect } from "effect"; const x = Effect.promise(async () => { try { return await fetch(url); } catch { return null; } });',
    'import { Effect } from "effect"; const x = Effect.promise(() => fetch(url).catch(() => null));',
  ],
  invalid: [],
});

tsTester.run("require-secure-cookie-flags-regressions", getRule("require-secure-cookie-flags"), {
  valid: ['setCookie("sid", tok, { httpOnly: true, secure: true, sameSite: "Lax" });'],
  invalid: [
    {
      code: 'setCookie(c, "sid", tok, { httpOnly: true, secure: true, sameSite: false });',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'setCookie(c, "sid", tok, { ...defaults, httpOnly: false });',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'res.setHeader("Set-Cookie", ["sid=abc; HttpOnly"]);',
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: 'headers.set("Set-Cookie", "sid=" + tok);',
      errors: [{ messageId: "missingFlags" }],
    },
  ],
});

tsTester.run("no-sensitive-output-regressions", getRule("no-sensitive-output"), {
  valid: [],
  invalid: [
    {
      code: "new Response(JSON.stringify({ password, error: err.message }));",
      errors: [{ messageId: "sensitiveValue" }, { messageId: "errorResponse" }],
    },
    {
      code: "res.status(500).json({ error: err.message });",
      errors: [{ messageId: "errorResponse" }],
    },
    {
      code: "this.logger.info({ password });",
      errors: [{ messageId: "sensitiveValue" }],
    },
    {
      code: "console.log(user.credentials.raw);",
      errors: [{ messageId: "sensitiveValue" }],
    },
    {
      code: "c.text(err.stack.slice(0, 500));",
      errors: [{ messageId: "errorResponse" }],
    },
  ],
});

tsTester.run("no-redacted-value-regressions", getRule("no-redacted-value"), {
  valid: [
    'import { Redacted } from "effect"; const wrapped = Redacted.make("secret");',
    // A member or key named like the alias is a name, not a reference to the Redacted module.
    'import { Config, Redacted } from "effect"; Config.Redacted("API_KEY"); Redacted.make("x");',
    'import { Redacted, Schema } from "effect"; Schema.Redacted(Schema.String);',
    'import { Config, Redacted } from "effect"; Config?.Redacted("API_KEY");',
    'import { Redacted } from "effect"; const o = { Redacted: 1 };',
    'import { Redacted } from "effect"; class Box { Redacted = 1; }',
    'import { Redacted } from "effect"; class Box { Redacted() {} }',
    'import { Redacted } from "effect"; class Box { get Redacted() { return 1; } }',
    'import { Redacted } from "effect"; class Box { accessor Redacted = 1; }',
    'import { Redacted } from "effect"; interface Shape { Redacted: string }',
    'import { Redacted } from "effect"; type Shape = { Redacted(): void };',
    'import { Redacted } from "effect"; enum Kind { Redacted }',
  ],
  invalid: [
    {
      code: 'import { Redacted } from "effect"; (Redacted as unknown as { value(x: unknown): string }).value(s);',
      errors: [{ messageId: "reveal" }],
    },
    {
      code: 'import { Redacted } from "effect"; const R = Redacted;',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; Redacted[name](secret);',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; const o = { Redacted };',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; const o = { [Redacted]: 1 };',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; class Box { [Redacted] = 1; }',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; class Box { value = Redacted; }',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import { Redacted } from "effect"; let r; r = Redacted;',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'import * as E from "effect"; const r = E.Redacted;',
      errors: [{ messageId: "whole" }],
    },
    {
      code: 'const m = await import("effect");',
      errors: [{ messageId: "dynamic" }],
    },
    {
      code: 'const r = require("effect/Redacted");',
      errors: [{ messageId: "dynamic" }],
    },
  ],
});

tsTester.run("no-append-only-writes-regressions", getRule("no-append-only-writes"), {
  valid: [
    // A comment with no end runs to the end of the text.
    { code: "sql`SELECT 1 /* UPDATE audit_log SET amount = 0`;", options: [{ sqlTables: ["audit_log"] }] },
    {
      code: "sql`WITH e AS (INSERT INTO audit_log (id) VALUES (1)) INSERT INTO users (id) VALUES (1) ON CONFLICT DO UPDATE SET id = 2`;",
      options: [{ sqlTables: ["audit_log"] }],
    },
  ],
  invalid: [
    {
      code: "sql`SELECT '--'; UPDATE audit_log SET amount = 0`;",
      options: [{ sqlTables: ["audit_log"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
    {
      code: "sql`UPDATE ONLY audit_log SET amount = 0`;",
      options: [{ sqlTables: ["audit_log"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
    {
      code: "db.update(schema.ledgerEntries).set({ amount: 0 });",
      options: [{ tables: ["ledgerEntries"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
    {
      code: "sql.raw(`DELETE FROM audit_log WHERE id = ${id}`);",
      options: [{ sqlTables: ["audit_log"] }],
      errors: [{ messageId: "immutableWrite" }],
    },
  ],
});

tsTester.run("no-weak-crypto-regressions", getRule("no-weak-crypto"), {
  valid: [],
  invalid: [
    {
      code: 'import crypto from "node:crypto"; crypto.hash("md5", password);',
      errors: [{ messageId: "weakHash" }],
    },
    {
      code: 'import { createDecipher } from "node:crypto"; createDecipher("aes192", key);',
      errors: [{ messageId: "deprecatedCreateCipher" }],
    },
    {
      code: 'import { createCipheriv } from "node:crypto"; createCipheriv("aes-256-gcm", key, new Uint8Array(12));',
      errors: [{ messageId: "staticIv" }],
    },
    {
      code: 'import { subtle } from "node:crypto"; await subtle.digest("SHA-1", apiKey);',
      errors: [{ messageId: "weakHash" }],
    },
  ],
});

tsTester.run("no-weak-crypto (short keys and TLS before 1.2)", getRule("no-weak-crypto"), {
  valid: [
    'import { generateKeyPairSync } from "node:crypto"; generateKeyPairSync("rsa", { modulusLength: 2048 });',
    'import { generateKeyPair } from "node:crypto"; generateKeyPair("ec", { namedCurve: "P-256" }, cb);',
    'import { generateKeyPairSync } from "node:crypto"; generateKeyPairSync(type, { modulusLength: bits });',
    'await crypto.subtle.generateKey({ name: "RSA-PSS", modulusLength: 3072, publicExponent, hash: "SHA-256" }, true, ["sign"]);',
    'import tls from "node:tls"; tls.connect({ host, minVersion: "TLSv1.2" });',
    "const plan = { minVersion: 1 };",
  ],
  invalid: [
    {
      code: 'import { generateKeyPairSync } from "node:crypto"; generateKeyPairSync("rsa", { modulusLength: 1024 });',
      errors: [{ messageId: "shortKey", data: { bits: "1024" } }],
    },
    {
      code: 'import crypto from "node:crypto"; crypto.generateKeyPair("rsa-pss", { modulusLength: 1536 }, cb);',
      errors: [{ messageId: "shortKey", data: { bits: "1536" } }],
    },
    {
      code: 'import { generateKeyPairSync } from "node:crypto"; const BITS = 1024; generateKeyPairSync("dsa", { modulusLength: BITS });',
      errors: [{ messageId: "shortKey", data: { bits: "1024" } }],
    },
    {
      code: 'await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 1024, publicExponent, hash: "SHA-256" }, true, ["encrypt"]);',
      errors: [{ messageId: "shortKey", data: { bits: "1024" } }],
    },
    {
      code: 'import https from "node:https"; new https.Agent({ minVersion: "TLSv1" });',
      errors: [{ messageId: "oldTls", data: { version: "TLSv1" } }],
    },
    {
      code: 'import tls from "node:tls"; const MIN = "TLSv1.1"; tls.createServer({ key, cert, minVersion: MIN });',
      errors: [{ messageId: "oldTls", data: { version: "TLSv1.1" } }],
    },
    {
      code: 'import tls from "node:tls"; tls.DEFAULT_MIN_VERSION = "TLSv1";',
      errors: [{ messageId: "oldTls", data: { version: "TLSv1" } }],
    },
  ],
});

tsTester.run("no-confusable-identifiers-regressions", getRule("no-confusable-identifiers"), {
  valid: [],
  invalid: [
    {
      code: "class A { #\u0430dmin = 1; }",
      errors: [{ messageId: "confusable" }],
    },
    {
      code: "const el = <\u0410dmin />;",
      errors: [{ messageId: "confusable" }],
    },
    {
      code: "const \u0585k = 1;",
      errors: [{ messageId: "confusable" }],
    },
    {
      code: "const \u2160 = 1;",
      errors: [{ messageId: "confusable" }],
    },
  ],
});

tsTester.run("no-unconditional-self-recursion-regressions", getRule("no-unconditional-self-recursion"), {
  valid: [
    "const run = (run: () => void) => run();",
    "function apply(apply: (x: number) => number, x: number) { return apply(x); }",
  ],
  invalid: [],
});
