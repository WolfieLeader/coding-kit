import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const THROWING_GLOBALS = new Set(["atob", "BigInt", "decodeURIComponent"]);
const EFFECT_TRY_METHODS = new Set(["try", "tryPromise"]);

const IN_PLACE_ARRAY_METHODS = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "from",
  "map",
  "reduce",
  "replace",
  "replaceAll",
  "some",
  "sort",
  "toSorted",
]);

function isFunctionNode(node: AstNode): boolean {
  return (
    node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression"
  );
}

function isStaticArgument(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal") return true;
  if (isStaticString(target)) return true;
  if (
    target.type === "UnaryExpression" &&
    (target.operator === "-" || target.operator === "+") &&
    unwrapExpression(target.argument)?.type === "Literal"
  ) {
    return true;
  }
  return false;
}

function getThrowingBuiltinName(context: RuleContext, rawNode: AstNode | null | undefined): string | undefined {
  const node = unwrapExpression(rawNode);
  if (node === undefined) return undefined;

  if (node.type === "MemberExpression" && getMemberPropertyName(node) === "parse") {
    const obj = unwrapExpression(node.object);
    if (isGlobalOrBareIdentifier(obj, "JSON")) {
      if (obj?.type === "Identifier" && isShadowedIdentifier(context, obj, "JSON")) {
        return undefined;
      }
      return "JSON.parse";
    }
    return undefined;
  }

  for (const name of THROWING_GLOBALS) {
    if (isGlobalOrBareIdentifier(node, name)) {
      if (node.type === "Identifier" && isShadowedIdentifier(context, node, name)) {
        return undefined;
      }
      return name;
    }
  }

  return undefined;
}

function isEffectTryCall(callee: AstNode | null | undefined): boolean {
  const target = unwrapExpression(callee);
  if (target?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(target);
  return (
    getIdentifierName(unwrapExpression(target.object)) === "Effect" &&
    method !== undefined &&
    EFFECT_TRY_METHODS.has(method)
  );
}

function isEffectTryCallback(fn: AstNode): boolean {
  const parent = fn.parent;
  if (parent === null || parent === undefined) return false;

  if (parent.type === "Property" && getPropertyName(parent.key, Boolean(parent.computed)) === "try") {
    const obj = parent.parent;
    const call = obj?.parent;
    return call?.type === "CallExpression" && call.arguments?.[0] === obj && isEffectTryCall(call.callee);
  }

  return parent.type === "CallExpression" && parent.arguments?.[0] === fn && isEffectTryCall(parent.callee);
}

function runsInPlace(fn: AstNode): boolean {
  if (fn.async === true || fn.generator === true) return false;
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  if (call.callee === fn) return true;
  if (!(call.arguments ?? []).includes(fn)) return false;

  const callee = unwrapExpression(call.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee);
  return method !== undefined && IN_PLACE_ARRAY_METHODS.has(method) && getRootIdentifierName(callee) !== "Effect";
}

function isInsideGuardedTry(node: AstNode): boolean {
  let child: AstNode = node;
  for (
    let current = node.parent;
    current !== null && current !== undefined;
    child = current, current = current.parent
  ) {
    if (current.type === "TryStatement") {
      const tryBlock = (current as AstNode & { readonly block?: AstNode | null; readonly handler?: AstNode | null })
        .block;
      const handler = (current as AstNode & { readonly handler?: AstNode | null }).handler;
      if (tryBlock === child && handler !== null && handler !== undefined) {
        return true;
      }
    }
    if (isFunctionNode(current) && !runsInPlace(current)) {
      return isEffectTryCallback(current);
    }
  }
  return false;
}

export const noUnguardedThrowingBuiltin: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require `JSON.parse`, `decodeURIComponent`, `atob`, and `BigInt` with dynamic arguments to run inside a `try/catch` block or `Effect.try` / `Effect.tryPromise`.",
    },
    messages: {
      unguarded:
        "`{{name}}` throws on malformed input and nothing here catches it. Wrap the call in `Effect.try({ try, catch })` with a tagged error or a `try/catch` block, then validate the output with a schema.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const name = getThrowingBuiltinName(context, node.callee);
        const args = node.arguments ?? [];
        if (name !== undefined && !args.every((arg) => isStaticArgument(arg)) && !isInsideGuardedTry(node)) {
          context.report({ node, messageId: "unguarded", data: { name } });
        }

        for (const arg of args) {
          const passed = getThrowingBuiltinName(context, arg);
          if (passed !== undefined && !isInsideGuardedTry(arg)) {
            context.report({ node: arg, messageId: "unguarded", data: { name: passed } });
          }
        }
      },
    };
  },
};
