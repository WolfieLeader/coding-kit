import {
  enclosingFunction,
  FUNCTION_TYPES,
  createBunTracker,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isNullishOrEmpty,
  isShadowedIdentifier,
  resolveBunApi,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { endsOnChange, isExecutor, pausesPolling } from "../polling.ts";

const TIMERS = new Set(["setTimeout", "setInterval"]);
const TIMER_MODULES = new Set(["node:timers", "timers", "node:timers/promises", "timers/promises"]);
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

/** The function that runs a promise: `new Promise((resolve, reject) => …)`. */
function enclosingExecutor(call: AstNode): AstNode | undefined {
  const fn = enclosingFunction(call);
  return fn !== undefined && isExecutor(fn) ? fn : undefined;
}

/** `setTimeout(() => reject(new Error("too slow")), 5000)`: a limit on a wait, and not the wait. */
function isDeadline(call: AstNode): boolean {
  for (let node = call.parent; node != null; node = node.parent) {
    if (FUNCTION_TYPES.has(node.type) && !isExecutor(node)) break;
    const race = node.type === "ArrayExpression" ? unwrapExpression(node.parent?.callee) : undefined;
    if (race?.type === "MemberExpression" && getMemberPropertyName(race) === "race") return true;
  }

  const [resolve, reject] = (enclosingExecutor(call)?.params ?? []).map(getIdentifierName);
  const stops = new Set(["throw", "reject", "abort", reject]);
  const goesOn = new Set(["resolve", "done", "expect", resolve]);
  const callback = unwrapExpression(call.arguments?.[0]);
  const name = getIdentifierName(callback);
  if (name !== undefined) return stops.has(name);
  if (callback === undefined || !FUNCTION_TYPES.has(callback.type) || !isAstNode(callback.body)) return false;
  // When it can go on too, the test waits for the clock and then looks.
  const called = new Set<string>();
  walkAst(callback.body, (node) => {
    if (node.type === "ThrowStatement") called.add("throw");
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    called.add((callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee)) ?? "");
  });
  return !called.isDisjointFrom(stops) && called.isDisjointFrom(goesOn);
}

/** Matchers that say nothing happened, with the value that each compares with, if any. */
const NOTHING_MATCHERS = new Set(["toBeFalsy", "toBeNull", "toBeUndefined"]);
const COUNTING_MATCHERS = new Set(["toBe", "toEqual", "toHaveBeenCalledTimes", "toHaveLength", "toStrictEqual"]);

function expectsNothing(statement: AstNode | undefined, context: RuleContext): boolean {
  const raw = statement?.type === "ExpressionStatement" ? unwrapExpression(statement.expression) : undefined;
  const call = raw?.type === "AwaitExpression" ? unwrapExpression(raw.argument) : raw;
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  if (callee?.type !== "MemberExpression" || !/^expect\b/.test(context.sourceCode.getText(callee))) return false;
  const matcher = getMemberPropertyName(callee) ?? "";
  if (getMemberPropertyName(unwrapExpression(callee.object)) === "not" || NOTHING_MATCHERS.has(matcher)) return true;
  const expected = unwrapExpression(call?.arguments?.[0]);
  const isNothing =
    isNullishOrEmpty(expected) ||
    (expected?.type === "Literal" && (expected.value === 0 || expected.value === false)) ||
    (expected?.type === "ArrayExpression" && expected.elements?.length === 0);
  return COUNTING_MATCHERS.has(matcher) && isNothing;
}

/** `await sleep(20); expect(calls).toBe(0)`: no signal says that something never came, so the test has to wait a while. */
function provesAbsence(call: AstNode, context: RuleContext): boolean {
  let node = call.parent;
  while (node != null && node.type !== "AwaitExpression" && node.type !== "YieldExpression") node = node.parent;
  while (node != null && !/Statement$|Declaration$/.test(node.type)) node = node.parent;
  const siblings = getBlockStatements(node?.parent);
  return node != null && expectsNothing(siblings[siblings.indexOf(node) + 1], context);
}

/** `sleep(0)` waits for no time: it lets other work run first. */
function isZeroDelay(delay: AstNode | undefined): boolean {
  const value = unwrapExpression(delay);
  return value?.type === "Literal" && value.value === 0;
}

/** `windowMs - (Date.now() % windowMs)`: it waits for the real clock to reach a mark, and then the test starts. */
function waitsForClockMark(delay: AstNode | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  const textOf = (node: AstNode | null | undefined): string | undefined => {
    const target = unwrapExpression(node);
    return target === undefined ? undefined : context.sourceCode.getText(target);
  };
  const value = resolveConstExpr(delay, context);
  // `const ms = ms + 1` leads back to itself.
  if (value?.type !== "BinaryExpression" || seen.has(value)) return false;
  seen.add(value);
  if (value.operator === "+") {
    return [value.left, value.right].some((side) => waitsForClockMark(side ?? undefined, context, seen));
  }
  const past = value.operator === "-" ? resolveConstExpr(value.right, context) : undefined;
  return past?.operator === "%" && textOf(past.left) === "Date.now()" && textOf(past.right) === textOf(value.left);
}

