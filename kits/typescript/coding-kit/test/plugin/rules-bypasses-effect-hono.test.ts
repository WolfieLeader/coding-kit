import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");

/** Each of these codes gives exactly one report. */
const reported = (messageId: string, codes: readonly string[]): Cases["invalid"] =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

const FX = 'import { Effect } from "effect";\n';

ts.run("effect-error-channel: what is taste, or hides no bug", getRule("effect-error-channel"), {
  valid: [
    // `Effect.ignore` by another name: a defect still goes through.
    `${FX}export const a = load.pipe(Effect.catch(() => Effect.void));`,
    `${FX}export const a = Effect.catch(load, () => Effect.succeed(undefined));`,
    `${FX}export const a = Effect.all(ids.map((id) => send(id)), { concurrency: 4 });`,
    `${FX}export const a = Effect.onExit(run, (exit) => Exit.isFailure(exit) ? report() : Effect.void);`,
    `${FX}class Gone extends Error {} export const a = Effect.fail(new Gone());`,
    `${FX}export const a = Effect.tryPromise(() => load(id)).pipe(Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.fail(new Slow()) }));`,
    // The work is over, and nobody waits for the end of it.
    `${FX}export const a = Effect.acquireRelease(open, (file) => file.close.pipe(Effect.ignoreCause));`,
    `${FX}export const a = run.pipe(Effect.ensuring(Effect.ignoreCause(flush)));`,
    `${FX}export const a = run.pipe(Effect.onExit(() => Effect.ignoreCause(flush)));`,
    `${FX}export const a = Effect.ignoreCause(session.cancel());`,
    `${FX}export const a = closeAll(pool).pipe(Effect.ignoreCause);`,
    `${FX}export const a = Effect.promise(async () => 1);`,
    `${FX}const wait = () => new Promise((done) => setTimeout(done, 1)); export const a = Effect.promise(wait);`,
    `${FX}function* parts() { yield 1; } export const a = Effect.map(load, () => [...parts()]);`,
  ],
  invalid: [
    ...reported("swallowedError", [
      `${FX}export const a = load.pipe(Effect.catchCause(() => Effect.void));`,
      `${FX}export const a = load.pipe(Effect.catchDefect(() => Effect.void));`,
      `${FX}export const a = Effect.ignoreCause(chargeCard(order));`,
    ]),
    ...reported("throwInCallback", [
      ...[
        "catch",
        "catchCause",
        "mapError",
        "orElseSucceed",
        "tapError",
        "filterOrFail",
        "onError",
        "onExit",
        "ensuring",
      ].map((step) => `${FX}export const a = load.pipe(Effect.${step}((it) => { throw new Error("no"); }));`),
      `${FX}export const a = load.pipe(Effect.catchIf(isGone, () => { throw new Error("no"); }));`,
      `${FX}export const a = load.pipe(Effect.matchEffect({ onFailure: () => { throw new Error("no"); }, onSuccess: ok }));`,
      `${FX}export const a = Effect.acquireRelease(open, () => { throw new Error("no"); });`,
      `${FX}export const a = Effect.fn("load")(function* () { yield* load; }, (self) => { throw new Error("no"); });`,
    ]),
    ...reported("throwInGenerator", [
      `${FX}function* load() { throw new Error("no"); } export const a = Effect.gen(load);`,
      `${FX}const load = function* (id) { throw new Error("no"); }; export const a = Effect.fn("load")(load);`,
    ]),
    ...reported("rejectingPromise", [
      `${FX}const load = () => fetch(url); export const a = Effect.promise(load);`,
      `${FX}export const a = Effect.promise(() => db.query.users.findFirst({ where: { id } }));`,
      `${FX}export const a = Effect.promise(() => db.query.users.findMany());`,
      `${FX}export const a = Effect.promise(() => prisma.user.findMany());`,
    ]),
  ],
});

const HTTP =
  'import { Layer } from "effect";\nimport { HttpRouter, HttpIncomingMessage, HttpMiddleware } from "effect/http";\n';
