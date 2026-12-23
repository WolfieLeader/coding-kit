import {
  type AstNode,
  asNodeList,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isShadowedIdentifier,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const OTHER_TEST_RUNNERS = new Set(["bun:test", "node:test", "@playwright/test", "@jest/globals"]);

const GLOBAL_OBJECTS = new Set(["globalThis", "global", "window", "self"]);

/** A test declared with `globals: true`, so without an import. A preload file or a fixture declares none. */
const DECLARES_TEST = /(?<![.\w])(?:describe|it|test)(?:\.\w+)*\(/;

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
    // `vi.stubEnv()` is Vitest's.
    let isVitest = false;
    return {
      Program(node) {
        const sources = asNodeList(node.body).map((statement) => getStringValue(statement.source) ?? "");
        const hasOtherRunner = sources.some((source) => OTHER_TEST_RUNNERS.has(source));
        isVitest = sources.includes("vitest") || (!hasOtherRunner && DECLARES_TEST.test(context.sourceCode.getText()));
      },
      AssignmentExpression(node) {
        if (!isVitest) return;
        const target = getLeakedGlobalTarget(context, node.left);
        if (target !== undefined) {
          context.report({ node, messageId: "leakyGlobal", data: { target } });
        }
      },
      UnaryExpression(node) {
        if (node.operator !== "delete" || !isVitest) return;
        const target = getLeakedGlobalTarget(context, node.argument);
        if (target !== undefined) {
          context.report({ node, messageId: "leakyGlobal", data: { target } });
        }
      },
    };
  },
};
