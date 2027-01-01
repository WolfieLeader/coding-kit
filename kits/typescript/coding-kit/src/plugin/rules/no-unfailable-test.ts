import {
  FUNCTION_TYPES,
  closest,
  collectPatternIdentifiers,
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getRootIdentifierName,
  getStringValue,
  importedName,
  isAstNode,
  isConstantLiteral,
  nameOf,
  onlyReturnedValue,
  pickedFrom,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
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

const COUNTS = new Set(["length", "size"]);
/** What can give another value each time it runs. */
const MAKES_VALUE =
  /^(?:Call|New|Await|Yield|TaggedTemplate|Import|Class|Function|ArrowFunction|Update|Assignment)Expression$/;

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
/** The members of `test` that run the test once per row. */
const TAKES_TABLE = new Set(["each", "for"]);
/** The members of `test` whose call gives a function that declares a test: `test.each(cases)("%s", …)`. */
const MAKES_TEST = new Set([...TAKES_TABLE, "skipIf", "runIf"]);
/**
 * Helpers named for a check, and waits that throw when the thing never happens: `page.waitForURL`, `vi.waitUntil`.
 * `page.waitForTimeout` only sleeps, and the `waitUntil` of a Worker's context returns nothing. `checkoutCart()` buys.
 */
const ASSERTION_HELPER_PATTERN =
  /(?:^|[^a-z])(?:expect|assert|verify|check(?!out(?!come|put))|should|must|waitFor(?!Timeout))/i;
/** The check at the end of a longer name: `renderAndExpect`, `saveAndVerify`. `toggleCheckbox` checks nothing. */
const ENDS_IN_CHECK = /[a-z\d](?:Expect|Assert)(?![a-z])|[a-z\d]And(?:Verify|Check)(?![a-z])/;
/** A module that sets the test up. */
const TEST_HELPERS = /(?:^|[/._-])(?:fake|fixture|harness|helper|lib|mock|setup|stub|support|test)s?(?:[/._-]|$)/i;
const PAUSES = new Set(["delay", "pause", "setTimeout", "sleep", "waitForTimeout"]);

function findExpectCall(callee: AstNode): AstNode | undefined {
  let current = unwrapExpression(callee.object);
  while (current?.type === "MemberExpression") {
    current = unwrapExpression(current.object);
  }
  if (current?.type !== "CallExpression") return undefined;
  return getRootIdentifierName(current.callee) === "expect" ? current : undefined;
}

/** A text, a number or the like, also behind an operator: `-1`, `!0`, `typeof 1`. */
function isConstant(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  return isConstantLiteral(target?.type === "UnaryExpression" ? target.argument : target);
}

function isLiteralExpected(node: AstNode | undefined): boolean {
  const type = unwrapExpression(node)?.type;
  return isConstant(node) || type === "ObjectExpression" || type === "ArrayExpression";
}

/** `-1` and `0`, the numbers that an assertion compares with. */
function numberOf(node: AstNode | undefined): number | undefined {
  const target = unwrapExpression(node);
  const isNegative = target?.type === "UnaryExpression" && target.operator === "-";
  const { value } = (isNegative ? unwrapExpression(target.argument) : target) ?? {};
  return typeof value !== "number" ? undefined : isNegative ? -value : value;
}

/** `expect(rows.length).toBeGreaterThanOrEqual(0)`: no list is shorter than that. */
function asksForNoLess(actual: AstNode, matcher: string, expected: AstNode | undefined): boolean {
  const limit = numberOf(expected);
  const counted = unwrapExpression(actual);
  if (limit === undefined || !COUNTS.has(getMemberPropertyName(counted) ?? "") || counted?.optional === true) {
    return false;
  }
  return matcher === "toBeGreaterThanOrEqual" ? limit <= 0 : matcher === "toBeGreaterThan" && limit < 0;
}

/**
 * `expect(order).toEqual(order)`. Two calls may answer differently, two functions are never equal, and
 * `expect(store.state).toBe(store.state)` asks whether a getter keeps its object.
 */
function comparesWithItself(actual: AstNode, matcher: string, expected: AstNode, context: RuleContext): boolean {
  const target = unwrapExpression(actual);
  if (matcher !== "toEqual" && matcher !== "toStrictEqual" && !(matcher === "toBe" && target?.type === "Identifier")) {
    return false;
  }
  const { getText } = context.sourceCode;
  if (getText(target) !== getText(unwrapExpression(expected))) return false;
  let isSame = true;
  walkAst(target, ({ type }) => {
    isSame &&= !MAKES_VALUE.test(type);
    return isSame;
  });
  return isSame;
}

/** `run` in `test.each(cases)("%s", (_name, run) => run())`: the row brings the check. */
function callsOwnParameter(callback: AstNode): boolean {
  const names = new Set<string>();
  for (const param of callback.params ?? []) collectPatternIdentifiers(param, names);
  let calls = false;
  walkAst(isAstNode(callback.body) ? callback.body : undefined, (node) => {
    calls ||= node.type === "CallExpression" && names.has(getRootIdentifierName(node.callee) ?? "");
    return !calls;
  });
  return calls;
}

function getTestCallback(node: AstNode): AstNode | undefined {
  let part = unwrapExpression(node.callee);
  let hasTable = false;
  while (part !== undefined && part.type !== "Identifier") {
    // `test.each(cases)` and `` test.each`…` `` are called to get the function that declares the test.
    const made = part.type === "CallExpression" ? part.callee : part.tag;
    const member = unwrapExpression(made) ?? part;
    const name = getMemberPropertyName(member) ?? "";
    if (!(made == null ? TEST_MODIFIERS : MAKES_TEST).has(name)) return undefined;
    hasTable ||= TAKES_TABLE.has(name);
    part = unwrapExpression(member.object);
  }
  if (!TEST_CALL_NAMES.has(getIdentifierName(part) ?? "")) return undefined;

  const callback = (node.arguments ?? [])
    .map((arg) => unwrapExpression(arg))
    .find((arg) => arg?.type === "ArrowFunctionExpression" || arg?.type === "FunctionExpression");
  return callback !== undefined && hasTable && callsOwnParameter(callback) ? undefined : callback;
}

/**
 * `accepts an empty patch`: the claim is that nothing throws, and a throw fails the test. `only accepts numbers` and
 * `does not accept an expired token` claim that something does.
 */
const CLAIMS_NO_THROW =
  /(?<!\b(?:longer|never|not|only|\w+n't) )\b(?:accepts?|tolerates?)\b|\b(?:does(?:n't| not)|never|without) (?:crash|reject|throw)(?:ing)?\b/i;

interface NoUnfailableTestOptions {
  readonly assertFunctionNames?: readonly string[];
  readonly duplicateBody?: boolean;
  readonly resultShapeOnly?: boolean;
  /** Like `resultShapeOnly`, for every matcher that a wrong result can pass. */
  readonly strictMatchers?: boolean;
  /** Report `expect(rows.every(isOpen)).toBe(true)` when nothing says that there are rows. */
  readonly checkEmptyEvery?: boolean;
  /** Report a test whose every check stands in an `if`, a `? :`, an `&&` or a `catch`, so it passes when none runs. */
  readonly conditionalOnly?: boolean;
  /** Let a test hold a constant to the value it has today, beside a check of something else. */
  readonly allowPinnedConstants?: boolean;
}

function namesCheck(name: string | undefined, extraAssertNames: ReadonlySet<string>): boolean {
  if (name === undefined) return false;
  return ASSERTION_HELPER_PATTERN.test(name) || ENDS_IN_CHECK.test(name) || extraAssertNames.has(name);
}

/** The function that `name(…)` calls, when this file declares it. */
function localFunction(callee: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const node = callee?.type === "Identifier" ? findVariable(callee, context)?.defs?.[0]?.node : undefined;
  const fn = node?.type === "VariableDeclarator" ? unwrapExpression(node.init) : node;
  // `body` of `(body) => test("…", () => body())` leads to the function around it.
  if (getIdentifierName(node?.id) !== getIdentifierName(callee)) return undefined;
  return fn !== undefined && FUNCTION_TYPES.has(fn.type) ? fn : undefined;
}

/** The module that a name is imported from. */
function moduleOf(name: AstNode, context: RuleContext): string | undefined {
  const specifier = findVariable(name, context)?.defs?.[0]?.node;
  return specifier?.type.startsWith("Import") === true ? getStringValue(specifier.parent?.source) : undefined;
}

/** The module of the constant in `limits.api.max`. */
function moduleOfConstant(node: AstNode, context: RuleContext): string | undefined {
  let root = unwrapExpression(node);
  while (root?.type === "MemberExpression") {
    // `User.ast.annotations?.identifier`: what Effect's Schema made of the code, and not the constant itself.
    if (getMemberPropertyName(root) === "ast") return undefined;
    root = unwrapExpression(root.object);
  }
  const from = root === undefined ? undefined : moduleOf(root, context);
  // `requests` from `./fixture` records what the code under test did.
  return from === undefined || TEST_HELPERS.test(from) ? undefined : from;
}

/** `expect(kindEnum.enumValues).toEqual([...KINDS])`: `KINDS` of another module than `own` can drift apart from it. */
function namesOtherModule(expected: AstNode | undefined, own: string, context: RuleContext): boolean {
  let isOther = false;
  walkAst(expected, (node) => {
    // `{ KINDS: 1 }` and `row.KINDS` only look like the import.
    const { parent } = node;
    const isLabel = parent?.computed !== true && (parent?.property === node || parent?.key === node);
    const from = isLabel ? undefined : moduleOf(node, context);
    isOther ||= from !== undefined && from !== own;
    return !isOther;
  });
  return isOther;
}

/** `expect(add(1))` and `expect(add(1)).toBe(2)`. */
function isCheck({ type, callee }: AstNode): boolean {
  const called = type === "CallExpression" ? unwrapExpression(callee) : undefined;
  return called !== undefined && (getIdentifierName(called) === "expect" || findExpectCall(called) !== undefined);
}

/** They read an array, and leave it as it is. */
const ARRAY_READS = /^(?:at|concat|entries|every|filter|find\w*|flat\w*|includes|indexOf|join|map|reduce|slice|some)$/;

/** What drives the test, and not the code under test: `expect.assertions(1)`, `vi.clearAllMocks()`. */
const RUNNERS = new Set(["expect", "jest", "vi"]);
/**
 * `vi.advanceTimersByTime(1000)` and `jest.runAllTimers()` run the code that waits for the clock. The others change
 * what a getter reads: `vi.stubEnv("MAX", "100")` before `limits.max`.
 */
const MOVES_STATE = /^(?:advance|run|(?:setSystemTime|spyOn|stubEnv|stubGlobal|useFakeTimers)$)/;
const PURE_GLOBALS = new Set([
  "Array",
  "Boolean",
  "Date",
  "JSON",
  "Math",
  "Number",
  "Object",
  "RegExp",
  "String",
  "Symbol",
  "console",
]);
/** `Object.assign(limits, …)` and `Object.defineProperty(limits, …)` write to their first argument. */
const WRITES_TO_FIRST = /^(?:assign|define|set)/;

/** `console.log("start")` or `Number("1")` before the check changes nothing of `own`, so the check is no stronger. */
function changesNothing(call: AstNode, own: string, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee) ?? "";
  const owner = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : callee;
  // `vi.spyOn(Date, "now").mockReturnValue(5)` is a call on the runner too, and `vi.fn(run)()` is one of `run`.
  let root = callee;
  while (root?.type === "MemberExpression") {
    const object = unwrapExpression(root.object);
    root = object?.type === "CallExpression" ? unwrapExpression(object.callee) : object;
  }
  const name = getIdentifierName(root) ?? "";
  if (RUNNERS.has(name)) return !MOVES_STATE.test(method);
  // `Object.values(loaders).forEach(run)` calls `run`, and a `Number` of this file can be anything.
  if (root !== owner || root === undefined || !PURE_GLOBALS.has(name)) return false;
  if (findVariable(root, context) !== undefined) return false;
  return !(name === "Object" && WRITES_TO_FIRST.test(method) && getRootIdentifierName(call.arguments?.[0]) === own);
}

