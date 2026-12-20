import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

const HTTP = 'import { HttpMiddleware, HttpRouter } from "effect/http";\n';
const BUN = 'import { BunHttpServer } from "@effect/platform-bun";\n';

tester.run("effect-server-security", getRule("effect-server-security"), {
  valid: [
    // An allow-list with credentials sends back only listed origins.
    `${HTTP}export const mw = HttpMiddleware.cors({ allowedOrigins: ["https://app.example.com"], credentials: true });`,
    // No credentials: a wildcard is the documented public-API setting.
    `${HTTP}export const mw = HttpMiddleware.cors({ allowedOrigins: [] });`,
    `${HTTP}export const layer = HttpRouter.cors({ credentials: false });`,
    // A predicate that checks the origin is the caller's allow-list.
    `${HTTP}const allowed = new Set(["https://a.example"]);\nexport const mw = HttpMiddleware.cors({ allowedOrigins: (o) => allowed.has(o), credentials: true });`,
    // Built once at module scope, used by every request.
    `${HTTP}declare const App: any;\nconst { handler } = HttpRouter.toWebHandler(App);\nexport default { fetch: (request: Request) => handler(request) };`,
    // HttpEffect.toWebHandler builds no Layers, so a call per request costs nothing.
    `import { HttpEffect } from "effect/http";\ndeclare const app: any;\nexport default { fetch: (request: Request) => HttpEffect.toWebHandler(app)(request) };`,
    // A factory outside \`fetch\` runs when the caller decides; not flagged.
    `${HTTP}declare const App: any;\nexport const make = () => HttpRouter.toWebHandler(App);`,
    // Any explicit idleTimeout, 0 included, is a written-down choice.
    `${BUN}export const server = BunHttpServer.layer({ port: 3000, idleTimeout: 30 });`,
    `${BUN}export const server = BunHttpServer.layer({ port: 3000, idleTimeout: 0 });`,
    // A spread may carry the key.
    `${BUN}declare const base: { idleTimeout: number };\nexport const server = BunHttpServer.layer({ ...base, port: 3000 });`,
    // Files that never import Effect's HTTP modules are skipped.
    "declare const HttpMiddleware: any;\nexport const mw = HttpMiddleware.cors({ credentials: true });",
    "declare const BunHttpServer: any;\nexport const s = BunHttpServer.layer({ port: 1 });",
  ],
  invalid: [
    {
      code: `${HTTP}export const mw = HttpMiddleware.cors({ credentials: true });`,
      errors: [{ messageId: "corsCredentialsAnyOrigin" }],
    },
    {
      code: `${HTTP}export const mw = HttpMiddleware.cors({ allowedOrigins: [], credentials: true });`,
      errors: [{ messageId: "corsCredentialsAnyOrigin" }],
    },
    {
      code: `${HTTP}export const layer = HttpRouter.cors({ allowedOrigins: ["*"], credentials: true });`,
      errors: [{ messageId: "corsCredentialsAnyOrigin" }],
    },
    {
      code: `${HTTP}export const mw = HttpMiddleware.cors({ allowedOrigins: () => true, credentials: true });`,
      errors: [{ messageId: "corsCredentialsAnyOrigin" }],
    },
    {
      code: `${HTTP}const options = { allowedOrigins: (_origin: string) => true, credentials: true };\nexport const mw = HttpMiddleware.cors(options);`,
      errors: [{ messageId: "corsCredentialsAnyOrigin" }],
    },
    {
      code: `${HTTP}declare const App: any;\nexport default {\n  fetch(request: Request) {\n    return HttpRouter.toWebHandler(App).handler(request);\n  },\n};`,
      errors: [{ messageId: "webHandlerPerRequest" }],
    },
    {
      code: `import { HttpEffect } from "effect/http";\ndeclare const app: any;\ndeclare const AppLayer: any;\nexport default {\n  fetch: async (request: Request) => {\n    const { handler } = HttpEffect.toWebHandlerLayer(app, AppLayer);\n    return handler(request);\n  },\n};`,
      errors: [{ messageId: "webHandlerPerRequest" }],
    },
    {
      code: `${BUN}export const server = BunHttpServer.layer({ port: 3000 });`,
      errors: [{ messageId: "bunIdleTimeout" }],
    },
    {
      code: `import * as BunHttpServer from "@effect/platform-bun/BunHttpServer";\nexport const server = BunHttpServer.make({ port: 3000 });`,
      errors: [{ messageId: "bunIdleTimeout" }],
    },
  ],
});

