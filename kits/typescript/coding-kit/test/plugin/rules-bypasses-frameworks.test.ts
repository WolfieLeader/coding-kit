import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");
const tsx = createTester("tsx");

const reported = (messageId: string, codes: readonly string[], filename?: string): Cases["invalid"] =>
  codes.map((code) => ({ code, errors: [{ messageId }], ...(filename === undefined ? {} : { filename }) }));
const silent = (codes: readonly string[], filename: string): Cases["valid"] =>
  codes.map((code) => ({ code, filename }));

const NEXT_CONFIG = "next.config.ts";
const PAGE = "app/products/page.tsx";
const ASTRO_CONFIG = "astro.config.ts";
const inlineSvg = (policy: string): string =>
  `export default { images: { dangerouslyAllowSVG: true, contentDispositionType: "inline", contentSecurityPolicy: ${JSON.stringify(policy)} } };`;

ts.run("nextjs-security: config", getRule("nextjs-security"), {
  valid: silent(
    [
      ...[
        "default-src 'self'; script-src 'none'; sandbox;",
        "script-src 'NONE'",
        "Sandbox allow-forms",
        "sandbox",
        // Without a \`script-src\`, \`default-src\` says it.
        "default-src 'none'; img-src 'self'",
      ].map(inlineSvg),
      `export default { images: { dangerouslyAllowLocalIP: false } };`,
      `const serverActions = { allowedOrigins: ["app.example.com"] }; export default { experimental: { serverActions } };`,
    ],
    NEXT_CONFIG,
  ),
  invalid: [
    ...reported(
      "inlineSvg",
      [
        "sandbox allow-scripts allow-same-origin;",
        "sandbox allow-forms ALLOW-SCRIPTS",
        "default-src 'self'; img-src https://sandbox.example.com;",
        // A browser takes the first of two.
        "script-src 'unsafe-inline'; script-src 'none'",
        "script-src 'none' https://cdn.example.com",
        "script-src 'none'; script-src-elem 'unsafe-inline'",
        "sandbox allow-scripts; sandbox",
      ].map(inlineSvg),
      NEXT_CONFIG,
    ),
    ...reported(
      "localImageIp",
      [
        `export default { images: { dangerouslyAllowLocalIP: true } };`,
        `const images = { dangerouslyAllowLocalIP: !0 }; export default { images };`,
      ],
      NEXT_CONFIG,
    ),
    ...reported(
      "nullOrigin",
      [
        `const serverActions = { allowedOrigins: ["null"] }; export default { experimental: { serverActions } };`,
        `const actions = { allowedOrigins: ["app.example.com", "null"] }; export default { serverActions: actions };`,
      ],
      NEXT_CONFIG,
    ),
  ],
});

tsx.run("nextjs-security: what a cached function reads", getRule("nextjs-security"), {
  valid: silent(
    [
      `async function Page({ searchParams }) { return <p>{(await searchParams).q}</p>; } export default Page;`,
      `async function Page(props) { "use cache: private"; const { searchParams } = props; return searchParams; } export default Page;`,
      `async function List({ searchParams }) { "use cache"; return searchParams; } export default async function Page({ searchParams }) { return List({ searchParams: await searchParams }); }`,
      `async function Page(props) { "use cache"; const { params } = props; return params; } export default Page;`,
      // The helper runs outside the cache.
      `import { cookies } from "next/headers"; async function readSession() { return (await cookies()).get("s"); } async function load(id) { "use cache"; return id; } export default async function Page() { return load(await readSession()); }`,
      // A private cache may read cookies.
      `import { cookies } from "next/headers"; async function readSession() { return cookies(); } export default async function Page() { "use cache: private"; return readSession(); }`,
      // A Server Action runs in its own request.
      `import { cookies } from "next/headers"; async function save() { "use server"; await cookies(); } export default async function Page() { "use cache"; return <form action={save} />; }`,
    ],
    PAGE,
  ),
  invalid: [
    ...reported(
      "searchParamsInCache",
      [
        `async function Page({ searchParams }) { "use cache"; return searchParams; } export default Page;`,
        `const Page = async ({ searchParams }) => { "use cache"; return searchParams; }; export default Page;`,
        `async function generateMetadata({ searchParams }) { "use cache"; return { title: (await searchParams).q }; } export { generateMetadata };`,
        `async function Products({ searchParams }) { "use cache"; return searchParams; } export { Products as default };`,
        `export default async function Page(props) { "use cache"; const { searchParams } = props; return searchParams; }`,
        `async function Page(props) { "use cache"; const { params, searchParams: query } = props; return query; } export default Page;`,
      ],
      PAGE,
    ),
    ...reported(
      "requestApiInCache",
      [
        `import { cookies } from "next/headers"; async function readSession() { return cookies(); } export default async function Page() { "use cache"; return readSession(); }`,
        `import { headers } from "next/headers"; const locale = async () => (await headers()).get("accept-language"); const title = async () => locale(); export default async function Page() { "use cache"; return title(); }`,
        `import { connection } from "next/server"; async function wait() { await connection(); } export async function load() { "use cache: private"; await wait(); }`,
      ],
      PAGE,
    ),
  ],
});