/**
 * `cache.set("a", 1); expect(cache.size).toBe(1)`: a call on the `cache` can change all that it holds. Any other call
 * before the check, or a wait, can change a count, a switch or a list. `MAX_WIDTH` and `limits.name` stay as they were.
 */
function mayHaveMoved(actual: AstNode, expected: AstNode | undefined, context: RuleContext): boolean {
  const own = getRootIdentifierName(actual);
  if (actual.type !== "MemberExpression" || own === undefined || !/^[a-z]/.test(own)) return false;
  const isText = getStringValue(expected) !== undefined;
  const body = enclosingFunction(actual)?.body;
  let hasRun = false;
  walkAst(isAstNode(body) ? body : undefined, (node) => {
    if (hasRun || node.range[0] >= actual.range[0]) return false;
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    if (callee?.type === "MemberExpression" && getRootIdentifierName(callee) === own) {
      hasRun = !ARRAY_READS.test(getMemberPropertyName(callee) ?? "");
    } else if (
      node.type === "AwaitExpression" ||
      (node.type === "CallExpression" && !changesNothing(node, own, context))
    ) {
      hasRun = !isText && closest(node, isCheck) === undefined;
    }
    return !hasRun;
  });
  return hasRun;
}

/** `sleep(50)` and `page.waitForTimeout(1000)` only wait. */
function isPause(node: AstNode | null | undefined): boolean {
  const call = unwrapExpression(node);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  return PAUSES.has(getMemberPropertyName(callee) ?? getIdentifierName(callee) ?? "");
}

