import {
  type AstNode,
  getIdentifierName,
  getMemberPropertyName,
  isShadowedIdentifier,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const GLOBAL_OBJECTS = new Set(["globalThis", "global", "window", "self"]);

/** Playwright methods that send their callback to the browser, where the test process's globals do not exist. */
const BROWSER_CALLBACK_METHODS = new Set([
  "$eval",
  "$$eval",
  "addInitScript",
  "evaluate",
  "evaluateAll",
  "evaluateHandle",
  "waitForFunction",
]);

function isInBrowserCallback(node: AstNode): boolean {
  let child = node;
  let parent = node.parent;
  while (parent !== null && parent !== undefined) {
    if (
      (child.type === "ArrowFunctionExpression" || child.type === "FunctionExpression") &&
      parent.type === "CallExpression" &&
      BROWSER_CALLBACK_METHODS.has(getMemberPropertyName(unwrapExpression(parent.callee)) ?? "")
    ) {
      return true;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}

function getLeakedGlobalTarget(context: RuleContext, target: AstNode | null | undefined): string | undefined {
  const node = unwrapExpression(target);
  if (node?.type !== "MemberExpression") return undefined;
  const obj = unwrapExpression(node.object);
  if (obj === undefined) return undefined;

  // `process.env.FOO = ...` or `delete process.env.FOO`
  if (obj.type === "MemberExpression") {
    const rootName = getIdentifierName(unwrapExpression(obj.object));
    const midProp = getMemberPropertyName(obj);
    if (rootName === "process" && midProp === "env" && !isShadowedIdentifier(context, node, "process")) {
      return "process.env";
    }
    return undefined;
  }

  // `globalThis.foo = ...`, `window.foo = ...`, `global.foo = ...`, `self.foo = ...`
  const objName = getIdentifierName(obj);
  if (
    objName !== undefined &&
    GLOBAL_OBJECTS.has(objName) &&
    !isShadowedIdentifier(context, node, objName) &&
    !isInBrowserCallback(node)
  ) {
    return objName;
  }

  return undefined;
}

export const noLeakyTestGlobals: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow direct mutation of process.env or global objects in tests; use vi.stubEnv() / vi.stubGlobal() so Vitest restores them automatically.",
      recommended: true,
    },
    schema: [],
    messages: {
      leakyGlobal:
        "Direct mutation of `{{target}}` leaks state across shuffled tests. Use `vi.stubEnv()` or `vi.stubGlobal()` instead.",
    },
  },
  create(context) {
    return {
      AssignmentExpression(node) {
        const target = getLeakedGlobalTarget(context, node.left);
        if (target !== undefined) {
          context.report({ node, messageId: "leakyGlobal", data: { target } });
        }
      },
      UnaryExpression(node) {
        if (node.operator !== "delete") return;
        const target = getLeakedGlobalTarget(context, node.argument);
        if (target !== undefined) {
          context.report({ node, messageId: "leakyGlobal", data: { target } });
        }
      },
    };
  },
};
