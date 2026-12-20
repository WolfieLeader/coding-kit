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
