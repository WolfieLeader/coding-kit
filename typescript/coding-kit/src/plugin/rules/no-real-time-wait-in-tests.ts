import {
  createBunTracker,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  resolveBunApi,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const TIMER_GLOBALS = ["setTimeout", "setInterval"] as const;
const TIMER_MODULES = new Set(["node:timers", "timers", "node:timers/promises", "timers/promises"]);
const TIMER_METHODS = new Set(["setTimeout", "setInterval"]);
/** Bun's sleeps. On Bun 1.5.0 fake timers drive `Bun.sleep` like setTimeout, but `Bun.sleepSync` blocks for real. */
const BUN_SLEEPS = new Set(["sleep", "sleepSync"]);
/**
 * Playwright state reads and the web-first assertion that retries the same check. The reads return at once:
 * isVisible and isHidden also mark their `timeout` option "@deprecated This option is ignored"
 * (playwright-core 1.66.1 types/types.d.ts:16481-16512).
 */
const ONE_SHOT_CHECKS = new Map([
  ["isVisible", "toBeVisible"],
  ["isHidden", "toBeHidden"],
  ["isEnabled", "toBeEnabled"],
  ["isDisabled", "toBeDisabled"],
  ["isChecked", "toBeChecked"],
  ["isEditable", "toBeEditable"],
]);
const TIMEOUT_IGNORED = new Set(["isVisible", "isHidden"]);
/** Unit test runners: their files drive no browser, so an `isEnabled()` there is the code under test's. */
const UNIT_TEST_MODULES = new Set(["vitest", "@jest/globals", "bun:test", "node:test"]);

/** `expect(await locator.isVisible())` or `expect.soft(...)`: the read and its web-first assertion. */
function oneShotAssertion(node: AstNode): { readonly method: string; readonly assertion: string } | undefined {
  const callee = unwrapExpression(node.callee);
  const isExpect =
    getIdentifierName(callee) === "expect" ||
    (callee?.type === "MemberExpression" &&
      getMemberPropertyName(callee) === "soft" &&
      getIdentifierName(unwrapExpression(callee.object)) === "expect");
  const arg = unwrapExpression(node.arguments?.[0]);
  if (!isExpect || arg?.type !== "AwaitExpression") return undefined;
  const read = unwrapExpression(arg.argument);
  const readCallee = read?.type === "CallExpression" ? unwrapExpression(read.callee) : undefined;
  if (readCallee?.type !== "MemberExpression") return undefined;
  const method = getMemberPropertyName(readCallee);
  const assertion = method === undefined ? undefined : ONE_SHOT_CHECKS.get(method);
  return method === undefined || assertion === undefined ? undefined : { method, assertion };
}

/** `locator.isVisible({ timeout })` or `page.isHidden(selector, { timeout })`. */
function hasTimeoutOption(node: AstNode): boolean {
  return (node.arguments ?? []).some((arg) => {
    const options = unwrapExpression(arg);
    return options?.type === "ObjectExpression" && getObjectProperty(options, "timeout") !== undefined;
  });
}

/** `expect(await locator.isVisible())`, or `locator.isVisible({ timeout })` whose `timeout` Playwright ignores. */
function oneShotProblem(node: AstNode):
  | {
      readonly messageId: "oneShotAssertion" | "ignoredTimeout";
      readonly data: { readonly method: string; readonly assertion: string };
    }
  | undefined {
  const asserted = oneShotAssertion(node);
  if (asserted !== undefined) return { messageId: "oneShotAssertion", data: asserted };
  const callee = unwrapExpression(node.callee);
  const method = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : undefined;
  const assertion = method === undefined ? undefined : ONE_SHOT_CHECKS.get(method);
  if (method === undefined || assertion === undefined || !TIMEOUT_IGNORED.has(method) || !hasTimeoutOption(node)) {
    return undefined;
  }
  return { messageId: "ignoredTimeout", data: { method, assertion } };
}

export const noRealTimeWaitInTests: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow real-time timers, sleeps, Playwright `networkidle` waits and one-shot Playwright state checks in tests to prevent flakiness and slow suites.",
    },
    messages: {
      realTimeWait:
        "Avoid real-time waits ('{{name}}') in tests, which cause flakiness and slow suites; use fake timers (`vi.useFakeTimers()`, or `jest.useFakeTimers()` in `bun:test`), deterministic condition waits, or Effect TestClock instead.",
      networkIdle:
        '`waitUntil: "networkidle"` waits for 500ms of network silence rather than a concrete page state and is discouraged by Playwright. Wait for a web-first assertion, `waitForResponse`, or `waitForFunction` instead.',
      ignoredTimeout:
        "Playwright ignores `timeout` on `{{method}}()`: it returns the state right now, so this check does not wait. Use `await expect(locator).{{assertion}}()`, which retries until its timeout.",
      oneShotAssertion:
        "`expect(await locator.{{method}}())` checks once, so it fails whenever the page is a moment slow. Use `await expect(locator).{{assertion}}()`, which retries until its timeout.",
    },
    schema: [],
  },
  create(context) {
    const importedTimerFns = new Map<string, string>();
    const importedTimerNamespaces = new Set<string>();
    const schedulerWaitAliases = new Set<string>();
    const bunTracker = createBunTracker();
    let usesFakeTimers = false;
    let unitTest = false;

    const isUnshadowedScheduler = (node: AstNode | null | undefined): boolean => {
      const target = resolveConstExpr(node, context);
      if (target === undefined || !isGlobalOrBareIdentifier(target, "scheduler")) return false;
      if (target.type === "Identifier" && isShadowedIdentifier(context, target, "scheduler")) {
        return false;
      }
      return true;
    };

    return {
      Program(node) {
        const text = context.sourceCode.getText(node);
        if (/\b(?:vi|jest)\.useFakeTimers\s*\(/.test(text)) {
          usesFakeTimers = true;
        }
        unitTest =
          /\b(?:vi|jest)\.\w+\s*\(/.test(text) ||
          getBlockStatements(node).some(
            (statement) =>
              statement.type === "ImportDeclaration" && UNIT_TEST_MODULES.has(getStringValue(statement.source) ?? ""),
          );
      },
      VariableDeclarator(node) {
        bunTracker.onVariableDeclarator(node);
        const init = unwrapExpression(node.init);
        if (init === undefined) return;
        if (node.id?.type === "ObjectPattern" && isUnshadowedScheduler(init)) {
          for (const prop of node.id.properties ?? []) {
            if (prop.type !== "Property") continue;
            if (getPropertyName(prop.key, Boolean(prop.computed)) === "wait" && isAstNode(prop.value)) {
              const alias = getIdentifierName(prop.value);
              if (alias !== undefined) schedulerWaitAliases.add(alias);
            }
          }
          return;
        }
        if (
          init.type === "MemberExpression" &&
          getMemberPropertyName(init) === "wait" &&
          isUnshadowedScheduler(init.object)
        ) {
          const alias = getIdentifierName(node.id);
          if (alias !== undefined) schedulerWaitAliases.add(alias);
        }
      },
      ImportDeclaration(node) {
        bunTracker.onImportDeclaration(node);
        const source = getStringValue(node.source);
        if (source === undefined || !TIMER_MODULES.has(source)) return;
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (local === undefined) continue;
          if (spec.type === "ImportSpecifier") {
            const importedNode = (spec as AstNode & { readonly imported?: AstNode | null }).imported;
            const imported = getIdentifierName(importedNode) ?? getStringValue(importedNode) ?? local;
            if (TIMER_METHODS.has(imported)) {
              importedTimerFns.set(local, imported);
            }
          } else {
            importedTimerNamespaces.add(local);
          }
        }
      },
      Property(node) {
        const key = getPropertyName(node.key, Boolean(node.computed));
        if (key === "waitUntil" && isAstNode(node.value) && getStringValue(node.value) === "networkidle") {
          context.report({ node, messageId: "networkIdle" });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;

        const bunMethod = resolveBunApi(callee, bunTracker, context);
        if (bunMethod !== undefined && BUN_SLEEPS.has(bunMethod) && (bunMethod === "sleepSync" || !usesFakeTimers)) {
          context.report({ node, messageId: "realTimeWait", data: { name: `Bun.${bunMethod}` } });
          return;
        }

        const bareName = getIdentifierName(callee);
        if (bareName !== undefined && schedulerWaitAliases.has(bareName)) {
          context.report({
            node,
            messageId: "realTimeWait",
            data: { name: "scheduler.wait" },
          });
          return;
        }
        if (!usesFakeTimers && bareName !== undefined) {
          const importedName = importedTimerFns.get(bareName);
          if (importedName !== undefined) {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: importedName },
            });
            return;
          }
        }

        if (!usesFakeTimers) {
          for (const timer of TIMER_GLOBALS) {
            if (isGlobalOrBareIdentifier(callee, timer)) {
              if (callee.type === "Identifier" && isShadowedIdentifier(context, callee, timer)) {
                return;
              }
              context.report({
                node,
                messageId: "realTimeWait",
                data: { name: timer },
              });
              return;
            }
          }
        }

        const oneShot = unitTest ? undefined : oneShotProblem(node);
        if (oneShot !== undefined) {
          context.report({ node, ...oneShot });
          return;
        }

        if (callee.type === "MemberExpression") {
          const method = getMemberPropertyName(callee);
          if (method === "waitForTimeout") {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: method },
            });
            return;
          }
          if (method === "wait" && isUnshadowedScheduler(callee.object)) {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: "scheduler.wait" },
            });
            return;
          }
          if (!usesFakeTimers && method !== undefined && TIMER_METHODS.has(method)) {
            const objName = getIdentifierName(unwrapExpression(callee.object));
            if (objName !== undefined && importedTimerNamespaces.has(objName)) {
              context.report({
                node,
                messageId: "realTimeWait",
                data: { name: method },
              });
            }
          }
        }
      },
    };
  },
};