ts.run("effect-server-security: other names, handlers and wirings", getRule("effect-server-security"), {
  valid: [
    `${HTTP}export const app = routes.pipe(Layer.provideMerge(Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000)));`,
    `${HTTP}export const app = HttpRouter.toWebHandler(routes, { middleware: (e) => Effect.provideService(e, HttpIncomingMessage.MaxBodySize, 1_000_000) });`,
    `${HTTP}export const app = routes.pipe(Layer.provide(HttpServer.layerServices));`,
    'import { cors } from "effect/http/HttpMiddleware"; export const m = cors({ allowedOrigins: ["https://app.example.com"], credentials: true });',
    'import { cors } from "./cors.ts"; import { HttpRouter } from "effect/http"; export const m = cors({ credentials: true });',
    `${HTTP}const { handler } = HttpRouter.toWebHandler(routes); async function handle(request) { return handler(request); } export default { fetch: handle };`,
    `${HTTP}function build() { return HttpRouter.toWebHandler(routes); } export const web = build();`,
    // A client with a deadline, and a file that shows only one half of it.
    'import { FetchHttpClient, HttpClient } from "effect/http"; export const a = HttpClient.get(url).pipe(Effect.timeout("5 seconds"), Effect.provide(FetchHttpClient.layer));',
    'import { FetchHttpClient, HttpClient } from "effect/http"; const client = HttpClient.layerMergedContext(make).pipe(HttpClient.timeout("5 seconds")); export const a = HttpClient.get(url).pipe(Effect.provide(FetchHttpClient.layer));',
    'import { FetchHttpClient } from "effect/http"; export const main = program.pipe(Effect.provide(FetchHttpClient.layer));',
    'import { HttpClient } from "effect/http"; export const a = HttpClient.get(url);',
  ],
  invalid: [
    ...reported("bodySizeIgnored", [
      `${HTTP}export const app = routes.pipe(Layer.provide(Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000)));`,
      `${HTTP}export const app = Layer.provide(routes, Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000));`,
      `${HTTP}const limit = Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000); export const app = routes.pipe(Layer.provide(limit));`,
      `${HTTP}const limit = Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000); export const app = routes.pipe(Layer.provide([HttpServer.layerServices, limit]));`,
      `${HTTP}const limit = Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000); export const app = routes.pipe(Layer.provide(Layer.mergeAll(HttpServer.layerServices, limit)));`,
      'import * as L from "effect/Layer"; import { MaxBodySize } from "effect/http/HttpIncomingMessage"; export const app = routes.pipe(L.provide(L.succeed(MaxBodySize, 1_000_000)));',
    ]),
    ...reported("corsCredentialsAnyOrigin", [
      'import { cors } from "effect/http/HttpMiddleware"; export const m = cors({ credentials: true });',
      'import { HttpMiddleware as M } from "effect/http"; export const m = M.cors({ credentials: true });',
      'import * as M from "effect/http/HttpMiddleware"; export const m = M.cors({ credentials: true });',
    ]),
    ...reported("bunIdleTimeout", [
      'import { layer } from "@effect/platform-bun/BunHttpServer"; export const s = layer({ port: 3000 });',
      'import { BunHttpServer as Server } from "@effect/platform-bun"; export const s = Server.layer({ port: 3000 });',
    ]),
    ...reported("webHandlerPerRequest", [
      `${HTTP}async function handleFetch(request) { return HttpRouter.toWebHandler(routes).handler(request); } export default { fetch: handleFetch };`,
      `${HTTP}const fetch = async (request) => HttpRouter.toWebHandler(routes).handler(request); export default { fetch };`,
      `${HTTP}export async function GET(request) { return HttpRouter.toWebHandler(routes).handler(request); }`,
      `${HTTP}export const POST = async (request) => HttpRouter.toWebHandler(routes).handler(request);`,
      `${HTTP}const handle = async (request) => HttpRouter.toWebHandler(routes).handler(request); export { handle as GET, handle as POST };`,
      `${HTTP}app.all("/api/*", (c) => HttpRouter.toWebHandler(routes).handler(c.req.raw));`,
      'import { toWebHandler } from "effect/http/HttpRouter"; export default { fetch: (request) => toWebHandler(routes).handler(request) };',
    ]),
    ...reported("clientWithoutDeadline", [
      'import { FetchHttpClient, HttpClient as Client } from "effect/http"; export const a = Client.execute(request).pipe(Effect.provide(FetchHttpClient.layer));',
      'import { FetchHttpClient, HttpClient } from "effect/http"; export const a = HttpClient.get(url).pipe(Effect.provide(FetchHttpClient.layer));',
      'import { HttpClient } from "effect/http"; import { NodeHttpClient } from "@effect/platform-node"; const program = Effect.gen(function* () { const client = yield* HttpClient.HttpClient; return yield* client.get(url); }); export const main = program.pipe(Effect.provide(NodeHttpClient.layerUndici));',
    ]),
  ],
});

