import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, describe, expect, it } from "vitest";

import { boundaries, coreOnlyImports, defineCodingKitConfig, domainPurity, override } from "../../src/oxlint/index.ts";
import { RULE_PRECHECKS } from "../../src/plugin/fast.ts";
import { codingKitRules } from "../../src/plugin/index.ts";
import { testLinearPattern, unsupportedPatternSyntax } from "../../src/plugin/rules/import-boundaries.ts";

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

// 1. require-readable-spacing (non-bloated grouping + autofix)
tsTester.run("require-readable-spacing", getRule("require-readable-spacing"), {
  valid: [
    // Grouped consecutive single-line constants, types, and imports stay tight without bloat
    'import a from "a";\nimport b from "b";\n\ntype Id = string;\ntype Name = string;\nconst x = 1;\nconst y = 2;\n',
    // Consecutive short guard clauses stay grouped
    "function run(a: boolean, b: boolean) {\n  if (!a) return;\n  if (!b) return;\n  return 1;\n}\n",
    // Multiline blocks properly separated by blank lines
    "function first() {\n  return 1;\n}\n\nfunction second() {\n  return 2;\n}\n",
    // Comment attached to next function has blank line BEFORE the comment
    "const x = 1;\n\n// helper comment\nfunction run() {\n  return x;\n}\n",
    // Single-line statements on the same line are left to formatter
    "function f() { const a = 1; return a; }",
    // TypeScript function overload signatures stay attached to their implementation
    "export function parse(a: string): string;\nexport function parse(a: string | number): string {\n  return String(a);\n}\n",
  ],
  invalid: [
    {
      code: 'import a from "a";\nconst x = 1;\n',
      output: 'import a from "a";\n\nconst x = 1;\n',
      errors: [{ messageId: "afterImports" }],
    },
    {
      code: "function first() {\n  return 1;\n}\nfunction second() {\n  return 2;\n}\n",
      output: "function first() {\n  return 1;\n}\n\nfunction second() {\n  return 2;\n}\n",
      errors: [{ messageId: "aroundBlock" }],
    },
    {
      code: "const x = 1;\n// helper comment\nfunction run() {\n  return x;\n}\n",
      output: "const x = 1;\n\n// helper comment\nfunction run() {\n  return x;\n}\n",
      errors: [{ messageId: "aroundBlock" }],
    },
    {
      code: "function outer() {\n  const x = 1;\n  function inner() {\n    return x;\n  }\n  return inner();\n}\n",
      output:
        "function outer() {\n  const x = 1;\n\n  function inner() {\n    return x;\n  }\n\n  return inner();\n}\n",
      errors: [{ messageId: "aroundBlock" }, { messageId: "aroundBlock" }],
    },
    {
      // Preserves CRLF line endings instead of inserting bare LF.
      code: 'import a from "a";\r\nconst x = 1;\r\n',
      output: 'import a from "a";\r\n\r\nconst x = 1;\r\n',
      errors: [{ messageId: "afterImports" }],
    },
  ],
});

// 2. prefer-zod-validate
tsTester.run("prefer-zod-validate", getRule("prefer-zod-validate"), {
  valid: [
    'import { z } from "zod"; const ok = zUser.validate(input);',
    'import * as z from "zod/mini"; const ok = z.validate(zUser, input);',
    'import { z } from "zod"; const zMap = z.record(z.string(), z.number()); const zMail = z.email();',
    'import { z } from "zod"; const parsed = zUser.safeParse(input); if (parsed.success) { console.log(parsed.data); }',
    // Arbitrary non-Zod object implementing safeParse must not receive Zod-specific advice:
    "const parser = { safeParse: (v: unknown) => ({ success: Boolean(v) }) }; if (parser.safeParse(input).success) { run(); }",
    // Zod marks these as deprecated, so `typescript/no-deprecated` reports them.
    'import { z } from "zod"; const zMail = z.string().email(); const zRole = z.nativeEnum(Role);',
  ],
  invalid: [
    {
      code: 'import { z } from "zod"; if (zUser.safeParse(input).success) { run(); }',
      errors: [{ messageId: "useValidate" }],
    },
    {
      code: 'import { z } from "zod"; async function check(x: unknown) { return (await zUser.safeParseAsync(x)).success; }',
      errors: [{ messageId: "useValidate" }],
    },
    {
      code: 'import * as z from "zod/mini"; if (zUser.safeParse(input).success) { run(); }',
      errors: [{ messageId: "useValidateMini" }],
    },
    {
      code: 'import * as z from "zod/mini"; if (z.safeParse(zUser, input).success) { run(); }',
      errors: [{ messageId: "useValidateMini" }],
    },
    {
      code: 'import * as z from "zod/mini"; async function check(x: unknown) { return (await z.safeParseAsync(zUser, x)).success; }',
      errors: [{ messageId: "useValidateMini" }],
    },
    {
      code: 'import { z } from "zod"; const zMap = z.record(z.number());',
      errors: [{ messageId: "legacyRecord" }],
    },
    {
      // Astro re-exports zod 4 from `astro/zod`.
      code: 'import { z } from "astro/zod"; const zMap = z.record(z.number());',
      errors: [{ messageId: "legacyRecord" }],
    },
  ],
});

// 3. zod-schema-name
tsTester.run("zod-schema-name", getRule("zod-schema-name"), {
  valid: [
    'import { z } from "zod"; const zUser = z.object({ id: z.string() });',
    'import { z } from "zod"; const parsed = z.string().parse(x); const ok = z.string().validate(x);',
  ],
  invalid: [
    {
      code: 'import { z } from "zod"; const userSchema = z.object({ id: z.string() });',
      errors: [{ messageId: "invalidName" }],
    },
    {
      code: 'import * as z from "zod/v4"; const email = z.email().trim();',
      errors: [{ messageId: "invalidName" }],
    },
    {
      code: 'import { z } from "astro/zod"; const likeInput = z.object({ postId: z.string() });',
      errors: [{ messageId: "invalidName" }],
    },
  ],
});

// 4. create-route-property-order
tsTester.run("create-route-property-order", getRule("create-route-property-order"), {
  valid: [
    'export const Route = createFileRoute("/users")({ validateSearch: s, loaderDeps: d, beforeLoad: b, loader: l });',
    "export const Route = createRootRoute({ beforeLoad: b, loader: l });",
  ],
  invalid: [
    {
      code: 'export const Route = createFileRoute("/users")({ loader: l, beforeLoad: b });',
      errors: [{ messageId: "outOfOrder" }],
    },
    {
      code: 'export const Route = createFileRoute("/users")({ loaderDeps: d, validateSearch: s });',
      errors: [{ messageId: "outOfOrder" }],
    },
  ],
});

