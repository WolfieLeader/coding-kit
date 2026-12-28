import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll } from "vitest";

import { createTester, getRule } from "./rule-tester.ts";

const ts = createTester("ts");
const tsx = createTester("tsx");

type Options = readonly Readonly<Record<string, boolean | string[]>>[];
/** The same options for each case. */
const given = (options: Options, codes: readonly string[]) => codes.map((code) => ({ code, options: [...options] }));

const root = realpathSync(mkdtempSync(join(tmpdir(), "coding-kit-wave4-")));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text, "utf8");
};
// `allowPaths` starts at the folder of the config.
write(".oxlintrc.json", "{}");
const route = (file: string): string => join(root, "src/routes", file);

const refuses = (calls: string): string => `it("refuses a stranger", async () => { ${calls} });`;
write(
  "src/routes/orders.security.test.ts",
  refuses(`
    await app.request("/orders/7");
    await app.request("/orders/7/refund", { method: "POST" });
    await app.request(new Request("https://shop.example.com/orders", { headers, method: "PUT" }));
    await client.delete(\`\${base}/orders/7\`);
    await call("PATCH", "/api/orders/7");
    await call({ method: "POST", path: "/orders" });
  `),
);
write("src/routes/title.security.test.ts", 'it("POST /refunds asks for a session", () => refuse(app));');
write(
  "src/routes/table.security.test.ts",
  'for (const method of ["PUT", "DELETE"]) it("refuses", () => app.request("/tables/7", { method }));',
);
write(
  "src/routes/forms.security.test.ts",
  refuses(`
    await app.request("/files/2024/report.pdf");
    await app.request(\`/orders/\${encodeURIComponent("a b")}/refund\`, { method: "POST" });
    await app.request("/invites", init);
    await app.request("/keys", signed({ method }));
    await postJson("/coupons", {});
    await call(app, "patch", "/coupons");
    await app.inject({ method: "delete", url: "/coupons" });
    for (const [path, method] of [["/refunds", "POST"], ["/refunds/7", "PUT"]]) await app.request(path, { method });
  `),
);
write(
  "src/routes/notes.security.test.ts",
  refuses('await app.request("/notes/7/archive"); await app.request("/notes", { method: "POST" });'),
);
write("src/routes/note.security.test.ts", refuses('await app.request("/notes/7", { method: "POST" });'));
write(
  "src/routes/titles.security.test.ts",
  'it("/keys", async () => refuse(app)); it("/coupons asks for a session", function () { refuse(app); });',
);
const byMethod = { options: [{ requireMethod: true }] };
ts.run("require-route-security-test (requireMethod)", getRule("require-route-security-test"), {
  valid: [
    ...[
      'app.get("/orders/:id", read);',
      'app.post("/orders/:id/refund", refund);',
      'app.put("/orders", replace);',
      'app.delete("/orders/:id", remove);',
      'app.patch("/orders/:id", change);',
      'app.post("/orders", create);',
      'app.all("/orders/:id", any);',
      'app.get("/orders/:id/:part?", read);',
      'export const route = createRoute({ method: "post", path: "/orders/{id}/refund" });',
      'const app = new Hono().basePath("/orders"); app.post("/:id/refund", refund);',
    ].map((code) => ({ code, filename: route("orders.ts"), ...byMethod })),
    { code: 'app.post("/refunds", refund);', filename: route("title.ts"), ...byMethod },
    ...[
      // A parameter that takes the rest of the path.
      'app.get("/files/*", read);',
      'app.get("/files/:path{.+}", read);',
      'app.get("/files/:path{[a-z/.]+}", read);',
      'app.post("/orders/:id/refund", refund);',
      // The options have a name here, and the method stands behind it.
      'app.post("/invites", invite);',
      'app.delete("/keys", revoke);',
      'app.post("/coupons", create);',
      'app.patch("/coupons", change);',
      'app.delete("/coupons", remove);',
      'app.post("/refunds", refund);',
      'app.put("/refunds/:id", refund);',
    ].map((code) => ({ code, filename: route("forms.ts"), ...byMethod })),
    { code: 'app.delete("/tables/:id", remove);', filename: route("table.ts"), ...byMethod },
    // No request reaches a type, or a helper that the project names.
    {
      code: 'import type { Id } from "./id.ts";\nexport interface Order { id: Id }\nexport type Orders = Order[];\nexport type { Id };',
      filename: route("types.ts"),
    },
    {
      code: "export const parse = (text: string) => text.trim();",
      filename: route("shared/parse.ts"),
      options: [{ allowPaths: ["src/routes/shared"] }],
    },
  ],
  invalid: [
    ...[
      // The test calls `POST` there, and `GET` on another path.
      'app.delete("/orders/:id/refund", undo);',
      'app.get("/orders", list);',
      'export const route = createRoute({ method: "delete", path: "/orders/{id}/refund" });',
      // `/orders/7/refund` has the words of it, and is another endpoint.
      'app.get("/orders/:id/ref", read);',
    ].map((code) => ({
      code,
      filename: route("orders.ts"),
      ...byMethod,
      errors: [{ messageId: "missingMethod" }],
    })),
    ...(
      [
        ["notes.ts", 'app.get("/notes/{id}", read);'],
        ["note.ts", 'app.get("/notes/{id}", read);'],
        ["forms.ts", 'app.delete("/refunds", undo);'],
        // The title of a test calls nothing.
        ["titles.ts", 'app.delete("/keys", undo);'],
        ["titles.ts", 'app.delete("/coupons", undo);'],
        ["forms.ts", 'app.post("/files/*", write);'],
      ] as const
    ).map(([file, code]) => ({
      code,
      filename: route(file),
      ...byMethod,
      errors: [{ messageId: "missingMethod" }],
    })),
    {
      code: 'app.get("/invoices", list);',
      filename: route("orders.ts"),
      ...byMethod,
      errors: [{ messageId: "missingEndpoint" }],
    },
    {
      code: "export const parse = (text: string) => text.trim();",
      filename: route("other/parse.ts"),
      options: [{ allowPaths: ["src/routes/shared"] }],
      errors: [{ messageId: "missingSecurityTest" }],
    },
  ],
});

