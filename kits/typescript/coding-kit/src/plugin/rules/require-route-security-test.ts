import fs from "node:fs";
import path from "node:path";

import {
  asNodeList,
  functionOf,
  getObjectProperty,
  isAllowedRelativePath,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface RequireRouteSecurityTestOptions {
  /** Directory segment identifying route modules (e.g. `"src/routes"`). */
  readonly routesDir?: string;
  /** Directory segment where sibling/mirrored security tests live (defaults to same directory or `tests/security`). */
  readonly testsDir?: string;
  /** File suffix for security tests (defaults to `".security.test.ts"`). */
  readonly testSuffix?: string;
  /** Ask that the security test names the path of each endpoint. */
  readonly requireEndpoint?: boolean;
  /** Ask that the security test calls each endpoint by its method and its whole path. */
  readonly requireMethod?: boolean;
  /** Helpers that lie between the routes and declare none: `src/routes/shared`. */
  readonly allowPaths?: readonly string[];
  /** Refuse an endpoint in an `index.ts`, which only mounts the route files and has no test of its own. */
  readonly forbidIndexRoutes?: boolean;
}

const COMMENTS = /\/\*[^]*?\*\/|(?<=^|\s)\/\/.*/g;
/**
 * A call that declares a test, `it("…")`, `test.each(cases)("…")`, or a helper that holds some, `securitySuite(app)`.
 * `it.todo("…")` and `test.skip("…")` run nothing.
 */
const TEST_CALL =
  /\b(?:(?:it|test)(?:\.(?!skip\b|todo\b)\w+)*|\w*(?:[tT]est|[sS]uite|[cC]heck|[cC]ase|[eE]xpect|[aA]ssert)\w*)\s*[(<`]/;

const ROUTE_METHODS = new Set(["all", "delete", "get", "options", "patch", "post", "put"]);

interface Endpoint {
  readonly route: string;
  /** `POST`, or undefined where any method will do: `app.all()`, and one that the file doesn't write out. */
  readonly method: string | undefined;
}

/** The endpoint that a call declares: `app.get("/orders", list)` and `createRoute({ method: "get", path: "/orders" })`. */
function endpointOf(call: AstNode, context: RuleContext): Endpoint | undefined {
  const [first, handler] = call.arguments ?? [];
  const name = nameOf(call.callee) ?? "";
  if (name === "createRoute") {
    const option = (key: string): string | undefined => {
      const given = getObjectProperty(first, key)?.value;
      return isAstNode(given) ? resolveStaticString(given, context) : undefined;
    };
    const route = option("path");
    return route === undefined ? undefined : { route, method: option("method")?.toUpperCase() };
  }
  if (call.callee?.type !== "MemberExpression" || !ROUTE_METHODS.has(name) || handler === undefined) return undefined;
  const route = resolveStaticString(first, context);
  if (route?.startsWith("/") !== true) return undefined;
  return { route, method: name === "all" ? undefined : name.toUpperCase() };
}

/** What an endpoint is declared on, when its path comes from somewhere else: `app.get(paths.order, readOrder)`. */
const ROUTER = /(?:api|app|endpoint|routers?|routes?|server)$/i;

/** Whether a call declares an endpoint in any way, also one whose path the file doesn't show. `cache.get(key)` doesn't. */
function mayDeclareEndpoint(call: AstNode, context: RuleContext): boolean {
  const name = nameOf(call.callee) ?? "";
  const given = call.arguments ?? [];
  if (name === "createRoute" || name === "openapi" || endpointOf(call, context) !== undefined) return true;
  // `@Get()` of a controller.
  if (call.parent?.type === "Decorator") return ROUTE_METHODS.has(name.toLowerCase());
  const callee = unwrapExpression(call.callee);
  if (callee?.type !== "MemberExpression") return false;
  // `fastify.route({ url, handler })` and `app.on("PURGE", "/cache", purge)`.
  if (name === "route") return resolveConstExpr(given[0], context)?.type === "ObjectExpression";
  if (name === "on") return given.length > 2;
  if (!ROUTE_METHODS.has(name)) return false;
  // `router.route("/orders").get(list)`.
  const owner = unwrapExpression(callee.object);
  if (owner?.type === "CallExpression" && nameOf(owner.callee) === "route") return true;
  const isHandled = given.some((part) => (functionOf(part, context)?.params?.length ?? 0) > 0);
  return given.length > 1 && (isHandled || ROUTER.test(nameOf(owner) ?? ""));
}

/** The exports that a framework calls for a request: `GET`, `POST` and `handler`. */
const HANDLER_NAME = /^(?:DELETE|GET|HEAD|OPTIONS|PATCH|POST|PUT|handler)$/;

function exportsHandler({ type, declaration, specifiers }: AstNode): boolean {
  if (!type.startsWith("Export")) return false;
  const names = [
    declaration,
    declaration?.id,
    ...(declaration?.declarations ?? []).map(({ id }) => id),
    ...(specifiers ?? []).map(({ exported }) => exported),
  ];
  return names.some((name) => HANDLER_NAME.test(nameOf(name) ?? ""));
}

/** Join a `basePath` and a route without a trailing slash (`"/orders" + "/"`) or doubled slash (`"/orders/" + "/refund"`). */
function joinEndpoint(basePath: string, route: string): string {
  if (basePath === "") return route;
  let base = basePath;
  while (base.endsWith("/")) base = base.slice(0, -1);
  if (route === "/" || route === "") return base || "/";
  return `${base}${route.startsWith("/") ? route : `/${route}`}`;
}

/** Whether one line of the test has the path, with a value for each parameter: `/orders/7/refund`. */
function namesEndpoint(test: string, endpoint: string): boolean {
  const parts = endpoint.split(/:\w+(?:\{[^{}]*\})?\??|\{[^{}]*\}|\*/).filter((part) => part !== "/" && part !== "");
  return test.split("\n").some((line) => {
    let at = 0;
    return parts.every((part) => {
      const found = line.indexOf(part, at);
      at = found + part.length;
      return found !== -1;
    });
  });
}

/** Each path in the text of a test: after a quote, a method, a host, or the `${base}` of a template. */
const PATHS = /(["'`}]|\b[A-Z]{3,7} |:\/\/[\w.:-]+)(\/(?:\$\{[^{}]*\}|[^\s"'`?#\\])*)/g;
/** What stands before a path: `.post(`, `postJson(`, `"POST `, `"post", ` or `method: "POST", path: `, then a quote and a host. */
const METHOD_BEFORE =
  /(?:\b(delete|get|options|patch|post|put)\w*\s*\(\s*|(?:\b(DELETE|GET|OPTIONS|PATCH|POST|PUT)["'`]?|["'`](delete|get|options|patch|post|put)["'`])[\s,]*(?:\w+:\s*)?)["'`]?(?:https?:\/\/[^/\s"'`]*|\$\{[^{}]*\})?$/;
/**
 * `method: "POST"` after a path in the same call, or the `"POST"` of `["/orders", "POST"]`. `method: each` and options
 * that have a name, `request("/orders", init)`, don't say which one.
 */
const METHOD_AFTER =
  /^[^\s"'`]*["'`]\s*,\s*(?:["'`](DELETE|GET|OPTIONS|PATCH|POST|PUT)["'`]|(?!async\b|function\b)[a-z_$])|\bmethod\b(?:\s*:\s*["'`](\w+)["'`])?/i;

/** The rest of the call, the object or the list that `from` stands in. */
function restOfPart(text: string, from: number): string {
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if ("([{".includes(char)) depth += 1;
    if (")]}".includes(char)) depth -= 1;
    if (depth < 0) return text.slice(from, at);
  }
  return text.slice(from);
}

/** Whether a path of a test is one of the endpoint's, `/api/orders/7` for `/orders/:id`: another file may mount it there. */
function fitsRoute(path: string, endpoint: string): boolean {
  const given = path.split("/").filter((part) => part !== "");
  const wanted = endpoint
    // `/files/:path{.+}` takes the rest of the path, as `/files/*` does.
    .replaceAll(/:\w+\{([^{}]*)\}/g, (part, pattern: string) => (/[./]/.test(pattern) ? "*" : part))
    .split("/")
    .filter((part) => part !== "");
  const last = wanted.at(-1);
  const fits = (parts: readonly string[], end = given.length): boolean =>
    end >= parts.length && parts.every((part, at) => /[:{*]/.test(part) || part === given[end - parts.length + at]);
  const before = wanted.slice(0, -1);
  if (last === "*") return [...given.keys(), given.length].some((end) => fits(before, end));
  return fits(wanted) || (last?.endsWith("?") === true && fits(before));
}

/** Whether the test calls an endpoint by its method: `app.request("/orders", { method: "POST" })` or `"POST /orders"`. */
function callsEndpoint(test: string, endpoint: string, method: string | undefined): boolean {
  return [...test.matchAll(PATHS)].some(({ 1: lead = "", 2: path = "", index }) => {
    if (!fitsRoute(path, endpoint)) return false;
    if (method === undefined) return true;
    const start = index + lead.length;
    const before = METHOD_BEFORE.exec(test.slice(Math.max(0, start - 200), start));
    const after = METHOD_AFTER.exec(restOfPart(test, start + path.length));
    const written = [before?.[1] ?? before?.[2] ?? before?.[3], after?.[1] ?? after?.[2]];
    const called = written.filter((name) => name !== undefined).map((name) => name.toUpperCase());
    if (called.length === 0) return after !== null || method === "GET";
    return called.includes(method);
  });
}

const TYPES = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration"]);

/** Whether a file only declares types, so no request ever reaches it. */
function holdsOnlyTypes(program: AstNode): boolean {
  return asNodeList(program.body).every(
    ({ type, exportKind, declaration }) =>
      type === "ImportDeclaration" || TYPES.has(type) || exportKind === "type" || TYPES.has(declaration?.type ?? ""),
  );
}

export const requireRouteSecurityTest: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every route module under a configured routes directory to have a corresponding security test file (authn/authz/IDOR/injection coverage).",
    },
    messages: {
      missingSecurityTest:
        "Route module `{{routeFile}}` has no matching security test (`{{expected}}`). Add an authn/authz/input-validation security test before shipping this route.",
      emptySecurityTest:
        "`{{expected}}` holds no test that runs, so nothing checks who may call `{{routeFile}}`. Add an authn/authz/input-validation security test.",
      missingEndpoint:
        "`{{expected}}` never names `{{endpoint}}`, so no test there calls it. Test who may call this endpoint too.",
      missingMethod:
        "`{{expected}}` never calls `{{endpoint}}`, so no test there asks who may. Call it by its method and its whole path.",
      indexRoute:
        "An `index` file only mounts route files, and nobody asks it for a security test. Move this endpoint to a file of its own.",
    },
    schema: [
      {
        type: "object",
        properties: {
          routesDir: { type: "string", minLength: 1 },
          testsDir: { type: "string", minLength: 1 },
          testSuffix: { type: "string", minLength: 1 },
          requireEndpoint: { type: "boolean" },
          requireMethod: { type: "boolean" },
          allowPaths: { type: "array", items: { type: "string" } },
          forbidIndexRoutes: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const filename = context.filename;
    if (filename === "" || filename === "<input>" || /\.(?:test|spec)\.[cm]?[tj]sx?$/i.test(filename)) {
      return {};
    }

    const options = (context.options?.[0] ?? {}) as RequireRouteSecurityTestOptions;
    const routesDir = (options.routesDir ?? "src/routes").replaceAll("\\", "/").replace(/^\/|\/$/g, "");
    const testSuffix = options.testSuffix ?? ".security.test.ts";
    const normalized = filename.replaceAll("\\", "/");
    const marker = `/${routesDir}/`;
    const idx = normalized.indexOf(marker);
    if (idx === -1) return {};
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) return {};

    const relRoute = normalized.slice(idx + marker.length);
    const baseName = relRoute.replace(/\.[cm]?[tj]sx?$/i, "");
    if (baseName === "index" || baseName.endsWith("/index")) {
      if (options.forbidIndexRoutes !== true) return {};
      return {
        CallExpression(node) {
          if (endpointOf(node, context) !== undefined) context.report({ node, messageId: "indexRoute" });
        },
      };
    }

    const rootPrefix = normalized.slice(0, idx);
    const ownFolder = path.dirname(filename);
    const testFile = `${path.basename(baseName)}${testSuffix}`;
    const candidates: string[] = [path.join(ownFolder, testFile), path.join(ownFolder, "tests", testFile)];
    if (options.testsDir !== undefined) {
      const cleanTestsDir = options.testsDir.replaceAll("\\", "/").replace(/^\/|\/$/g, "");
      candidates.push(path.join(rootPrefix, cleanTestsDir, `${baseName}${testSuffix}`));
    } else {
      candidates.push(path.join(rootPrefix, "tests", "security", `${baseName}${testSuffix}`));
    }

    const data = { routeFile: relRoute, expected: `${baseName}${testSuffix}` };
    let basePath = "";
    const endpoints: (Endpoint & { readonly node: AstNode })[] = [];
    const { requireEndpoint = false, requireMethod = false } = options;
    const readsEndpoints = requireEndpoint || requireMethod;
    let hasEndpoint = false;

    return {
      CallExpression(node) {
        if (!readsEndpoints) return;
        hasEndpoint ||= mayDeclareEndpoint(node, context);
        if (nameOf(node.callee) === "basePath") basePath = resolveStaticString(node.arguments?.[0], context) ?? "";
        const endpoint = endpointOf(node, context);
        if (endpoint !== undefined) endpoints.push({ node, ...endpoint });
      },
      "Program:exit"(node) {
        if (holdsOnlyTypes(node)) return;
        // Whoever asks for a test of each endpoint asks for none of a helper that lies between the routes.
        if (readsEndpoints && !hasEndpoint && !asNodeList(node.body).some(exportsHandler)) return;
        const files = candidates.filter((candidate) => fs.existsSync(candidate));
        const text = files.map((file) => fs.readFileSync(file, "utf8").replaceAll(COMMENTS, "")).join("\n");
        if (!TEST_CALL.test(text)) {
          context.report({ node, messageId: files.length > 0 ? "emptySecurityTest" : "missingSecurityTest", data });
          return;
        }
        for (const { node: call, route, method } of endpoints) {
          const endpoint = joinEndpoint(basePath, route);
          if (!namesEndpoint(text, endpoint)) {
            context.report({ node: call, messageId: "missingEndpoint", data: { ...data, endpoint } });
          } else if (requireMethod && !callsEndpoint(text, endpoint, method)) {
            const called = [method, endpoint].filter((part) => part !== undefined).join(" ");
            context.report({ node: call, messageId: "missingMethod", data: { ...data, endpoint: called } });
          }
        }
      },
    };
  },
};