// 5. require-server-input-validation
tsTester.run("require-server-input-validation", getRule("require-server-input-validation"), {
  valid: [
    'const fn = createServerFn({ method: "POST" }).validator(zInput).handler(async ({ data }) => data);',
    'const fn = createServerFn({ method: "GET" }).handler(async () => ({ ok: true }));',
    'const fn = createServerFn({ method: "GET" }).handler(async (ctx) => ctx.signal);',
    // Astro Actions: `input` validates before the handler runs.
    'import { defineAction } from "astro:actions"; import { z } from "astro/zod"; export const server = { like: defineAction({ input: z.object({ postId: z.string() }), handler: async (input) => input.postId }) };',
    'import { defineAction } from "astro:actions"; export const server = { ping: defineAction({ handler: async () => "pong" }) };',
    'import { defineAction } from "astro:actions"; export const server = { me: defineAction({ handler: async (_input, context) => context.locals.user }) };',
    'import { defineAction } from "astro:actions"; const base = { input: zInput }; export const server = { a: defineAction({ ...base, handler: async (input) => input }) };',
    "function defineAction(o: object) { return o; } export const a = defineAction({ handler: async (input: unknown) => input });",
    // Connect servers: an interceptor list, the validate interceptor, or protovalidate in the file.
    'import { connectNodeAdapter } from "@connectrpc/connect-node"; import { createValidateInterceptor } from "@connectrpc/validate"; http2.createServer(connectNodeAdapter({ routes, readMaxBytes: 1e6, interceptors: [createValidateInterceptor()] }));',
    'import { connectNodeAdapter } from "@connectrpc/connect-node"; import { validation } from "./interceptors.ts"; http2.createServer(connectNodeAdapter({ routes, interceptors: [auth(), validation()] }));',
    'import { fastifyConnectPlugin } from "@connectrpc/connect-fastify"; import { createValidator } from "@bufbuild/protovalidate"; await server.register(fastifyConnectPlugin, { routes: (r) => r.service(S, impl(createValidator())) });',
    'import { createConnectRouter } from "@connectrpc/connect"; const router = createConnectRouter(); router.service(S, impl, { interceptors: [check()] });',
    'import { connectNodeAdapter } from "@connectrpc/connect-node"; http2.createServer(connectNodeAdapter(options));',
    'import { connectNodeAdapter } from "@connectrpc/connect-node"; http2.createServer(connectNodeAdapter({ ...base, routes }));',
  ],
  invalid: [
    {
      code: 'const fn = createServerFn({ method: "POST" }).handler(async ({ data }) => data);',
      errors: [{ messageId: "missingValidator" }],
    },
    {
      code: 'const fn = createServerFn({ method: "POST" }).handler(async (ctx) => ctx.data);',
      errors: [{ messageId: "missingValidator" }],
    },
    {
      code: 'const fn = createServerFn({ method: "POST" }).inputValidator(zInput).handler(async ({ data }) => data);',
      errors: [{ messageId: "staleInputValidator" }],
    },
    {
      code: 'import { defineAction } from "astro:actions"; export const server = { like: defineAction({ handler: async (input) => db.like(input.postId) }) };',
      errors: [{ messageId: "missingActionInput" }],
    },
    {
      code: 'import { defineAction } from "astro:actions"; export const server = { save: defineAction({ accept: "form", async handler(form) { return form.get("name"); } }) };',
      errors: [{ messageId: "missingActionInput" }],
    },
    {
      code: 'import { defineAction as action } from "astro:actions"; export const server = { del: action({ handler: async ({ id }) => db.delete(id) }) };',
      errors: [{ messageId: "missingActionInput" }],
    },
    {
      code: 'import { connectNodeAdapter } from "@connectrpc/connect-node"; http2.createServer(connectNodeAdapter({ routes, readMaxBytes: 1e6 }));',
      errors: [{ messageId: "missingConnectValidation", data: { method: "connectNodeAdapter" } }],
    },
    {
      code: 'import { fastifyConnectPlugin } from "@connectrpc/connect-fastify"; await server.register(fastifyConnectPlugin, { routes });',
      errors: [{ messageId: "missingConnectValidation", data: { method: "fastifyConnectPlugin" } }],
    },
    {
      code: 'import { expressConnectMiddleware } from "@connectrpc/connect-express"; const options = { routes }; app.use(expressConnectMiddleware(options));',
      errors: [{ messageId: "missingConnectValidation", data: { method: "expressConnectMiddleware" } }],
    },
    {
      code: 'import { nextJsApiRouter } from "@connectrpc/connect-next"; const { handler, config } = nextJsApiRouter({ routes });',
      errors: [{ messageId: "missingConnectValidation", data: { method: "nextJsApiRouter" } }],
    },
    {
      code: 'import { createConnectRouter } from "@connectrpc/connect"; const router = createConnectRouter(); router.service(S, impl);',
      errors: [{ messageId: "missingConnectValidation", data: { method: "createConnectRouter" } }],
    },
  ],
});

// Hono declares `json<T = unknown>()`, so TypeScript takes `T` from the code around the call.
tsTester.run("require-server-input-validation (request body)", getRule("require-server-input-validation"), {
  valid: [
    "const body = await c.req.json();",
    "const body = await c.req.json<unknown>();",
    "const body: unknown = await c.req.json();",
    "const body = await c.req.json<Record<string, unknown>>();",
    "const body = zReset.parse(await c.req.json<Reset>());",
    "const parsed = await zReset.safeParseAsync(await c.req.json<Reset>().catch(() => null));",
    "const raw = await c.req.json<Reset>(); const body = zReset.parse(raw);",
    "const body = Schema.decodeUnknownSync(Reset)(await c.req.json<Reset>());",
    "async function read(c: Context): Promise<unknown> { return await c.req.json(); }",
    "await db.update(users).set(zProfile.parse(await c.req.json()));",
    "cache.set(id, await c.req.json());",
    "const user = await response.json<User>();",
  ],
  invalid: [
    "const body = await c.req.json<{ token: string }>();",
    "const body = await request.json<Reset>().catch(() => null);",
    "const raw = await c.req.json<Reset>(); const body = zReset.parse(raw); await reset(raw.token);",
    "const body: Reset = await c.req.json();",
    "async function read(c: Context): Promise<Reset> { return await c.req.json(); }",
    "const read = (c: Context): Promise<Reset> => c.req.json();",
    "await db.update(users).set(await c.req.json()).where(eq(users.id, id));",
    "await db.update(users).set((await c.req.json()) as Profile);",
    "await db.insert(users).values(await c.req.json());",
  ].map((code) => ({ code, errors: [{ messageId: "typedBody" }] })),
});

// 6. no-mocked-api-in-journeys
tsTester.run("no-mocked-api-in-journeys", getRule("no-mocked-api-in-journeys"), {
  valid: [
    {
      filename: "/repo/e2e/checkout.spec.ts",
      code: 'await page.route("https://cdn.example.com/analytics.js", (r) => r.abort());',
    },
    {
      filename: "/repo/e2e/checkout.spec.ts",
      code: 'await page.route("https://hooks.slack.com/api/chat.postMessage", (r) => r.fulfill({ status: 200 }));',
    },
    {
      filename: "/repo/src/components/button.test.tsx",
      code: 'await page.route("**/api/users", (r) => r.fulfill({ json: [] }));',
    },
    {
      // Passive passthrough observer calling unmodified route.continue() does not mock the API.
      filename: "/repo/e2e/onboarding.e2e.test.ts",
      code: 'await page.route("**/api/orders", async (route) => { seen.push(route.request().url()); await route.continue(); });',
    },
    {
      filename: "/repo/e2e/onboarding.e2e.test.ts",
      code: 'await page.route("**/api/orders", async (route) => { await route.fallback(); });',
    },
  ],
  invalid: [
    {
      filename: "/repo/e2e/checkout.spec.ts",
      code: 'await page.route("**/api/orders", (r) => r.fulfill({ json: [] }));',
      errors: [{ messageId: "mockedApi" }],
    },
    {
      filename: "/repo/tests/login.e2e.ts",
      code: 'await context.route("/_serverFn/login", (r) => r.fulfill({ status: 200 }));',
      errors: [{ messageId: "mockedApi" }],
    },
    {
      // Mutating headers/payload in route.continue({...}) still intercepts the request contract.
      filename: "/repo/e2e/checkout.spec.ts",
      code: 'await page.route("**/api/orders", (r) => r.continue({ headers: { "x-fake": "1" } }));',
      errors: [{ messageId: "mockedApi" }],
    },
    {
      // Passing route to an unknown helper cannot be proven passive.
      filename: "/repo/e2e/checkout.spec.ts",
      code: 'await page.route("**/api/orders", (r) => handleRoute(r));',
      errors: [{ messageId: "mockedApi" }],
    },
  ],
});