// Without a security test beside it, a file is asked for one when it declares an endpoint.
const helpers = [
  "export const parse = (text: string) => text.trim();",
  'export const read = (id: string) => cache.get(id) ?? rows.get(id, "none");',
  "export const keep = (id: string, row: Row) => store.put(id, row);",
  'export const app = new Hono().use("*", check).route("/orders", orders);',
  "export default function format(total: number) { return total.toFixed(2); }",
  'emitter.on("open", () => log("open"));',
];
const declares = [
  'app.get("/orders", list);',
  "app.get(paths.orders, list);",
  "routes.get(paths.orders, (c) => c.json([]));",
  "server.instance.post(PATH, (c) => c.json([]));",
  'app.on("PURGE", "/cache", purge);',
  'router.route("/orders").get(list);',
  'fastify.route({ method: "GET", url: "/orders", handler: list });',
  "export const route = createRoute(options);",
  "app.openapi(listOrders, (c) => c.json([]));",
  "class Orders { @Get() list() { return []; } }",
  "export const GET = () => new Response();",
  "export async function POST() { return new Response(); }",
  "export { answer as GET };",
  "export const handler = () => refund();",
  "export default async function handler(req, res) { res.end(); }",
];
const withoutTest = { filename: route("untested.ts") };
ts.run("require-route-security-test (a file without an endpoint)", getRule("require-route-security-test"), {
  valid: helpers.flatMap((code) =>
    [{ requireEndpoint: true }, { requireMethod: true }].map((option) => ({ code, ...withoutTest, options: [option] })),
  ),
  invalid: [
    ...declares.map((code) => ({ code, ...withoutTest, options: [{ requireEndpoint: true }] })),
    // Without the option, a file under `routesDir` is a route.
    ...helpers.map((code) => ({ code, ...withoutTest })),
  ].map((one) => ({ ...one, errors: [{ messageId: "missingSecurityTest" }] })),
});