const UI =
  'import { Schema } from "effect";\nimport { Html } from "effect/ui/html";\ndeclare const h: any;\ndeclare const text: string;\n';

tester.run("effect-ui-security", getRule("effect-ui-security"), {
  valid: [
    // Text children and attribute values are escaped by Effect UI.
    `${UI}export const v = h.p.attr("title", text).children(text);`,
    // Event handlers go through .on(), which never writes markup.
    `${UI}export const v = h.button.on("click", () => ({ _tag: "Clicked" })).children("Go");`,
    // Ordinary properties.
    `${UI}export const v = h.input.prop("value", text).props({ checked: true });`,
    // Only document tags are refused through h.el.
    `${UI}export const v = h.el("dialog", text);`,
    // Secrets kept redacted, and names that only contain a secret word.
    `${UI}export const Model = Schema.Struct({ password: Schema.Redacted(Schema.String), tokenCount: Schema.Number, nextPageToken: Schema.String });`,
    // Files that do not import Effect UI are skipped.
    'declare const el: any;\nexport const v = el.prop("innerHTML", "<b>x</b>");',
  ],
  invalid: [
    {
      code: `${UI}export const v = h.div.prop("innerHTML", text);`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${UI}export const v = h.div.props({ outerHTML: text });`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${UI}export const v = h.iframe.attr("srcdoc", text);`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${UI}export const v = h.iframe.attrs({ srcdoc: text });`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${UI}export const v = h.a.attr("onclick", text);`,
      errors: [{ messageId: "eventAttribute" }],
    },
    {
      code: `${UI}export const v = h.img.attrs({ src: "/a.png", onerror: text });`,
      errors: [{ messageId: "eventAttribute" }],
    },
    {
      code: `${UI}export const v = h.el("script", text);`,
      errors: [{ messageId: "rawElement" }],
    },
    {
      code: `${UI}export const v = h.el("style").children(text);`,
      errors: [{ messageId: "rawElement" }],
    },
    {
      code: `${UI}export const Model = Schema.Struct({ email: Schema.String, newPassword: Schema.String, apiKey: Schema.String });`,
      errors: [{ messageId: "secretNotRedacted" }, { messageId: "secretNotRedacted" }],
    },
  ],
});

const RUN =
  'import { Effect, Layer } from "effect";\nimport { NodeRuntime } from "@effect/platform-node";\ndeclare const Server: any;\n';

tester.run("shutdown-handles-sigterm", getRule("shutdown-handles-sigterm"), {
  valid: [
    `${RUN}Layer.launch(Server).pipe(NodeRuntime.runMain);`,
    `${RUN}NodeRuntime.runMain(Layer.launch(Server));`,
    // A one-shot program that is not a launched Layer.
    `${RUN}Effect.runFork(Effect.log("hello"));`,
    // The file interrupts the fiber on SIGTERM itself, so the finalizers run.
    `${RUN}import { Fiber } from "effect";\nconst fiber = Effect.runFork(Layer.launch(Server));\nprocess.on("SIGTERM", () => Effect.runFork(Fiber.interrupt(fiber)));`,
  ],
  invalid: [
    {
      code: `${RUN}Effect.runFork(Layer.launch(Server));`,
      errors: [{ messageId: "launchWithoutRunMain" }],
    },
    {
      code: `${RUN}Layer.launch(Server).pipe(Effect.runPromise);`,
      errors: [{ messageId: "launchWithoutRunMain" }],
    },
    {
      code: `${RUN}const main = Layer.launch(Server);\nvoid Effect.runPromise(main);`,
      errors: [{ messageId: "launchWithoutRunMain" }],
    },
  ],
});