const START = `import { createServerFn, createMiddleware } from "@tanstack/react-start"; `;
const SOLID = `import { query } from "@solidjs/router"; `;
ts.run("require-server-input-validation: shapes of server functions", getRule("require-server-input-validation"), {
  valid: [
    `${START}const postFn = createServerFn({ method: "POST" }); export const save = postFn.validator(zSave).handler(({ data }) => write(data));`,
    `${START}const authed = createServerFn({ method: "POST" }).validator(zSave); export const save = authed.handler(({ data }) => write(data));`,
    `${START}const mw = createMiddleware().validator(zSave); export const save = createServerFn().middleware([mw]).handler(({ data }) => write(data));`,
    `${START}const mw = createMiddleware().inputValidator((d: unknown) => zSave.parse(d)); export const save = createServerFn().middleware([mw]).handler(({ data }) => write(data));`,
    `${START}export const me = createServerFn().handler((ctx) => readUser(ctx)); function readUser(ctx) { return ctx.context.user; }`,
    `${START}export const save = createServerFn().validator((d: unknown) => ({ ...zSave.parse(d) })).handler(({ data }) => write(data));`,
    // Another package's builder.
    `import { createServerFn as make } from "./rpc"; make().handler(({ data }) => write(data));`,
    // SolidStart: a public read by a key.
    `${SOLID}export const page = query(async (lab: string, model?: string) => { "use server"; return loadPage(lab, model); }, "page");`,
    `${SOLID}export const page = query(async (page: number, filter: string[]): Promise<View> => { "use server"; const all = await load(); return view(all, { page, filter }); }, "changelog");`,
    `${SOLID}export const page = query(async (sort: "new" | "old", ids: readonly number[]) => { "use server"; return load(sort, ids); }, "page");`,
    // Astro.
    `import { defineAction } from "astro:actions"; export const server = { ping: defineAction({ input: undefined, handler: async () => "pong" }) };`,
    `import { defineAction } from "astro:actions"; export const server = { ping: defineAction({ handler: async (_input = {}) => "pong" }) };`,
    `import { defineAction } from "astro:actions"; export const server = { ping: defineAction({ input: zPing, handler: async (...args) => args[0] }) };`,
    // Next.js.
    `"use server"; async function doDelete(id: unknown) { return remove(zId.parse(id)); } export const deleteUser = doDelete;`,
    `"use server"; export const save = withAuth(async (form: FormData) => write(form));`,
    `"use server"; export const save = validated(zSave, async (input: Save) => write(input));`,
    `"use server"; export const save = withSchema(zSave)(async (input: Save) => write(input));`,
  ],
  invalid: [
    ...reported("missingValidator", [
      `${START}const postFn = createServerFn({ method: "POST" }); export const save = postFn.handler(({ data }) => write(data));`,
      `${START}const makeFn = () => createServerFn({ method: "POST" }); export const save = makeFn().handler(({ data }) => write(data));`,
      `import { createServerFn as makeServerFn } from "@tanstack/react-start"; export const save = makeServerFn().handler(({ data }) => write(data));`,
      `import * as start from "@tanstack/react-start"; export const save = start.createServerFn().handler(({ data }) => write(data));`,
      `import { createServerFn as fn } from "@tanstack/start-client-core"; export const save = fn().handler(({ data }) => write(data));`,
      `${START}function saveUser(ctx) { return write(ctx.data); } export const save = createServerFn().handler((ctx) => saveUser(ctx));`,
      `${START}const saveUser = ({ data }) => write(data); export const save = createServerFn().handler((ctx) => saveUser(ctx));`,
      `${START}export const save = createServerFn().handler((ctx) => { let data; ({ data } = ctx); return write(data); });`,
      `${START}export const save = createServerFn().handler((ctx = {}) => write(ctx.data));`,
      `${START}export const save = createServerFn().handler(({ data } = {}) => write(data));`,
      `${START}export const save = createServerFn().handler((ctx) => { const given = ctx; return write(given.data); });`,
      `import { mw } from "./mw"; ${START}const own = createMiddleware().middleware([mw]); export const save = createServerFn().middleware([own]).handler(({ data }) => write(data));`,
    ]),
    ...reported("emptyValidator", [
      `${START}export const save = createServerFn().validator((d: Save) => ({ ...d })).handler(({ data }) => write(data));`,
      `${START}export const save = createServerFn().validator((d: Save) => { return { ...d }; }).handler(({ data }) => write(data));`,
      `${START}export const mw = createMiddleware().validator((d: Save) => d);`,
      `${START}export const mw = createMiddleware({ type: "function" }).inputValidator((d: Save) => ({ ...d }));`,
    ]),
    {
      code: `${START}const mw = createMiddleware().validator((d: Save) => d); export const save = createServerFn().middleware([mw]).handler(({ data }) => write(data));`,
      errors: [{ messageId: "emptyValidator" }, { messageId: "missingValidator" }],
    },
    ...reported("missingActionInput", [
      `import { defineAction } from "astro:actions"; export const server = { save: defineAction({ handler: async (input = {}) => write(input) }) };`,
      `import { defineAction } from "astro:actions"; export const server = { save: defineAction({ handler: async ({ id } = {}) => write(id) }) };`,
      `import { defineAction } from "astro:actions"; export const server = { save: defineAction({ handler: async (...args) => write(args[0]) }) };`,
      `import { defineAction } from "astro:actions"; export const server = { save: defineAction({ input: undefined, handler: async (input) => write(input) }) };`,
    ]),
    ...reported("typedInput", [
      `"use server"; async function doDelete(id: string) { return remove(id); } export const deleteUser = doDelete;`,
      `"use server"; export const save = withAuth(async (input: Save) => write(input));`,
      `"use server"; export const save = withLog("save", async (input: Save) => write(input));`,
      ...[
        `URL.parse(raw)`,
        `path.parse(raw)`,
        `qs.parse(raw)`,
        `querystring.decode(raw)`,
        `cookie.parse(raw)`,
        `yaml.parse(raw)`,
        `new TextDecoder().decode(raw)`,
        `decoder.decode(raw)`,
      ].map(
        (read) =>
          `"use server"; const decoder = new TextDecoder(); export async function save(raw: string) { return write(${read}); }`,
      ),
      `"use server"; import * as query from "qs"; export async function save(raw: string) { return write(query.parse(raw)); }`,
      // An object, and a write.
      `${SOLID}export const compare = query(async (models: Input[]) => { "use server"; return stats(models); }, "compare");`,
      `${SOLID}export const save = query(async (id: string) => { "use server"; return db.delete(users).where(eq(users.id, id)); }, "save");`,
      `import { query } from "./db"; export const page = query(async (lab: string) => { "use server"; return loadPage(lab); }, "page");`,
    ]),
  ],
});