const test = (body: string): string => `test("works", async () => { ${body} });`;
ts.run("no-unfailable-test (values of the test itself)", getRule("no-unfailable-test"), {
  valid: [
    test('const mode = "none"; expect(read(mode)).toBe("none");'),
    test('const mode = "none"; expect(mode).toBe("none"); expect(run(mode)).toBe(3);'),
    test("let count = 0; run(() => { count += 1; }); expect(count).toBe(0);"),
    test("const total = add(1, 2); expect(total).toBe(3);"),
    // The compiler does this check.
    `type Same<A, B> = A extends B ? true : false;\n${test("const isSame: Same<Order, Row> = true; expect(isSame).toBe(true);")}`,
  ],
  invalid: [
    'const mode = "none"; expect(mode).toBe("none");',
    'const mode = "none"; expect(mode).toEqual("none"); expect(mode).not.toBe("all");',
    "const wanted = 3; const actual = 3; run(); expect(actual).toBe(wanted);",
  ].map((body) => ({ code: test(body), errors: [{ messageId: "ownValues" }] })),
});

const conditional = [{ conditionalOnly: true }];
ts.run("no-unfailable-test (conditionalOnly)", getRule("no-unfailable-test"), {
  valid: [
    test("if (row) { expect(row.id).toBe(id); }"),
    ...given(
      conditional,
      [
        "expect(row).toBeDefined(); if (row) { expect(row.id).toBe(id); }",
        "if (row) { expect(row.id).toBe(id); } else { expect(error).toBe(code); }",
        "row ? expect(row.id).toBe(id) : expect(error).toBe(code);",
        "if (!row) throw new Error('no row'); if (row.isOpen) expect(row.id).toBe(id);",
        "if (!row) expect.unreachable(); if (row.isOpen) expect(row.id).toBe(id);",
        "expect.assertions(1); try { await run(); } catch (error) { expect(error.code).toBe(code); }",
        "try { await run(); expect.fail(); } catch (error) { expect(error.code).toBe(code); }",
        "for (const row of rows) { expect(row.id).toBe(id); }",
        "if (expect(row.id).toBe(id)) log(row);",
        "await run((row) => { expect(row.id).toBe(id); });",
      ].map(test),
    ),
    // Whoever calls `declare` gives the body, and what it checks.
    ...given(conditional, [
      "const declare = (body) => test('works', async () => { await (isLazy ? body() : body); });",
    ]),
  ],
  invalid: given(
    conditional,
    [
      "if (row) { expect(row.id).toBe(id); }",
      "if (row) { log(row); } else { expect(error).toBe(code); }",
      "row && expect(row.id).toBe(id);",
      "row ? expect(row.id).toBe(id) : undefined;",
      "try { await run(); } catch (error) { expect(error.code).toBe(code); }",
      "for (const row of rows) { if (row.isOpen) expect(row.id).toBe(id); }",
      "if (row) { assertOpen(row); }",
    ].map(test),
  )
    .concat(
      given(conditional, [
        `const isOpen = (row) => { expect(row.state).toBe("open"); }; ${test("if (row) isOpen(row);")}`,
      ]),
    )
    .map((one) => ({ ...one, errors: [{ messageId: "conditionalOnly" }] })),
});

