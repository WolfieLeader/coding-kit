import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isUndefinedNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface RequireFetchDeadlineOptions {
  readonly requireManualRedirect?: boolean;
}

// `@upstash/redis` entry points that export the `Redis` client.
const UPSTASH_MODULES = new Set([
  "@upstash/redis",
  "@upstash/redis/cloudflare",
  "@upstash/redis/fastly",
  "@upstash/redis/nodejs",
]);
const SCOPE_BOUNDARIES = new Set([
  "ArrowFunctionExpression",
  "FunctionDeclaration",
  "FunctionExpression",
  "PropertyDefinition",
  "StaticBlock",
]);

function isModuleScope(node: AstNode): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (SCOPE_BOUNDARIES.has(current.type)) return false;
  }
  return true;
}

/**
 * An Upstash client made at module scope with one AbortSignal (`AbortSignal.timeout(ms)`, `controller.signal`) rather
 * than a function returning one. @upstash/redis 1.41.1 calls `signal()` per request only when it is a function; a
 * plain signal, once aborted, turns every later command into an error or a `null` result.
 */
function hasOneShotUpstashSignal(context: RuleContext, node: AstNode, config: AstNode | null | undefined): boolean {
  const options = resolveConstExpr(config, context);
  if (options?.type !== "ObjectExpression" || !isModuleScope(node)) return false;
  const signal = getObjectProperty(options, "signal");
  const value = signal !== undefined && isAstNode(signal.value) ? resolveConstExpr(signal.value, context) : undefined;
  if (value?.type === "MemberExpression") return getMemberPropertyName(value) === "signal";
  if (value?.type !== "CallExpression") return false;
  const callee = unwrapExpression(value.callee);
  return callee?.type === "MemberExpression" && isGlobalOrBareIdentifier(callee.object, "AbortSignal");
}

function isNullishNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isUndefinedNode(target)) return true;
  return target.type === "Literal" && target.value === null;
}

type OptionsProblem = "missingSignal" | "redirectNotManual" | "spreadAfter" | undefined;

function inspectInitObject(
  context: RuleContext,
  node: AstNode | undefined,
  requireManualRedirect: boolean,
): OptionsProblem {
  const target = resolveConstExpr(node, context);
  if (target === undefined || isNullishNode(target)) return "missingSignal";
  if (target.type !== "ObjectExpression") {
    return requireManualRedirect ? "missingSignal" : undefined;
  }

  let signalAt = -1;
  let signalValid = false;
  let redirectAt = -1;
  let redirectManual = false;
  let lastSpreadAt = -1;

  for (const [index, prop] of (target.properties ?? []).entries()) {
    if (prop.type === "SpreadElement") {
      lastSpreadAt = index;
      continue;
    }
    if (prop.type !== "Property") continue;
    const key = getPropertyName(prop.key, Boolean(prop.computed));
    const value = isAstNode(prop.value) ? resolveConstExpr(prop.value, context) : undefined;

    if (key === "signal") {
      signalAt = index;
      signalValid = !isNullishNode(value);
    } else if (key === "redirect") {
      redirectAt = index;
      redirectManual = getStringValue(value) === "manual";
    }
  }

  // Without `requireManualRedirect`, an earlier spread like `{ ...opts }` supplies an unknown signal
  // unless an explicit `signal: null`/`undefined` comes after it.
  if (!requireManualRedirect) {
    if (signalAt === -1) {
      return lastSpreadAt >= 0 ? undefined : "missingSignal";
    }
    if (!signalValid && lastSpreadAt < signalAt) {
      return "missingSignal";
    }
    return undefined;
  }

  if (signalAt === -1 || !signalValid) {
    return "missingSignal";
  }
  if (redirectAt === -1 || !redirectManual) {
    return "redirectNotManual";
  }
  if (lastSpreadAt > Math.min(signalAt, redirectAt)) {
    return "spreadAfter";
  }
  return undefined;
}

function requestInitProblem(
  context: RuleContext,
  node: AstNode | undefined,
  requireManualRedirect: boolean,
): OptionsProblem {
  const target = resolveConstExpr(node, context);
  if (target?.type !== "NewExpression") return "missingSignal";
  if (getIdentifierName(unwrapExpression(target.callee)) !== "Request") return "missingSignal";
  return inspectInitObject(context, target.arguments?.[1], requireManualRedirect);
}

function isFetchCallee(context: RuleContext, rawCallee: AstNode | null | undefined): boolean {
  const callee = unwrapExpression(rawCallee);
  if (callee === undefined) return false;
  if (isGlobalOrBareIdentifier(callee, "fetch")) {
    return !(callee.type === "Identifier" && isShadowedIdentifier(context, callee, "fetch"));
  }
  const resolved = resolveConstExpr(callee, context);
  if (resolved !== undefined && resolved !== callee && isGlobalOrBareIdentifier(resolved, "fetch")) {
    return !(resolved.type === "Identifier" && isShadowedIdentifier(context, resolved, "fetch"));
  }
  return false;
}

export const requireFetchDeadline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an AbortSignal deadline (and optionally `redirect: 'manual'` on servers) on outbound fetch() calls, and a per-request signal on module-scope Upstash Redis clients.",
    },
    messages: {
      missingSignal:
        "Outbound fetch() call has no abort signal and can hang indefinitely; pass { signal: AbortSignal.timeout(ms) } or forward a caller AbortSignal.",
      redirectNotManual:
        'Server fetch() must set `redirect: "manual"` and inspect 3xx responses so credentials are never forwarded across redirects.',
      spreadAfter:
        'A spread after `signal` or `redirect` can overwrite them; put `...init` before `signal` and `redirect: "manual"`.',
      upstashSignalOnce:
        "This Upstash client outlives its `signal`: once that one AbortSignal fires, every later command fails or returns `null`. Pass a function so each request gets a fresh deadline: `signal: () => AbortSignal.timeout(ms)`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          requireManualRedirect: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as RequireFetchDeadlineOptions;
    const requireManualRedirect = options.requireManualRedirect === true;

    // Local names bound to Upstash's `Redis` class.
    const upstashRedis = new Set<string>();

    return {
      ImportDeclaration(node) {
        const src = getStringValue(node.source);
        if (src === undefined || !UPSTASH_MODULES.has(src)) return;
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (spec.type === "ImportSpecifier" && local !== undefined && getPropertyName(spec.imported) === "Redis") {
            upstashRedis.add(local);
          }
        }
      },
      NewExpression(node) {
        const name = getIdentifierName(unwrapExpression(node.callee));
        if (
          name !== undefined &&
          upstashRedis.has(name) &&
          hasOneShotUpstashSignal(context, node, node.arguments?.[0])
        ) {
          context.report({ node, messageId: "upstashSignalOnce" });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "fromEnv") {
          const host = getIdentifierName(unwrapExpression(callee.object));
          if (
            host !== undefined &&
            upstashRedis.has(host) &&
            hasOneShotUpstashSignal(context, node, node.arguments?.[0])
          ) {
            context.report({ node, messageId: "upstashSignalOnce" });
          }
          return;
        }
        if (!isFetchCallee(context, node.callee)) return;
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        const problem =
          args.length === 1
            ? requestInitProblem(context, args[0], requireManualRedirect)
            : inspectInitObject(context, args[1], requireManualRedirect);

        if (problem !== undefined) {
          context.report({ node, messageId: problem });
        }
      },
    };
  },
};