const MIDDLEWARE = `import { defineMiddleware, sequence } from "astro:middleware"; `;
const guard = (path: string, before = ""): string =>
  `(context, next) => { ${before} if (${path}.startsWith("/admin") && !context.locals.user) return context.redirect("/login"); return next(); }`;
ts.run("astro-security: middleware", getRule("astro-security"), {
  valid: [
    `${MIDDLEWARE}const guard = ${guard("context.url.pathname")}; export const helper = guard;`,
    `${MIDDLEWARE}const locale = (context, next) => { if (context.url.pathname.startsWith("/fr")) context.locals.lang = "fr"; return next(); }; export const onRequest = sequence(locale);`,
    `${MIDDLEWARE}const name = context.url.search; export const onRequest = ${guard("name")};`,
  ],
  invalid: reported("pathnameAuth", [
    `${MIDDLEWARE}const guard = ${guard("context.url.pathname")}; export const onRequest = defineMiddleware(guard);`,
    `${MIDDLEWARE}const guard = ${guard("context.url.pathname")}; export const onRequest = guard;`,
    `function guard(context, next) { if (context.url.pathname.startsWith("/admin") && !context.locals.user) return context.redirect("/login"); return next(); } export { guard as onRequest };`,
    `${MIDDLEWARE}const guard = ${guard("context.url.pathname")}; export const onRequest = sequence(session, guard);`,
    `${MIDDLEWARE}export const onRequest = sequence(${guard("context.url.pathname")});`,
    `export const onRequest = ${guard("path", "const path = context.url.pathname;")};`,
    `export const onRequest = ${guard("path", "const { pathname: path } = context.url;")};`,
  ]),
});