// 7. no-boolean-sort-comparator
tsTester.run("no-boolean-sort-comparator", getRule("no-boolean-sort-comparator"), {
  valid: ["items.sort((a, b) => a - b);", "items.toSorted((a, b) => a.name.localeCompare(b.name));"],
  invalid: [
    {
      code: "items.sort((a, b) => a > b);",
      errors: [{ messageId: "booleanComparator" }],
    },
    {
      code: "items.toSorted((a, b) => { return a.score < b.score; });",
      errors: [{ messageId: "booleanComparator" }],
    },
  ],
});

// 8. no-identical-branches
tsTester.run("no-identical-branches", getRule("no-identical-branches"), {
  valid: [
    "if (ok) { runA(); } else { runB(); }",
    "const x = ok ? 1 : 2;",
    "if (a) { x(); } else if (b) { y(); } else { z(); }",
  ],
  invalid: [
    {
      code: "if (ok) { runA(); } else { runA(); }",
      errors: [{ messageId: "identicalIfElse" }],
    },
    {
      code: "const x = ok ? value : value;",
      errors: [{ messageId: "identicalTernary" }],
    },
  ],
});

// 9. react-no-leaked-render
tsTester.run("react-no-leaked-render", getRule("react-no-leaked-render"), {
  valid: [
    "const el = <div>{items.length > 0 ? <List /> : null}</div>;",
    "const el = <div>{isOpen && <Modal />}</div>;",
  ],
  invalid: [
    {
      code: "const el = <div>{items.length && <List />}</div>;",
      errors: [{ messageId: "leakedZero" }],
    },
    {
      code: "const el = <div>{unreadCount && <Badge />}</div>;",
      errors: [{ messageId: "leakedZero" }],
    },
  ],
});

// 10. hono-security-and-rpc
tsTester.run("hono-security-and-rpc", getRule("hono-security-and-rpc"), {
  valid: [
    'import { serve } from "@hono/node-server";',
    'import { Effect } from "effect"; Effect.onError((cause) => log(cause));',
    "stream.onError((err) => report(err));",
    'import { Hono } from "hono"; app.use("*", cors({ origin: "https://app.example.com", credentials: true }));',
    'import { Hono } from "hono"; app.onError((err, c) => { if (err instanceof HTTPException) return err.getResponse(); return c.json({ error: "internal" }, 500); });',
  ],
  invalid: [
    {
      code: 'import { handle } from "hono/cloudflare-pages";',
      errors: [{ messageId: "legacyAdapterImport" }],
    },
    {
      code: 'import { serveStatic } from "hono/cloudflare-workers";',
      errors: [{ messageId: "legacyAdapterImport" }],
    },
    {
      code: 'import { Hono } from "hono"; app.use("*", cors({ origin: "*", credentials: true }));',
      errors: [{ messageId: "wildcardCorsCredentials" }],
    },
    {
      code: 'import { Hono } from "hono"; app.onError((err, c) => c.json({ error: "boom" }, 500));',
      errors: [{ messageId: "onErrorMissingHttpException" }],
    },
  ],
});

// 11. effect-no-legacy-v3
tsTester.run("effect-no-legacy-v3", getRule("effect-no-legacy-v3"), {
  valid: [
    'import { Cause, Context, Effect } from "effect"; class Db extends Context.Service<Db, {}>()("Db") {} Cause.findErrorOption(cause); Effect.catch(eff, fn);',
  ],
  invalid: [
    {
      code: 'import { ServiceMap } from "effect"; class Db extends ServiceMap.Service<Db, {}>()("Db") {}',
      errors: [{ messageId: "staleServiceMap" }, { messageId: "staleServiceMap" }],
    },
    {
      code: 'import { Context } from "effect"; class Db extends Context.Tag("Db")<Db, {}>() {}',
      errors: [{ messageId: "staleTag" }],
    },
    {
      code: 'import { Context as C } from "effect"; class Db extends C.Tag("Db")<Db, {}>() {}',
      errors: [{ messageId: "staleTag" }],
    },
    {
      code: 'import { Cause, Effect } from "effect"; Cause.failureOption(c); Effect.catchAll(e, fn);',
      errors: [{ messageId: "staleMethod" }, { messageId: "staleMethod" }],
    },
  ],
});

// 12. drizzle-no-legacy-v0-api
tsTester.run("drizzle-no-legacy-v0-api", getRule("drizzle-no-legacy-v0-api"), {
  valid: [
    'import { defineRelations } from "drizzle-orm"; import { pgTable } from "drizzle-orm/pg-core"; pgTable.withRLS("users", {});',
  ],
  invalid: [
    {
      code: 'import { relations } from "drizzle-orm"; export const r = relations(users, () => ({}));',
      errors: [{ messageId: "legacyRelations" }],
    },
    {
      code: 'import { pgTable } from "drizzle-orm/pg-core"; export const t = pgTable("users", {}).enableRLS();',
      errors: [{ messageId: "legacyEnableRls" }],
    },
  ],
});

// 13. require-image-dimensions
tsTester.run("require-image-dimensions", getRule("require-image-dimensions"), {
  valid: [
    'const a = <img src="/a.png" width={320} height={180} alt="hero" />;',
    'const b = <img src="/b.png" className="aspect-video w-full" alt="card" />;',
    'const c = <img src="/c.png" className="size-10" fetchPriority="high" alt="avatar" />;',
  ],
  invalid: [
    {
      code: 'const a = <img src="/a.png" alt="hero" />;',
      errors: [{ messageId: "missingDimensions" }],
    },
    {
      code: 'const a = <img src="/a.png" className="w-full h-auto" alt="hero" />;',
      errors: [{ messageId: "missingDimensions" }],
    },
    {
      code: 'const a = <img src="/a.png" className="max-w-lg min-h-full" alt="hero" />;',
      errors: [{ messageId: "missingDimensions" }],
    },
    {
      code: 'const b = <img src="/b.png" width={320} height={180} loading="lazy" fetchPriority="high" alt="hero" />;',
      errors: [{ messageId: "lazyHighPriority" }],
    },
  ],
});

// 14. prefer-lookup-object
tsTester.run("prefer-lookup-object", getRule("prefer-lookup-object"), {
  valid: [
    'function label(s: string) { switch (s) { case "a": return "A"; case "b": return "B"; default: return "C"; } }',
  ],
  invalid: [
    {
      code: 'function label(s: string) { switch (s) { case "a": return 1; case "b": return 2; case "c": return 3; case "d": return 4; case "e": return 5; case "f": return 6; default: return 0; } }',
      errors: [{ messageId: "useLookup" }],
    },
  ],
});

// 15. Upgraded existing rules precision & Go-port checks
tsTester.run("no-type-predicates (narrowed disallowIsHelpers)", getRule("no-type-predicates"), {
  valid: [
    {
      // Domain predicates without type/pattern checks are NOT flagged
      code: 'function isAdmin(user: User) { return user.role === "admin"; }',
      options: [{ disallowIsHelpers: true }],
    },
    {
      code: "const isEmpty = (xs: string[]) => xs.length === 0;",
      options: [{ disallowIsHelpers: true }],
    },
    {
      code: "const isAllowedOrigin = (origin: string) => ALLOWED.has(origin);",
      options: [{ disallowIsHelpers: true }],
    },
    {
      // Async functions are NOT flagged
      code: "async function isActive(id: string) { return (await fetchUser(id)) !== null; }",
      options: [{ disallowIsHelpers: true }],
    },
  ],
  invalid: [
    {
      // Pure typeof/=== check IS flagged even inside allowPaths
      filename: "/repo/src/core/check.ts",
      code: 'function isHex(v: unknown) { return typeof v === "string" && /^[0-9a-f]+$/.test(v); }',
      options: [{ allowPaths: ["src/core/**"], disallowIsHelpers: true }],
      errors: [{ messageId: "isHelper" }],
    },
  ],
});

