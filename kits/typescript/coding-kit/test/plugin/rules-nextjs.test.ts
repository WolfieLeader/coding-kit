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

const NAV =
  'import { forbidden, notFound, permanentRedirect, redirect, unauthorized, unstable_rethrow } from "next/navigation";';

// Next's `redirect`, `permanentRedirect`, `notFound`, `forbidden` and `unauthorized` return `never`: they throw.
tsTester.run("throw-route-answers (Next.js)", getRule("throw-route-answers"), {
  valid: [
    // A bare call is how Next is used: it throws by itself.
    `${NAV} async function action() { redirect("/login"); }`,
    { code: `${NAV} function page() { notFound(); }`, options: [{ requireThrow: true }] },
    // Called after the try, as the docs say.
    `${NAV} async function action() { try { await save(); } catch (error) { log(error); } redirect("/done"); }`,
    // The catch hands Next's errors back first.
    `${NAV} async function action() { try { redirect("/x"); } catch (error) { unstable_rethrow(error); log(error); } }`,
    `${NAV} async function action() { try { notFound(); } catch (error) { if (isNextError(error)) throw error; log(error); } }`,
    `${NAV} async function action() { try { forbidden(); } finally { done(); } }`,
    // A callback runs later or elsewhere; the try does not lexically hold the call.
    `${NAV} async function action() { try { await run(() => redirect("/x")); } catch (error) { log(error); } }`,
    // TanStack's redirect returns a value: returning it from a try is not caught.
    'import { redirect } from "@tanstack/react-router"; function load() { try { return redirect({ to: "/login" }); } catch (error) { log(error); } }',
    'import { redirect } from "@tanstack/react-router"; function load() { try { throw redirect({ to: "/login" }); } catch (error) { if (isRedirect(error)) throw error; } }',
    // Not Next's function.
    "async function action() { try { redirect('/x'); } catch { return null; } }",
  ],
  invalid: [
    {
      code: `${NAV} async function action() { try { await save(); redirect("/done"); } catch (error) { console.error(error); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { forbidden(); } catch { return null; } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { if (!user) unauthorized(); } catch (error) { return { error }; } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: 'import * as nav from "next/navigation"; async function action() { try { nav.permanentRedirect("/x"); } catch (error) { log(error); } }',
      errors: [{ messageId: "caught" }],
    },
    {
      // Rethrowing a different value still swallows the redirect.
      code: `${NAV} async function page() { try { notFound(); } catch (error) { throw new Error("failed", { cause: error }); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { permanentRedirect("/new"); } catch (error) { log(error); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: 'import { redirect } from "@tanstack/react-router"; function load() { try { throw redirect({ to: "/login" }); } catch (error) { log(error); } }',
      errors: [{ messageId: "caught" }],
    },
  ],
});

tsTester.run("safe-redirect (Next.js)", getRule("safe-redirect"), {
  valid: [
    `${NAV} redirect("/login");`,
    `${NAV} permanentRedirect(\`/orders/\${id}\`);`,
    `${NAV} redirect(safeRedirect(next));`,
    // A local function named redirect is not Next's.
    "function redirect(url: string) { return url; } redirect(next);",
  ],
  invalid: [
    {
      code: `${NAV} export default async function Page({ searchParams }) { const { next } = await searchParams; redirect(next); }`,
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'import { permanentRedirect as moved } from "next/navigation"; moved(redirectTo);',
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: `${NAV} redirect("//evil.example");`,
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'import * as nav from "next/navigation"; nav.redirect(formData.get("next"));',
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

tsTester.run("require-server-input-validation", getRule("require-server-input-validation"), {
  valid: [
    '"use server"; export async function save(form: FormData | undefined, ids: readonly unknown[]) { await store(form, ids); }',
    '"use server"; export async function save(input: unknown) { return parse(input); }',
    '"use server"; export async function save(formData: FormData) { return formData.get("name"); }',
    '"use server"; export async function save(_state: unknown, formData: FormData) {}',
    '"use server"; export async function save(id: unknown, formData?: FormData) {}',
    '"use server"; export async function save(...args: unknown[]) {}',
    '"use server"; export async function refresh() {}',
    '"use server"; export type Result = { ok: boolean };',
    // Not exported: not an action.
    '"use server"; async function helper(id: string) {} export async function save(input: unknown) {}',
    '"use server"; async function save(input: unknown) {} export { save };',
    // A re-export from another module is checked in that module.
    '"use server"; export { save } from "./actions";',
    // No directive: an ordinary module.
    "export async function save(id: string) {}",
    // A directive that is not the first statement is a string.
    'import x from "x"; "use server"; export async function save(id: string) {}',
    // An inline action that validates its input.
    'export default function Page() { async function save(formData: FormData) { "use server"; } return <form action={save} />; }',
    // Other directives.
    '"use client"; export function Button({ label }: { label: string }) { return <button>{label}</button>; }',
    'async function cached(id: string) { "use cache"; return id; }',
  ],
  invalid: [
    {
      // Next's own example: `db.user.create({ data })` stores any field the caller sends.
      code: '"use server"; export async function createUser(data: { name: string; email: string }) { await db.user.create({ data }); }',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function updateUser(userId: string, formData: FormData) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(prevState: State, formData: FormData) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export const remove = async (id: number) => {};',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export default async function (input: any) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save({ id }: { id: string }) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(limit: number = 10) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(...ids: string[]) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export const save = async function (input: Input) {};',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; async function save(id: string) {} export { save };',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; const remove = async (id: number) => {}; export { remove as destroy };',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; async function save(input: Input) {} export default save;',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(id: string) {} export { save as alias };',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: 'export default function Page() { async function remove(id: string) { "use server"; await db.delete(id); } return <form action={remove.bind(null, "1")} />; }',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: 'export default function Page() { return <form action={async (formData: FormData, extra: Extra) => { "use server"; }} />; }',
      errors: [{ messageId: "typedInput" }],
    },
  ],
});

tsTester.run("no-public-env-secret", getRule("no-public-env-secret"), {
  valid: [
    "const url = process.env.NEXT_PUBLIC_API_URL;",
    "const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;",
    "const secret = process.env.STRIPE_SECRET_KEY;",
    "const flag = import.meta.env.VITE_SENTRY_DSN;",
    "const { NEXT_PUBLIC_SITE_URL } = process.env;",
    "const value = env.NEXT_PUBLIC_CLIENT_SECRET;",
  ],
  invalid: [
    {
      code: "const key = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: 'const key = process.env["NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"];',
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const pw = import.meta.env.VITE_ADMIN_PASSWORD;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const pem = import.meta.env.PUBLIC_SIGNING_PRIVATE_KEY;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const { NEXT_PUBLIC_JWT_SECRET: secret } = process.env;",
      errors: [{ messageId: "publicSecret" }],
    },
  ],
});

const HEADERS = 'import { cookies, draftMode, headers } from "next/headers";';
const SERVER = 'import { connection, NextResponse } from "next/server";';
const PAGE = "app/products/page.tsx";
const CONFIG = "next.config.ts";

tsTester.run("nextjs-security", getRule("nextjs-security"), {
  valid: [
    // Request APIs outside any cached scope.
    `${HEADERS} export default async function Page() { const theme = (await cookies()).get("theme"); return theme; }`,
    // Read outside, pass the value in: the documented fix.
    `${HEADERS} async function greet(loggedIn: boolean) { "use cache"; return loggedIn; } export async function Page() { return greet((await cookies()).has("token")); }`,
    // `'use cache: private'` may read cookies, headers and searchParams.
    `${HEADERS} async function recs() { "use cache: private"; return (await cookies()).get("session"); }`,
    `${HEADERS} async function recs() { "use cache: private"; return (await headers()).get("accept-language"); }`,
    {
      code: 'export default async function Page({ searchParams }: Props) { "use cache: private"; return (await searchParams).q; }',
      filename: PAGE,
    },
    // `draftMode().isEnabled` is allowed in a cached scope.
    `${HEADERS} async function posts() { "use cache"; const { isEnabled } = await draftMode(); return isEnabled; }`,
    // A Server Action defined inside a cached component runs per request.
    `${HEADERS} async function Form() { "use cache"; async function save() { "use server"; (await cookies()).set("a", "b"); } return save; }`,
    // Not Next's `cookies`.
    'import { cookies } from "./session"; async function load() { "use cache"; return cookies(); }',
    'async function load(headers: () => Headers) { "use cache"; return headers(); }',
    // A directive must open the body.
    `${HEADERS} async function load() { await setup(); "use cache"; return cookies(); }`,
    // `searchParams` outside a page's segment function, or in a page that is not cached.
    { code: 'async function List({ searchParams }: Props) { "use cache"; return searchParams.q; }', filename: PAGE },
    {
      code: "export default async function Page({ searchParams }: Props) { return (await searchParams).q; }",
      filename: PAGE,
    },
    {
      code: 'export default async function Page({ searchParams }: Props) { "use cache"; return searchParams; }',
      filename: "components/list.tsx",
    },
    {
      code: '"use cache"; export default async function Page(props: Props) { return list.map((props) => props.searchParams); }',
      filename: PAGE,
    },
    // Forwarding headers upstream is the documented pattern.
    `${SERVER} export function proxy(request: Request) { return NextResponse.next({ request: { headers: new Headers(request.headers) } }); }`,
    `${SERVER} export function proxy() { const res = NextResponse.next(); res.headers.set("x-frame-options", "DENY"); return res; }`,
    'import { NextResponse } from "./next-shim"; export function proxy(h: Headers) { return NextResponse.next({ headers: h }); }',
    `${SERVER} export function proxy(h: Headers) { return NextResponse.json({ headers: h }); }`,
    // The Node.js runtime, or a `runtime` that is not the segment export.
    'export const runtime = "nodejs";',
    'const runtime = "edge"; export const label = runtime;',
    'export const config = { runtime: "edge" };',
    // next.config.* literals that are safe or not static.
    {
      code: 'export default { experimental: { serverActions: { allowedOrigins: ["my-proxy.com", "*.my-proxy.com"] } } };',
      filename: CONFIG,
    },
    {
      code: "export default { experimental: { exposeTestingApiInProductionBuild: process.env.EXPOSE_TESTING_API === '1' } };",
      filename: CONFIG,
    },
    { code: "export default { images: { dangerouslyAllowSVG: true } };", filename: CONFIG },
    {
      code: 'export default { images: { dangerouslyAllowSVG: true, contentDispositionType: "attachment" } };',
      filename: CONFIG,
    },
    {
      code: 'export default { images: { dangerouslyAllowSVG: false, contentDispositionType: "inline" } };',
      filename: CONFIG,
    },
    // The default policy still sandboxes an SVG opened inline.
    {
      code: 'export default { images: { dangerouslyAllowSVG: true, contentDispositionType: "inline" } };',
      filename: CONFIG,
    },
    {
      code: "export default { images: { dangerouslyAllowSVG: true, contentDispositionType: \"inline\", contentSecurityPolicy: \"default-src 'self'; script-src 'none'; sandbox;\" } };",
      filename: CONFIG,
    },
    // Outside next.config.*, the same keys belong to something else.
    { code: 'export const opts = { serverActions: { allowedOrigins: ["null"] } };', filename: "src/opts.ts" },
    { code: "export const flags = { exposeTestingApiInProductionBuild: true };", filename: "src/flags.ts" },
  ],
  invalid: [
    {
      // Next's own example in the `next-request-in-use-cache` message.
      code: `${HEADERS} async function getGreeting() { "use cache"; const isLoggedIn = (await cookies()).has("token"); return isLoggedIn; }`,
      errors: [{ messageId: "requestApiInCache", data: { name: "cookies", directive: "use cache" } }],
    },
    {
      code: `${HEADERS} export const load = async () => { "use cache: remote"; return (await headers()).get("x-id"); };`,
      errors: [{ messageId: "requestApiInCache", data: { name: "headers", directive: "use cache: remote" } }],
    },
    {
      code: `${SERVER} async function stats() { "use cache"; await connection(); return 1; }`,
      errors: [{ messageId: "requestApiInCache", data: { name: "connection", directive: "use cache" } }],
    },
    {
      // `connection()` throws in a private cache too.
      code: `${SERVER} async function stats() { "use cache: private"; await connection(); return 1; }`,
      errors: [{ messageId: "requestApiInCache", data: { name: "connection", directive: "use cache: private" } }],
    },
    {
      // A file-level directive caches every export, and the helpers they call.
      code: `"use cache"; ${HEADERS} function theme() { return cookies(); } export async function load() { return theme(); }`,
      errors: [{ messageId: "requestApiInCache" }],
    },
    {
      // A callback inside the cached function still runs in its scope.
      code: `${HEADERS} async function load(ids: string[]) { "use cache"; return Promise.all(ids.map(async () => (await headers()).get("x"))); }`,
      errors: [{ messageId: "requestApiInCache" }],
    },
    {
      code: 'import { cookies as readCookies } from "next/headers"; async function load() { "use cache"; return readCookies(); }',
      errors: [{ messageId: "requestApiInCache", data: { name: "cookies", directive: "use cache" } }],
    },
    {
      code: 'import * as nh from "next/headers"; async function load() { "use cache"; return nh.headers(); }',
      errors: [{ messageId: "requestApiInCache", data: { name: "headers", directive: "use cache" } }],
    },
    {
      code: 'export default async function Page({ searchParams }: Props) { "use cache"; const { q } = await searchParams; return q; }',
      filename: PAGE,
      errors: [{ messageId: "searchParamsInCache" }],
    },
    {
      code: '"use cache"; export default async function Page(props: Props) { return (await props.searchParams).q; }',
      filename: "app/page.tsx",
      errors: [{ messageId: "searchParamsInCache" }],
    },
    {
      code: 'export async function generateMetadata({ searchParams }: Props) { "use cache"; return { title: (await searchParams).q }; }',
      filename: PAGE,
      errors: [{ messageId: "searchParamsInCache" }],
    },
    {
      // The docs' "DO NOT forward headers like this".
      code: `${SERVER} async function proxy(request: Request) { const headers = await injectAuth(request.headers); return NextResponse.next({ headers }); }`,
      errors: [{ messageId: "responseHeaders" }],
    },
    {
      code: 'import { NextResponse as Res } from "next/server"; export function proxy(request: Request) { const init = { headers: request.headers }; return Res.next(init); }',
      errors: [{ messageId: "responseHeaders" }],
    },
    {
      code: 'import * as server from "next/server"; export function proxy(request: Request) { return server.NextResponse.next({ status: 200, headers: request.headers }); }',
      errors: [{ messageId: "responseHeaders" }],
    },
    { code: 'export const runtime = "edge";', errors: [{ messageId: "edgeRuntime" }] },
    { code: "export const runtime = 'experimental-edge';", errors: [{ messageId: "edgeRuntime" }] },
    {
      code: 'export default { experimental: { serverActions: { allowedOrigins: ["app.example.com", "null"] } } };',
      filename: CONFIG,
      errors: [{ messageId: "nullOrigin" }],
    },
    {
      code: 'const origins = ["null"]; module.exports = { experimental: { serverActions: { allowedOrigins: origins } } };',
      filename: "next.config.js",
      errors: [{ messageId: "nullOrigin" }],
    },
    {
      code: "const nextConfig = { experimental: { exposeTestingApiInProductionBuild: true } }; export default nextConfig;",
      filename: "apps/web/next.config.mjs",
      errors: [{ messageId: "testingApiInProduction" }],
    },
    {
      code: 'const csp = "default-src \'self\'"; export default withAnalyzer({ images: { dangerouslyAllowSVG: true, contentDispositionType: "inline", contentSecurityPolicy: csp } });',
      filename: CONFIG,
      errors: [{ messageId: "inlineSvg" }],
    },
  ],
});