/** They throw when the program ends with an error. `spawnSync` gives back a status, and throws nothing. */
const THROWS_ON_FAILURE = new Set(["execFileSync", "execSync"]);

/** Whether an error here is caught by the test itself, before it can fail it. */
function isCaught(node: AstNode, test: AstNode): boolean {
  const caught = closest(node, (at) => at === test || (at.parent?.handler != null && at.parent.block === at));
  return caught !== undefined && caught !== test;
}

/** Testing Library's queries that throw when nothing is there. `queryByText` gives back `null`. */
const THROWS_WHEN_MISSING =
  /^(?:get|getAll)By(?:AltText|DisplayValue|LabelText|PlaceholderText|Role|TestId|Text|Title)$/;

/**
 * `screen.getByText("Paid");`, `within(list).getByRole("link");`, `getByText` and `view.getByText` out of `render(…)`, and
 * Cypress's `cy.contains("Paid");`, each as a whole statement: it is there to throw. In `click(screen.getByText("Pay"))`
 * it only finds the button. Playwright's `page.getByText("Paid")` looks for nothing until something uses it.
 */
function isQuery(call: AstNode, context: RuleContext): boolean {
  if (call.parent?.type !== "ExpressionStatement") return false;
  const callee = unwrapExpression(call.callee);
  const name = nameOf(callee) ?? "";
  const owner = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : undefined;
  if (getIdentifierName(owner) === "cy") return name === "contains" || name === "get";
  if (!THROWS_WHEN_MISSING.test(name)) return false;
  const made = owner === undefined ? pickedFrom(callee, context)?.owner : resolveConstExpr(owner, context);
  const maker = resolveConstExpr(made, context)?.callee;
  if (/^(?:render|within)/.test(nameOf(maker) ?? "")) return true;
  if (owner === undefined || getIdentifierName(owner) !== "screen") return false;
  // `const screen = page.locator("#orders")` is something else.
  return findVariable(owner, context) === undefined || importedName(owner, context) !== undefined;
}