tsTester.run(
  "no-plain-secret-compare (Buffer.compare / .equals / .localeCompare)",
  getRule("no-plain-secret-compare"),
  {
    valid: ["crypto.timingSafeEqual(expectedToken, providedToken);", "Buffer.compare(a, b);"],
    invalid: [
      {
        code: "expectedToken.equals(providedToken);",
        errors: [{ messageId: "plainCompare" }],
      },
      {
        code: "Buffer.compare(expectedSignature, actualSignature);",
        errors: [{ messageId: "plainCompare" }],
      },
      {
        code: "apiKey.localeCompare(candidateKey);",
        errors: [{ messageId: "plainCompare" }],
      },
    ],
  },
);

tsTester.run("no-sensitive-output (raw URL/query in logs)", getRule("no-sensitive-output"), {
  valid: [
    "logger.info({ path: c.req.path }, 'request');",
    "logger.info({ pathname: url.pathname }, 'request');",
    "logger.info({ query: filters.search }, 'search executed');",
  ],
  invalid: [
    {
      code: "logger.info({ url: req.url }, 'request');",
      errors: [{ messageId: "rawUrlInLog" }],
    },
    {
      code: "console.error(url.search);",
      errors: [{ messageId: "rawUrlInLog" }],
    },
  ],
});

tsTester.run("env-only-in-config (Workers dynamic/rest + Vite builtins)", getRule("env-only-in-config"), {
  valid: ["const dev = import.meta.env.DEV;", "const mode = import.meta.env.MODE;"],
  invalid: [
    {
      code: "const v = c.env[dynamicKey];",
      errors: [{ messageId: "envAccess" }],
    },
    {
      code: "const { API_SECRET, ...rest } = c.env;",
      errors: [{ messageId: "envAccess" }, { messageId: "envAccess" }],
    },
    {
      code: "const key = import.meta.env.VITE_PUBLIC_URL;",
      errors: [{ messageId: "envAccess" }],
    },
  ],
});

tsTester.run("bounded-decompress (Node streaming decompressors)", getRule("bounded-decompress"), {
  valid: [
    'import { createGunzip } from "node:zlib"; src.pipe(createGunzip()).pipe(limitBytes(1024));',
    'import { createGunzip } from "node:zlib"; pipeline(src, createGunzip(), limitBytes(1024), dst);',
  ],
  invalid: [
    {
      code: 'import { createGunzip } from "node:zlib"; const stream = createGunzip();',
      errors: [{ messageId: "unboundedNodeStream" }],
    },
  ],
});

tsTester.run("no-module-state (QueryClient SSR leak)", getRule("no-module-state"), {
  valid: ["export function makeClient() { return new QueryClient(); }"],
  invalid: [
    {
      code: "export const queryClient = new QueryClient();",
      errors: [{ messageId: "queryClient" }],
    },
  ],
});