const STAND_INS = new Set(["fn", "mockImplementation", "mockImplementationOnce"]);

/** `vi.fn(async () => { await sleep(5); … })`: a stand-in that takes a while, to see what the code does meanwhile. */
function isInStandIn(call: AstNode): boolean {
  let fn = enclosingFunction(call);
  while (fn !== undefined && isExecutor(fn)) fn = enclosingFunction(fn);
  const taker = fn?.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  return taker?.type === "MemberExpression" && STAND_INS.has(getMemberPropertyName(taker) ?? "");
}

/** A pause for a set time: not zero, not a limit on another wait, and not between two looks at a condition. */
function isFixedWait(call: AstNode, context: RuleContext): boolean {
  // The global timer takes the function first, and a sleep only the time.
  const callback = unwrapExpression(call.arguments?.[0]);
  const takesFunction = callback !== undefined && (call.arguments?.length ?? 0) > 1 && callback.type !== "Literal";
  const delay = call.arguments?.[takesFunction ? 1 : 0];
  return (
    !isZeroDelay(delay) &&
    !waitsForClockMark(delay, context) &&
    !isDeadline(call) &&
    !isInStandIn(call) &&
    !provesAbsence(call, context) &&
    !pausesPolling(call, context)
  );
}

/** An interval samples or pokes something while a test runs. It is the wait when the test goes on at its first tick. */
function isIntervalWait(call: AstNode, context: RuleContext): boolean {
  if (call.parent?.type === "ForOfStatement" && call.parent.right === call) return !pausesPolling(call, context);
  const resolve = getIdentifierName(enclosingExecutor(call)?.params?.[0]);
  const callback = unwrapExpression(call.arguments?.[0]);
  if (resolve === undefined || callback === undefined) return false;
  if (getIdentifierName(callback) === resolve) return true;
  if (!FUNCTION_TYPES.has(callback.type) || !isAstNode(callback.body)) return false;
  const resolves = (node: AstNode): boolean =>
    node.type === "CallExpression" && getIdentifierName(unwrapExpression(node.callee)) === resolve;
  const ends: AstNode[] = [];
  walkAst(callback.body, (node) => {
    if (resolves(node)) ends.push(node);
  });
  return ends.length > 0 && !endsOnChange(callback, resolves, context);
}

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
        '`"networkidle"` waits for 500ms of network silence rather than a concrete page state and is discouraged by Playwright. Wait for a web-first assertion, `waitForResponse`, or `waitForFunction` instead.',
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

    /** `setTimeout` or `setInterval`: the global, or an import from Node's timers. */
    const timerName = (callee: AstNode): string | undefined => {
      const name = getIdentifierName(callee);
      const imported = name === undefined ? undefined : importedTimerFns.get(name);
      if (imported !== undefined) return imported;
      const method = callee.type === "MemberExpression" ? getMemberPropertyName(callee) : name;
      if (method === undefined || !TIMERS.has(method)) return undefined;
      const owner = callee.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
      if (owner !== undefined && importedTimerNamespaces.has(owner)) return method;
      if (!isGlobalOrBareIdentifier(callee, method)) return undefined;
      return callee.type === "Identifier" && isShadowedIdentifier(context, callee, method) ? undefined : method;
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
            const imported = getPropertyName(spec.imported) ?? local;
            if (TIMERS.has(imported)) importedTimerFns.set(local, imported);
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
          if (isFixedWait(node, context))
            context.report({ node, messageId: "realTimeWait", data: { name: `Bun.${bunMethod}` } });
          return;
        }

        const bareName = getIdentifierName(callee);
        if (bareName !== undefined && schedulerWaitAliases.has(bareName) && isFixedWait(node, context)) {
          context.report({
            node,
            messageId: "realTimeWait",
            data: { name: "scheduler.wait" },
          });
          return;
        }
        const timer = timerName(callee);
        if (timer !== undefined) {
          const isWait = timer === "setInterval" ? isIntervalWait(node, context) : isFixedWait(node, context);
          if (!usesFakeTimers && isWait) context.report({ node, messageId: "realTimeWait", data: { name: timer } });
          return;
        }

        const oneShot = unitTest ? undefined : oneShotProblem(node);
        if (oneShot !== undefined) {
          context.report({ node, ...oneShot });
          return;
        }

        if (callee.type === "MemberExpression") {
          const method = getMemberPropertyName(callee);
          if (method === "waitForLoadState" && getStringValue(node.arguments?.[0]) === "networkidle") {
            context.report({ node, messageId: "networkIdle" });
            return;
          }
          if (method === "waitForTimeout") {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: method },
            });
            return;
          }
          if (method === "wait" && isUnshadowedScheduler(callee.object) && isFixedWait(node, context)) {
            context.report({
              node,
              messageId: "realTimeWait",
              data: { name: "scheduler.wait" },
            });
            return;
          }
        }
      },
    };
  },
};
