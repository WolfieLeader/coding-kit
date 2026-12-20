import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "ts",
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

const MIDDLEWARE = "/repo/src/middleware.ts";
const CONFIG = "/repo/astro.config.mjs";

tsTester.run("astro-security", getRule("astro-security"), {
  valid: [
    // A router-free middleware that loads the user and lets each page decide.
    {
      code: 'import { defineMiddleware } from "astro:middleware";\nexport const onRequest = defineMiddleware(async (context, next) => {\n  context.locals.user = await readSession(context.cookies);\n  return next();\n});',
      filename: MIDDLEWARE,
    },
    // A path match with no access decision: an i18n redirect.
    {
      code: 'import { defineMiddleware } from "astro:middleware";\nexport const onRequest = defineMiddleware((context, next) => {\n  if (context.url.pathname === "/") return context.redirect("/en");\n  return next();\n});',
      filename: MIDDLEWARE,
    },
    // An allowlist of public paths fails closed.
    {
      code: "export function onRequest(context, next) {\n  if (PUBLIC_PATHS.has(context.url.pathname)) return next();\n  return next();\n}",
      filename: MIDDLEWARE,
    },
    // Shapes from public Astro middleware that match a path without letting anyone in.
    // A signed-in user on the sign-in page is sent on.
    {
      code: 'export function onRequest(context, next) {\n  if (context.locals.user && context.url.pathname === "/login") return context.redirect("/dashboard");\n  return next();\n}',
      filename: MIDDLEWARE,
    },
    // Access is already denied; the path only picks JSON or a redirect.
    {
      code: 'export function onRequest(context, next) {\n  const deny = () => {\n    if (context.url.pathname.startsWith("/api/")) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });\n    return context.redirect("/login");\n  };\n  return context.locals.user ? next() : deny();\n}',
      filename: MIDDLEWARE,
    },
    // Exempting a path fails closed: an encoded `/health` still needs a user.
    {
      code: 'export function onRequest(context, next) {\n  if (context.url.pathname !== "/health" && !context.locals.user) return context.redirect("/login");\n  if (!PUBLIC.has(context.url.pathname) && !context.locals.session) return context.redirect("/login");\n  return next();\n}',
      filename: MIDDLEWARE,
    },
    // Words such as "auth" or "tokens" in a docs redirect or a header name.
    {
      code: 'export function onRequest(context, next) {\n  if (context.url.pathname.startsWith("/docs/use-cases/")) return context.redirect("/docs/workflows/implementing-auth", 301);\n  if (context.url.pathname === "/") return new Response(home, { headers: { "x-markdown-tokens": count(home) } });\n  return next();\n}',
      filename: MIDDLEWARE,
    },
    // A signed-out visitor on the home page goes on; a signed-in one is sent to the dashboard.
    {
      code: 'export async function onRequest(context, next) {\n  const user = await getUser(context.cookies);\n  if (context.url.pathname === "/") {\n    if (!user) return next();\n    return context.redirect("/dashboard");\n  }\n  return next();\n}',
      filename: MIDDLEWARE,
    },
    // The sign-in and sign-out pages guard nothing.
    {
      code: 'export function onRequest(context, next) {\n  if (context.url.pathname === "/sign-out" && !context.locals.user) return context.redirect("/");\n  return next();\n}',
      filename: MIDDLEWARE,
    },
    // Outside middleware, a page may branch on its own path.
    {
      code: 'export function navClass(url: URL, user: User) {\n  if (url.pathname.startsWith("/admin") && user.isAdmin) return "admin";\n  return "";\n}',
      filename: "/repo/src/lib/nav.ts",
    },
    {
      code: 'import { defineConfig } from "astro/config";\nexport default defineConfig({ output: "server", security: { checkOrigin: true, allowedDomains: [{ hostname: "**.example.com", protocol: "https" }] } });',
      filename: CONFIG,
    },
    // `checkOrigin` outside an Astro config is someone else's option.
    {
      code: "export const options = { security: { checkOrigin: false } };",
      filename: "/repo/src/lib/client.ts",
    },
  ],
  invalid: [
    {
      code: 'import { defineMiddleware } from "astro:middleware";\nexport const onRequest = defineMiddleware(async (context, next) => {\n  if (context.url.pathname.startsWith("/admin")) {\n    const session = await getSession(context.cookies);\n    if (!session) return context.redirect("/login");\n  }\n  return next();\n});',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    {
      code: 'import { defineMiddleware as mw } from "astro:middleware";\nconst PROTECTED = ["/dashboard", "/settings"];\nexport const auth = mw(({ url, locals, redirect }, next) => {\n  const { pathname } = url;\n  if (PROTECTED.some((path) => pathname.startsWith(path)) && !locals.user) return redirect("/signin");\n  return next();\n});',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    {
      code: 'export async function onRequest(context, next) {\n  if (context.url.pathname === "/admin" && !context.locals.isAdmin) {\n    return new Response("Forbidden", { status: 403 });\n  }\n  return next();\n}',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    {
      code: 'export const onRequest = async (context, next) => (/^\\/account/.test(context.url.pathname) && !context.locals.user ? context.redirect("/login") : next());',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    {
      code: 'export function onRequest(context, next) {\n  if (context.url.pathname.startsWith("/admin") && !context.locals.isSignedIn) {\n    return context.redirect(`/sign-in?next=${context.url.pathname}`);\n  }\n  return next();\n}',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    // A missing user sent home, not to a sign-in page.
    {
      code: 'export async function onRequest(context, next) {\n  if (context.url.pathname === "/protected") {\n    const { data } = await supabase.auth.getUser();\n    if (!data.user) return context.redirect("/");\n  }\n  return next();\n}',
      filename: MIDDLEWARE,
      errors: [{ messageId: "pathnameAuth" }],
    },
    {
      code: 'import { defineConfig } from "astro/config";\nexport default defineConfig({ output: "server", security: { checkOrigin: false } });',
      filename: CONFIG,
      errors: [{ messageId: "checkOriginOff" }],
    },
    {
      code: "const trustProxy = false;\nexport default { security: { checkOrigin: trustProxy, allowedDomains: [{}] } };",
      filename: "/repo/astro.config.ts",
      errors: [{ messageId: "checkOriginOff" }, { messageId: "anyForwardedHost" }],
    },
  ],
});