describe("coreOnlyImports and additive import boundaries", () => {
  it("lifts coreOnlyImports, domainPurity, and boundaries into additive coding-kit/import-boundaries without clobbering scopes", () => {
    const ov = coreOnlyImports({
      files: ["apps/*/src/**/*.{ts,tsx}"],
      excludeFiles: ["apps/*/src/core/**"],
      extraRestrictedImports: ["^@aws-sdk/"],
    });
    expect(ov.files).toEqual(["apps/*/src/**/*.{ts,tsx}"]);
    expect(ov.excludeFiles).toEqual(["apps/*/src/core/**"]);

    const cfg = defineCodingKitConfig({
      runtime: ["node"],
      style: "plain",
      packages: {
        "apps/web": { runtime: ["browser"], frontend: "react" },
        "apps/server": { runtime: ["cloudflare-workers"], style: "effect", schema: "zod", server: "hono" },
      },
      overrides: [
        domainPurity({ files: ["apps/server/src/domain/**/*.ts"], extraBannedImports: ["^drizzle-orm"] }),
        ov,
        ...boundaries([
          {
            files: ["apps/server/src/features/billing/**/*.ts"],
            disallow: ["^\\.\\./auth/internal/"],
            message: "Billing must not reach into auth internals.",
          },
        ]),
      ],
    });

    // The root's own files and each package keep their full eslint/no-restricted-imports bans (no clobbering overrides).
    const importOverrides = (cfg.overrides ?? []).filter(
      (entry) => "eslint/no-restricted-imports" in (entry.rules ?? {}),
    );
    expect(importOverrides.map((entry) => entry.files[0])).toEqual(["**/*", "apps/server/**", "apps/web/**"]);
    const webOv = importOverrides.find((entry) => entry.files.includes("apps/web/**"));
    expect(JSON.stringify(webOv?.rules?.["eslint/no-restricted-imports"])).toContain('"name":"zod"');

    // All three boundary helpers compose additively in coding-kit/import-boundaries.
    const boundaryRule = cfg.rules?.["coding-kit/import-boundaries"];
    const json = JSON.stringify(boundaryRule);
    expect(json).toContain("^pg$");
    expect(json).toContain("^drizzle-orm/libsql");
    expect(json).toContain("^@aws-sdk/");
    expect(json).toContain("^drizzle-orm");
    expect(json).toContain("^node:");
    expect(json).toContain("auth/internal/");
    expect(json).not.toContain("effect/http");

    const strictOv = coreOnlyImports({
      files: ["src/**/*.ts"],
      allowEffectHttpClient: false,
    });
    // effect 4.2.1 exports HttpClient from `effect/http`; `effect/unstable/*` is no longer a path.
    const strictRule = strictOv.rules?.["eslint/no-restricted-imports"] as [string, { patterns: { regex: string }[] }];
    const strictMatches = (specifier: string): boolean =>
      strictRule[1].patterns.some((pattern) => testLinearPattern(pattern.regex, specifier));
    expect(strictMatches("effect/http")).toBe(true);
    expect(strictMatches("effect/http-api")).toBe(false);
    expect(strictMatches("effect")).toBe(false);
  });

  it("rejects raw top-level eslint/no-restricted-imports overrides that would clobber packages", () => {
    expect(() =>
      defineCodingKitConfig({
        runtime: ["node"],
        style: "plain",
        packages: { "apps/web": { runtime: ["browser"], frontend: "react" } },
        overrides: [
          override({
            files: ["apps/*/src/**/*.ts"],
            rules: { "eslint/no-restricted-imports": ["error", { patterns: [{ regex: "^pg$" }] }] },
            reason: "Raw override attempting to replace scoped import bans.",
          }),
        ],
      }),
    ).toThrow(/replace restriction options/i);
  });

  it("refuses boundary patterns the linear matcher would read as literal text", () => {
    const message = "Import violates the module boundary; use the public interface.";
    for (const regex of [
      "^(?!@app/)",
      "\\bpg\\b",
      "^a{2,3}$",
      "^(?<scope>@app)/",
      "^\\S+$",
      "^\\D",
      "^\\W",
      "^a(",
      "^a)",
      "*a",
      "^[a-z",
      "^[z-a]",
      "^[\\S]",
      "^a\\",
    ]) {
      expect(() => boundaries([{ files: ["src/**"], disallow: [regex], message }]), regex).toThrow(
        /coding-kit\/import-boundaries cannot match/,
      );
      expect(() => domainPurity({ files: ["src/**"], extraBannedImports: [regex] }), regex).toThrow(/cannot match/);
      expect(() => coreOnlyImports({ files: ["src/**"], extraRestrictedImports: [regex] }), regex).toThrow(
        /cannot match/,
      );
    }
    for (const regex of ["^@app/(?:db|cache)(?:/|$)", "^\\.\\./[a-z_-]+/internal/", "^node:", "^pg$", "^@scope/.+?$"]) {
      expect(() => boundaries([{ files: ["src/**"], disallow: [regex], message }]), regex).not.toThrow();
    }
  });

  it("matches linear-time NFA patterns accurately without catastrophic backtracking", () => {
    expect(testLinearPattern("^pg$", "pg")).toBe(true);
    expect(testLinearPattern("^pg$", "pg-boss")).toBe(false);
    expect(testLinearPattern("^effect/http(?:/|$)", "effect/http")).toBe(true);
    expect(testLinearPattern("^effect/http(?:/|$)", "effect/http/internal/client")).toBe(true);
    expect(testLinearPattern("^effect/http(?:/|$)", "effect/http-api")).toBe(false);
    expect(testLinearPattern("^\\.\\./auth/internal/", "../auth/internal/secret.ts")).toBe(true);
    expect(testLinearPattern("^\\.\\./auth/internal/", "./auth/internal/secret.ts")).toBe(false);
    // Classic ReDoS pattern finishes instantaneously in linear time:
    const start = performance.now();
    expect(testLinearPattern("^(a+)+$", `${"a".repeat(40)}!`)).toBe(false);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it("reads a boundary pattern as RegExp does, or refuses it", () => {
    const inputs = ["", "a", "d", "0", "-", ".", "aa", "a-", "-a", "a.d", "da", "w/a", "ad0", "(a", "[a]", "^", "]"];
    const wrong: string[] = [];
    let compared = 0;
    /** Every text of up to `length` of these parts, put into a pattern by `make`. */
    const compareAll = (parts: readonly string[], length: number, make: (body: string) => string, body = ""): void => {
      const pattern = make(body);
      if (unsupportedPatternSyntax(pattern) === undefined) {
        compared += 1;
        const native = new RegExp(pattern);
        const isSame = inputs.every((input) => testLinearPattern(pattern, input) === native.test(input));
        if (!isSame) wrong.push(pattern);
      }
      if (length > 0) for (const part of parts) compareAll(parts, length - 1, make, body + part);
    };

    const syntax = ["a", "-", ".", "\\", "[", "]", "(", ")", "|", "^", "$", "*", "+", "?", "?:", "d", "w"];
    compareAll(syntax, 3, (body) => body);
    const inClass = ["a", "d", "-", "^", "\\d", "\\w", "\\-", "\\]", ".", "["];
    compareAll(inClass, 4, (body) => `^[${body}]$`);
    const inGroup = ["a", "d", ".", "|", "^", "$", "a*", "d+", "a?", "(a|d)", "(?:a|)", "()"];
    compareAll(inGroup, 3, (body) => `(${body})*d`);
    compareAll(inGroup, 3, (body) => `^(?:${body})+$`);

    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(10_000);
  });

  it("keeps require-readable-spacing opt-in (out of default base) and bans Promise.allKeyed / Workers z.compile", () => {
    const baseCfg = defineCodingKitConfig({ runtime: ["node"], style: "plain" });
    expect(baseCfg.rules?.["coding-kit/require-readable-spacing"]).toBeUndefined();
    const restrictedProps = JSON.stringify(baseCfg.rules?.["eslint/no-restricted-properties"]);
    expect(restrictedProps).toContain("allKeyed");
    expect(restrictedProps).toContain("allSettledKeyed");

    const workersCfg = defineCodingKitConfig({ runtime: ["cloudflare-workers"], style: "plain", kind: "service" });
    expect(workersCfg.rules?.["coding-kit/prefer-zod-validate"]).toEqual(["error", { disallowCompile: true }]);

    const bunCfg = defineCodingKitConfig({ runtime: ["bun"], style: "plain", kind: "service" });
    expect(bunCfg.rules?.["coding-kit/prefer-zod-validate"]).toBe("error");
    const compiledCfg = defineCodingKitConfig({ runtime: ["bun", "bun-compile"], style: "plain", kind: "service" });
    expect(compiledCfg.rules?.["coding-kit/prefer-zod-validate"]).toEqual(["error", { disallowCompile: true }]);
    expect(workersCfg.rules?.["coding-kit/drizzle-sql-traps"]).toEqual(["error", { disallowJit: true }]);
    expect(bunCfg.rules?.["coding-kit/drizzle-sql-traps"]).toBe("error");
    expect(compiledCfg.rules?.["coding-kit/drizzle-sql-traps"]).toEqual(["error", { disallowJit: true }]);
    // bun-compile includes bun, so a package that lists only bun-compile keeps Bun's rules.
    expect(defineCodingKitConfig({ runtime: ["bun-compile"], style: "plain", kind: "service" })).toEqual(compiledCfg);

    const schemaJit = /"name":"effect\/schema","importNames":\["SchemaJITCompiler"\]/u;
    const nameBans = (cfg: typeof bunCfg): string =>
      String(JSON.stringify(cfg.rules?.["coding-kit/no-restricted-import-names"]));
    expect(nameBans(workersCfg)).toMatch(schemaJit);
    expect(nameBans(compiledCfg)).toMatch(schemaJit);
    expect(nameBans(bunCfg)).not.toMatch(schemaJit);
  });
});

tsTester.run("prefer-zod-validate (disallowCompile for Workers and bun compile)", getRule("prefer-zod-validate"), {
  valid: [
    'import { z } from "zod"; const fast = z.compile(z.string());',
    'import "zod/compile"; import { z } from "zod";',
    { code: 'import "zod"; import { compile } from "./templates.ts";', options: [{ disallowCompile: true }] },
    {
      code: 'import { z } from "zod"; const ok = z.string().validate(input); const tpl = engine.compile(src);',
      options: [{ disallowCompile: true }],
    },
  ],
  invalid: [
    {
      code: 'import { z } from "zod"; const fast = z.compile(z.string());',
      options: [{ disallowCompile: true }],
      errors: [{ messageId: "disallowCompile" }],
    },
    {
      code: 'import "zod/compile"; import { z } from "zod";',
      options: [{ disallowCompile: true }],
      errors: [{ messageId: "disallowCompile" }],
    },
  ],
});

tsTester.run("drizzle-sql-traps (disallowJit for Workers and bun compile)", getRule("drizzle-sql-traps"), {
  valid: [
    'import { drizzle } from "drizzle-orm/bun-sqlite"; const db = drizzle({ client, jit: true });',
    ...[
      'import { drizzle } from "drizzle-orm/bun-sqlite"; const db = drizzle({ client });',
      'import { drizzle } from "drizzle-orm/bun-sqlite"; const db = drizzle({ client, jit: false });',
      'import { drizzle } from "drizzle-orm/neon-http"; const db = drizzle(url, { jit: env.JIT === "1" });',
      'import { drizzle } from "drizzle-orm/neon-http"; const db = drizzle(url, { jit: true, ...overrides });',
      'import { drizzle } from "./db.ts"; const db = drizzle({ client, jit: true });',
      'import { drizzle } from "drizzle-orm/bun-sqlite"; const tune = (opts) => opts; tune({ jit: true });',
    ].map((code) => ({ code, options: [{ disallowJit: true }] })),
  ],
  invalid: [
    'import { drizzle } from "drizzle-orm/bun-sqlite"; const db = drizzle({ client, jit: true });',
    'import { drizzle } from "drizzle-orm/neon-http"; const db = drizzle(url, { ...base, jit: true });',
    'import { drizzle as connect } from "drizzle-orm/postgres"; const config = { connection: url, jit: true }; const db = connect(config);',
    'import * as pg from "drizzle-orm/node-postgres"; const db = pg.drizzle({ client: pool, jit: true });',
  ].map((code) => ({ code, options: [{ disallowJit: true }], errors: [{ messageId: "jitMappers" }] })),
});

tsTester.run("effect-error-channel (Promise concurrency inside Effect modules)", getRule("effect-error-channel"), {
  valid: [
    "export const both = Promise.all([fetchA(), fetchB()]);",
    'import { Effect } from "effect"; export const both = Effect.all({ a, b }, { concurrency: 4 });',
    'import { Effect } from "effect"; export const both = Promise.all([a, b]);',
  ],
  invalid: ["all", "allSettled", "race"].map((method) => ({
    code: `import { Effect } from "effect"; export const p = Effect.gen(function* () { const both = Promise.${method}([a, b]); });`,
    errors: [{ messageId: "promiseConcurrencyInEffect", data: { method } }],
  })),
});

describe("createOnce fast-skip optimization", () => {
  it("exposes createOnce on unconditionally active rules and skips AST work when precheck returns false", () => {
    const inv = getRule("no-invisible-characters") as unknown as {
      readonly createOnce?: (ctx: unknown) => { readonly before?: () => boolean | undefined };
    };
    expect(typeof inv.createOnce).toBe("function");
    const visitor = inv.createOnce?.({
      filename: "src/plain.ts",
      options: [],
      sourceCode: { text: "export const x = 1;\n", getText: () => "export const x = 1;\n" },
      report: () => {},
    });
    expect(visitor?.before?.()).toBe(false);

    const eff = getRule("effect-error-channel") as unknown as {
      readonly createOnce?: (ctx: unknown) => { readonly before?: () => boolean | undefined };
    };
    expect(typeof eff.createOnce).toBe("function");
    const effVisitor = eff.createOnce?.({
      filename: "src/plain.ts",
      options: [],
      sourceCode: { text: "export const sum = (a: number, b: number) => a + b;\n", getText: () => "" },
      report: () => {},
    });
    expect(effVisitor?.before?.()).toBe(false);
  });

  it("wraps every rule that has a precheck, even one whose visitor depends on its options", () => {
    const unwrapped = Object.keys(RULE_PRECHECKS).filter(
      (name) => (codingKitRules[name] as { readonly createOnce?: unknown } | undefined)?.createOnce === undefined,
    );
    expect(unwrapped).toEqual([]);
    // A CommonJS file can load a module with neither `import` nor `export` in its text.
    expect(RULE_PRECHECKS["no-restricted-import-names"]?.('const h = require("react").createElement;', "a.js")).toBe(
      true,
    );
  });

  it("skips the AST when a rule's options give it nothing to check in this file", () => {
    const boundaries = getRule("import-boundaries") as unknown as {
      readonly createOnce: (ctx: unknown) => { readonly before?: () => boolean | undefined };
    };
    const source = 'import pg from "pg";\n';
    const before = (filename: string): boolean | undefined =>
      boundaries
        .createOnce({
          filename,
          cwd: "/repo",
          options: [{ policies: [{ files: ["src/core/**"], patterns: [{ regex: "^pg$", message: "core only" }] }] }],
          sourceCode: { text: source, getText: () => source },
          report: () => {},
        })
        .before?.();
    expect(before("/repo/src/web/page.ts")).toBe(false);
    expect(before("/repo/src/core/db.ts")).toBeUndefined();
  });
});

tsTester.run("no-blocking-kdf", getRule("no-blocking-kdf"), {
  valid: [
    // Derived once at module load, before the service takes requests.
    'import { scryptSync } from "node:crypto"; export const key = scryptSync(process.env.SECRET ?? "", "salt", 32);',
    'import { pbkdf2 } from "node:crypto"; export const hash = (p: string) => new Promise((ok) => pbkdf2(p, "s", 320000, 64, "sha512", (_e, k) => ok(k)));',
    'import { hash, verify } from "@node-rs/argon2"; export const login = async (h: string, p: string) => (await verify(h, p)) || hash(p);',
    "export const hash = (p: string) => Bun.password.hash(p);",
    'import { password } from "bun"; export const check = (h: string, p: string) => password.verify(p, h);',
    // Not the runtime's functions: a local helper and a shadowed `Bun`.
    'function pbkdf2Sync(x: string) { return x; } export const f = () => pbkdf2Sync("a");',
    'export function f(Bun: { password: { hashSync(p: string): string } }) { return Bun.password.hashSync("x"); }',
    'import { hashSync } from "bcrypt-like"; export const f = (p: string) => hashSync(p);',
  ],
  invalid: [
    {
      code: 'import { pbkdf2Sync } from "node:crypto"; export function hash(p: string) { return pbkdf2Sync(p, "s", 320000, 64, "sha512"); }',
      errors: [{ messageId: "blockingKdf", data: { name: "pbkdf2Sync", replacement: "crypto.pbkdf2" } }],
    },
    {
      code: 'import * as crypto from "node:crypto"; export const key = (p: string) => crypto.scryptSync(p, "s", 64);',
      errors: [{ messageId: "blockingKdf", data: { name: "scryptSync", replacement: "crypto.scrypt" } }],
    },
    {
      code: 'import crypto from "crypto"; export class Auth { hash(p: string) { return crypto.argon2Sync("argon2id", { message: p, nonce: "n", memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }); } }',
      errors: [{ messageId: "blockingKdf", data: { name: "argon2Sync", replacement: "crypto.argon2" } }],
    },
    {
      code: 'const { scryptSync: derive } = require("node:crypto"); module.exports = (p: string) => derive(p, "s", 64);',
      errors: [{ messageId: "blockingKdf", data: { name: "scryptSync", replacement: "crypto.scrypt" } }],
    },
    {
      code: 'import { verifySync } from "@node-rs/argon2"; export const check = (h: string, p: string) => verifySync(h, p);',
      errors: [{ messageId: "blockingKdf", data: { name: "verifySync", replacement: "verify" } }],
    },
    {
      code: 'import * as argon2 from "@node-rs/argon2"; export const hash = (p: string) => argon2.hashSync(p);',
      errors: [{ messageId: "blockingKdf", data: { name: "hashSync", replacement: "hash" } }],
    },
    {
      code: "export const hash = (p: string) => Bun.password.hashSync(p);",
      errors: [{ messageId: "blockingKdf", data: { name: "Bun.password.hashSync", replacement: "Bun.password.hash" } }],
    },
    {
      code: 'import { password } from "bun"; export const check = (h: string, p: string) => password.verifySync(p, h);',
      errors: [
        { messageId: "blockingKdf", data: { name: "Bun.password.verifySync", replacement: "Bun.password.verify" } },
      ],
    },
  ],
});

tsTester.run("no-cwd-relative-read", getRule("no-cwd-relative-read"), {
  valid: [
    // A file that ships with the code, found from this module's folder.
    'import { readFileSync } from "node:fs"; import { join } from "node:path"; export const page = readFileSync(join(import.meta.dirname, "error.html"), "utf8");',
    'import { readFile } from "node:fs/promises"; export const load = () => readFile(new URL("./error.html", import.meta.url), "utf8");',
    'import fs from "fs"; import path from "path"; export const pkg = fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8");',
    // The start directory on purpose, said out loud.
    'import { readFileSync } from "node:fs"; import path from "node:path"; export const pkg = readFileSync(path.join(process.cwd(), "package.json"), "utf8");',
    // Absolute paths, and paths from a variable or the environment.
    'import { readFileSync } from "node:fs"; export const hosts = readFileSync("/etc/hosts", "utf8");',
    'import { readFileSync } from "node:fs"; export const key = readFileSync("C:\\\\keys\\\\a.pem");',
    'import { readFile } from "node:fs/promises"; export const read = (root: string) => readFile(`${root}/config.json`, "utf8");',
    'import { readFile } from "node:fs/promises"; export const read = () => readFile(process.env.CONFIG_PATH ?? "/etc/app.json", "utf8");',
    // `resolve` with a variable after the literal can end up absolute.
    'import { existsSync } from "node:fs"; import { resolve } from "node:path"; export const has = (name: string) => existsSync(resolve("data", name));',
    // Writes and folder creation: logs, uploads and caches usually belong to the start directory.
    'import { mkdirSync, writeFileSync } from "node:fs"; export const save = () => { mkdirSync("logs", { recursive: true }); writeFileSync("logs/last.json", "{}"); };',
    // Not the runtime's functions: a local reader, a promise `resolve`, a shadowed `fs`, an array `join`.
    'import { readFile } from "./storage.ts"; export const load = () => readFile("avatars/a.png");',
    'import { readFile } from "node:fs/promises"; export const wait = () => new Promise<string>((resolve) => resolve("timeout")).then((name) => readFile(name));',
    'export const read = (fs: { readFileSync(p: string): string }) => fs.readFileSync("config.json");',
    'import { readFileSync } from "node:fs"; export const read = (dir: string) => readFileSync([dir, "a.json"].join("/"));',
    'export const read = (file: (p: string) => unknown) => file("seed.json");',
  ],
  invalid: [
    {
      // Module load fails with ENOENT unless the process starts in the package folder.
      code: 'import { readFileSync } from "node:fs"; export const page = readFileSync("static/html/error.html", "utf8");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readFileSync" } }],
    },
    {
      code: 'import fs from "node:fs"; import path from "node:path"; const PROMPT = path.resolve("packages/api/src/assets/prompts/agent.md"); export const load = () => fs.readFileSync(PROMPT, "utf8");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readFileSync" } }],
    },
    {
      code: 'import { readFile } from "node:fs/promises"; export const schema = (name: string) => readFile(`schemas/${name}.json`, "utf8");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readFile" } }],
    },
    {
      code: 'import { readdir } from "fs/promises"; const DIR = "./locales/"; export const list = (lang: string) => readdir(DIR + lang);',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readdir" } }],
    },
    {
      code: 'import { promises as fsp } from "fs"; export const skills = () => fsp.readdir("server/mcp/skills");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readdir" } }],
    },
    {
      code: 'import * as fs from "node:fs"; export const size = () => fs.promises.stat("./uploads");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "stat" } }],
    },
    {
      code: 'const fs = require("fs-extra"); module.exports = () => fs.readJson("./config.json");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readJson" } }],
    },
    {
      code: 'import { createReadStream } from "node:fs"; import { join } from "node:path"; export const key = (id: string) => createReadStream(join("tmp", "keys", id));',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "createReadStream" } }],
    },
    {
      code: 'import { existsSync } from "fs"; import { resolve as resolvePath } from "path"; export const cached = () => existsSync(resolvePath("node_modules", ".cache"));',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "existsSync" } }],
    },
    {
      code: 'import fs from "node:fs"; import { promisify } from "node:util"; const read = promisify(fs.readFile); export const note = () => read("./public/note.txt");',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "readFile" } }],
    },
    {
      code: 'export const seed = () => Bun.file("./data/seed.json").json();',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "Bun.file" } }],
    },
    {
      code: 'import { file } from "bun"; export const seed = () => file("seed.json").text();',
      errors: [{ messageId: "cwdRelativeRead", data: { name: "Bun.file" } }],
    },
  ],
});