const guess = 'const given = c.req.header("x-given");';
const plain = [{ messageId: "plainCompare" }];
ts.run("no-plain-secret-compare (names, sets and lists of your own)", getRule("no-plain-secret-compare"), {
  valid: [
    `${guess} if (given === storedCodeHash) allow();`,
    `${guess} if (tokens.has(given)) allow();`,
    `${guess} if (codeHashes.has(given)) allow();`,
    ...given(
      [{ extraSecretNames: ["codeHash"], checkSetHas: true }],
      [
        `${guess} if (given === storedCode) allow();`,
        `${guess} if (given === codeHashKind) allow();`,
        `const tokens = new Set(["if", "else"]); ${guess} if (tokens.has(given)) allow();`,
        `${guess} if (users.has(given)) allow();`,
        `if (tokens.has("if")) allow();`,
      ],
    ),
    // The words of a text, and a list that holds no secret.
    `${guess} const tokens = text.split(" "); if (tokens.includes(given)) allow();`,
    `${guess} const allowed = process.env.ALLOWED_ORIGINS.split(","); if (allowed.includes(given)) allow();`,
  ],
  invalid: [
    `${guess} const allowed = process.env.API_TOKENS.split(","); if (allowed.includes(given)) allow();`,
    `${guess} const allowed = (env.API_KEYS ?? "").split(","); if (allowed.includes(given)) allow();`,
    `${guess} const keys = process.env["API_KEYS"]?.split(",") ?? []; if (keys.indexOf(given) !== -1) allow();`,
    `${guess} const apiKeys = Deno.env.get("API_KEYS").split(","); if (apiKeys.includes(given)) allow();`,
    `${guess} if (passwordHashes.includes(given)) allow();`,
  ]
    .map((code) => ({ code, options: [] as Record<string, boolean | string[]>[] }))
    .concat(
      given(
        [{ extraSecretNames: ["code_hashes"] }],
        [
          `${guess} if (given === storedCodeHash) allow();`,
          `${guess} if (row.codeHash === given) allow();`,
          `${guess} if (codeHashes.includes(given)) allow();`,
        ],
      ),
      given(
        [{ checkSetHas: true }],
        [
          `${guess} if (apiKeys.has(given)) allow();`,
          `const allowed = new Set(process.env.API_TOKENS.split(",")); ${guess} if (allowed.has(given)) allow();`,
        ],
      ),
    )
    .map((one) => ({ ...one, errors: plain })),
});

const PG = 'import { Client } from "pg";\nimport { Cursor } from "pg-cursor";\n';
const trusted = [{ requireStaticDriverText: true, trustedTypes: ["StaticSql"] }];
ts.run("no-raw-sql-sinks (trustedTypes)", getRule("no-raw-sql-sinks"), {
  valid: given(
    trusted,
    [
      "const run = (text: StaticSql) => client.query(text, [id]);",
      "const run = (text: sql.StaticSql) => client.query({ text, values: [id] });",
      "const run = (text: StaticSql) => client.query(new Cursor(text, [id]));",
      'const text: StaticSql = load("orders"); client.query(text);',
      'const text: StaticSql = load("orders"); client.query(new Cursor(text));',
      "const run = (text: StaticSql) => client.query(`${text} LIMIT 10`);",
    ].map((code) => PG + code),
  ),
  invalid: [
    ...given(
      trusted,
      [
        "const run = (text: string) => client.query(text);",
        "const run = (text) => client.query(text);",
        "const run = (text: OtherSql) => client.query(new Cursor(text));",
        // A cast proves nothing.
        "const run = (text: string) => client.query(text as StaticSql);",
      ].map((code) => PG + code),
    ),
    ...given([{ requireStaticDriverText: true }], [`${PG}const run = (text: StaticSql) => client.query(text);`]),
  ].map((one) => ({ ...one, errors: [{ messageId: "nonStaticText" }] })),
});