ts.run("astro-security: config", getRule("astro-security"), {
  valid: silent(
    [
      `export default defineConfig({ security: { allowedDomains: [{ hostname: "**.example.com", protocol: "https" }] } });`,
      `export default defineConfig({ security: { allowedDomains: [{ hostname: process.env.HOST }] } });`,
      `const hostname = "app.example.com"; export default defineConfig({ security: { allowedDomains: [{ hostname }] } });`,
      `const security = { checkOrigin: true }; export default defineConfig({ security });`,
      `const other = { checkOrigin: false }; export default defineConfig({ site: "https://example.com" });`,
      `export default defineConfig({ security: { allowedDomains: [{ ...proxy }] } });`,
    ],
    ASTRO_CONFIG,
  ),
  invalid: [
    ...reported(
      "checkOriginOff",
      [
        `const security = { checkOrigin: false }; export default defineConfig({ security });`,
        `const own = { checkOrigin: false }; export default defineConfig({ security: own });`,
      ],
      ASTRO_CONFIG,
    ),
    ...reported(
      "anyForwardedHost",
      [
        `export default defineConfig({ security: { allowedDomains: [{ protocol: "https" }] } });`,
        `export default defineConfig({ security: { allowedDomains: [{ hostname: "app.example.com" }, { port: "443" }] } });`,
        `export default defineConfig({ security: { allowedDomains: [{ hostname: "" }] } });`,
        `export default defineConfig({ security: { allowedDomains: [{ hostname: undefined, protocol: "https" }] } });`,
        `const security = { allowedDomains: [{}] }; export default defineConfig({ security });`,
      ],
      ASTRO_CONFIG,
    ),
  ],
});