// drizzle-column-types: the cases the SQL kit's Go check held before it moved here.
tsTester.run("drizzle-column-types", getRule("drizzle-column-types"), {
  valid: [
    `import { bigint, pgTable, timestamp } from "drizzle-orm/pg-core";
export const t = pgTable("t", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp({ withTimezone: true, mode: "date" }).notNull(),
  on: timestamp("on", { mode: "string", withTimezone: true }),
});`,
    `import { pgTable, text } from "drizzle-orm/pg-core";
// integer() was here
export const t = pgTable("t", { a: text("integer()") });`,
    `import { integer } from "./mine";
export const a = integer();`,
    `import { integer, pgTable } from "drizzle-orm/pg-core";
export const n = Number.integer(1);`,
    // A count of seats never reaches 2 billion; a table's rows can.
    `import { integer, pgTable, smallint } from "drizzle-orm/pg-core";
export const t = pgTable("t", { seats: integer(), stars: smallint().notNull() });`,
    `import { timestamp } from "drizzle-orm/pg-core";
const tz = { withTimezone: true } as const;
export const at = timestamp("at", tz);`,
  ],
  invalid: [
    {
      code: `import { pgTable, timestamp } from "drizzle-orm/pg-core";
export const t = pgTable("t", {
  at: timestamp(),
  on: timestamp("on", { withTimezone: false }),
});`,
      errors: [
        { messageId: "timestamp", line: 3 },
        { messageId: "timestamp", line: 4 },
      ],
    },
    {
      code: `import { integer, pgTable, serial, smallint, smallserial } from "drizzle-orm/pg-core";
export const t = pgTable("t", { a: integer().primaryKey(), b: smallint().generatedAlwaysAsIdentity(), c: serial(), d: smallserial() });`,
      errors: [
        { messageId: "narrow", data: { name: "integer" } },
        { messageId: "narrow", data: { name: "smallint" } },
        { messageId: "narrow", data: { name: "serial" } },
        { messageId: "narrow", data: { name: "smallserial" } },
      ],
    },
    {
      code: `import { integer as int4, pgTable } from "drizzle-orm/pg-core";
export const t = pgTable("t", { a: int4().primaryKey() });`,
      errors: [{ messageId: "narrow", data: { name: "integer" } }],
    },
    {
      code: `import * as pg from "drizzle-orm/pg-core";
export const t = pg.pgTable("t", { a: pg.integer().primaryKey(), at: pg.timestamp() });`,
      errors: [{ messageId: "narrow" }, { messageId: "timestamp" }],
    },
  ],
});

