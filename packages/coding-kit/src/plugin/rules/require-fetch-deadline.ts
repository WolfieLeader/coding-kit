import {
  getIdentifierName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isUndefinedNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface RequireFetchDeadlineOptions {
  readonly requireManualRedirect?: boolean;
}

function isNullishNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isUndefinedNode(target)) return true;
  return target.type === "Literal" && target.value === null;
}

type OptionsProblem = "missingSignal" | "redirectNotManual" | "spreadAfter" | undefined;

function inspectInitObject(node: AstNode | undefined, requireManualRedirect: boolean): OptionsProblem {
  const target = unwrapExpression(node);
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
    const value = isAstNode(prop.value) ? prop.value : undefined;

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

function requestInitProblem(node: AstNode | undefined, requireManualRedirect: boolean): OptionsProblem {
  const target = unwrapExpression(node);
  if (target?.type !== "NewExpression") return "missingSignal";
  if (getIdentifierName(unwrapExpression(target.callee)) !== "Request") return "missingSignal";
  return inspectInitObject(target.arguments?.[1], requireManualRedirect);
}

export const requireFetchDeadline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an AbortSignal deadline (and optionally `redirect: 'manual'` on servers) on outbound fetch() calls.",
    },
    messages: {
      missingSignal:
        "Outbound fetch() call has no abort signal and can hang indefinitely; pass { signal: AbortSignal.timeout(ms) } or forward a caller AbortSignal.",
      redirectNotManual:
        'Server fetch() must set `redirect: "manual"` and inspect 3xx responses so credentials are never forwarded across redirects.',
      spreadAfter:
        'A spread after `signal` or `redirect` can overwrite them; put `...init` before `signal` and `redirect: "manual"`.',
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

    return {
      CallExpression(node) {
        if (!isGlobalOrBareIdentifier(node.callee, "fetch")) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "Identifier" && isShadowedIdentifier(context, callee, "fetch")) {
          return;
        }
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        const problem =
          args.length === 1
            ? requestInitProblem(args[0], requireManualRedirect)
            : inspectInitObject(args[1], requireManualRedirect);

        if (problem !== undefined) {
          context.report({ node, messageId: problem });
        }
      },
    };
  },
};
