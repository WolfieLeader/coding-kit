import {
  FUNCTION_TYPES,
  getBlockStatements,
  getIdentifierName,
  isAstNode,
  patternContainsName,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

function isDirectSelfCall(rawExpr: AstNode | null | undefined, fnName: string): boolean {
  const expr = unwrapExpression(rawExpr);
  if (expr === undefined) return false;
  if (expr.type === "AwaitExpression") return isDirectSelfCall(expr.argument, fnName);
  // `depth(node.parent) + 1` runs both sides, unlike `&&`, `||` and `??`.
  if (expr.type === "BinaryExpression") {
    return isDirectSelfCall(expr.left, fnName) || isDirectSelfCall(expr.right, fnName);
  }
  if (expr.type !== "CallExpression") return false;
  return getIdentifierName(unwrapExpression(expr.callee)) === fnName;
}

function getNamedFunctionInfo(node: AstNode): { readonly name: string; readonly body: AstNode } | undefined {
  if (node.type === "FunctionDeclaration") {
    const name = getIdentifierName(node.id);
    const body = isAstNode(node.body) ? node.body : undefined;
    return name !== undefined && body !== undefined ? { name, body } : undefined;
  }
  if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") {
    const body = isAstNode(node.body) ? node.body : undefined;
    if (body === undefined) return undefined;
    const directName = getIdentifierName(node.id);
    if (directName !== undefined) return { name: directName, body };
    const parent = node.parent;
    if (parent?.type === "VariableDeclarator" && parent.init === node) {
      const varName = getIdentifierName(parent.id);
      if (varName !== undefined) return { name: varName, body };
    }
  }
  return undefined;
}

function isTerminationOrBranch(stmt: AstNode): boolean {
  return (
    stmt.type === "IfStatement" ||
    stmt.type === "SwitchStatement" ||
    stmt.type === "ForStatement" ||
    stmt.type === "ForOfStatement" ||
    stmt.type === "ForInStatement" ||
    stmt.type === "WhileStatement" ||
    stmt.type === "DoWhileStatement" ||
    stmt.type === "TryStatement" ||
    stmt.type === "ThrowStatement"
  );
}

/** `await sleep(1000)` gives the stack back, so a call after it can go on for ever: `await step(); return poll();`. */
function pauses(stmt: AstNode): boolean {
  let found = false;
  walkAst(stmt, (node) => {
    if (FUNCTION_TYPES.has(node.type)) return false;
    found ||= node.type === "AwaitExpression";
    return !found;
  });
  return found;
}

function hasUnconditionalSelfCall(body: AstNode, fnName: string): AstNode | undefined {
  if (body.type !== "BlockStatement") {
    return isDirectSelfCall(body, fnName) ? body : undefined;
  }

  for (const stmt of getBlockStatements(body)) {
    if (isTerminationOrBranch(stmt)) {
      return undefined;
    }
    if (stmt.type === "ReturnStatement") {
      return isDirectSelfCall(stmt.argument, fnName) ? stmt : undefined;
    }
    if (stmt.type === "ExpressionStatement" && isDirectSelfCall(stmt.expression, fnName)) {
      return stmt;
    }
    if (stmt.type === "VariableDeclaration") {
      for (const decl of stmt.declarations ?? []) {
        if (isDirectSelfCall(decl.init, fnName)) {
          return decl;
        }
        if (patternContainsName(decl.id, fnName)) {
          return undefined;
        }
      }
    }
    if (pauses(stmt)) return undefined;
  }
  return undefined;
}

export const noUnconditionalSelfRecursion: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow functions whose unconditional entry path directly calls themselves with no base case, guaranteeing a stack overflow.",
    },
    messages: {
      unconditionalRecursion:
        "`{{name}}()` calls itself unconditionally before any branch or base case, causing guaranteed infinite recursion and stack overflow.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: AstNode): void => {
      const info = getNamedFunctionInfo(node);
      if (info === undefined) return;
      // Parameter shadowing the function name (`const run = (run: () => void) => run()`) is not self-recursion.
      if ((node.params ?? []).some((param) => patternContainsName(param, info.name))) return;
      const offending = hasUnconditionalSelfCall(info.body, info.name);
      if (offending !== undefined) {
        context.report({ node: offending, messageId: "unconditionalRecursion", data: { name: info.name } });
      }
    };

    return {
      FunctionDeclaration: check,
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    };
  },
};