const reactNames = [
  {
    paths: [
      { name: "react", importNames: ["forwardRef"], message: "Pass ref as a prop." },
      { name: "react", importNames: ["createElement"], message: "Use JSX." },
    ],
  },
];
tsTester.run("no-restricted-import-names", getRule("no-restricted-import-names"), {
  valid: [
    { code: 'import * as React from "react"; export const s = React.useState;', options: reactNames },
    { code: 'import React, { useState } from "react"; export const s = [React.memo, useState];', options: reactNames },
    { code: 'export * as React from "react";', options: reactNames },
    { code: 'import * as Preact from "preact"; export const r = Preact.createElement;', options: reactNames },
    { code: "const React = { forwardRef: 1 }; export const r = React.forwardRef;", options: reactNames },
    'import { forwardRef } from "react"; export const r = forwardRef;',
    // A parameter or local that shadows the namespace is another value.
    {
      code: 'import * as R from "react"; export function g(R: { forwardRef: 1 }) { return R.forwardRef; }',
      options: reactNames,
    },
    {
      code: 'import R from "react"; export function g() { const R = { createElement: 1 }; const { createElement } = R; return createElement; }',
      options: reactNames,
    },
    {
      code: 'export const load = () => import("react").then((m) => m.useState); export const f = (m: { forwardRef: 1 }) => m.forwardRef;',
      options: reactNames,
    },
    { code: 'export const s = require("react").useState;', options: reactNames },
  ],
  invalid: [
    {
      code: 'import { default as React } from "react"; export const r = React.forwardRef;',
      options: reactNames,
      errors: [
        {
          messageId: "restricted",
          data: { importName: "forwardRef", source: "react", message: "Pass ref as a prop." },
        },
      ],
    },
    {
      code: 'export async function f() { const { forwardRef } = await import("react"); return forwardRef; }',
      options: reactNames,
      errors: [
        {
          messageId: "restricted",
          data: { importName: "forwardRef", source: "react", message: "Pass ref as a prop." },
        },
      ],
    },
    {
      code: 'export async function f() { const R = await import("react"); return [R.forwardRef, (await import("react")).createElement]; }',
      options: reactNames,
      errors: [{ messageId: "restricted" }, { messageId: "restricted" }],
    },
    {
      code: 'export const a = import("react").then((m) => m.forwardRef); export const b = import("react").then(({ createElement }) => createElement);',
      options: reactNames,
      errors: [{ messageId: "restricted" }, { messageId: "restricted" }],
    },
    {
      code: 'const R = require("react"); export const r = [require("react").forwardRef, R.createElement];',
      options: reactNames,
      errors: [{ messageId: "restricted" }, { messageId: "restricted" }],
    },
    {
      code: 'module.exports = require("react").forwardRef;',
      options: reactNames,
      errors: [{ messageId: "restricted" }],
    },
    {
      code: 'const { forwardRef } = require("react"); export const r = forwardRef;',
      options: reactNames,
      errors: [{ messageId: "restricted" }],
    },
    {
      code: 'import { forwardRef as fr } from "react"; export const r = fr;',
      options: reactNames,
      errors: [
        {
          messageId: "restricted",
          data: { importName: "forwardRef", source: "react", message: "Pass ref as a prop." },
        },
      ],
    },
    {
      code: 'import * as React from "react"; export const r = React.forwardRef(() => null);',
      options: reactNames,
      errors: [
        {
          messageId: "restricted",
          data: { importName: "forwardRef", source: "react", message: "Pass ref as a prop." },
        },
      ],
    },
    {
      code: 'import React from "react"; export const e = React["createElement"]("div");',
      options: reactNames,
      errors: [
        { messageId: "restricted", data: { importName: "createElement", source: "react", message: "Use JSX." } },
      ],
    },
    {
      code: 'import * as R from "react"; const { createElement: h } = R; export const e = h;',
      options: reactNames,
      errors: [
        { messageId: "restricted", data: { importName: "createElement", source: "react", message: "Use JSX." } },
      ],
    },
    {
      code: 'export { forwardRef } from "react";',
      options: reactNames,
      errors: [
        {
          messageId: "restricted",
          data: { importName: "forwardRef", source: "react", message: "Pass ref as a prop." },
        },
      ],
    },
    {
      code: 'export * from "react";',
      options: reactNames,
      errors: [{ messageId: "restricted" }, { messageId: "restricted" }],
    },
  ],
});