const COOKIES =
  'import { Cookies, HttpServerResponse } from "effect/http";\ndeclare const token: string;\ndeclare const cookies: any;\ndeclare const cookie: any;\n';

tester.run("require-secure-cookie-flags", getRule("require-secure-cookie-flags"), {
  valid: [
    `${COOKIES}export const c = Cookies.makeCookie("sid", token, { httpOnly: true, secure: true, sameSite: "lax" });`,
    `${COOKIES}export const r = HttpServerResponse.setCookieUnsafe("sid", token, { httpOnly: true, secure: true, sameSite: "strict" });`,
    `${COOKIES}export const r = HttpServerResponse.setCookies([["sid", token, { httpOnly: true, secure: true, sameSite: "lax" }]]);`,
    // A finished Cookie carries its flags from makeCookie; setCookie only stores it.
    `${COOKIES}export const next = Cookies.setCookie(cookies, cookie);`,
    `${COOKIES}export const next = Cookies.setCookie(cookie)(cookies);`,
  ],
  invalid: [
    {
      code: `${COOKIES}export const c = Cookies.makeCookie("sid", token);`,
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: `${COOKIES}export const c = Cookies.makeCookieUnsafe("sid", token, { httpOnly: true });`,
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: `${COOKIES}export const r = HttpServerResponse.setCookieUnsafe("sid", token);`,
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: `${COOKIES}export const r = HttpServerResponse.setCookies([["sid", token, { secure: true }]]);`,
      errors: [{ messageId: "missingFlags" }],
    },
    {
      code: `${COOKIES}export const r = Cookies.set(cookies, "sid", token);`,
      errors: [{ messageId: "missingFlags" }],
    },
  ],
});

const DEVTOOLS = 'import { DevTools } from "@effect/ui-devtools";\nimport { Layer } from "effect";\n';

// Effect's DevTools docs: provide `DevTools.layer` only in development, by flag or from a dev-only entry.
tester.run("effect-ui-security", getRule("effect-ui-security"), {
  valid: [
    `${DEVTOOLS}export const Tools = import.meta.env.DEV ? DevTools.layer({ position: "BottomRight" }) : Layer.empty;`,
    `${DEVTOOLS}export const Tools = process.env.NODE_ENV === "production" ? Layer.empty : DevTools.layer();`,
    `${DEVTOOLS}let tools = Layer.empty;\nif (import.meta.env.DEV) tools = DevTools.layer();`,
    { code: `${DEVTOOLS}export const Tools = DevTools.layer();`, filename: "src/main.dev.ts" },
    // Another library's DevTools.
    'import { DevTools } from "./debug.ts";\nexport const Tools = DevTools.layer();',
  ],
  invalid: [
    {
      code: `${DEVTOOLS}export const Main = App.pipe(Layer.provide(DevTools.layer({ position: "BottomRight" })));`,
      errors: [{ messageId: "devtoolsInProduction", data: { name: "DevTools.layer" } }],
    },
    {
      code: 'import { DevToolsServer } from "@effect/ui-devtools/node";\nexport const Server = DevToolsServer.layer({ dispatch: true });',
      errors: [{ messageId: "devtoolsInProduction", data: { name: "DevToolsServer.layer" } }],
    },
    {
      code: 'import * as Headless from "@effect/ui-devtools/DevToolsHeadless";\nexport const Logs = Headless.layerWebSocket();',
      errors: [{ messageId: "devtoolsInProduction", data: { name: "Headless.layerWebSocket" } }],
    },
  ],
});
