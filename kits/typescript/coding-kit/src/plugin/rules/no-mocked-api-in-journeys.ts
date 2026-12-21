import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  unwrapExpression,
  walkAst,
  type AstNode,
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

const PASSTHROUGH_ROUTE_METHODS = new Set(["continue", "fallback"]);
const OBSERVATION_ROUTE_METHODS = new Set(["request"]);

/**
 * Returns true when the second argument to `page.route(pattern, handler)` is an inline function
 * that only observes the request and forwards it unmodified via `route.continue()` or
 * `route.fallback()` (with zero arguments and no `fulfill`/`abort`/escaping reference).
 */
function isPurePassthroughHandler(handlerArg: AstNode | undefined): boolean {
  const handler = unwrapExpression(handlerArg);
  if (handler === undefined) return false;
  if (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression") {
    return false;
  }
  const firstParam = handler.params?.[0];
  const routeParamName = getIdentifierName(unwrapExpression(firstParam));
  if (routeParamName === undefined) return false;

  if (!isAstNode(handler.body)) return false;

  const state = { sawPassthroughCall: false, unsafe: false };

  walkAst(handler.body, (child) => {
    if (state.unsafe) return false;
    if (child.type === "CallExpression") {
      const callee = unwrapExpression(child.callee);
      if (callee?.type === "MemberExpression") {
        const objName = getIdentifierName(unwrapExpression(callee.object));
        if (objName === routeParamName) {
          const method = getMemberPropertyName(callee);
          const args = child.arguments ?? [];
          if (method !== undefined && PASSTHROUGH_ROUTE_METHODS.has(method) && args.length === 0) {
            state.sawPassthroughCall = true;
            return undefined;
          }
          if (method !== undefined && OBSERVATION_ROUTE_METHODS.has(method)) {
            return undefined;
          }
          state.unsafe = true;
          return false;
        }
      }
      // Passing `route` to another helper function could call `fulfill`/`abort` indirectly.
      for (const arg of child.arguments ?? []) {
        if (getIdentifierName(unwrapExpression(arg)) === routeParamName) {
          state.unsafe = true;
          return false;
        }
      }
    }
    return undefined;
  });

  return state.sawPassthroughCall && !state.unsafe;
}

export const noMockedApiInJourneys: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `page.route()` / `context.route()` mocking first-party API endpoints in E2E journey tests so journeys exercise real backend contracts.",
    },
    messages: {
      mockedApi:
        "Do not mock first-party API routes (`{{pattern}}`) via `{{receiver}}.route()` in E2E journey tests — exercise the real server/database contract or move mocked tests to unit/component tests.",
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
        if (isPurePassthroughHandler(node.arguments?.[1])) return;

        context.report({
          node,
          messageId: "mockedApi",
          data: { receiver, pattern: patternText },
        });
      },
    };
  },
};
