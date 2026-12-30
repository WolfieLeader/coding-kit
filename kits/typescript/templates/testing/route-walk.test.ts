import { describe, expect, it } from "vitest";

import { walkRoutes } from "./route-walk.ts";

// #region The part of Hono 5 that the walk uses. Hono isn't installed here.
interface Context {
  readonly req: { raw: Request };
}
type Next = () => Promise<void>;
type Handler = (c: Context, next: Next) => Response | undefined | Promise<Response | undefined>;

class Hono {
  readonly routes: { readonly method: string; readonly path: string; readonly handler: Handler }[] = [];

  on(method: string, path: string, ...handlers: readonly Handler[]): this {
    for (const handler of handlers)
      this.routes.push({ method, path: path.startsWith("/") ? path : `/${path}`, handler });
    return this;
  }
  use = (path: string, ...handlers: readonly Handler[]): this => this.on("ALL", path, ...handlers);
  all = this.use;
  get = (path: string, ...handlers: readonly Handler[]): this => this.on("GET", path, ...handlers);
  post = (path: string, ...handlers: readonly Handler[]): this => this.on("POST", path, ...handlers);

  fetch = async (request: Request): Promise<Response> => {
    const matches = ({ method, path }: { readonly method: string; readonly path: string }): boolean =>
      (method === "ALL" || method === request.method) &&
      new URLPattern({ pathname: path.replaceAll(/\{((?:\{\d+\}|[^{}])+)\}/g, "($1)") }).test(request.url);
    const handlers = this.routes.filter(matches).map((route) => route.handler);
    const c = { req: { raw: request } };
    const run = async (i: number): Promise<Response> => {
      let after: Response | undefined;
      const answer = await handlers[i]?.(c, async () => {
        after = await run(i + 1);
      });
      return answer ?? after ?? new Response("404 Not Found", { status: 404 });
    };
    return run(0);
  };
}

const FORM = /^\b(?:application\/x-www-form-urlencoded|multipart\/form-data|text\/(?:plain|ping))\b/i;

const csrf =
  (): Handler =>
  async ({ req }, next) => {
    const { headers, method } = req.raw;
    const isForm = !/^(?:GET|HEAD|OPTIONS)$/.test(method) && FORM.test(headers.get("content-type") ?? "text/plain");
    if (isForm && headers.get("sec-fetch-site") !== "same-origin") return new Response("Forbidden", { status: 403 });
    await next();
    return undefined;
  };

const bodyLimit =
  ({ maxSize }: { readonly maxSize: number }): Handler =>
  async ({ req }, next) => {
    let size = 0;
    const body: AsyncIterable<Uint8Array> = req.raw.body ?? new Blob().stream();
    for await (const chunk of body) {
      size += chunk.length;
      if (size > maxSize) return new Response("Payload Too Large", { status: 413 });
    }
    await next();
    return undefined;
  };

const mount =
  (serve: (request: Request) => Response | Promise<Response>): Handler =>
  async ({ req }) =>
    serve(req.raw);
// #endregion

const session: Handler = async ({ req }, next) => {
  if (req.raw.headers.get("cookie") !== "session=test") return new Response(null, { status: 401 });
  await next();
  return undefined;
};
const signIn = (): Record<string, string> => ({ cookie: "session=test" });
const limit = bodyLimit({ maxSize: 1024 * 1024 });

const ok = (): Response => new Response(null, { status: 204 });
const notFound = (): Response => new Response("no such order", { status: 404 });
const readsAll: Handler = async ({ req }) => new Response(String((await req.raw.text()).length));

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};
const page =
  (headers: Readonly<Record<string, string>> = {}) =>
  (): Response =>
    new Response("<p>Orders</p>", { headers: { ...PAGE_HEADERS, ...headers } });

const PUBLIC = { "GET /healthz": "the load balancer has no session" };

