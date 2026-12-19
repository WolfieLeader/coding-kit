import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vitest";

import { coreOnlyImports } from "../../src/oxlint/boundaries.ts";
import { defineCodingKitConfig } from "../../src/oxlint/index.ts";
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
  ],
});

// 2. prefer-zod-validate
tsTester.run("prefer-zod-validate", getRule("prefer-zod-validate"), {
  valid: [
    'import { z } from "zod"; const ok = zUser.validate(input);',
    'import { z } from "zod"; const zMap = z.record(z.string(), z.number()); const zMail = z.email();',
    "const parsed = zUser.safeParse(input); if (parsed.success) { console.log(parsed.data); }",
  ],
  invalid: [
    {
      code: "if (zUser.safeParse(input).success) { run(); }",
      errors: [{ messageId: "useValidate" }],
    },
    {
      code: "async function check(x: unknown) { return (await zUser.safeParseAsync(x)).success; }",
      errors: [{ messageId: "useValidate" }],
    },
    {
      code: 'import { z } from "zod"; const zMap = z.record(z.number());',
      errors: [{ messageId: "legacyRecord" }],
    },
    {
      code: 'import { z } from "zod"; const zMail = z.string().email();',
      errors: [{ messageId: "legacyStringFormat" }],
    },
    {
      code: 'import { z } from "zod"; const zRole = z.nativeEnum(Role);',
      errors: [{ messageId: "legacyNativeEnum" }],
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
  ],
});

// 4. create-route-property-order
tsTester.run("create-route-property-order", getRule("create-route-property-order"), {
  valid: [
    'export const Route = createFileRoute("/users")({ validateSearch: s, beforeLoad: b, loaderDeps: d, loader: l });',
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

// 5. tanstack-start-server-fn-validator
tsTester.run("tanstack-start-server-fn-validator", getRule("tanstack-start-server-fn-validator"), {
  valid: [
    'const fn = createServerFn({ method: "POST" }).validator(zInput).handler(async ({ data }) => data);',
    'const fn = createServerFn({ method: "GET" }).handler(async () => ({ ok: true }));',
    'const fn = createServerFn({ method: "GET" }).handler(async (ctx) => ctx.signal);',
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
  ],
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
      errors: [{ messageId: "mutableInstance" }],
    },
  ],
});

describe("coreOnlyImports helper", () => {
  it("builds a reasoned override restricting raw drivers outside core and preserves root kit bans when merged", () => {
    const ov = coreOnlyImports({
      files: ["src/**/*.ts"],
      excludeFiles: ["src/core/**"],
      extraRestrictedImports: ["^@aws-sdk/"],
    });
    expect(ov.files).toEqual(["src/**/*.ts"]);
    expect(ov.excludeFiles).toEqual(["src/core/**"]);

    const cfg = defineCodingKitConfig({
      layers: ["node", "effect", "service"],
      overrides: [ov],
    });
    const mergedOv = cfg.overrides?.find((entry) => JSON.stringify(entry.files) === JSON.stringify(["src/**/*.ts"]));
    const json = JSON.stringify(mergedOv?.rules?.["eslint/no-restricted-imports"]);
    expect(json).toContain("^pg$");
    expect(json).toContain("^drizzle-orm/libsql");
    expect(json).toContain("^@aws-sdk/");
    expect(json).toContain("axios");
    expect(json).toContain("moment");
    expect(json).not.toContain("effect/unstable/http");

    const strictOv = coreOnlyImports({
      files: ["src/**/*.ts"],
      allowEffectHttpClient: false,
    });
    expect(JSON.stringify(strictOv.rules?.["eslint/no-restricted-imports"])).toContain("effect/unstable/http");
  });

  it("bans Promise.allKeyed in base and z.compile in workers layer", () => {
    const baseCfg = defineCodingKitConfig({ layers: ["node"] });
    const restrictedProps = JSON.stringify(baseCfg.rules?.["eslint/no-restricted-properties"]);
    expect(restrictedProps).toContain("allKeyed");
    expect(restrictedProps).toContain("allSettledKeyed");

    const workersCfg = defineCodingKitConfig({ layers: ["workers", "service"] });
    expect(workersCfg.rules?.["coding-kit/prefer-zod-validate"]).toEqual(["error", { disallowCompile: true }]);
  });
});

tsTester.run("prefer-zod-validate (disallowCompile for Workers)", getRule("prefer-zod-validate"), {
  valid: [
    'import { z } from "zod"; const fast = z.compile(z.string());',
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
  ],
});

tsTester.run("effect-error-channel (Promise concurrency inside Effect modules)", getRule("effect-error-channel"), {
  valid: [
    "export const both = Promise.all([fetchA(), fetchB()]);",
    'import { Effect } from "effect"; export const both = Effect.all({ a, b }, { concurrency: 4 });',
  ],
  invalid: [
    {
      code: 'import { Effect } from "effect"; export const both = Promise.all([a, b]);',
      errors: [{ messageId: "promiseConcurrencyInEffect" }],
    },
    {
      code: 'import { Effect } from "effect"; export const settled = Promise.allSettled([a, b]);',
      errors: [{ messageId: "promiseConcurrencyInEffect" }],
    },
    {
      code: 'import { Effect } from "effect"; export const first = Promise.race([a, b]);',
      errors: [{ messageId: "promiseConcurrencyInEffect" }],
    },
  ],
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
});