tsx.run("react-effect-discipline: what an effect starts", getRule("react-effect-discipline"), {
  valid: [
    // React's own rules have the setter.
    `useEffect(() => { setTotal(items.length); });`,
    `const onClick = () => { void fetch("/api/ping"); }; useEffect(() => { window.addEventListener("click", onClick); return () => window.removeEventListener("click", onClick); }, []);`,
    `const attach = () => { window.addEventListener("resize", onResize); return () => window.removeEventListener("resize", onResize); }; useEffect(attach, []);`,
    `useEffect(() => { latest.current = onChange; });`,
    `useEffect(attach);`,
    // The newest version of the listener, on every render.
    `useEffect(() => { const gone = () => leave(id); window.addEventListener("signed-out", gone); return () => window.removeEventListener("signed-out", gone); });`,
    `const attach = () => { ref.current = value; }; useEffect(attach);`,
  ],
  invalid: [
    ...[
      `useEffect(() => { window.addEventListener("resize", () => {}); });`,
      `useEffect(() => { window.setInterval(() => {}, 1000); });`,
      `useEffect(() => { store.subscribe(() => {}); });`,
      `useEffect(() => { new WebSocket(url); }, undefined);`,
    ].map((code) => ({ code, errors: [{ messageId: "missingDeps" }, { messageId: "missingCleanup" }] })),
    {
      code: `const attach = () => { window.addEventListener("resize", onResize); }; useEffect(attach);`,
      errors: [{ messageId: "missingCleanup" }, { messageId: "missingDeps" }],
    },
    ...reported("missingDeps", [
      `useEffect(() => { const id = setInterval(tick, 1000); return () => clearInterval(id); });`,
      `useEffect(() => { fetch("/api/users").then(setUsers); });`,
    ]),
    ...reported("missingCleanup", [
      `useLayoutEffect(() => { if (isPicking()) { setTimeout(() => retry(), 250); return; } takeOver(); });`,
      `const attach = () => { window.addEventListener("resize", onResize); }; useEffect(attach, []);`,
      `function attach() { window.addEventListener("resize", onResize); } useEffect(attach, []);`,
      `const onClick = () => { void fetch("/api/ping"); }; useEffect(() => { window.addEventListener("click", onClick); }, []);`,
      `useEffect(() => { const onClick = () => { void fetch("/api/ping"); }; window.addEventListener("click", onClick); }, []);`,
    ]),
    ...reported("fetchInEffect", [
      `const load = () => { fetch("/api/users").then(setUsers); }; useEffect(load, []);`,
      `async function load() { setUsers(await (await fetch("/api/users")).json()); } useEffect(load, [id]);`,
    ]),
  ],
});

tsx.run("react-no-leaked-render: a zero further in", getRule("react-no-leaked-render"), {
  valid: [
    `const a = <div>{prefix + suffix && <span>{prefix}</span>}</div>;`,
    `const a = <div>{limit && <Bar />}</div>;`,
    `const a = <div>{settings.limit && <Bar />}</div>;`,
    `const a = <div>{open ? items.length > 0 && <List /> : null}</div>;`,
    `const a = <div>{(items.length && <List />) || <Empty />}</div>;`,
    `const a = <div>{rows.map((row) => row.tags.length > 0 && <Tag />)}</div>;`,
    `const a = <div>{rows.filter((row) => row.count && row.open).map((row) => <Tag />)}</div>;`,
    `const a = <Table total={open ? rows.length && size : 0} />;`,
  ],
  invalid: reported("leakedZero", [
    `const a = <div>{open ? items.length && <List /> : null}</div>;`,
    `const a = <div>{open ? null : items.length && <List />}</div>;`,
    `const a = <div>{header ?? (items.length && <List />)}</div>;`,
    `const a = <div>{header || (items.length && <List />)}</div>;`,
    `const a = <div>{(items.length && <List />) ?? <Empty />}</div>;`,
    `const a = <div>{open && (items.length && <List />)}</div>;`,
    `const a = <div>{rows.map((row) => row.tags.length && <Tag />)}</div>;`,
    `const a = <div>{rows.map((row) => { return row.tags.length && <Tag />; })}</div>;`,
    `const a = <div>{open ? rows.map((row) => (row.tags.length && <Tag />)) : null}</div>;`,
    `const a = <div>{count + 1 && <Tag />}</div>;`,
    `const a = <div>{used.length + free.length && <Tag />}</div>;`,
    `const a = <Card footer={open ? items.length && <List /> : null} />;`,
  ]),
});

