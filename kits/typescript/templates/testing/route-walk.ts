/**
 * Copy-and-adapt test helper that asks a Hono 5 app for its routes and knocks on each one. A new route fails
 * until it refuses a caller with no session, or a person puts it on the public list with a reason:
 *
 *     it("refuses strangers on every route that isn't public", async () => {
 *       const problems = await walkRoutes(createApp(testDeps), () => ({ cookie: "session=test" }), {
 *         "GET /healthz": "the load balancer has no session",
 *       });
 *       expect(problems).toStrictEqual([]);
 *     });
 *
 * - The app is a new one that has answered nothing: Hono takes no route after its first request.
 *   With Workers bindings, pass `{ routes: app.routes, all: app.all, fetch: (r) => app.fetch(r, env) }`.
 * - `signIn` runs before each request that needs a session, because the one before may have signed out.
 *   Where the app takes a cookie and a bearer token, use the cookie: a browser adds that one for another site too.
 * - A public route still needs a body limit, and a page its headers: a Content-Security-Policy whose scripts are held
 *   too, so with no 'unsafe-inline' or 'unsafe-eval' in `script-src`, or in `default-src` when it stands in for it.
 *   'unsafe-inline' beside a nonce, a hash or 'strict-dynamic' is fine: only browsers that know none of them read it.
 *
 * It sees what `app.routes` lists. Not there: what answers before Hono does, the routes inside an app behind
 * `mount()`, which counts as one route, and the files that a `serveStatic` in `app.use("*", …)` finds. Add a Hono app
 * with `app.route`, and static files with `app.get`.
 */

export interface WalkedApp {
  readonly routes: readonly { readonly method: string; readonly path: string }[];
  readonly all: (path: string, handler: () => Response) => unknown;
  readonly fetch: (request: Request) => Response | Promise<Response>;
}

type RequestHeaders = Readonly<Record<string, string>>;

/** What to send for a `:param`, by its own regex. A `*` and a parameter without one get the first. */
const EXAMPLES: Readonly<Record<string, string>> = {
  "": "1",
  "[0-9]+": "1",
  "\\d+": "1",
  "[a-z]+": "a",
  "[a-z0-9-]+": "a",
  ".+": "a",
  ".*": "a",
};

const SITE = "http://localhost";
const OTHER_SITE = "https://attacker.example";
const DEBUG_PATH = /\/(?:debug|pprof)(?:\/|$)/i;

/** The bodies that a parser reads to the end, by content type: each goes on with spaces after its first bytes. */
const BODIES = {
  "application/json": "",
  "application/x-www-form-urlencoded": "",
  "multipart/form-data; boundary=x": '--x\r\ncontent-disposition: form-data; name="a"; filename="a"\r\n\r\n',
  "text/plain": "",
};
/** More than any route should take. Only an app with no limit reads it all. */
const BODY_MIB = 64;

/** What a page on another site can send with no CORS preflight. The last one is a `Blob`, which sends no type. */
const FORM_TYPES = ["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain", ""];

function realPath(pattern: string): string {
  return pattern.replaceAll(
    /(?<=\/):[^/{}?]+(?:\{((?:\{[\d,]+\}|[^{}])+)\})?\??|\*/g,
    (_param, shape: string | undefined) => {
      const example = EXAMPLES[shape ?? ""];
      if (example === undefined) throw new Error(`${pattern}: add an example of ${shape ?? ""} to EXAMPLES`);
      return example;
    },
  );
}