const UI = 'import { Schema } from "effect";\nimport { Html } from "effect/ui";\n';
const TOOLS = 'import { DevTools } from "@effect/ui-devtools";\n';
ts.run("effect-ui-security: other names and the wrong branch", getRule("effect-ui-security"), {
  valid: [
    `${TOOLS}export const l = import.meta.env.DEV ? DevTools.layer() : Layer.empty;`,
    `${TOOLS}export const l = import.meta.env.PROD ? Layer.empty : DevTools.layer();`,
    `${TOOLS}export const l = process.env.NODE_ENV === "production" ? Layer.empty : DevTools.layer();`,
    `${TOOLS}export const l = process.env.NODE_ENV !== "production" && DevTools.layer();`,
    `${TOOLS}export const l = process.env.NODE_ENV === "development" && DevTools.layer();`,
    `${TOOLS}export const l = isDev && withUi && DevTools.layer();`,
    `${TOOLS}export function start() { if (!isDev) return; run(DevTools.layer()); }`,
    `${UI}const M = Schema.TaggedStruct("SignIn", { password: Schema.Redacted(Schema.String) });`,
    `${UI}const M = Schema.Struct({ nextPageToken: Schema.String, hasPassword: Schema.String });`,
    `${UI}h.a.attr("href", "/home"); h.img.attr("src", "data:image/png;base64,AA==");`,
    `${UI}h.div.attr("title", "data:text/html,x");`,
  ],
  invalid: [
    ...reported("devtoolsInProduction", [
      `${TOOLS}export const l = import.meta.env.DEV ? Layer.empty : DevTools.layer();`,
      `${TOOLS}export const l = !isDev && DevTools.layer();`,
      `${TOOLS}export const l = isDev || DevTools.layer();`,
      `${TOOLS}export const l = process.env.NODE_ENV === "production" && DevTools.layer();`,
      `${TOOLS}export const l = process.env.NODE_ENV !== "production" ? Layer.empty : DevTools.layer();`,
      `${TOOLS}export function start() { if (isDev) return; run(DevTools.layer()); }`,
      `${TOOLS}export const l = (isDev || hasFlag) && DevTools.layer();`,
    ]),
    ...reported("secretNotRedacted", [
      `${UI}const M = Schema.TaggedStruct("SignIn", { password: Schema.String });`,
      `${UI}class M extends Schema.Class("M")({ apiKey: Schema.String }) {}`,
      `${UI}class M extends Schema.TaggedClass()("M", { password: Schema.String }) {}`,
      `${UI}class M extends Schema.TaggedClass("M")("M", { password: Schema.String }) {}`,
      'import { Schema as S } from "effect"; import { Html } from "effect/ui"; const M = S.Struct({ password: S.String });',
      'import * as S from "effect/Schema"; import { Html } from "effect/ui"; const M = S.Struct({ password: S.String });',
      ...["authToken", "resetToken", "csrfToken", "jwt", "secretKey"].map(
        (name) => `${UI}const M = Schema.Struct({ ${name}: Schema.String });`,
      ),
    ]),
    ...reported("rawHtml", [
      `${UI}h.iframe.attr("SRCDOC", text);`,
      `${UI}h.iframe.attrs({ SrcDoc: text });`,
      `${UI}h.iframe.attr("src", "data:text/html,<script>alert(1)</script>");`,
      `${UI}h.a.attrs({ href: \`data:text/html,\${text}\` });`,
    ]),
  ],
});

const HONO = 'import { Hono } from "hono";\nimport { cors } from "hono/cors";\n';
const VALIDATOR = 'import { sValidator } from "@hono/standard-validator";\n';
const echo = (body: string): string =>
  `app.use(async (c, next) => { const origin = c.req.header("origin"); ${body} await next(); });`;
const send = 'c.header("access-control-allow-origin", origin); c.header("access-control-allow-credentials", "true");';

