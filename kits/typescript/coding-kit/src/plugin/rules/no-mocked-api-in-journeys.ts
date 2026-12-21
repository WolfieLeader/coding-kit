import {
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
const E2E_FILE_RE = /(?:^|[\\/])(?:e2e|journeys)[\\/]|[._-]e2e\.[cm]?[tj]sx?$/i;
const DEFAULT_API_RE = /(?:^|\/|\*\*\/)api(?:\/|$|\?)|\/_serverFn(?:\/|$)/i;
const EXTERNAL_URL_RE = /^https?:\/\/([^/?#]+)/i;
const LOCALHOST_HOST_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function isExternalThirdPartyUrl(pattern: string): boolean {
  const match = EXTERNAL_URL_RE.exec(pattern.trim());
  if (match === null || match[1] === undefined) return false;
  return !LOCALHOST_HOST_RE.test(match[1]);
}

interface NoMockedApiOptions {
  /** Substring path prefixes for internal API URLs that must never be mocked in E2E journeys. */
  readonly apiPrefixes?: readonly string[];
}

function extractRoutePatternText(arg: AstNode | undefined): string | undefined {
  const node = unwrapExpression(arg);
  if (node === undefined) return undefined;
  const str = getStringValue(node);
  if (str !== undefined) return str;
  if (node.type === "Literal" && node.value instanceof RegExp) {
    return node.value.source;
  }
  if (node.type === "TemplateLiteral") {
    return (node.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join("*");
  }
  return undefined;
}

/** `await route.fetch()`, directly or through a const: the real server's answer. */
function isRealResponse(node: AstNode | undefined, routeName: string, context: RuleContext): boolean {
  const awaited = resolveConstExpr(node, context);
  if (awaited?.type !== "AwaitExpression") return false;
  const call = unwrapExpression(awaited.argument);
  const callee = unwrapExpression(call?.callee);
  return (
    callee?.type === "MemberExpression" &&
    getMemberPropertyName(callee) === "fetch" &&
    getIdentifierName(unwrapExpression(callee.object)) === routeName
  );
}

/** A failure (`status` 400 or above) or a changed copy of the real server's answer, never an invented success. */
function isAllowedFulfill(call: AstNode, routeName: string, context: RuleContext): boolean {
  const options = unwrapExpression(call.arguments?.[0]);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  const response = getObjectProperty(options, "response")?.value;
  if (isAstNode(response)) return isRealResponse(response, routeName, context);
  const rawStatus = getObjectProperty(options, "status")?.value;
  const status = isAstNode(rawStatus) ? resolveConstExpr(rawStatus, context)?.value : undefined;
  return typeof status === "number" && status >= 400;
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
 * unmodified, or injects a fault a real server cannot be told to produce. A handler that hands `route` to another
 * function is not proven, because that function could fulfill it.
 */
function isAllowedHandler(handlerArg: AstNode | undefined, context: RuleContext): boolean {
  const handler = resolveConstExpr(handlerArg, context);
  if (handler?.type !== "ArrowFunctionExpression" && handler?.type !== "FunctionExpression") return false;
  const routeName = getIdentifierName(unwrapExpression(handler.params?.[0]));
  if (routeName === undefined || !isAstNode(handler.body)) return false;

  const state = { settles: false, allowed: true };
  walkAst(handler.body, (child) => {
    if (!state.allowed) return false;
    if (child.type !== "CallExpression") return undefined;
    const callee = unwrapExpression(child.callee);
    if (callee?.type === "MemberExpression" && getIdentifierName(unwrapExpression(callee.object)) === routeName) {
      const method = getMemberPropertyName(callee);
      state.allowed = isAllowedRouteCall(child, method, routeName, context);
      state.settles ||= method !== "request" && method !== "fetch";
    } else if ((child.arguments ?? []).some((arg) => getIdentifierName(unwrapExpression(arg)) === routeName)) {
      state.allowed = false;
    }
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
    const filename = context.filename ?? "";
    if (!E2E_FILE_RE.test(filename)) {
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

        const patternText = extractRoutePatternText(node.arguments?.[0]);
        if (patternText === undefined) return;
        const matchesApi =
          customPrefixes.length > 0
            ? customPrefixes.some((p) => patternText.includes(p))
            : !isExternalThirdPartyUrl(patternText) && DEFAULT_API_RE.test(patternText);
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