ts.run("no-public-env-secret: more names", getRule("no-public-env-secret"), {
  valid: [
    // Public on purpose, by what their makers say.
    `process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;`,
    `import.meta.env.VITE_STOREFRONT_ACCESS_TOKEN;`,
    `process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;`,
    `process.env.NEXT_PUBLIC_FIREBASE_API_KEY;`,
    `import.meta.env.VITE_GOOGLE_MAPS_API_KEY;`,
    `import.meta.env.VITE_AUTH_TOKEN_TTL;`,
    `import.meta.env.VITE_REFRESH_TOKEN_URL;`,
    `const env = process.env; env.NEXT_PUBLIC_SITE_URL;`,
    `const env = { NEXT_PUBLIC_JWT_SECRET: "x" }; env.NEXT_PUBLIC_JWT_SECRET;`,
  ],
  invalid: reported("publicSecret", [
    ...[
      "AUTH_TOKEN",
      "SENTRY_AUTH_TOKEN",
      "ACCESS_TOKEN",
      "REFRESH_TOKEN",
      "SESSION_TOKEN",
      "BEARER_TOKEN",
      "SIGNING_KEY",
      "ENCRYPTION_KEY",
      "DATABASE_URL",
      "POSTGRES_URL",
      "REDIS_URL",
    ].flatMap((name) => [`process.env.NEXT_PUBLIC_${name};`, `import.meta.env.VITE_${name};`]),
    `const env = process.env; env.NEXT_PUBLIC_JWT_SECRET;`,
    `const env = import.meta.env; const { VITE_JWT_SECRET } = env;`,
  ]),
});

ts.run("no-public-env-secret: Next.js and Astro configs", getRule("no-public-env-secret"), {
  valid: [
    ...silent(
      [
        `export default { env: { SITE_URL: process.env.SITE_URL } };`,
        `export default { env: { HAS_SECRET: String(Boolean(process.env.API_SECRET)) } };`,
        `export default { headers: { env: "x" } };`,
      ],
      NEXT_CONFIG,
    ),
    { code: `export default { env: { API_SECRET: process.env.API_SECRET } };`, filename: "playwright.config.ts" },
    ...silent(
      [
        `import { envField } from "astro/config"; export default { env: { schema: { API_SECRET: envField.string({ context: "server", access: "secret" }) } } };`,
        `import { envField } from "astro/config"; export default { env: { schema: { SITE_NAME: envField.string({ context: "client", access: "public" }) } } };`,
      ],
      ASTRO_CONFIG,
    ),
  ],
  invalid: [
    ...reported(
      "inlinedSecret",
      [
        `export default { env: { API_SECRET: process.env.API_SECRET } };`,
        `const env = { API: process.env.API_SECRET }; const config = { env }; export default config;`,
        `export default { env: { ...process.env } };`,
        `export default { env: { DB: process.env.DATABASE_URL } };`,
      ],
      NEXT_CONFIG,
    ),
    ...reported(
      "publicConfig",
      [
        `import { envField } from "astro/config"; export default { env: { schema: { API_SECRET: envField.string({ context: "client", access: "public" }) } } };`,
        `import { envField as field } from "astro/config"; export default { env: { schema: { AUTH_TOKEN: field.string({ context: "client", access: "public", optional: true }) } } };`,
      ],
      ASTRO_CONFIG,
    ),
  ],
});

const ROUTER = `import { redirect, notFound } from "@tanstack/react-router"; `;
ts.run("throw-route-answers: { throw: false } and catches", getRule("throw-route-answers"), {
  valid: [
    `${ROUTER}export function f() { try { return redirect({ to: "/login", throw: false }); } catch (e) { log(e); } }`,
    `${ROUTER}const opts = { to: "/login", throw: true }; redirect(opts);`,
    `${ROUTER}redirect({ to: "/login", throw: isStrict });`,
  ],
  invalid: [
    {
      code: `${ROUTER}redirect({ to: "/login", throw: false });`,
      output: `${ROUTER}throw redirect({ to: "/login", throw: false });`,
      errors: [{ messageId: "discarded" }],
    },
    // A fix would throw it into the \`catch\`.
    {
      code: `${ROUTER}try { redirect({ to: "/login" }); } catch (e) { log(e); }`,
      output: null,
      errors: [{ messageId: "discarded" }],
    },
    ...reported("caught", [
      `${ROUTER}try { throw redirect({ to: "/login" }); } catch (e) { const later = () => { throw e; }; log(later); }`,
      `${ROUTER}const opts = { to: "/login", throw: true }; try { redirect(opts); } catch (e) { log(e); }`,
    ]),
  ],
});