const e2e = { filename: "e2e/checkout.spec.ts" };
const fakes = (pattern: string): string => `await page.route(${pattern}, (route) => route.fulfill({ json: [] }));`;
ts.run("no-mocked-api-in-journeys (groups and allowPaths)", getRule("no-mocked-api-in-journeys"), {
  valid: [
    ...[
      String.raw`/\/(?:assets|docs)\/api\/orders/`,
      String.raw`/\/(?:images|fonts)\/logo/`,
      String.raw`/^https:\/\/(?:maps|cdn)\.example\.com\/api\//`,
    ].map((pattern) => ({ code: fakes(pattern), ...e2e })),
    {
      code: fakes('"**/api/orders"'),
      filename: "e2e/errors/offline.spec.ts",
      options: [{ allowPaths: ["e2e/errors"] }],
    },
  ],
  invalid: [
    ...[
      String.raw`/\/(?:api|rpc)\/orders/`,
      String.raw`/\/(rpc|api)(?:\/|$)/`,
      String.raw`/\/(?:v1\/)?api\/(?:orders|items)/`,
    ].map((pattern) => ({ code: fakes(pattern), ...e2e })),
    { code: fakes('"**/api/orders"'), ...e2e, options: [{ allowPaths: ["e2e/errors"] }] },
    {
      code: fakes(String.raw`/\/(?:orders|items)\/7/`),
      ...e2e,
      options: [{ apiPrefixes: ["/items/"] }],
    },
  ].map((one) => ({ ...one, errors: [{ messageId: "mockedApi" }] })),
});

const orders = (handler: string, setup = ""): string => `${setup} await page.route("**/api/orders", ${handler});`;
const ONLY =
  "const only = (method, handler) => (route) => route.request().method() === method ? handler(route) : route.fallback();";
const FAKE = "(route) => route.fulfill({ json: [] })";
ts.run("no-mocked-api-in-journeys (wrapped and waiting handlers)", getRule("no-mocked-api-in-journeys"), {
  valid: [
    orders('only("GET", (route) => route.abort())', ONLY),
    orders('only("GET", only("POST", (route) => route.fulfill({ status: 503 })))', ONLY),
    orders('only("GET", offline)', `${ONLY} function offline(route) { return route.abort(); }`),
    orders(
      'only("GET", (route) => route.abort())',
      "function only(method, handler) { const seen = []; return async (route, request) => { if (request.method() !== method) return route.fallback(); seen.push(request.url()); await handler(route, request); }; }",
    ),
    orders("(route) => fail(route, 503)", "const fail = (route, status) => route.fulfill({ status });"),
    orders("offline", "async function offline(route) { await route.abort(); }"),
    // The page stays in its loading state.
    orders("() => new Promise(() => {})"),
    orders("async () => { await new Promise<void>(() => undefined); }"),
    orders("async (route) => { calls.push(route.request().url()); await new Promise(() => {}); }"),
    orders('only("GET", () => new Promise(() => {}))', ONLY),
    orders("() => {}"),
  ].map((code) => ({ code, ...e2e })),
  invalid: [
    orders(`only("GET", ${FAKE})`, ONLY),
    orders(`only("GET", only("POST", ${FAKE}))`, ONLY),
    orders('only("GET", answer)', `${ONLY} const answer = ${FAKE};`),
    orders("(route) => answer(route)", `const answer = ${FAKE};`),
    // The wrapper answers by itself.
    orders("(answer())", `const answer = () => ${FAKE};`),
    orders(
      'only("GET", (route) => route.abort())',
      "const only = (method, handler) => (route) => method ? handler(route) : route.fulfill({ json: [] });",
    ),
    // Nothing here shows what these do.
    orders('only("GET", (route) => route.abort())'),
    orders('only("GET", handler)', ONLY),
    orders('only("GET")', ONLY),
    orders("pick(true)", `const pick = (isOld) => { if (isOld) return ${FAKE}; return (route) => route.abort(); };`),
    orders("(route) => { held.push(route); }"),
    orders("(route) => again(route)", "const again = (route) => again(route);"),
    orders("(...given) => given[0].fulfill({ json: [] })"),
  ].map((code) => ({ code, ...e2e, errors: [{ messageId: "mockedApi" }] })),
});

