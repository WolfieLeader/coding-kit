import {
  getIdentifierName,
  getMemberPropertyName,
  getRootIdentifierName,
  isAstNode,
  isConstantLiteral,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const COMPARING_MATCHERS = new Set([
  "toBe",
  "toEqual",
  "toStrictEqual",
  "toMatchObject",
  "toContain",
  "toContainEqual",
  "toHaveLength",
]);

const TEST_CALL_NAMES = new Set(["test", "it"]);
/** The members of `test` that still declare a test; the rest are hooks (`beforeEach`), groups (`describe`) and tools (`mock`). */
const TEST_MODIFIERS = new Set([
  "only",
  "concurrent",
  "sequential",
  "serial",
  // @effect/vitest
  "effect",
  "live",
  "scoped",
  "scopedLive",
]);
const ASSERTION_HELPER_PATTERN = /(?:^|[^a-z])(?:expect|assert|verify|check|should|must)/i;

function findExpectCall(callee: AstNode): AstNode | undefined {
  let current = unwrapExpression(callee.object);
  while (current?.type === "MemberExpression") {
    current = unwrapExpression(current.object);
  }
  if (current?.type !== "CallExpression") return undefined;
  const callCallee = unwrapExpression(current.callee);
  const name =
    callCallee?.type === "MemberExpression" ? getRootIdentifierName(callCallee) : getIdentifierName(callCallee);
  return name === "expect" ? current : undefined;
}

function isLiteralExpected(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (isConstantLiteral(target)) return true;
  if (target.type === "ObjectExpression" || target.type === "ArrayExpression") return true;
  if (
    target.type === "UnaryExpression" &&
    (target.operator === "-" || target.operator === "+") &&
    isConstantLiteral(target.argument)
  ) {
    return true;
  }
  return false;
}

function getTestCallback(node: AstNode): AstNode | undefined {
  const callee = unwrapExpression(node.callee);
  if (callee === undefined) return undefined;
  const root = callee.type === "MemberExpression" ? getRootIdentifierName(callee) : getIdentifierName(callee);
  if (root === undefined || !TEST_CALL_NAMES.has(root)) return undefined;

  for (let part = callee; part.type === "MemberExpression";) {
    const object = unwrapExpression(part.object);
    if (object === undefined || !TEST_MODIFIERS.has(getMemberPropertyName(part) ?? "")) return undefined;
    part = object;
  }

  for (const arg of node.arguments ?? []) {
    const target = unwrapExpression(arg);
    if (target?.type === "ArrowFunctionExpression" || target?.type === "FunctionExpression") {
      return target;
    }
  }
  return undefined;
}

interface NoUnfailableTestOptions {
  readonly assertFunctionNames?: readonly string[];
}

function hasAnyAssertionOrHelper(callback: AstNode, extraAssertNames: ReadonlySet<string>): boolean {
  const body = callback.body;
  if (!isAstNode(body)) return true;
  let found = false;
  walkAst(body, (current) => {
    if (found) return false;
    if (current.type === "CallExpression") {
      const callee = unwrapExpression(current.callee);
      const root = callee?.type === "MemberExpression" ? getRootIdentifierName(callee) : getIdentifierName(callee);
      const method = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : undefined;
      if (
        root === "expect" ||
        root === "expectTypeOf" ||
        root === "assert" ||
        root === "assertType" ||
        (root !== undefined && (ASSERTION_HELPER_PATTERN.test(root) || extraAssertNames.has(root))) ||
        (method !== undefined && (ASSERTION_HELPER_PATTERN.test(method) || extraAssertNames.has(method)))
      ) {
        found = true;
        return false;
      }
    }
    return undefined;
  });
  return found;
}

export const noUnfailableTest: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require at least one assertion in every test and disallow constant or restated assertions that cannot fail.",
    },
    messages: {
      noAssertion:
        "This test has no `expect(...)` or assertion helper call, so it passes even if behavior breaks. Add a concrete assertion on the outcome.",
      constant:
        "expect() receives a constant value so this assertion cannot fail; pass the value computed by the code under test.",
      restated:
        "This asserts that '{{name}}' equals a literal written in the test, which restates the constant rather than testing behavior; test the behavior '{{name}}' drives.",
    },
    schema: [
      {
        type: "object",
        properties: {
          assertFunctionNames: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoUnfailableTestOptions;
    const extraAssertNames = new Set<string>(options.assertFunctionNames ?? []);
    const imported = new Set<string>();

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers ?? []) {
          const localName = getIdentifierName(specifier.local);
          if (localName !== undefined) imported.add(localName);
        }
      },
      CallExpression(node) {
        const testCallback = getTestCallback(node);
        if (testCallback !== undefined && !hasAnyAssertionOrHelper(testCallback, extraAssertNames)) {
          context.report({ node, messageId: "noAssertion" });
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const matcherName = getMemberPropertyName(callee);
        if (matcherName === undefined) return;

        const expectCall = findExpectCall(callee);
        if (expectCall === undefined) return;

        const actual = expectCall.arguments?.[0];
        if (actual === undefined) return;

        if (isConstantLiteral(actual)) {
          context.report({ node: actual, messageId: "constant" });
          return;
        }

        const root = getRootIdentifierName(actual);
        const expected = node.arguments?.[0];
        if (
          root !== undefined &&
          imported.has(root) &&
          COMPARING_MATCHERS.has(matcherName) &&
          isLiteralExpected(expected)
        ) {
          context.report({
            node: actual,
            messageId: "restated",
            data: { name: context.sourceCode.getText(actual) },
          });
        }
      },
    };
  },
};