/** Looks inside the functions of this file that the test calls too; `seen` ends a recursion. */
function hasAnyAssertionOrHelper(
  callback: AstNode,
  extraAssertNames: ReadonlySet<string>,
  context: RuleContext,
  seen = new Set<AstNode>(),
): boolean {
  const body = callback.body;
  if (!isAstNode(body)) return true;
  seen.add(callback);
  let found = false;
  walkAst(body, (current) => {
    if (found) return false;
    // What it waits for can reject or run out of time, and that fails the test. A pause can't.
    if (current.type === "AwaitExpression" || current.type === "YieldExpression") found = !isPause(current.argument);
    // `if (status !== 0) throw new Error(stderr)`. A fake that throws is a function of its own.
    if (current.type === "ThrowStatement" && enclosingFunction(current) === callback)
      found = !isCaught(current, callback);
    if (current.type === "CallExpression") {
      const callee = unwrapExpression(current.callee);
      const root = getRootIdentifierName(callee);
      const method = getMemberPropertyName(callee);
      if (
        namesCheck(root, extraAssertNames) ||
        namesCheck(method, extraAssertNames) ||
        ((method ?? root) === "waitUntil" && current.parent?.type === "AwaitExpression") ||
        ((isQuery(current, context) || THROWS_ON_FAILURE.has(method ?? root ?? "")) && !isCaught(current, callback))
      ) {
        found = true;
        return false;
      }
      const local = localFunction(callee, context);
      if (local !== undefined && !seen.has(local) && hasAnyAssertionOrHelper(local, extraAssertNames, context, seen)) {
        found = true;
        return false;
      }
    }
    return undefined;
  });
  return found;
}