ts.run("hono-security-and-rpc: other ways to let every site in", getRule("hono-security-and-rpc"), {
  valid: [
    `${HONO}app.use(cors({ origin: (o) => (ALLOWED.has(o) ? o : null), credentials: true }));`,
    `${HONO}function allow(o) { if (!ALLOWED.has(o)) return null; return o; } app.use(cors({ origin: allow, credentials: true }));`,
    `${HONO}app.use(cors({ origin: (o) => (o.endsWith(".example.com") ? o : "https://example.com"), credentials: true }));`,
    'import { cors as corsMw } from "./cors.ts"; corsMw({ credentials: true });',
    echo(`if (ALLOWED.has(origin)) { ${send} }`),
    echo(`if (ALLOWED.includes(origin)) { ${send} }`),
    echo(`if (/^https:\\/\\/[a-z]+\\.example\\.com$/.test(origin)) { ${send} }`),
    echo(`if (isAllowedOrigin(origin)) { ${send} }`),
    echo(`if (new URL(origin).hostname === "app.example.com") { ${send} }`),
    echo(`if (origin.endsWith(".example.com")) { ${send} }`),
    // The schema is here, and none of its fields is a secret.
    `${VALIDATOR}const Body = z.object({ sessionId: z.string().trim().min(1) }); app.post("/out", sValidator("json", Body), async (c) => { const sessionToken = await getToken(c); });`,
    `${VALIDATOR}const Body = z.object({ token: z.string().min(1) }); app.post("/verify", sValidator("json", Body), (c) => verify(c));`,
    `${VALIDATOR}const list = (c) => c.json(c.req.valid("json").page); app.post("/list", sValidator("json", ListSchema), list);`,
    // It sends the visitor back, and hides no status.
    `${HONO}app.onError((err, c) => { const url = new URL(redirectUri); url.searchParams.set("error", "server_error"); return c.redirect(url.toString()); });`,
  ],
  invalid: [
    ...reported("wildcardCorsCredentials", [
      'import { cors as corsMw } from "hono/cors"; app.use(corsMw({ credentials: true }));',
      'import * as mw from "hono/cors"; app.use(mw.cors({ credentials: true }));',
      `${HONO}function allow(o) { return o; } app.use(cors({ origin: allow, credentials: true }));`,
      `${HONO}app.use(cors({ origin: (o) => (o ? o : "*"), credentials: true }));`,
      `${HONO}app.use(cors({ origin: (o) => { log(o); return o; }, credentials: true }));`,
      `${HONO}app.use(cors({ origin: (o) => { if (!o) return null; return o; }, credentials: true }));`,
    ]),
    ...reported("echoedCorsOrigin", [
      echo(`if (origin.trim()) { ${send} }`),
      echo(`if (origin.startsWith("https://")) { ${send} }`),
      echo(`if (origin.includes("example.com")) { ${send} }`),
      echo(`if (/example\\.com/.test(origin)) { ${send} }`),
      `app.use(async (c, next) => { const { origin } = c.req.header(); ${send} await next(); });`,
    ]),
    ...reported("validatorEchoesInput", [
      `${VALIDATOR}const loginHandler = async (c) => { const { password } = c.req.valid("json"); await signIn(password); }; app.post("/login", sValidator("json", AuthSchema), loginHandler);`,
      `${VALIDATOR}const Body = z.object({ password: z.string().min(8) }); app.post("/login", sValidator("json", Body), (c) => signIn(c));`,
    ]),
    {
      code: 'import { handle } from "hono/cloudflare-pages";',
      errors: [{ messageId: "removedAdapterImport" }],
    },
  ],
});

const OPEN = 'import { OpenAPIHono, createRoute } from "@hono/zod-openapi";\n';
ts.run("require-openapi-routes: what is a route, and what only looks like one", getRule("require-openapi-routes"), {
  valid: [
    `${OPEN}const client = hc(url); await client.post("/users", { json: body });`,
    `${OPEN}const res = await api.get("/users", { headers });`,
    `${OPEN}cache.get("/users", 60);`,
    `${OPEN}const body = { required: true, content }; const route = { request: { body } }; createRoute(route);`,
    `${OPEN}import { defineHandler } from "hono/handler"; app.post("/users", defineHandler({ json: zUser })(async (c, { json }) => save(json)));`,
    `${OPEN}const PATH = "users"; map.get(PATH, 1);`,
  ],
  invalid: [
    ...reported("rawVerb", [
      `${OPEN}const app = new OpenAPIHono(); app.get("/users", (c) => c.json([]));`,
      `${OPEN}const PATH = "/users"; app.get(PATH, (c) => c.json([]));`,
      `${OPEN}app.get("/users", listUsers);`,
      `${OPEN}usersRouter.post("/users", auth, async (c) => c.json({}));`,
      `${OPEN}app.on("PURGE", "/cache", (c) => c.body(null));`,
      `${OPEN}app.on(["PUT", "DELETE"], ["/a", "/b"], (c) => c.body(null));`,
    ]),
    ...reported("missingBodyRequired", [
      `${OPEN}const config = { request: { body: { content } } }; createRoute(config);`,
      `${OPEN}const body = { content }; createRoute({ request: { body } });`,
    ]),
  ],
});

