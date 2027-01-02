import {
  bindingOf,
  closest,
  enclosingFunction,
  findVariable,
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
  nameOf,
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

/** The uses of the name that a `const` or an assignment gives to what a call returns. */
function usesOfResult({ parent }: AstNode, context: RuleContext): readonly AstNode[] {
  const name =
    parent?.type === "VariableDeclarator"
      ? parent.id
      : parent?.type === "AssignmentExpression"
        ? parent.left
        : undefined;
  const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
  return (variable?.references ?? []).map(({ identifier }) => identifier);
}

/**
 * `setTimeout(() => child.kill(), 5000).unref()`, and a timer that `clearTimeout` stops when the work is done. Where the
 * timer is all that ends a promise, as in `new Promise((resolve) => setTimeout(resolve, 500).unref())`, it is the wait.
 */
function isStopped(call: AstNode, context: RuleContext): boolean {
  const resolve = enclosingExecutor(call)?.params?.[0];
  const ends = (resolve === undefined ? undefined : findVariable(resolve, context))?.references ?? [];
  const isOnlyEnd =
    ends.length > 0 && ends.every(({ identifier: { range } }) => range[0] > call.range[0] && range[1] < call.range[1]);
  if (isOnlyEnd) return false;
  const around = enclosingFunction(call)?.range ?? [0, Infinity];
  return [call, ...usesOfResult(call, context)].some(({ parent, range }, index) => {
    if (parent?.type === "MemberExpression") return getMemberPropertyName(parent) === "unref";
    // In a `finally` or an `afterEach` it tidies up, whether the timer ran or not.
    const isLast = closest(parent, (node) => node.parent?.type === "TryStatement" && node.parent.finalizer === node);
    const isHere = range[0] > around[0] && range[1] < around[1] && isLast === undefined;
    return index > 0 && isHere && getIdentifierName(parent?.callee) === "clearTimeout";
  });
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

/** How `node:assert` compares. */
const ASSERTS = /^(?:deepEqual|deepStrictEqual|equal|strictEqual)$/;

interface Check {
  readonly matcher: string;
  readonly isNot: boolean;
  readonly actual: AstNode | undefined;
  readonly expected: AstNode | undefined;
}

/** `expect(actual).toBe(expected);`, and `assert.equal(actual, expected);` in the same form. */
function checkOf(statement: AstNode | undefined, context: RuleContext): Check | undefined {
  const raw = statement?.type === "ExpressionStatement" ? unwrapExpression(statement.expression) : undefined;
  const call = raw?.type === "AwaitExpression" ? unwrapExpression(raw.argument) : raw;
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  if (callee?.type !== "MemberExpression") return undefined;
  const matcher = getMemberPropertyName(callee) ?? "";
  const object = unwrapExpression(callee.object);
  const [first, second] = (call?.arguments ?? []).map((value) => unwrapExpression(value));
  if (getIdentifierName(object) === "assert" && ASSERTS.test(matcher)) {
    return { matcher: "toEqual", isNot: false, actual: first, expected: second };
  }
  if (!/^expect\b/.test(context.sourceCode.getText(callee))) return undefined;
  const isNot = getMemberPropertyName(object) === "not";
  return { matcher, isNot, actual: unwrapExpression(object?.arguments?.[0]), expected: first };
}

/**
 * Whether `statement`, after `wait`, says that nothing happened: nothing is there, or as many as `const before =
 * calls.length` counted before it. An `isOpen` that is as before can have been something else in between.
 */
function expectsNothing(statement: AstNode | undefined, wait: AstNode, context: RuleContext): boolean {
  const check = checkOf(statement, context);
  if (check === undefined) return false;
  const { matcher, isNot, actual, expected } = check;
  if (isNot || NOTHING_MATCHERS.has(matcher)) return true;
  if (!COUNTING_MATCHERS.has(matcher)) return false;
  const isNothing =
    isNullishOrEmpty(expected) ||
    (expected?.type === "Literal" && (expected.value === 0 || expected.value === false)) ||
    (expected?.type === "ArrayExpression" && expected.elements?.length === 0);
  if (isNothing) return true;
  const before = expected?.type === "Identifier" ? resolveConstExpr(expected, context) : undefined;
  if (before === undefined || actual === undefined || getMemberPropertyName(before) !== "length") return false;
  const { getText } = context.sourceCode;
  const counted = `${getText(actual)}${matcher === "toHaveLength" ? ".length" : ""}`;
  return before.range[0] < wait.range[0] && getText(before) === counted;
}

/** `await sleep(20); expect(calls).toBe(0)`: no signal says that something never came, so the test has to wait a while. */
function provesAbsence(call: AstNode, context: RuleContext): boolean {
  let node = call.parent;
  while (node != null && node.type !== "AwaitExpression" && node.type !== "YieldExpression") node = node.parent;
  while (node != null && !/Statement$|Declaration$/.test(node.type)) node = node.parent;
  const siblings = getBlockStatements(node?.parent);
  const at = node == null ? -1 : siblings.indexOf(node);
  const next = at === -1 ? undefined : siblings[at + 1];
  const [asked = "", last = ""] = [next, siblings[at - 1]].map((statement) => context.sourceCode.getText(statement));
  // `expect(sent).toEqual([first]); await sleep(20); expect(sent).toEqual([first]);`: nothing ran between the two.
  const isAskedAgain = /^(?:await )?(?:assert|expect)\b/.test(asked) && asked === last;
  return isAskedAgain || expectsNothing(next, call, context);
}

/** `sleep(0)` and `setTimeout(resolve)` wait for no time: they let other work run first. */
function isZeroDelay(call: AstNode, delay: AstNode | undefined): boolean {
  const value = unwrapExpression(delay);
  if (value?.type === "Literal") return value.value === 0;
  if (call.arguments?.length !== 1 || value === undefined) return false;
  const resolve = getIdentifierName(enclosingExecutor(call)?.params?.[0]);
  return FUNCTION_TYPES.has(value.type) || (resolve !== undefined && getIdentifierName(value) === resolve);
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

/**
 * `vi.fn(async () => { await sleep(5); … })` and `mock.method(db, "save", async () => …)`: a stand-in that takes a while,
 * to see what the code does meanwhile.
 */
function isInStandIn(call: AstNode): boolean {
  let fn = enclosingFunction(call);
  while (fn !== undefined && isExecutor(fn)) fn = enclosingFunction(fn);
  const taker = fn?.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  if (taker?.type !== "MemberExpression") return false;
  const name = getMemberPropertyName(taker) ?? "";
  return STAND_INS.has(name) || (name === "method" && nameOf(taker.object) === "mock");
}

/**
 * The calls of `const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))`, when this file shows all of
 * them: each is a wait of its own, and may have a reason.
 */
function callsOfSleep(call: AstNode, delay: AstNode | undefined, context: RuleContext): readonly AstNode[] {
  let fn = enclosingFunction(call);
  while (fn !== undefined && isExecutor(fn)) fn = enclosingFunction(fn);
  const ms = getIdentifierName(unwrapExpression(delay));
  const name = bindingOf(fn);
  const isGiven = ms !== undefined && fn?.params?.some((param) => getIdentifierName(param) === ms) === true;
  const declared = fn?.type === "FunctionDeclaration" ? fn : fn?.parent?.parent;
  if (!isGiven || name?.type !== "Identifier" || declared?.parent?.type.startsWith("Export") === true) return [];
  const uses = (findVariable(name, context)?.references ?? []).filter(({ init }) => init !== true);
  const calls = uses.map(({ identifier: { parent } }) => (parent?.type === "CallExpression" ? parent : undefined));
  return calls.every((use, index) => use !== undefined && use.callee === uses[index]?.identifier)
    ? calls.filter((use) => use !== undefined)
    : [];
}

/** A pause for a set time: not zero, not a limit on another wait, and not between two looks at a condition. */
function isFixedWait(call: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  // `const pause = (ms) => pause(ms)` leads back to itself.
  if (seen.has(call)) return false;
  seen.add(call);
  // The global timer takes the function first, and a sleep only the time.
  const callback = unwrapExpression(call.arguments?.[0]);
  const takesFunction = callback !== undefined && (call.arguments?.length ?? 0) > 1 && callback.type !== "Literal";
  const delay = call.arguments?.[takesFunction ? 1 : 0];
  const calls = callsOfSleep(call, delay, context);
  return (
    !isZeroDelay(call, delay) &&
    !waitsForClockMark(delay, context) &&
    !isStopped(call, context) &&
    !isDeadline(call) &&
    !isInStandIn(call) &&
    !provesAbsence(call, context) &&
    !pausesPolling(call, context) &&
    (calls.length === 0 || calls.some((use) => isFixedWait(use, context, seen)))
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