/** `expect(user).toBeDefined()`: passes for any user. `expect(a === b).toBeTruthy()` compares two values. */
function asksForShape(_check: AstNode, expectCall: AstNode, matcher: AstNode): boolean {
  const name = getMemberPropertyName(matcher) ?? "";
  if (getMemberPropertyName(unwrapExpression(matcher.object)) === "not") return name === "toThrow";
  const actual = unwrapExpression(expectCall.arguments?.[0])?.type;
  if (name === "toBeTruthy") return actual !== "BinaryExpression" && actual !== "UnaryExpression";
  return name === "toBeDefined" || name === "toHaveBeenCalled";
}

const WEAK_MATCHERS = new Set(["toBeDefined", "toBeFalsy", "toBeInstanceOf", "toBeTruthy", "toBeTypeOf"]);
const WEAK_WITH_NOT = new Set(["toBeNull", "toBeUndefined", "toThrow"]);
const ANYTHING = new Set(["any", "anything"]);

/** Whether `.not` stands between `expect(…)` and its matcher, also in `.resolves.not`. */
function isNegated(matcher: AstNode): boolean {
  let part = unwrapExpression(matcher.object);
  while (part?.type === "MemberExpression" && getMemberPropertyName(part) !== "not")
    part = unwrapExpression(part.object);
  return part?.type === "MemberExpression";
}

/** `expect.anything()` and `expect.any(Object)`. */
function isAnything(expected: AstNode): boolean {
  const callee = expected.type === "CallExpression" ? unwrapExpression(expected.callee) : undefined;
  return getIdentifierName(callee?.object) === "expect" && ANYTHING.has(getMemberPropertyName(callee) ?? "");
}

/** What many wrong results pass too: a type, a size above zero, `expect.anything()`, the same call on both sides, or a text of the test. */
function isWeakCheck(check: AstNode, expectCall: AstNode, matcher: AstNode, context: RuleContext): boolean {
  const name = getMemberPropertyName(matcher) ?? "";
  const actual = unwrapExpression(expectCall.arguments?.[0]);
  const expected = unwrapExpression(check.arguments?.[0]);
  if (isNegated(matcher)) return WEAK_WITH_NOT.has(name) || (name === "toHaveLength" && numberOf(expected) === 0);
  if (WEAK_MATCHERS.has(name)) return actual?.type !== "BinaryExpression" && actual?.type !== "UnaryExpression";
  if (name === "toHaveBeenCalled") return true;
  if (name === "toHaveProperty") return check.arguments?.length === 1;
  const limit = numberOf(expected);
  if (limit !== undefined && COUNTS.has(getMemberPropertyName(actual) ?? "")) {
    return (name === "toBeGreaterThan" && limit <= 0) || (name === "toBeGreaterThanOrEqual" && limit <= 1);
  }
  if (!COMPARING_MATCHERS.has(name) || expected === undefined) return false;
  const { getText } = context.sourceCode;
  const isSame = /^to(?:Strict)?Equal$/.test(name) && getText(actual) === getText(expected);
  // `const mode = "none"; expect(mode).toBe("none")`.
  const isWritten = isConstant(resolveConstExpr(actual, context)) && isConstant(expected);
  return isWritten || isAnything(expected) || isSame || (name === "toMatchObject" && expected.properties?.length === 0);
}

/**
 * `const mode = "none"; expect(mode).toBe("none")`: the test wrote both sides. `expect("none")` has a report of its own,
 * and in `const isSame: Same<A, B> = true` the compiler does the check.
 */
