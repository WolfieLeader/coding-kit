import fs from "node:fs";
import path from "node:path";

import {
  getObjectProperty,
  isAstNode,
  nameOf,
  resolveStaticString,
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

/** The path of an endpoint that a call declares: `app.get("/orders", list)` and `createRoute({ path: "/orders" })`. */
function endpointPath(call: AstNode, context: RuleContext): string | undefined {
  const [first, handler] = call.arguments ?? [];
  const method = nameOf(call.callee) ?? "";
  if (method === "createRoute") {
    const given = getObjectProperty(first, "path")?.value;
    return isAstNode(given) ? resolveStaticString(given, context) : undefined;
  }
  if (call.callee?.type !== "MemberExpression" || !ROUTE_METHODS.has(method) || handler === undefined) return undefined;
  const route = resolveStaticString(first, context);
  return route?.startsWith("/") === true ? route : undefined;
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
  const parts = endpoint.split(/:\w+(?:\{[^{}]*\})?\??|\{[^{}]*\}/).filter((part) => part !== "/" && part !== "");
  return test.split("\n").some((line) => {
    let at = 0;
    return parts.every((part) => {
      const found = line.indexOf(part, at);
      at = found + part.length;
      return found !== -1;
    });
  });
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

    const relRoute = normalized.slice(idx + marker.length);
    const baseName = relRoute.replace(/\.[cm]?[tj]sx?$/i, "");
    if (baseName === "index" || baseName.endsWith("/index")) {
      if (options.forbidIndexRoutes !== true) return {};
      return {
        CallExpression(node) {
          if (endpointPath(node, context) !== undefined) context.report({ node, messageId: "indexRoute" });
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
    /** What the security tests say, and undefined when there are none to read. */
    let tests: string | undefined;
    let basePath = "";
    const endpoints: { readonly node: AstNode; readonly route: string }[] = [];

    return {
      Program(node) {
        const files = candidates.filter((candidate) => fs.existsSync(candidate));
        const text = files.map((file) => fs.readFileSync(file, "utf8").replaceAll(COMMENTS, "")).join("\n");
        if (TEST_CALL.test(text)) tests = text;
        else context.report({ node, messageId: files.length > 0 ? "emptySecurityTest" : "missingSecurityTest", data });
      },
      CallExpression(node) {
        if (options.requireEndpoint !== true || tests === undefined) return;
        if (nameOf(node.callee) === "basePath") basePath = resolveStaticString(node.arguments?.[0], context) ?? "";
        const route = endpointPath(node, context);
        if (route !== undefined) endpoints.push({ node, route });
      },
      "Program:exit"() {
        for (const { node, route } of endpoints) {
          const endpoint = joinEndpoint(basePath, route);
          if (!namesEndpoint(tests ?? "", endpoint)) {
            context.report({ node, messageId: "missingEndpoint", data: { ...data, endpoint } });
          }
        }
      },
    };
  },
};