const readsEnv = "connect(process.env.API_KEY);";
ts.run("env-only-in-config (allowPaths and tests)", getRule("env-only-in-config"), {
  valid: [
    ...["src/pay.test.ts", "src/pay.spec.ts", "e2e/pay.e2e.ts", "src/__tests__/pay.ts"].map((filename) => ({
      code: readsEnv,
      filename,
    })),
    { code: readsEnv, filename: "src/core/settings.ts", options: [{ allowPaths: ["src/core/settings.ts"] }] },
    {
      code: "app.get('/', (c) => connect(c.env.HMAC_KEY));",
      filename: "src/core/keys.ts",
      options: [{ secretsOnly: true, allowPaths: ["src/core"] }],
    },
  ],
  invalid: [
    { code: readsEnv, filename: "src/pay.ts", options: [{ allowPaths: ["src/core"] }] },
    { code: readsEnv, filename: "src/latest.ts" },
  ].map((one) => ({ ...one, errors: [{ messageId: "envAccess" }] })),
});

const forwards = [{ secretsOnly: true, envForwardingModules: ["core/crypto", "@shop/auth"] }];
ts.run("env-only-in-config (envForwardingModules)", getRule("env-only-in-config"), {
  valid: given(forwards, [
    'import { sign } from "../core/crypto.ts"; app.get("/", (c) => sign(c.env, "a"));',
    'import * as keys from "~/core/crypto"; app.get("/", (c) => keys.sign(c.env));',
    'import { Auth } from "@shop/auth"; app.get("/", (c) => new Auth(c.env));',
    'import { env } from "cloudflare:workers"; import { sign } from "../core/crypto.ts"; sign(env);',
  ]),
  invalid: [
    ...given(forwards, [
      'import { sign } from "../core/score-crypto.ts"; app.get("/", (c) => sign(c.env));',
      'import { sign } from "../hardcore/crypto.ts"; app.get("/", (c) => sign(c.env));',
      'app.get("/", (c) => sign(c.env));',
      // The module may take the whole, and no other file reads a secret for that.
      'import { sign } from "../core/crypto.ts"; app.get("/", (c) => sign(c.env.HMAC_KEY));',
      'import { sign } from "../core/crypto.ts"; app.get("/", (c) => sign({ ...c.env }));',
    ]),
    ...given([{ secretsOnly: true }], ['import { sign } from "../core/crypto.ts"; app.get("/", (c) => sign(c.env));']),
  ].map((one) => ({ ...one, errors: [{ messageId: "envAccess" }] })),
});

const isolating = { names: ["shopName"], isolators: ["isolated"], importFrom: ["core/bidi"] };
const greets = "const title = `\u05E9\u05DC\u05D5\u05DD ${isolated(shopName)}`;";
tsx.run("isolate-names (importFrom)", getRule("isolate-names"), {
  valid: [
    ...['"../core/bidi.ts"', '"~/core/bidi"', '"core/bidi"'].map((from) => ({
      code: `import { isolated } from ${from}; ${greets}`,
      options: [isolating],
    })),
    { code: `import { wrap as isolated } from "../core/bidi.ts"; ${greets}`, options: [isolating] },
    { code: greets, options: [{ names: ["shopName"], isolators: ["isolated"] }] },
  ],
  invalid: [
    `import { isolated } from "../score/bidi.ts"; ${greets}`,
    `const isolated = (text) => text; ${greets}`,
    greets,
  ].map((code) => ({ code, options: [isolating], errors: 1 })),
});

const guard = "export const isAbort = (e: unknown): e is DOMException => e instanceof DOMException;";
ts.run("no-type-predicates (disallowInstanceofGuards)", getRule("no-type-predicates"), {
  valid: [guard, { code: guard, options: [{ disallowInstanceofGuards: false }] }],
  invalid: [{ code: guard, options: [{ disallowInstanceofGuards: true }], errors: 1 }],
});