const QUERY = `import { QueryClient, useQuery, useQueries, queryOptions } from "@tanstack/react-query"; `;
tsx.run("use-tanstack-query-stable-client: who makes one", getRule("use-tanstack-query-stable-client"), {
  valid: [
    `${QUERY}export function App() { const [client] = useState(() => new QueryClient()); return <P client={client} />; }`,
    `${QUERY}export function App() { const [client] = React.useState(() => { return new QueryClient({}); }); return <P client={client} />; }`,
    `${QUERY}export function App() { const reset = () => { console.log(new QueryClient()); }; return <b onClick={reset} />; }`,
    `${QUERY}export function App() { useEffect(() => { client.current = new QueryClient(); }, []); return <b />; }`,
    `${QUERY}export function App() { const ref = useRef(null); if (ref.current === null) ref.current = new QueryClient(); return <P client={ref.current} />; }`,
    `${QUERY}export function App() { const ref = useRef(null); ref.current ??= new QueryClient(); return <P client={ref.current} />; }`,
    `${QUERY}export function createClient() { return new QueryClient(); }`,
    `${QUERY}export default async function Page() { const client = new QueryClient(); return <P client={client} />; }`,
    `import { QueryClient } from "./graphql"; export function App() { return <P client={new QueryClient()} />; }`,
  ],
  invalid: reported("unstableClient", [
    `${QUERY}export function App() { const [client] = useState(new QueryClient()); return <P client={client} />; }`,
    `${QUERY}export function App() { const client = useRef(new QueryClient()); return <P client={client.current} />; }`,
    `${QUERY}export function App({ id }) { const client = useMemo(() => new QueryClient(), [id]); return <P client={client} />; }`,
    `${QUERY}export function useAppQueryClient() { return new QueryClient(); }`,
    `${QUERY}export const useClient = () => new QueryClient();`,
    `${QUERY}export default function () { return <P client={new QueryClient()} />; }`,
    `import * as rq from "@tanstack/react-query"; export function App() { return <P client={new rq.QueryClient()} />; }`,
    `import { QueryClient as Client } from "@tanstack/query-core"; export function App() { return <P client={new Client()} />; }`,
  ]),
});

ts.run("no-tanstack-query-void-query-fn: a way out with nothing", getRule("no-tanstack-query-void-query-fn"), {
  valid: [
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (!id) throw new Error("no id"); return load(id); } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (!id) { return null; } else { return load(id); } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { try { return await load(id); } catch (e) { throw wrap(e); } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { switch (kind) { case "a": return load("a"); case "b": return load("b"); } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { while (true) { const page = await load(); if (page.done) return page; } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { const rows = await load(); rows.forEach((row) => { if (!row) return; fix(row); }); return rows; } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { fail(); } });function fail(): never { throw new Error("x"); }`,
    `${QUERY}useQuery({ queryKey, queryFn: skipToken });`,
    `${QUERY}const load = () => fetchUsers(); useQuery({ queryKey, queryFn: load });`,
    // Another library's option.
    `api.injectEndpoints({ queryFn: async () => { await ping(); } });`,
  ],
  invalid: reported("voidQueryFn", [
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (!id) return undefined; return load(id); } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (!id) return; return load(id); } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (!id) throw new Error("no id"); await load(id); } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { if (id) { return load(id); } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: async () => { try { return await load(id); } catch (e) { log(e); } } });`,
    `${QUERY}useQuery({ queryKey, queryFn: () => void load(id) });`,
    `${QUERY}const load = async () => { await fetchUsers(); }; useQuery({ queryKey, queryFn: load });`,
    `${QUERY}async function load() { await fetchUsers(); } useQuery({ queryKey, queryFn: load });`,
    `${QUERY}const options = { queryKey, queryFn: async () => { await fetchUsers(); } }; useQuery(options);`,
    `${QUERY}useQueries({ queries: [{ queryKey, queryFn: async () => { await fetchUsers(); } }] });`,
    ...[
      "fetchQuery",
      "prefetchQuery",
      "ensureQueryData",
      "fetchInfiniteQuery",
      "prefetchInfiniteQuery",
      "ensureInfiniteQueryData",
    ].map((name) => `context.queryClient.${name}({ queryKey, queryFn: async () => { await fetchUsers(); } });`),
  ]),
});