function comparesOwnValues(check: AstNode, expectCall: AstNode, matcher: AstNode, context: RuleContext): boolean {
  if (!COMPARING_MATCHERS.has(getMemberPropertyName(matcher) ?? "")) return false;
  const actual = unwrapExpression(expectCall.arguments?.[0]);
  const isTyped = actual !== undefined && findVariable(actual, context)?.defs?.[0]?.name?.typeAnnotation != null;
  const sides = [actual, check.arguments?.[0]].map((side) => resolveConstExpr(side, context));
  return !isTyped && !isConstant(actual) && sides.every(isConstant);
}

/** The list of `rows.every(isOpen)`, which is `true` for no rows at all, also in `[...rows]` and `rows.values()`. */
function listOfEvery(actual: AstNode | undefined): AstNode | undefined {
  const asked = unwrapExpression(actual);
  // `expect.poll(() => rows.every(isOpen))`.
  const call = asked !== undefined && FUNCTION_TYPES.has(asked.type) ? onlyReturnedValue(asked) : asked;
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  if (getMemberPropertyName(callee) !== "every") return undefined;
  const list = unwrapExpression(callee?.object);
  const [only, ...others] = list?.elements ?? [];
  if (only?.type === "SpreadElement" && others.length === 0) return unwrapExpression(only.argument);
  const given = list?.type === "CallExpression" ? unwrapExpression(list.callee) : undefined;
  return getMemberPropertyName(given) === "values" ? unwrapExpression(given?.object) : list;
}

/** `toBe(true)`, `toBeTruthy()` and `not.toBe(false)`. */
function asksForTrue(check: AstNode, matcher: AstNode): boolean {
  const name = getMemberPropertyName(matcher) ?? "";
  const wanted = !isNegated(matcher);
  if (name === "toBeTruthy" || name === "toBeFalsy") return (name === "toBeTruthy") === wanted;
  return /^to(?:Be|Equal|StrictEqual)$/.test(name) && unwrapExpression(check.arguments?.[0])?.value === wanted;
}

/** Whether a list has an item by the way it is written, or the test looks at how many it has. */
function isKnownToHaveItems(list: AstNode, check: AstNode, context: RuleContext): boolean {
  const written = resolveConstExpr(list, context);
  if (written?.type === "ArrayExpression")
    return (written.elements ?? []).some((item) => item?.type !== "SpreadElement");
  const { getText } = context.sourceCode;
  const text = getText(list);
  const isList = (node: AstNode | null | undefined): boolean => getText(unwrapExpression(node)) === text;
  const body = enclosingFunction(check)?.body;
  let isKnown = false;
  walkAst(isAstNode(body) ? body : undefined, (node) => {
    isKnown ||= COUNTS.has(getMemberPropertyName(node) ?? "") && isList(node.object);
    const matcher = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    const expectCall = matcher === undefined ? undefined : findExpectCall(matcher);
    if (matcher === undefined || expectCall === undefined || !isList(expectCall.arguments?.[0])) return !isKnown;
    const isNone = numberOf(node.arguments?.[0]) === 0;
    isKnown ||= getMemberPropertyName(matcher) === "toHaveLength" ? isNone === isNegated(matcher) : !isNegated(matcher);
    return !isKnown;
  });
  return isKnown;
}

/** Whether a call checks something: `expect(…)`, a helper named for it, or a function of this file with a check in it. */
function checksSomething(callee: AstNode, extraAssertNames: ReadonlySet<string>, context: RuleContext): boolean {
  const names = [getRootIdentifierName(callee), getMemberPropertyName(callee)];
  if (names.some((name) => namesCheck(name, extraAssertNames))) return true;
  const local = localFunction(callee, context);
  return local !== undefined && hasAnyAssertionOrHelper(local, extraAssertNames, context);
}

type Matcher = readonly [check: AstNode, expectCall: AstNode, matcher: AstNode];
type IsWeak = (...matcher: Matcher) => boolean;

/** The checks of a test, with undefined for one that a helper does. */
function checksOf(
  callback: AstNode,
  extraAssertNames: ReadonlySet<string>,
  context: RuleContext,
): readonly (Matcher | undefined)[] {
  const checks: (Matcher | undefined)[] = [];
  walkAst(isAstNode(callback.body) ? callback.body : undefined, (node) => {
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    if (callee === undefined) return;
    const expectCall = findExpectCall(callee);
    if (expectCall !== undefined) {
      checks.push([node, expectCall, callee]);
    } else if (getRootIdentifierName(callee) !== "expect" && checksSomething(callee, extraAssertNames, context)) {
      checks.push(undefined);
    }
  });
  return checks;
}