// import-boundaries: a policy restricts the files its globs match, and every import form in them.
const boundaryOptions = [
  { policies: [{ files: ["src/web/**"], patterns: [{ regex: "^pg$", message: "Import pg only inside core/." }] }] },
];
const restricted = { messageId: "restricted", data: { specifier: "pg", message: "Import pg only inside core/." } };
// A package's own policy: its globs count inside `scopeFiles` only.
const scopedOptions = [
  {
    policies: [
      {
        ...boundaryOptions[0]?.policies[0],
        files: ["**/*.ts"],
        excludeFiles: ["**/db.ts"],
        scopeFiles: ["apps/web/**"],
        scopeExcludeFiles: ["apps/web/scripts/**"],
      },
    ],
  },
];
tsTester.run("import-boundaries", getRule("import-boundaries"), {
  valid: [
    { code: 'import { Pool } from "pg";', filename: "src/core/db.ts", options: boundaryOptions },
    { code: 'import format from "pg-format";', filename: "src/web/page.tsx", options: boundaryOptions },
    { code: 'import { Pool } from "pg";', filename: "src/web/page.tsx" },
    { code: "const pool = 1; export { pool };", filename: "src/web/page.tsx", options: boundaryOptions },
    { code: "require(name); require(); load('pg');", filename: "src/web/page.tsx", options: boundaryOptions },
    { code: 'import { Pool } from "pg";', filename: "apps/api/page.ts", options: scopedOptions },
    { code: 'import { Pool } from "pg";', filename: "apps/web/scripts/seed.ts", options: scopedOptions },
    { code: 'import { Pool } from "pg";', filename: "apps/web/db.ts", options: scopedOptions },
    { code: 'import { Pool } from "pg";', filename: "apps/web/page.tsx", options: scopedOptions },
  ],
  invalid: [
    {
      code: 'import { Pool } from "pg";',
      filename: "src/web/page.tsx",
      options: boundaryOptions,
      errors: [restricted],
    },
    { code: 'export * from "pg";', filename: "src/web/db.ts", options: boundaryOptions, errors: [restricted] },
    { code: 'export { Pool } from "pg";', filename: "src/web/db.ts", options: boundaryOptions, errors: [restricted] },
    { code: 'import { Pool } from "pg";', filename: "apps/web/page.ts", options: scopedOptions, errors: [restricted] },
    {
      code: 'const pg = await import("pg");',
      filename: "src/web/load.ts",
      options: boundaryOptions,
      errors: [restricted],
    },
    {
      code: 'const pg = require("pg");',
      filename: "src/web/legacy.ts",
      options: boundaryOptions,
      errors: [restricted],
    },
  ],
});

// require-route-security-test reads the disk, so its routes and security tests live in a temporary tree.
const routeRoot = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-route-tests-")));
afterAll(() => {
  rmSync(routeRoot, { recursive: true, force: true });
});
for (const file of [
  "src/routes/orders.security.test.ts",
  "tests/security/items/list.security.test.ts",
  "tests/security/audit.security.test.ts",
  "test/sec/pay.sec.ts",
]) {
  mkdirSync(dirname(join(routeRoot, file)), { recursive: true });
  writeFileSync(join(routeRoot, file), "", "utf8");
}
const route = (file: string): string => join(routeRoot, file);
const customRoutes = [{ routesDir: "app/api", testsDir: "test/sec", testSuffix: ".sec.ts" }];
const handler = "export const handler = () => true;";
tsTester.run("require-route-security-test", getRule("require-route-security-test"), {
  valid: [
    { code: handler, filename: route("src/routes/orders.ts") },
    { code: handler, filename: route("src/routes/items/list.ts") },
    { code: handler, filename: route("src/routes/index.ts") },
    { code: handler, filename: route("src/routes/carts.security.test.ts") },
    { code: handler, filename: route("src/lib/money.ts") },
    { code: handler, filename: route("app/api/pay.ts"), options: customRoutes },
  ],
  invalid: [
    {
      code: handler,
      filename: route("src/routes/carts.ts"),
      errors: [
        { messageId: "missingSecurityTest", data: { routeFile: "carts.ts", expected: "carts.security.test.ts" } },
      ],
    },
    {
      // A security test must mirror the route's folders: tests/security/audit.security.test.ts is not admin/audit's.
      code: handler,
      filename: route("src/routes/admin/audit.ts"),
      errors: [
        {
          messageId: "missingSecurityTest",
          data: { routeFile: "admin/audit.ts", expected: "admin/audit.security.test.ts" },
        },
      ],
    },
    {
      code: handler,
      filename: route("app/api/refund.ts"),
      options: customRoutes,
      errors: [{ messageId: "missingSecurityTest", data: { routeFile: "refund.ts", expected: "refund.sec.ts" } }],
    },
  ],
});