ts.run("create-route-property-order: whose route", getRule("create-route-property-order"), {
  valid: [
    `import { createRoute } from "@hono/zod-openapi"; createRoute({ headers: {}, params: {} });`,
    `import { createLazyFileRoute } from "@tanstack/react-router"; createLazyFileRoute("/x")({ loader, beforeLoad });`,
    `import { createFileRoute } from "@tanstack/react-router"; const opts = { beforeLoad, loader }; createFileRoute("/x")(opts);`,
  ],
  invalid: reported("outOfOrder", [
    `import * as router from "@tanstack/react-router"; router.createFileRoute("/x")({ loader, beforeLoad });`,
    `import { createFileRoute as route } from "@tanstack/react-router"; route("/x")({ loader, beforeLoad });`,
    `import { createFileRoute } from "@tanstack/react-router"; const opts = { loader, beforeLoad }; createFileRoute("/x")(opts);`,
    `import { createRootRoute } from "@tanstack/router-core"; createRootRoute({ loader, beforeLoad });`,
  ]),
});

ts.run("no-token-in-web-storage: the same token in other words", getRule("no-token-in-web-storage"), {
  valid: [
    `localStorage.setItem("signed-in", String(accessToken !== null));`,
    `localStorage.setItem("signed-in", accessToken ? "yes" : "no");`,
    `const { setItem } = cache; setItem("refresh_token", refreshToken);`,
    `localStorage.setItem("fingerprint", hash(accessToken));`,
    `localStorage.setItem("size", accessToken.length.toString());`,
    `localStorage.setItem("theme", theme.trim());`,
    `const label = token.symbol.toString(); localStorage.setItem("coin", label);`,
  ],
  invalid: reported("tokenInStorage", [
    `const payload = JSON.stringify({ accessToken }); localStorage.setItem("app_state", payload);`,
    `localStorage.setItem("auth", accessToken.trim());`,
    `localStorage.setItem("auth", accessToken.toString());`,
    `localStorage.setItem("auth", btoa(accessToken));`,
    `localStorage.setItem("auth", window.btoa(accessToken));`,
    `localStorage.setItem("auth", encodeURIComponent(accessToken.trim()));`,
    `const { setItem } = localStorage; setItem("refresh_token", refreshToken);`,
    `const { setItem: save } = window.sessionStorage; save("auth", accessToken);`,
  ]),
});

tsx.run("no-raw-html-sinks: JSX above the component", getRule("no-raw-html-sinks"), {
  valid: [{ code: `const row = (text) => <p innerHTML={text} />;`, filename: "components/List.tsx" }],
  invalid: reported(
    "rawHtml",
    [
      `const row = (text) => <p innerHTML={text} />; export default defineComponent({ setup: () => () => row(name) });`,
      `const row = (text) => <p innerHTML={text} />; export default defineNuxtComponent({ setup: () => () => row(name) });`,
    ],
    "components/List.tsx",
  ),
});

ts.run("sveltekit-security: an answer by its name", getRule("sveltekit-security"), {
  valid: silent(
    [
      `import { error } from "$lib/logger"; export const handle = async ({ event, resolve }) => { if (event.url.pathname.startsWith("/admin") && !event.locals.user) error("no user"); return resolve(event); };`,
    ],
    "src/hooks.server.ts",
  ),
  invalid: reported(
    "pathAuth",
    [
      `import { error } from "@sveltejs/kit"; export const handle = async ({ event, resolve }) => { if (event.url.pathname.startsWith("/admin") && !event.locals.user) error(404); return resolve(event); };`,
    ],
    "src/hooks.server.ts",
  ),
});