/** With one of these in its list, a browser ignores 'unsafe-inline': https://www.w3.org/TR/CSP3/#allow-all-inline */
const HOLDS_INLINE = /^'(?:nonce-[^']+|sha(?:256|384|512)-[^']+|strict-dynamic)'$/;

/** The policies of a page, which a header joins with commas, as lists of directives: a name, and then its sources. */
function parsePolicies(header: string): string[][][] {
  return header
    .split(",")
    .map((policy) => policy.split(";").map((directive) => directive.trim().toLowerCase().split(/\s+/)));
}

/**
 * The ways to run any script that a page's policies leave open. A browser holds the page to each policy it gets, and
 * a header joins them with commas, so all of them have to allow one. With no script-src and no default-src, a policy
 * allows both.
 */
function openScripts(header: string): string[] {
  const policies = parsePolicies(header).map((directives) => {
    const sources = (name: string): readonly string[] | undefined => {
      const list = directives.find(([first]) => first === name);
      return list?.some((source) => HOLDS_INLINE.test(source))
        ? list.filter((source) => source !== "'unsafe-inline'")
        : list;
    };
    const scripts = sources("script-src") ?? sources("default-src") ?? ["'unsafe-inline'", "'unsafe-eval'"];
    return [...scripts, ...(sources("script-src-elem") ?? []), ...(sources("script-src-attr") ?? [])];
  });
  return ["'unsafe-inline'", "'unsafe-eval'"].filter((source) => policies.every((policy) => policy.includes(source)));
}

/** `*`, or a scheme for every host, such as `https:` and `https://*`. */
const EVERY_SITE = /^(?:\*|https?:|https?:\/\/\*)(?::(?:\d+|\*))?$/;

/**
 * A browser holds the page to each policy it gets, so one that names who may frame it is enough. It reads
 * X-Frame-Options only when no policy has frame-ancestors: https://www.w3.org/TR/CSP3/#frame-ancestors-and-frame-options
 */
function canEverySiteFrame(headers: Headers): boolean {
  const lists = parsePolicies(headers.get("content-security-policy") ?? "")
    .map((directives) => directives.find(([name]) => name === "frame-ancestors"))
    .filter((list) => list !== undefined);
  return lists.length === 0
    ? !/^(?:deny|sameorigin)$/i.test(headers.get("x-frame-options") ?? "")
    : lists.every((list) => list.some((source) => EVERY_SITE.test(source)));
}

/** Whether a shared cache, such as a CDN, may give this answer to someone else too. */
function isKeptForOthers(cacheControl: string, hasCookie: boolean): boolean {
  const directives = new Map(
    [...cacheControl.toLowerCase().matchAll(/([\w-]+)(?:=("[^"]*"|[^\s,]*))?/g)].map(
      ([, name = "", value = ""]) => [name, value.replaceAll('"', "")] as const,
    ),
  );
  // In a shared cache it has the last word over max-age (RFC 9111, 5.2.2.10).
  const sharedAge = directives.get("s-maxage");
  if (sharedAge !== undefined) return Number(sharedAge) > 0;
  if (directives.has("public")) return true;
  // With a bearer token a shared cache keeps nothing by itself (RFC 9111, 3.5). A cookie means nothing to it.
  if (!hasCookie || !(Number(directives.get("max-age")) > 0)) return false;
  // `private="Set-Cookie"` holds for that header alone.
  return !["private", "no-store", "no-cache"].some((name) => directives.get(name) === "");
}

/** Has no content-length, so a limit that trusts that header alone doesn't stop it. */
function hugeBody(start: string): {
  readonly stream: ReadableStream<Uint8Array>;
  readonly readMiB: () => number;
} {
  const mebibyte = new TextEncoder().encode(" ".repeat(1024 * 1024));
  let read = 0;
  const pull = (controller: ReadableStreamDefaultController<Uint8Array>): void => {
    if (read === BODY_MIB) {
      controller.close();
      return;
    }
    controller.enqueue(read === 0 ? new TextEncoder().encode(start + " ".repeat(1024 * 1024)) : mebibyte);
    read += 1;
  };
  // With no queue, `pull` runs only when the app reads.
  return { stream: new ReadableStream({ pull }, { highWaterMark: 0 }), readMiB: () => read };
}

/** Returns a line for each problem, and none for an app that holds. */
export async function walkRoutes(
  app: WalkedApp,
  signIn: () => RequestHeaders | Promise<RequestHeaders>,
  publicRoutes: Readonly<Record<string, string>>,
): Promise<string[]> {
  const problems = new Set<string>();
  const routes = new Map(app.routes.map((route) => [`${route.method} ${route.path}`, route]));

  // Reached only when every handler before it called `next()`. This tells middleware, which Hono lists as `ALL`
  // too, from a mounted app that answers 404 itself.
  let unanswered = 0;
  app.all("*", () => {
    unanswered += 1;
    return new Response(null, { status: 404 });
  });

  const send = async (
    method: string,
    path: string,
    headers: RequestHeaders,
    body?: ReadableStream,
  ): Promise<Response> => {
    const all = new Headers({ origin: SITE, "sec-fetch-site": "same-origin" });
    for (const [name, value] of new Headers(headers)) all.set(name, value);
    return app.fetch(new Request(SITE + path, { method, headers: all, ...(body && { body, duplex: "half" }) }));
  };
  const sendSignedIn = async (
    method: string,
    path: string,
    headers: RequestHeaders = {},
    body?: ReadableStream,
  ): Promise<Response> => send(method, path, { ...Object.fromEntries(new Headers(await signIn())), ...headers }, body);

  const checkSession = async (name: string, method: string, path: string): Promise<void> => {
    const { status } = await send(method, path, {});
    if (status !== 401) {
      problems.add(
        `${name}: answers ${status} without a session, not 401. Refuse it, or list it as public with a reason`,
      );
    }
  };

  const checkCrossSite = async (name: string, method: string, path: string): Promise<void> => {
    const session = new Headers(await signIn());
    // The browser adds these two to another site's request. A bearer token it never does.
    if (!session.has("cookie") && !/^basic /i.test(session.get("authorization") ?? "")) return;

    const foreign = { origin: OTHER_SITE, "sec-fetch-site": "cross-site" };
    const preflight = await send("OPTIONS", path, {
      ...foreign,
      "access-control-request-method": method,
      "access-control-request-headers": "content-type",
    });
    // Hono's `csrf()` lets JSON through, because the browser asks first. So it matters what the app answers.
    const letsJsonIn =
      preflight.headers.get("access-control-allow-origin") === OTHER_SITE &&
      preflight.headers.get("access-control-allow-credentials") === "true";

    // A form can only GET and POST. Any other method needs the preflight to name it.
    const allowed = preflight.headers.get("access-control-allow-methods") ?? "";
    const isReachable = method === "POST" || (letsJsonIn && allowed.toUpperCase().includes(method));
    if (!isReachable) return;

    for (const type of letsJsonIn ? [...FORM_TYPES, "application/json"] : FORM_TYPES) {
      const { status } = await sendSignedIn(method, path, {
        ...foreign,
        ...(type && { "content-type": type }),
      });
      // 415: a route that takes only JSON is out of a form's reach.
      if (status !== 403 && status !== 415) {
        problems.add(`${name}: answers ${status} to another site (${type || "no content type"}), not 403`);
        return;
      }
    }
  };

  const checkBodyLimit = async (name: string, method: string, path: string): Promise<void> => {
    for (const [type, start] of Object.entries(BODIES)) {
      const body = hugeBody(start);
      const { status } = await sendSignedIn(method, path, { "content-type": type }, body.stream);
      // A handler that never reads the body needs no limit.
      if (body.readMiB() === BODY_MIB) {
        problems.add(`${name}: reads all ${BODY_MIB} MiB of a body (${type}). Give it a limit that answers 413`);
        return;
      }
      if (body.readMiB() > 0 && status !== 413) {
        problems.add(`${name}: answers ${status} to a body over the limit (${type}), not 413`);
        return;
      }
    }
  };

  const checkGet = async (name: string, path: string, isPublic: boolean): Promise<void> => {
    const session = new Headers(await signIn());
    const { status, headers } = await send("GET", path, Object.fromEntries(session));
    if (!isPublic && status === 401) {
      problems.add(
        `${name}: answers 401 to a signed-in caller too. Fix signIn, or list the route if it has its own check`,
      );
    }
    const cacheControl = headers.get("cache-control") ?? "";
    if (!isPublic && isKeptForOthers(cacheControl, session.has("cookie"))) {
      problems.add(`${name}: lets a shared cache keep a signed-in answer (${cacheControl}). Send private or no-store`);
    }

    const isRedirect = status >= 300 && status < 400;
    if (isRedirect || !headers.get("content-type")?.includes("text/html")) return;
    const policy = headers.get("content-security-policy") ?? "";
    const open = openScripts(policy).join(" and ");
    if (policy === "") problems.add(`${name}: a page with no Content-Security-Policy`);
    else if (open !== "") {
      problems.add(
        `${name}: a page whose Content-Security-Policy allows ${open} scripts, so injected text can run. Allow each script by a nonce or a hash`,
      );
    }
    if (canEverySiteFrame(headers)) {
      problems.add(`${name}: a page that any site can frame. Send frame-ancestors or X-Frame-Options`);
    }
    if (headers.get("x-content-type-options") !== "nosniff") {
      problems.add(`${name}: a page with no X-Content-Type-Options: nosniff`);
    }
  };

  let walked = 0;
  for (const [name, route] of routes) {
    if (DEBUG_PATH.test(route.path)) continue;
    const isPublic = Object.hasOwn(publicRoutes, name);
    const path = realPath(route.path);

    if (route.method === "ALL") {
      // A method that no route has, so that only what Hono lists as `ALL` answers.
      const before = unanswered;
      await sendSignedIn("PROPFIND", path);
      if (unanswered > before) {
        const under = `${realPath(route.path.replace(/\/\*$/, ""))}/`;
        const others = [...routes].filter(([other]) => other !== name);
        if (!isPublic && !others.some(([, other]) => `${realPath(other.path)}/`.startsWith(under))) {
          problems.add(
            `${name}: middleware with no route under it, such as static files. List it as public with a reason`,
          );
        }
        continue;
      }
    }

    walked += 1;
    for (const method of route.method === "ALL" ? ["GET", "POST"] : [route.method]) {
      const isWrite = !["GET", "HEAD", "OPTIONS"].includes(method);
      if (!isPublic) await checkSession(name, method, path);
      if (!isPublic && isWrite) await checkCrossSite(name, method, path);
      if (isWrite) await checkBodyLimit(name, method, path);
      if (method === "GET") await checkGet(name, path, isPublic);
    }
  }

  const debugRoutes = [...routes].filter(([, route]) => DEBUG_PATH.test(route.path));
  for (const [name] of debugRoutes) problems.add(`${name}: a debug page. Serve it on a port of its own`);
  // One can hide in a mounted app. A catch-all page answers a made-up path the same way.
  for (const path of debugRoutes.length === 0 ? ["/debug", "/debug/vars", "/debug/pprof/"] : []) {
    const page = await sendSignedIn("GET", path);
    const nothing = await sendSignedIn("GET", path.replace("debug", "gubed").replace("pprof", "forpp"));
    if (page.status !== nothing.status || (await page.text()).length !== (await nothing.text()).length) {
      problems.add(`GET ${path}: a debug page. Serve it on a port of its own`);
    }
  }

  if (walked === 0) problems.add("The app lists no route: pass the one that serves them");
  for (const [name, reason] of Object.entries(publicRoutes)) {
    if (!routes.has(name)) problems.add(`${name}: on the public list, and not served`);
    if (reason.trim() === "") problems.add(`${name}: on the public list with no reason`);
  }
  return [...problems];
}
