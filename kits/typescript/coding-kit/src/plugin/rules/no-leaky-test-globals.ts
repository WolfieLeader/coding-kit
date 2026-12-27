import {
  type AstNode,
  asNodeList,
  closest,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isShadowedIdentifier,
  nameOf,
  resolveConstExpr,
  type RuleContext,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const OTHER_TEST_RUNNERS = new Set(["bun:test", "node:test", "@playwright/test", "@jest/globals"]);

const GLOBAL_OBJECTS = new Set(["globalThis", "global", "window", "self"]);

/** A test declared with `globals: true`, so without an import. A preload file or a fixture declares none. */
export const DECLARES_TEST = /(?<![.\w])(?:describe|it|test)(?:\.\w+)*\(/;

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

/** Hooks that run once, before the tests of a file or around those of a `describe`. */
const HOOKS = new Set(["afterAll", "afterEach", "beforeAll", "beforeEach", "hoisted"]);

/** Whether one `describe` holds every test of the file, so its hooks run for all of them. */
function isOnlyDescribe(callback: AstNode): boolean {
  const statement = callback.parent?.parent;
  const tests = asNodeList(statement?.parent?.body).filter(({ expression }) => {
    return expression?.type === "CallExpression" && /^(?:describe|it|test)$/.test(nameOf(expression.callee) ?? "");
  });
  return statement?.parent?.type === "Program" && tests.length === 1 && tests[0] === statement;
}

/** After them, or before the next test, the value is the one from before. */
const PUTS_BACK = new Set(["afterEach", "beforeEach", "finally"]);

/** What makes a change, and the function whose tests it covers, when that isn't the whole file. */
interface Maker {
  readonly by: string;
  readonly within?: AstNode | undefined;
}

/**
 * What makes a change: a hook of the file, `file` itself, a `finally`, a hook of one `describe`, which the other tests
 * don't expect, or a test. `function restore() { … }` is made by the `afterEach(restore)` or the `finally` that calls it.
 */
function madeBy(node: AstNode, context: RuleContext, isCall = false): Maker {
  let maker = "file";
  for (let child = node, parent = node.parent; parent != null; child = parent, parent = parent.parent) {
    if (parent.type === "TryStatement" && parent.finalizer === child) {
      return { by: "finally", within: enclosingFunction(parent) };
    }
    if (!FUNCTION_TYPES.has(child.type) && !(isCall && child === node)) continue;
    const caller = parent.type === "CallExpression" ? (nameOf(parent.callee) ?? "") : "";
    if (HOOKS.has(maker)) {
      return { by: maker.startsWith("after") || isOnlyDescribe(child) ? maker : "describe", within: child };
    }
    maker = HOOKS.has(caller) ? caller : "test";
    const name = isAstNode(child.id) ? child.id : parent.type === "VariableDeclarator" ? parent.id : null;
    if (name == null || isCall) continue;
    const calls = (findVariable(name, context)?.references ?? []).filter((ref) => ref.init !== true);
    const hook = calls.map(({ identifier }) => madeBy(identifier, context, true)).find(({ by }) => PUTS_BACK.has(by));
    if (hook !== undefined) return hook;
  }
  return { by: maker };
}

/** Whether a clean-up runs after this change: a hook of a `describe` around it, or the `finally` of the same test. */
function putsBack(cleanUp: Change, change: Change): boolean {
  const isAfter = PUTS_BACK.has(cleanUp.by) || (cleanUp.by === "afterAll" && change.by === "describe");
  const isSame = cleanUp.key === change.key || cleanUp.key === `${change.key.slice(0, change.key.lastIndexOf("."))}.*`;
  if (!isAfter || !isSame) return false;
  // A helper such as `setMode("dark")` runs wherever a test calls it.
  const isHelper = helperName(enclosingFunction(change.node)) !== undefined;
  if (cleanUp.within === undefined || isHelper) return true;
  // `test("a", withMode(() => { … }))`, where `withMode` calls what it got and puts the value back.
  const helper = helperName(closest(cleanUp.within, (at) => helperName(at) !== undefined));
  const isInHelper = (at: AstNode): boolean =>
    at.type === "CallExpression" && helper !== undefined && nameOf(at.callee) === helper;
  return closest(change.node, (at) => at === cleanUp.within || isInHelper(at)) !== undefined;
}

/** `withMode` for `function withMode() {}` and `const withMode = () => {}`. */
function helperName(fn: AstNode | undefined): string | undefined {
  if (fn === undefined || !FUNCTION_TYPES.has(fn.type)) return undefined;
  return nameOf(fn.id) ?? (fn.parent?.type === "VariableDeclarator" ? nameOf(fn.parent.id) : undefined);
}

/** `globalThis.fetch = original`, with `const original = globalThis.fetch;` before. */
function isPutBack(changed: AstNode, context: RuleContext): boolean {
  const { parent } = changed;
  const value = parent?.type === "AssignmentExpression" ? resolveConstExpr(parent.right, context) : undefined;
  return value !== undefined && context.sourceCode.getText(value) === context.sourceCode.getText(changed);
}

/** `process.env.TZ`, and `process.env.*` for `process.env[name]`, which can be any of them. */
function keyOf(node: AstNode, target: string): string {
  const owner = target === "process.env" ? target : "globalThis";
  return `${owner}.${getMemberPropertyName(unwrapExpression(node)) ?? "*"}`;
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

interface Change extends Maker {
  readonly node: AstNode;
  readonly target: string;
  readonly key: string;
  readonly isPutBack?: boolean;
}

/** React's own switch for tests, which every test of a file sets alike. */
const TEST_SWITCH = "globalThis.IS_REACT_ACT_ENVIRONMENT";

/** The changes that another test can see: made in a test or for one `describe`, and never put back. Once for each global. */
function findLeaks(changes: readonly Change[]): readonly Change[] {
  const leaks = new Map<string, Change>();
  for (const change of changes) {
    const { by, key } = change;
    if ((by !== "describe" && by !== "test") || change.isPutBack === true) continue;
    if (key === TEST_SWITCH || leaks.has(key)) continue;
    if (!changes.some((other) => putsBack(other, change))) leaks.set(key, change);
  }
  return [...leaks.values()];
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
    const text = context.sourceCode.getText();
    const changes: Change[] = [];
    const note = (node: AstNode, changed: AstNode | null | undefined): void => {
      const target = getLeakedGlobalTarget(context, changed);
      if (changed == null || target === undefined) return;
      changes.push({
        node,
        target,
        key: keyOf(changed, target),
        isPutBack: isPutBack(changed, context),
        ...madeBy(node, context),
      });
    };
    return {
      AssignmentExpression(node) {
        note(node, node.left);
        // `afterEach(() => { process.env = saved; })` puts every variable back.
        const left = unwrapExpression(node.left);
        if (getMemberPropertyName(left) === "env" && getIdentifierName(unwrapExpression(left?.object)) === "process") {
          const maker = madeBy(node, context);
          if (maker.by !== "test" && maker.by !== "describe")
            changes.push({ node, target: "process.env", key: "process.env.*", ...maker });
        }
      },
      UnaryExpression(node) {
        if (node.operator === "delete") note(node, node.argument);
      },
      "Program:exit"(node) {
        const sources = asNodeList(node.body).map((statement) => getStringValue(statement.source) ?? "");
        const hasOtherRunner = sources.some((source) => OTHER_TEST_RUNNERS.has(source));
        // `vi.stubEnv()` is Vitest's, and a setup file changes a global for every test.
        if ((hasOtherRunner && !sources.includes("vitest")) || !DECLARES_TEST.test(text)) return;
        for (const { node: change, target } of findLeaks(changes)) {
          context.report({ node: change, messageId: "leakyGlobal", data: { target } });
        }
      },
    };
  },
};