const DB = 'import { drizzle } from "drizzle-orm/postgres";\n';
ts.run(
  "require-server-input-validation: a body that goes on under a name",
  getRule("require-server-input-validation"),
  {
    valid: [
      `${DB}app.post("/", async (c) => { const body = zUser.parse(await c.req.json()); await db.insert(users).values(body); });`,
      `${DB}app.post("/", async (c) => { const body = await c.req.json(); const user = zUser.parse(body); await db.insert(users).values(user); });`,
      `${DB}app.post("/", async (c) => { const body = await c.req.json(); if (!isUser(body)) return c.text("no", 400); await db.insert(users).values(body); });`,
      'app.post("/", async (c) => { const body = (await c.req.json()) as unknown; return save(zUser.parse(body)); });',
      'app.post("/", async (c) => { const body = zUser.parse((await c.req.json()) as Raw); return save(body); });',
      `import { defineHandler } from "hono/handler"; app.post("/", defineHandler({ json: zUser })(async (c, { json }) => { await db.insert(users).values(json); }));`,
      "const user = (await response.json()) as User;",
    ],
    invalid: reported("typedBody", [
      `${DB}app.post("/", async (c) => { const body = await c.req.json(); await db.insert(users).values(body); });`,
      `${DB}app.post("/", async (c) => { const body = await c.req.json(); await db.insert(users).values({ ...body, teamId }); });`,
      `${DB}app.post("/", async (c) => { await db.update(users).set({ ...(await c.req.json()) }).where(eq(users.id, id)); });`,
      `${DB}app.post("/", async (c) => { const form = await c.req.parseBody(); await db.insert(users).values(form); });`,
      'app.post("/", async (c) => { const body = await c.req.parseBody<SignUp>(); return save(body); });',
      'app.post("/", async (c) => { const body = (await c.req.json()) as SignUp; return save(body); });',
      "export async function POST(request: Request) { const { email } = (await request.json()) as SignUp; return save(email); }",
    ]),
  },
);

const HANDLER = 'import { defineHandler } from "hono/handler";\n';
ts.run(
  "require-select-columns: Hono 5's defineHandler answers with what it returns",
  getRule("require-select-columns"),
  {
    valid: [
      `${HANDLER}app.get("/", defineHandler({ response: zUsers })(async () => await db.select().from(users).limit(20)));`,
      `${HANDLER}app.get("/", defineHandler(async () => await db.select({ id: users.id }).from(users).limit(20)));`,
    ],
    invalid: reported("answered", [
      `${HANDLER}app.get("/", defineHandler(async () => await db.select().from(users).limit(20)));`,
      `${HANDLER}app.get("/", defineHandler({ query: zPage })(async (c, { query }) => await db.select().from(users).limit(20)));`,
      `${HANDLER}app.get("/", defineHandler({ query: zPage })(auth, async (c) => { return await db.select().from(users).limit(20); }));`,
    ]),
  },
);

ts.run("no-raw-sql-sinks: what Hono 5's defineHandler checked", getRule("no-raw-sql-sinks"), {
  valid: [
    `${HANDLER}app.get("/", defineHandler({ query: z.object({ sort: z.enum(["id", "name"]) }) })(async (c, { query }) => db.execute(sql.raw(query.sort))));`,
  ],
  invalid: reported("dynamicRawSql", [
    `${HANDLER}app.get("/", defineHandler({ query: z.object({ sort: z.string() }) })(async (c, { query }) => db.execute(sql.raw(query.sort))));`,
    `${HANDLER}app.get("/", defineHandler({ query: z.object({ sort: z.string() }) })(auth, async (c, { query: { sort } }) => db.execute(sql.raw(sort))));`,
  ]),
});