/** They fail a test by themselves, or when too few checks ran: `expect.fail()`, `expect.assertions(2)`. */
const FAILS = new Set(["assertions", "fail", "hasAssertions", "unreachable"]);
const BRANCHES = new Set(["ConditionalExpression", "IfStatement"]);

/**
 * Whether each check of a test stands where it may not run. An `if` with a check on both sides always runs one. What a
 * callback checks counts as run, since the file doesn't show who calls it.
 */
function hasOnlyConditionalChecks(
  callback: AstNode,
  extraAssertNames: ReadonlySet<string>,
  context: RuleContext,
): boolean {
  const body = isAstNode(callback.body) ? callback.body : undefined;
  const isCheckCall = (node: AstNode): boolean => {
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    return callee !== undefined && checksSomething(callee, extraAssertNames, context);
  };
  const holdsCheck = (part: AstNode | null | undefined): boolean => {
    let holds = false;
    walkAst(part ?? undefined, (node) => {
      holds ||= isCheckCall(node);
      return !holds;
    });
    return holds;
  };
  const mayNotRun = (check: AstNode): boolean => {
    for (let node = check; node !== body && node.parent != null; node = node.parent) {
      const { parent } = node;
      if (FUNCTION_TYPES.has(parent.type)) return false;
      if (parent.type === "CatchClause" || (parent.type === "LogicalExpression" && parent.right === node)) return true;
      if (!BRANCHES.has(parent.type) || parent.test === node) continue;
      const other = parent.consequent === node ? parent.alternate : parent.consequent;
      if (!isAstNode(other) || !holdsCheck(other)) return true;
    }
    return false;
  };
  let checks = 0;
  let isSure = false;
  walkAst(body, (node) => {
    const method = node.type === "CallExpression" ? getMemberPropertyName(unwrapExpression(node.callee)) : undefined;
    isSure ||= node.type === "ThrowStatement" || FAILS.has(method ?? "");
    if (!isSure && isCheckCall(node)) {
      checks += 1;
      isSure = !mayNotRun(node);
    }
    return !isSure;
  });
  return checks > 0 && !isSure;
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
        "This test calls code, waits for nothing and checks nothing, so it passes even if behavior breaks. Add an `expect(...)` on the outcome.",
      duplicateBody:
        "This test does the same as {{first}} above it, so its own case is never tested. Give it the input that its name promises, or delete it.",
      resultShapeOnly:
        "This test only checks that there is a result, so it passes for a wrong one. Compare the result with the value it should have.",
      weakMatchers:
        "Each check of this test also passes for a wrong result. Compare the result with the value it should have.",
      conditionalOnly:
        "Each check of this test stands in a branch that may not run, and then the test passes with nothing checked. First check which way it went, or give each case a test of its own.",
      ownValues:
        "Each check of this test compares two values that the test itself wrote, so none of them can fail. Compare what the code under test gives.",
      emptyEvery:
        "`.every()` is true for an empty list, so this passes when `{{name}}` has nothing in it. Check how many it has first: `expect({{name}}).toHaveLength(3)`.",
      constant:
        "expect() receives a constant value so this assertion cannot fail; pass the value computed by the code under test.",
      neverNegative:
        "'{{name}}' is never below 0, so this assertion cannot fail; compare it with the count that the code should give.",
      sameValue:
        "This compares '{{name}}' with itself, so this assertion cannot fail; compare it with the value it should have.",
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
          duplicateBody: { type: "boolean" },
          resultShapeOnly: { type: "boolean" },
          strictMatchers: { type: "boolean" },
          checkEmptyEvery: { type: "boolean" },
          conditionalOnly: { type: "boolean" },
          allowPinnedConstants: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoUnfailableTestOptions;
    const extraAssertNames = new Set<string>(options.assertFunctionNames ?? []);
    /** The tests of one block, by all that they are but their names. Another group may set up another state. */
    const testsOf = new WeakMap<AstNode, Map<string, string>>();

    /** The name of the test before this one that is the same but for its name. */
    const sameTest = (test: AstNode): string | undefined => {
      const block = test.parent?.type === "ExpressionStatement" ? test.parent.parent : undefined;
      const [title, ...rest] = test.arguments ?? [];
      if (block == null || title === undefined) return undefined;
      const { getText } = context.sourceCode;
      const name = getText(title);
      const body = [test.callee ?? test, ...rest].map((part) => getText(part)).join("\n");
      const tests = testsOf.get(block) ?? new Map<string, string>();
      testsOf.set(block, tests);
      const first = tests.get(body);
      if (first === undefined) tests.set(body, name);
      return first === name ? undefined : first;
    };

    const checkMatchers = (test: AstNode, callback: AstNode): void => {
      const checks = checksOf(callback, extraAssertNames, context);
      const isOnly = (isWeak: IsWeak): boolean =>
        checks.length > 0 && checks.every((check) => check !== undefined && isWeak(...check));
      if (options.resultShapeOnly === true && isOnly(asksForShape)) {
        context.report({ node: test, messageId: "resultShapeOnly" });
      } else if (options.strictMatchers === true && isOnly((...check) => isWeakCheck(...check, context))) {
        context.report({ node: test, messageId: "weakMatchers" });
      } else if (isOnly((...check) => comparesOwnValues(...check, context))) {
        context.report({ node: test, messageId: "ownValues" });
      } else if (options.conditionalOnly === true && hasOnlyConditionalChecks(callback, extraAssertNames, context)) {
        context.report({ node: test, messageId: "conditionalOnly" });
      }
    };

    /** Whether this is the only check of its test, so nothing else there can fail. */
    const isOnlyCheck = (check: AstNode): boolean => {
      const test = closest(check, (node) => node.type === "CallExpression" && getTestCallback(node) !== undefined);
      const callback = test === undefined ? undefined : getTestCallback(test);
      return callback !== undefined && checksOf(callback, extraAssertNames, context).length === 1;
    };

    const checkDuplicate = (test: AstNode): void => {
      const first = sameTest(test);
      if (first !== undefined) context.report({ node: test, messageId: "duplicateBody", data: { first } });
    };

    const checkEvery = (check: AstNode, actual: AstNode): void => {
      const list = listOfEvery(actual);
      if (list === undefined || isKnownToHaveItems(list, check, context)) return;
      context.report({ node: actual, messageId: "emptyEvery", data: { name: context.sourceCode.getText(list) } });
    };

    const checkRestated = (check: AstNode, actual: AstNode, expected: AstNode | undefined): void => {
      const own = moduleOfConstant(actual, context);
      if (own === undefined || namesOtherModule(expected, own, context)) return;
      if (mayHaveMoved(actual, unwrapExpression(expected), context)) return;
      if (options.allowPinnedConstants === true && !isOnlyCheck(check)) return;
      context.report({ node: actual, messageId: "restated", data: { name: context.sourceCode.getText(actual) } });
    };

    return {
      CallExpression(node) {
        const testCallback = getTestCallback(node);
        const claimsNoThrow = CLAIMS_NO_THROW.test(getStringValue(node.arguments?.[0]) ?? "");
        if (
          testCallback !== undefined &&
          !claimsNoThrow &&
          !hasAnyAssertionOrHelper(testCallback, extraAssertNames, context)
        ) {
          context.report({ node, messageId: "noAssertion" });
          return;
        }
        if (testCallback !== undefined) {
          if (options.duplicateBody !== false) checkDuplicate(node);
          if (!claimsNoThrow) checkMatchers(node, testCallback);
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

        if (isConstant(actual)) {
          context.report({ node: actual, messageId: "constant" });
          return;
        }

        if (options.checkEmptyEvery === true && asksForTrue(node, callee)) checkEvery(node, actual);

        const expected = node.arguments?.[0];
        // `.not` and `.resolves` stand between the two.
        if (unwrapExpression(callee.object) === expectCall && expected !== undefined) {
          const messageId = asksForNoLess(actual, matcherName, expected)
            ? "neverNegative"
            : comparesWithItself(actual, matcherName, expected, context) && "sameValue";
          if (messageId !== false) {
            context.report({ node: actual, messageId, data: { name: context.sourceCode.getText(actual) } });
            return;
          }
        }
        if (!COMPARING_MATCHERS.has(matcherName) || !isLiteralExpected(expected)) return;
        checkRestated(node, actual, expected);
      },
    };
  },
};