/** Holds on every row. Each case adds one route to it. */
function goodApp(): Hono {
  const app = new Hono();
  app.use("*", async (_c, next) => {
    await next();
    return undefined;
  });
  app.get("/healthz", ok);
  app.use("/api/*", csrf(), session, limit);
  app.get("/api/orders/:id{[0-9]+}", notFound);
  app.post("/api/orders", readsAll);
  app.get("/api/home", page());
  return app;
}

async function walk(
  add: (app: Hono) => unknown,
  publicRoutes: Readonly<Record<string, string>> = PUBLIC,
): Promise<string[]> {
  const app = goodApp();
  add(app);
  return walkRoutes(app, signIn, publicRoutes);
}

describe("walkRoutes", () => {
  it.each<{
    readonly name: string;
    readonly add: (app: Hono) => unknown;
    readonly publicRoutes?: Record<string, string>;
  }>([
    { name: "a service that holds", add: () => undefined },
    { name: "a parameter with a regex", add: (app) => app.get("/bills/:id{[0-9]+}", session, ok) },
    {
      name: "a write that never reads its body",
      add: (app) => app.post("/logout", csrf(), session, ok),
    },
    {
      name: "a write that takes only JSON",
      add: (app) =>
        app.post(
          "/json",
          session,
          async ({ req }, next) => {
            if (req.raw.headers.get("content-type") !== "application/json") return new Response(null, { status: 415 });
            await next();
            return undefined;
          },
          limit,
          ok,
        ),
    },
    {
      name: "a PUT, which a browser sends to another site only after asking",
      add: (app) => app.on("PUT", "/orders/:id", session, limit, ok),
    },
    {
      name: "a private cache",
      add: (app) =>
        app.get("/api/me", () => new Response("{}", { headers: { "cache-control": "private, max-age=60" } })),
    },
    ...[
      "max-age=0, must-revalidate",
      "max-age=60, no-store",
      "Private, max-age=60",
      "no-cache, max-age=60",
      "max-age=60, s-maxage=0",
      "public, s-maxage=0",
    ].map((value) => ({
      name: `a cache-control of ${value}`,
      add: (app: Hono) => app.get("/api/me", () => new Response("{}", { headers: { "cache-control": value } })),
    })),
    ...[
      "default-src 'self'; frame-ancestors",
      "default-src 'self'; frame-ancestors 'self' https://*.example.com",
      "default-src 'self'; frame-ancestors 'none'; frame-ancestors *",
      // The browser holds the page to both, and the second lets nobody frame it.
      "default-src 'self'; frame-ancestors *, frame-ancestors 'none'",
    ].map((policy) => ({
      name: `a policy that says who may frame the page: ${policy}`,
      add: (app: Hono) => app.get("/api/me", page({ "content-security-policy": policy })),
    })),
    {
      name: "X-Frame-Options in place of frame-ancestors",
      add: (app) =>
        app.get("/api/me", page({ "content-security-policy": "default-src 'self'", "x-frame-options": "DENY" })),
    },
    ...[
      "script-src 'nonce-abc' 'strict-dynamic'; frame-ancestors 'none'",
      // Styles are something else, and WebAssembly has a word of its own.
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      "default-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
      // With any of these three a browser ignores 'unsafe-inline', which is there for old ones.
      "script-src 'nonce-abc' 'unsafe-inline'; frame-ancestors 'none'",
      "script-src 'unsafe-inline' 'sha256-n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='; frame-ancestors 'none'",
      "script-src 'strict-dynamic' 'unsafe-inline' https:; frame-ancestors 'none'",
      "default-src 'nonce-abc' 'unsafe-inline'; frame-ancestors 'none'",
      // A browser holds a page to each policy that it gets.
      "script-src 'self' 'unsafe-inline'; frame-ancestors 'none', script-src 'self'",
    ].map((policy) => ({
      name: `a policy that holds scripts: ${policy}`,
      add: (app: Hono) => app.get("/api/me", page({ "content-security-policy": policy })),
    })),
    {
      name: "a redirect with a body",
      add: (app) =>
        app.get(
          "/api/old",
          () =>
            new Response("<a>", {
              status: 302,
              headers: { location: "/", "content-type": "text/html" },
            }),
        ),
    },
    {
      name: "a mounted app behind the session",
      add: (app) => app.use("/api/legacy/*", mount(notFound)),
    },
    {
      name: "a public page for every path, which answers /debug too",
      add: (app) =>
        app.get("*", ({ req }) => new Response(`<p>${new URL(req.raw.url).pathname}</p>`, { headers: PAGE_HEADERS })),
      publicRoutes: { ...PUBLIC, "GET /*": "the app's shell" },
    },
  ])("is silent on $name", async ({ add, publicRoutes }) => {
    expect(await walk(add, publicRoutes)).toStrictEqual([]);
  });

  it("is silent on a max-age with a bearer token, which a shared cache leaves alone", async () => {
    const answer: Handler = ({ req }) =>
      req.raw.headers.has("authorization")
        ? new Response("{}", { headers: { "cache-control": "max-age=60" } })
        : new Response(null, { status: 401 });
    const app = new Hono().get("/me", answer);
    expect(await walkRoutes(app, () => ({ authorization: "Bearer test" }), {})).toStrictEqual([]);
  });

  it("is silent on writes with a bearer token, which a browser never adds by itself", async () => {
    const bearer: Handler = async ({ req }, next) => {
      if (req.raw.headers.get("authorization") !== "Bearer test") return new Response(null, { status: 401 });
      await next();
      return undefined;
    };
    const app = new Hono().post("/orders", bearer, limit, ok);
    expect(await walkRoutes(app, () => ({ authorization: "Bearer test" }), {})).toStrictEqual([]);
  });

  const others =
    (origin: string): Handler =>
    async ({ req }, next) => {
      if (req.raw.method !== "OPTIONS") {
        await next();
        return undefined;
      }
      return new Response(null, {
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "PUT, POST",
        },
      });
    };

  it("is silent on CORS for one other site", async () => {
    expect(
      await walk(
        (app) => app.on("OPTIONS", "/open", others("https://app.example")).post("/open", csrf(), session, limit, ok),
        {
          ...PUBLIC,
          "OPTIONS /open": "a browser asks with no session",
        },
      ),
    ).toStrictEqual([]);
  });

  it.each<{
    readonly name: string;
    readonly add: (app: Hono) => unknown;
    readonly publicRoutes?: Record<string, string>;
    readonly problem: string;
  }>([
    {
      name: "a route with no session check",
      add: (app) => app.get("/orders", ok),
      problem: "GET /orders: answers 204 without a session",
    },
    {
      name: "a 404 for the example value",
      add: (app) => app.get("/orders/:id", notFound),
      problem: "GET /orders/:id: answers 404 without a session",
    },
    {
      name: "a handler for every method",
      add: (app) => app.all("/rpc", csrf(), limit, ok),
      problem: "ALL /rpc: answers 204 without a session",
    },
    {
      name: "a mounted app",
      add: (app) => app.use("/legacy/*", csrf(), mount(notFound)),
      problem: "ALL /legacy/*: answers 404 without a session",
    },
    {
      name: "a wildcard",
      add: (app) => app.get("/files/*", notFound),
      problem: "GET /files/*: answers 404 without a session",
    },
    {
      name: "static files registered as middleware",
      add: (app) =>
        app.use("/static/*", async (_c, next) => {
          await next();
          return undefined;
        }),
      problem: "ALL /static/*: middleware with no route under it",
    },
    {
      name: "a write that takes another site's form",
      add: (app) => app.post("/pay", session, limit, ok),
      problem: "POST /pay: answers 204 to another site (application/x-www-form-urlencoded)",
    },
    {
      name: "a write that takes a request with no content type",
      add: (app) =>
        app.post(
          "/pay",
          session,
          async ({ req }, next) => {
            if (req.raw.headers.has("content-type")) return new Response(null, { status: 415 });
            await next();
            return undefined;
          },
          ok,
        ),
      problem: "POST /pay: answers 204 to another site (no content type)",
    },
    {
      name: "CORS that lets every site send JSON past csrf()",
      add: (app) =>
        app.on("OPTIONS", "/open", others("https://attacker.example")).post("/open", csrf(), session, limit, ok),
      publicRoutes: { ...PUBLIC, "OPTIONS /open": "a browser asks with no session" },
      problem: "POST /open: answers 204 to another site (application/json)",
    },
    {
      name: "CORS that lets every site send a PUT",
      add: (app) =>
        app.on("OPTIONS", "/open", others("https://attacker.example")).on("PUT", "/open", csrf(), session, limit, ok),
      publicRoutes: { ...PUBLIC, "OPTIONS /open": "a browser asks with no session" },
      problem: "PUT /open: answers 204 to another site (application/json)",
    },
    {
      name: "a write with no body limit",
      add: (app) => app.post("/import", csrf(), session, readsAll),
      problem: "POST /import: reads all 64 MiB of a body (application/json)",
    },
    {
      name: "a limit that answers something else",
      add: (app) =>
        app.post("/import", csrf(), session, async ({ req }) => {
          await req.raw.body?.getReader().read();
          return new Response(null, { status: 500 });
        }),
      problem: "POST /import: answers 500 to a body over the limit (application/json)",
    },
    {
      name: "a public write with no body limit",
      add: (app) => app.post("/webhook", readsAll),
      publicRoutes: { ...PUBLIC, "POST /webhook": "the provider signs it" },
      problem: "POST /webhook: reads all 64 MiB",
    },
    {
      name: "a signed-in answer for a shared cache",
      add: (app) =>
        app.get("/api/me", () => new Response("{}", { headers: { "cache-control": "public, max-age=60" } })),
      problem: "GET /api/me: lets a shared cache keep",
    },
    ...[
      "max-age=60",
      'must-revalidate, max-age="60"',
      's-maxage="60"',
      "s-maxage=060",
      "max-age=0, s-maxage=60",
      // Only that header is private, and not the answer.
      'private="Set-Cookie", max-age=60',
    ].map((value) => ({
      name: `an answer that a cookie got, with ${value}`,
      add: (app: Hono) => app.get("/api/me", () => new Response("{}", { headers: { "cache-control": value } })),
      problem: "GET /api/me: lets a shared cache keep",
    })),
    ...[
      "default-src 'self'",
      "default-src 'self'; frame-ancestors *",
      "default-src 'self'; frame-ancestors  *",
      "default-src 'self'; frame-ancestors\t*",
      "default-src 'self'; frame-ancestors 'self' *",
      "default-src 'self'; frame-ancestors https:",
      "default-src 'self'; frame-ancestors http://*:*",
      "default-src 'self'; frame-ancestors *; frame-ancestors 'none'",
      "default-src 'self'; report-uri /frame-ancestors",
    ].map((policy) => ({
      name: `a page that any site can frame: ${policy}`,
      add: (app: Hono) => app.get("/api/me", page({ "content-security-policy": policy })),
      problem: "GET /api/me: a page that any site can frame",
    })),
    {
      name: "a frame-ancestors for every site, which makes a browser ignore X-Frame-Options",
      add: (app) =>
        app.get(
          "/api/me",
          page({ "content-security-policy": "default-src 'self'; frame-ancestors *", "x-frame-options": "DENY" }),
        ),
      problem: "GET /api/me: a page that any site can frame",
    },
    {
      name: "a page with no nosniff",
      add: (app) => app.get("/api/me", page({ "x-content-type-options": "" })),
      problem: "GET /api/me: a page with no X-Content-Type-Options",
    },
    {
      name: "a page with no policy",
      add: (app) => app.get("/api/me", page({ "content-security-policy": "", "x-frame-options": "DENY" })),
      problem: "GET /api/me: a page with no Content-Security-Policy",
    },
    ...[
      ["script-src 'self' 'unsafe-inline'", "'unsafe-inline'"],
      ["script-src 'self' 'unsafe-eval'", "'unsafe-eval'"],
      ["default-src 'self' 'unsafe-inline' 'unsafe-eval'", "'unsafe-inline' and 'unsafe-eval'"],
      ["Default-Src 'self'; Script-Src 'self' 'UNSAFE-INLINE'", "'unsafe-inline'"],
      ["script-src 'self'; script-src-elem 'self' 'unsafe-inline'", "'unsafe-inline'"],
      ["script-src 'self'; script-src-attr 'unsafe-inline'", "'unsafe-inline'"],
      // A nonce counts in its own directive, and never against 'unsafe-eval'.
      ["script-src 'nonce-abc'; script-src-attr 'unsafe-inline'", "'unsafe-inline'"],
      ["default-src 'nonce-abc'; script-src 'self' 'unsafe-inline'", "'unsafe-inline'"],
      ["script-src 'nonce-abc' 'unsafe-inline' 'unsafe-eval'", "'unsafe-eval'"],
      ["script-src 'sha512-abc' 'unsafe-eval'", "'unsafe-eval'"],
      ["script-src 'nonce-' 'unsafe-inline'", "'unsafe-inline'"],
      ["script-src 'unsafe-inline', script-src 'self' 'unsafe-inline'", "'unsafe-inline'"],
      // Without either directive a browser runs every script.
      ["img-src 'self'", "'unsafe-inline' and 'unsafe-eval'"],
    ].map(([policy = "", allowed = ""]) => ({
      name: `a policy that lets any script run: ${policy}`,
      add: (app: Hono) => app.get("/api/me", page({ "content-security-policy": policy, "x-frame-options": "DENY" })),
      problem: `GET /api/me: a page whose Content-Security-Policy allows ${allowed} scripts`,
    })),
    {
      name: "a debug page",
      add: (app) => app.get("/api/debug", ok),
      problem: "GET /api/debug: a debug page",
    },
    {
      name: "a debug page inside a mounted app",
      add: (app) =>
        app.use(
          "*",
          mount((request) => (new URL(request.url).pathname === "/debug/vars" ? ok() : notFound())),
        ),
      publicRoutes: { ...PUBLIC, "ALL /*": "the old app checks its own sessions" },
      problem: "GET /debug/vars: a debug page",
    },
    {
      name: "a public route that is gone",
      add: () => undefined,
      publicRoutes: { ...PUBLIC, "GET /old": "it was public" },
      problem: "GET /old: on the public list, and not served",
    },
    {
      name: "a public route with no reason",
      add: () => undefined,
      publicRoutes: { "GET /healthz": " " },
      problem: "GET /healthz: on the public list with no reason",
    },
  ])("reports $name, and only that", async ({ add, publicRoutes, problem }) => {
    expect(await walk(add, publicRoutes)).toStrictEqual([expect.stringContaining(problem)]);
  });

  it("asks for an example of a parameter with a regex that it doesn't know", async () => {
    await expect(walk((app) => app.get("/api/:code{[A-Z]{3}}", ok))).rejects.toThrow("add an example of [A-Z]{3}");
  });

  it("reports an app with no route, or with middleware alone", async () => {
    const problem = [expect.stringContaining("lists no route")];
    expect(await walkRoutes(new Hono(), signIn, {})).toStrictEqual(problem);
    expect(await walkRoutes(new Hono().use("*", session), signIn, { "ALL /*": "middleware" })).toStrictEqual(problem);
  });

  it("reports a signIn that signs nobody in", async () => {
    const app = new Hono().get("/orders", session, ok);
    expect(await walkRoutes(app, () => ({ cookie: "session=old" }), {})).toStrictEqual([
      expect.stringContaining("GET /orders: answers 401 to a signed-in caller too"),
    ]);
  });
});
