import {
  getIdentifierName,
  getPropertyName,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isUndefinedNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

function isNullishNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isUndefinedNode(target)) return true;
  return target.type === "Literal" && target.value === null;
}

function optionsSignalStatus(node: AstNode | undefined): "present" | "missing" | "unknown" {
  const target = unwrapExpression(node);
  if (target === undefined || isNullishNode(target)) return "missing";
  if (target.type !== "ObjectExpression") return "unknown";

  // Walk properties in source order so `{ ...opts, signal: null }` stays missing
  // while `{ signal: null, ...opts }` treats the later spread as unknown/present.
  let status: "present" | "missing" = "missing";
  for (const prop of target.properties ?? []) {
    if (prop.type === "SpreadElement") {
      status = "present";
      continue;
    }
    if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "signal") {
      const value = isAstNode(prop.value) ? prop.value : undefined;
      status = isNullishNode(value) ? "missing" : "present";
    }
  }
  return status;
}

function isRequestWithSignal(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "NewExpression") return false;
  if (getIdentifierName(unwrapExpression(target.callee)) !== "Request") return false;
  const initArg = target.arguments?.[1];
  return optionsSignalStatus(initArg) !== "missing";
}

export const requireFetchDeadline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Require an AbortSignal deadline on outbound fetch() calls to prevent unbounded hangs.",
    },
    messages: {
      missingSignal:
        "Outbound fetch() call has no abort signal and can hang indefinitely; pass { signal: AbortSignal.timeout(ms) } or forward a caller AbortSignal.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isGlobalOrBareIdentifier(node.callee, "fetch")) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "Identifier" && isShadowedIdentifier(context, callee, "fetch")) {
          return;
        }
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        if (args.length === 1) {
          if (isRequestWithSignal(args[0])) return;
          context.report({ node, messageId: "missingSignal" });
          return;
        }

        const status = optionsSignalStatus(args[1]);
        if (status === "missing") {
          context.report({ node, messageId: "missingSignal" });
        }
      },
    };
  },
};
