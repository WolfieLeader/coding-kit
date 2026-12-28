import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const PLAYWRIGHT_TARGETS = new Set(["page", "context", "browserContext"]);
const E2E_FOLDER_RE = /(?:^|[\\/])(?:e2e|journeys)[\\/]/i;
const E2E_NAME_RE = /[._-]e2e\.[cm]?[tj]sx?$/i;
/** `**\/api/orders`, a regex's `/api\b` and `/api(?:/|$)`, and neither a page about the API, `/docs/api/orders`, nor files, `/assets/api/`. */
const DEFAULT_API_RE = /(?:^|(?<!(?:^|\/)(?:assets|docs|static))\/)api(?:[/?([]|$|\\b)|\/_serverFn(?:\/|$)/i;
/**
 * A file that the site serves, and no answer of its API: `/api/logo.png`. A `.ts` isn't one: a dev server serves the
 * app's own API client by that name, and another file in its place answers every call. Nor is `.js*`: that is `.json` too.
 */
const STATIC_FILE_RE = /\.(?:m?js|(?:avif|css|gif|html?|ico|jpe?g|map|png|svg|webp|woff2?)\**)[($]*$/i;
const EXTERNAL_URL_RE = /^https?:\/\/([^/?#]+)/i;
const LOCALHOST_HOST_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** `^https?://api.stripe.com/`. In `^https://[^/]+/`, the host is any one, also ours. */
const EXTERNAL_PATTERN_RE = /^\^?https?\??:\/\/[^/]*[\w-]\.[a-z]{2,}(?::\d+)?(?:\/|$)/i;

function isExternalThirdPartyUrl(pattern: string, isRegExp: boolean): boolean {
  if (isRegExp) return EXTERNAL_PATTERN_RE.test(pattern);
  const match = EXTERNAL_URL_RE.exec(pattern.trim());
  if (match === null || match[1] === undefined) return false;
  return !LOCALHOST_HOST_RE.test(match[1]);
}

interface NoMockedApiOptions {
  /** What the URL of an internal API holds: a part of its path, or a regular expression for one. */
  readonly apiPrefixes?: readonly string[];
}

const prefixPatterns = new Map<string, RegExp | undefined>();

/** `"/(?:orders|accounts)"` as a pattern. A glob (`"**\/rpc/*"`, `"/rpc/*"`) or invalid regex only counts as text. */
function prefixPattern(prefix: string): RegExp | undefined {
  if (!prefixPatterns.has(prefix)) {
    let compiled: RegExp | undefined;
    if (!prefix.includes("*")) {
      try {
        compiled = new RegExp(prefix);
      } catch {
        compiled = undefined;
      }
    }
    prefixPatterns.set(prefix, compiled);
  }
  return prefixPatterns.get(prefix);
}

/** What stands before a path: the `**` of a glob, or a site. */
const BEFORE_PATH = /^(?:\*\*|\^?https?:\/\/[^/]*)/;

/** Whether a route is under a configured prefix, which may start at the path: `"^/users"`. */
function hasPrefix(route: string, prefix: string): boolean {
  const pattern = prefixPattern(prefix);
  return (
    route.includes(prefix) || pattern?.test(route) === true || pattern?.test(route.replace(BEFORE_PATH, "")) === true
  );
}

/** The pattern in `new RegExp("/api/")` and `RegExp("/api/")`. */
function madePattern(node: AstNode | undefined): AstNode | undefined {
  const isMade = node?.type === "NewExpression" || node?.type === "CallExpression";
  return isMade && getIdentifierName(unwrapExpression(node.callee)) === "RegExp" ? node.arguments?.[0] : undefined;
}

/** `/\/api\/v1\.0/` is about the path `/api/v1.0`. A `\w` stays one. */
const withoutEscapes = (source: string): string => source.replaceAll(/\\([^\w])/g, "$1");

/** The text of a route pattern, with `*` for each part that this file doesn't show. */
function routePatternText(node: AstNode | null | undefined, context: RuleContext, depth = 6): string | undefined {
  const pattern = resolveConstExpr(node, context);
  const text = getStringValue(pattern);
  if (pattern === undefined || text !== undefined || depth === 0) return text;
  const partText = (part: AstNode | null | undefined): string => routePatternText(part, context, depth - 1) ?? "*";
  if (pattern.type === "Literal" && pattern.value instanceof RegExp) {
    return withoutEscapes(pattern.value.source);
  }
  const made = madePattern(pattern);
  if (made !== undefined) {
    const source = routePatternText(made, context, depth - 1);
    return source === undefined ? undefined : withoutEscapes(source);
  }
  if (pattern.type === "TemplateLiteral") {
    const parts = (pattern.expressions ?? []).map((part) => partText(part));
    return (pattern.quasis ?? []).map(({ value }, at) => (value.cooked ?? value.raw) + (parts[at] ?? "")).join("");
  }
  return pattern.type === "BinaryExpression" ? partText(pattern.left) + partText(pattern.right) : undefined;
}

/** Whether a pattern's path ends in a static file. The query of `/api/export?file=a.png` names one too. */
function isStaticFile(pattern: string, isRegExp: boolean): boolean {
  const [path = ""] = pattern.split(/[?#]/, 1);
  // `/\/api\/client\.js/` has no end, so it goes on like `.js*`.
  const goesOn = isRegExp && path === pattern && !path.endsWith("$");
  return STATIC_FILE_RE.test(goesOn ? `${path}*` : path);
}

/** False for a name that is only a label: the `route` of `{ route: 1 }` and `x.route`. */
function readsVariable(node: AstNode): boolean {
  if (node.type !== "Identifier") return false;
  const { parent } = node;
  if (parent?.computed === true || parent?.shorthand === true) return true;
  return !(
    (parent?.type === "MemberExpression" && parent.property === node) ||
    (parent?.type === "Property" && parent.key === node)
  );
}

/** `response`, `await response.json()` and `{ ...json, late: true }` all come from `await route.fetch()`. */
function comesFromServer(value: AstNode, routeName: string, context: RuleContext, depth = 4): boolean {
  let found = false;
  walkAst(value, (node) => {
    if (found || !readsVariable(node)) return !found;
    if (getIdentifierName(node) === routeName) {
      found = node.parent?.type === "MemberExpression" && getMemberPropertyName(node.parent) === "fetch";
      return !found;
    }
    const source = depth > 0 ? findVariable(node, context)?.defs?.[0]?.node?.init : undefined;
    found = isAstNode(source) && comesFromServer(source, routeName, context, depth - 1);
    return !found;
  });
  return found;
}

/** A failure (`status` 400 or above) or a changed copy of the real server's answer, never an invented success. */
function isAllowedFulfill(call: AstNode, routeName: string, context: RuleContext): boolean {
  const options = unwrapExpression(call.arguments?.[0]);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  const option = (name: string): AstNode | undefined => {
    const value = getObjectProperty(options, name)?.value;
    return isAstNode(value) ? value : undefined;
  };
  const status = resolveConstExpr(option("status"), context);
  if (typeof status?.value === "number" && status.value >= 400) return true;
  // `for (const status of [500, 503])` and `fault.status`: a success needs no name for its status.
  let name = status;
  while (name?.type === "MemberExpression") name = unwrapExpression(name.object);
  if (name?.type === "Identifier" && findVariable(name, context) !== undefined) return true;
  if (option("response") === undefined) return false;
  return ["response", "status", "json", "body", "path"]
    .map((name) => option(name))
    .every((value) => value === undefined || comesFromServer(value, routeName, context));
}

function isAllowedRouteCall(
  call: AstNode,
  method: string | undefined,
  routeName: string,
  context: RuleContext,
): boolean {
  switch (method) {
    case "request":
    case "abort":
      return true;
    case "fulfill":
      return isAllowedFulfill(call, routeName, context);
    case "continue":
    case "fallback":
    case "fetch":
      // With arguments these change the request, so the server never sees the one the app sent.
      return (call.arguments ?? []).length === 0;
    default:
      return false;
  }
}

/**
 * Returns true when the handler given to `page.route(pattern, handler)` only observes the request, forwards it
 * unmodified, or injects a fault a real server cannot be told to produce. Any other use of `route` (an alias, an
 * argument) is not proven, because that code could fulfill it.
 */
function isAllowedHandler(handlerArg: AstNode | undefined, context: RuleContext): boolean {
  const handler = resolveConstExpr(handlerArg, context);
  if (handler?.type !== "ArrowFunctionExpression" && handler?.type !== "FunctionExpression") return false;
  const routeName = getIdentifierName(unwrapExpression(handler.params?.[0]));
  if (routeName === undefined || !isAstNode(handler.body)) return false;

  const state = { settles: false, allowed: true };
  walkAst(handler.body, (child) => {
    if (!state.allowed) return false;
    if (getIdentifierName(child) !== routeName || !readsVariable(child)) return undefined;
    const callee = child.parent;
    const call = callee?.parent;
    if (callee?.type !== "MemberExpression" || call?.type !== "CallExpression" || call.callee !== callee) {
      state.allowed = false;
      return false;
    }
    const method = getMemberPropertyName(callee);
    state.allowed = isAllowedRouteCall(call, method, routeName, context);
    state.settles ||= method !== "request" && method !== "fetch";
    return undefined;
  });
  return state.settles && state.allowed;
}

export const noMockedApiInJourneys: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `page.route()` / `context.route()` answering first-party API endpoints with an invented success in E2E journey tests, so journeys exercise real backend contracts. Fault injection stays allowed.",
    },
    messages: {
      mockedApi:
        "Do not mock first-party API routes (`{{pattern}}`) via `{{receiver}}.route()` in E2E journey tests — exercise the real server/database contract or move mocked tests to unit/component tests. To test a failure, use `route.abort()` or `route.fulfill({ status: 503 })`; to change part of a real answer, pass `route.fetch()`'s result as `response`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          apiPrefixes: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const filename = context.filename;
    if (!E2E_FOLDER_RE.test(filename) && !E2E_NAME_RE.test(filename)) {
      return {};
    }
    const options = (context.options?.[0] ?? {}) as NoMockedApiOptions;
    const customPrefixes = options.apiPrefixes ?? [];

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getMemberPropertyName(callee) !== "route") return;

        const receiver = getIdentifierName(unwrapExpression(callee.object));
        if (receiver === undefined || !PLAYWRIGHT_TARGETS.has(receiver)) return;

        const pattern = resolveConstExpr(node.arguments?.[0], context);
        const patternText = routePatternText(pattern, context);
        if (patternText === undefined) return;
        const isRegExp = pattern?.value instanceof RegExp || madePattern(pattern) !== undefined;
        const isExternal = isExternalThirdPartyUrl(patternText, isRegExp);
        const matchesApi =
          !isStaticFile(patternText, isRegExp) &&
          (customPrefixes.length > 0
            ? customPrefixes.some((prefix) => (!isExternal || prefix.includes("://")) && hasPrefix(patternText, prefix))
            : !isExternal && DEFAULT_API_RE.test(patternText));
        if (!matchesApi) return;
        if (isAllowedHandler(node.arguments?.[1], context)) return;

        context.report({
          node,
          messageId: "mockedApi",
          data: { receiver, pattern: patternText },
        });
      },
    };
  },
};
