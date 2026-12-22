import {
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getRootIdentifierName,
  isAstNode,
  isTransparentWrapper,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DRIZZLE_DB_METHODS = new Set([
  "select",
  "selectDistinct",
  "selectDistinctOn",
  "insert",
  "update",
  "delete",
  "execute",
  "batch",
  "run",
  "all",
  "get",
  "values",
  "with",
  "$count",
  "transaction",
]);

const NON_DB_CALL_OWNERS = new Set(["console", "expect", "assert", "Redacted", "Object", "Reflect"]);

interface TxScope {
  readonly fnNode: AstNode;
  readonly outerKey: string;
  readonly txParamName: string | undefined;
}

/** Return a canonical dotted path for simple receiver expressions (`db`, `this.db`, `ctx.db`). */
function receiverPath(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "ThisExpression") return "this";
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression" && !target.computed) {
    const base = receiverPath(target.object);
    const prop = getMemberPropertyName(target);
    if (base !== undefined && prop !== undefined) {
      return `${base}.${prop}`;
    }
  }
  return undefined;
}

function firstParamName(fnNode: AstNode): string | undefined {
  const first = fnNode.params?.[0];
  if (first === undefined) return undefined;
  if (first.type === "Identifier") return getIdentifierName(first);
  if (first.type === "AssignmentPattern") return getIdentifierName(first.left);
  return undefined;
}

function isTxCallback(node: AstNode | undefined): boolean {
  return node !== undefined && (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression");
}

/**
 * True when the transaction is an Effect. Drizzle's Effect drivers run the callback in the client's
 * `withTransaction`, which keeps the connection in the fiber, so the outer handle runs inside the transaction too.
 * An async callback is a promise driver's.
 */
function isEffectTransaction(call: AstNode, callback: AstNode): boolean {
  if (callback.async === true) return false;
  let parent = call.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) parent = parent.parent;
  if (parent?.type === "YieldExpression") return parent.delegate === true;
  if (parent?.type === "MemberExpression" && getMemberPropertyName(parent) === "pipe") return true;
  const body = isAstNode(callback.body) ? callback.body : undefined;
  const last = getBlockStatements(body).at(-1);
  const result = unwrapExpression(last?.type === "ReturnStatement" ? last.argument : body);
  // `Effect.runPromise(...)` returns a promise, for a promise driver.
  return (
    result?.type === "CallExpression" &&
    getRootIdentifierName(result.callee) === "Effect" &&
    getMemberPropertyName(unwrapExpression(result.callee))?.startsWith("run") !== true
  );
}

function isDrizzleUsage(member: AstNode): boolean {
  const prop = getMemberPropertyName(member);
  if (prop === undefined) return false;
  if (prop === "query") {
    return member.parent?.type === "MemberExpression" && member.parent.object === member;
  }
  if (!DRIZZLE_DB_METHODS.has(prop)) return false;
  return member.parent?.type === "CallExpression" && member.parent.callee === member;
}

export const drizzleNoOuterDbInTx: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow using the outer Drizzle db handle inside a .transaction((tx) => ...) callback instead of the transaction handle.",
    },
    messages: {
      outerDbInTx:
        "Used outer '{{outer}}' inside a transaction callback; use the transaction handle '{{tx}}' so this query runs inside the transaction and cannot deadlock the pool.",
    },
    schema: [],
  },
  create(context) {
    const scopeStack: TxScope[] = [];
    const pendingScopes = new WeakMap<AstNode, TxScope>();

    const enterFn = (node: AstNode): void => {
      const pending = pendingScopes.get(node);
      if (pending !== undefined) {
        scopeStack.push(pending);
      }
    };

    const exitFn = (node: AstNode): void => {
      const top = scopeStack[scopeStack.length - 1];
      if (top !== undefined && top.fnNode === node) {
        scopeStack.pop();
      }
    };

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "transaction") {
          const callback = unwrapExpression(node.arguments?.[0]);
          if (callback !== undefined && isTxCallback(callback) && !isEffectTransaction(node, callback)) {
            const outerKey = receiverPath(callee.object);
            const txParamName = firstParamName(callback);
            if (outerKey !== undefined && (txParamName === undefined || txParamName !== outerKey)) {
              pendingScopes.set(callback, { fnNode: callback, outerKey, txParamName });
            }
          }
          return;
        }

        if (scopeStack.length === 0) return;
        const calleeOwner =
          callee?.type === "MemberExpression"
            ? getIdentifierName(unwrapExpression(callee.object))
            : getIdentifierName(callee);
        if (calleeOwner !== undefined && NON_DB_CALL_OWNERS.has(calleeOwner)) return;

        for (const rawArg of node.arguments ?? []) {
          const arg = unwrapExpression(rawArg.type === "SpreadElement" ? rawArg.argument : rawArg);
          if (arg === undefined) continue;
          const candidates: AstNode[] =
            arg.type === "ObjectExpression"
              ? (arg.properties ?? []).flatMap((p) => (p.type === "Property" && isAstNode(p.value) ? [p.value] : []))
              : [arg];
          for (const candidate of candidates) {
            const key = receiverPath(candidate);
            if (key === undefined) continue;
            for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
              const scope = scopeStack[i];
              if (scope === undefined) continue;
              if (scope.txParamName !== undefined && key === scope.txParamName) break;
              if (key === scope.outerKey) {
                context.report({
                  node: candidate,
                  messageId: "outerDbInTx",
                  data: { outer: scope.outerKey, tx: scope.txParamName ?? "tx" },
                });
                break;
              }
            }
          }
        }
      },

      ArrowFunctionExpression: enterFn,
      "ArrowFunctionExpression:exit": exitFn,
      FunctionExpression: enterFn,
      "FunctionExpression:exit": exitFn,

      MemberExpression(node) {
        if (scopeStack.length === 0) return;
        if (!isDrizzleUsage(node)) return;

        const objectKey = receiverPath(node.object);
        if (objectKey === undefined) return;

        for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
          const scope = scopeStack[i];
          if (scope === undefined) continue;
          if (scope.txParamName !== undefined && objectKey === scope.txParamName) {
            return;
          }
          if (objectKey === scope.outerKey) {
            context.report({
              node,
              messageId: "outerDbInTx",
              data: {
                outer: scope.outerKey,
                tx: scope.txParamName ?? "tx",
              },
            });
            return;
          }
        }
      },
    };
  },
};
