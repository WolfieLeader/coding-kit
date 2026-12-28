import {
  bindingOf,
  closest,
  enclosingFunction,
  FUNCTION_TYPES,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  isAsConstExpression,
  isAstNode,
  isTransparentWrapper,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const TRY_METHODS = new Set(["try", "tryPromise"]);
// Not `catchTag` or `Effect.ignore`: a named failure, or the one operator for it, says that dropping it is meant.
const CATCH_METHODS = new Set(["catch", "catchAll", "catchAllCause", "catchCause", "catchSome"]);
const CALLBACK_EFFECT_METHODS = new Set([
  ...TRY_METHODS,
  "flatMap",
  "map",
  "sync",
  "promise",
  "tap",
  "andThen",
  "suspend",
  "async",
  "callback",
  "forEach",
  "catchTag",
  "catchTags",
]);
const GENERATOR_OWNERS = new Set(["gen", "fn", "fnUntraced", "fnUntracedEager"]);
/** `Effect.runPromise`, `runtime.runFork` and `NodeRuntime.runMain`. */
const EFFECT_RUNNERS = /^run(?:Main|(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?)$/;
const RECOVERY_PIPE_METHOD = /^(?:catch|orElse|match|ignore|option|result|exit|eventually|retry|sandbox)/;
const BREAK_OWNERS = new Set([
  "SwitchStatement",
  "ForOfStatement",
  "ForInStatement",
  "ForStatement",
  "WhileStatement",
  "DoWhileStatement",
]);
const VITEST_CALLERS = new Set(["it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach"]);
const BUILTIN_ERRORS = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "AggregateError"]);

const REJECTING_CALLS = new Set([
  "fetch",
  "json",
  "text",
  "arrayBuffer",
  "blob",
  "formData",
  "bytes",
  "execute",
  "query",
  "batch",
  "read",
  "cancel",
  "returning",
  "first",
  "all",
]);

const DB_REJECTING_CALLS = new Set(["select", "selectDistinct", "insert", "update", "delete", "transaction"]);
const DB_RECEIVER_PATTERN = /^(?:db|tx|trx|conn|database|drizzle|d1|r2|kv|bucket)$|(?:Db|Tx|Database|Bucket|Kv)$/;
const READ_METHODS = new Set(["select", "selectDistinct", "findFirst", "findMany", "query", "execute", "get", "post"]);
const REMOTE_OWNER = /^(?:db|tx|trx|sql|database|http|client|query)$|(?:Db|Tx|Database|HttpClient|Api)$/;
const CONCURRENCY_METHODS = new Set(["all", "forEach", "allSuccesses", "filter", "partition", "validate"]);
const FAIL_METHODS = new Set(["fail", "failSync", "failCause", "die"]);
const PROMISE_CONCURRENCY_METHODS = new Set(["all", "allSettled", "race"]);
/** What gives an untyped failure a type, or ends it, in the same pipe. */
const TYPES_FAILURE = /^(?:mapError|orDie|die|refine|unrefine|timeoutFail)/;
const ERROR_OBSERVING_PIPE_METHOD = /^(?:tapError|tapCause|tapDefect|onError|logError|catch)/;

function isStringOrTemplateNode(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  return (target.type === "Literal" && typeof target.value === "string") || target.type === "TemplateLiteral";
}

/** `Promise.all([import("./a.ts"), import("./b.ts")])`, which fails no more than one `import()` does. */
function loadsOwnModules(call: AstNode): boolean {
  const list = unwrapExpression(call.arguments?.[0]);
  const items = list?.type === "ArrayExpression" ? (list.elements ?? []) : [];
  return (
    items.length > 0 &&
    items.every((item) => item?.type === "ImportExpression" && getStringValue(item.source) !== undefined)
  );
}

function getPromiseConcurrencyMethod(node: AstNode): string | undefined {
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  if (getIdentifierName(unwrapExpression(callee.object)) !== "Promise") return undefined;
  const method = getMemberPropertyName(callee);
  const isJoin = method !== undefined && PROMISE_CONCURRENCY_METHODS.has(method) && !loadsOwnModules(node);
  return isJoin ? method : undefined;
}

/** What a file calls Effect by. */
interface EffectNames {
  /** `Effect`, or `E.Effect` after `import * as E from "effect"`. */
  readonly modules: Set<string>;
  /** `import { tryPromise as attempt } from "effect/Effect"`: `attempt` is `tryPromise`. */
  readonly functions: Map<string, string>;
}

/** `Effect`, the name that the file gives it, and `E.Effect` after `import * as E from "effect"`. */
function isEffectModule(node: AstNode | null | undefined, effectNames: EffectNames): boolean {
  const target = unwrapExpression(node);
  const name = getIdentifierName(target);
  if (name !== undefined) return effectNames.modules.has(name);
  const owner = getIdentifierName(unwrapExpression(target?.object));
  return owner !== undefined && effectNames.modules.has(`${owner}.${getMemberPropertyName(target) ?? ""}`);
}

/** `tryPromise` in `Effect.tryPromise`, and in a `tryPromise` that the file imports by name. */
function effectMember(node: AstNode | null | undefined, effectNames: EffectNames): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type === "Identifier") return effectNames.functions.get(getIdentifierName(target) ?? "");
  const isMember = target?.type === "MemberExpression" && isEffectModule(target.object, effectNames);
  return isMember ? getMemberPropertyName(target) : undefined;
}

function getEffectMethod(node: AstNode | null | undefined, effectNames: EffectNames): string | undefined {
  const target = unwrapExpression(node);
  return target?.type === "CallExpression" ? effectMember(target.callee, effectNames) : undefined;
}

/** What `effect.pipe(…).pipe(…)` starts with, and whether a step handles its failure. A `runner` step runs it. */
function unwrapPipeChain(
  rawNode: AstNode | null | undefined,
  effectNames: EffectNames,
): { readonly root: AstNode | undefined; readonly hasRecovery: boolean; readonly runner: string | undefined } {
  let current = unwrapExpression(rawNode);
  let hasRecovery = false;
  let runner: string | undefined;
  while (current?.type === "CallExpression") {
    const callee = unwrapExpression(current.callee);
    if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "pipe") {
      const steps = current.arguments ?? [];
      hasRecovery ||= steps.some((step) => RECOVERY_PIPE_METHOD.test(getStepMethod(step, effectNames)));
      runner ??= steps
        .map((step) => nameOf(step.type === "CallExpression" ? step.callee : step))
        .find((name) => EFFECT_RUNNERS.test(name ?? ""));
      current = unwrapExpression(callee.object);
      continue;
    }
    break;
  }
  return { root: current, hasRecovery, runner };
}

function isEffectVoidOrUndefined(node: AstNode | null | undefined, effectNames: EffectNames): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (effectMember(target, effectNames) === "void") return true;
  if (getEffectMethod(target, effectNames) === "succeed") {
    const arg = target.arguments?.[0];
    if (arg === undefined) return true;
    return isUndefinedNode(arg);
  }
  return false;
}

function isSilentSwallowHandler(node: AstNode | undefined, effectNames: EffectNames): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")) return false;
  const body = fn.body;
  if (!isAstNode(body)) return false;
  if (body.type !== "BlockStatement") return isEffectVoidOrUndefined(body, effectNames);
  const statements = getBlockStatements(body);
  if (statements.length === 0) return true;
  if (statements.length === 1 && statements[0]?.type === "ReturnStatement") {
    return isEffectVoidOrUndefined(statements[0].argument, effectNames);
  }
  return false;
}

function isEffectGeneratorFunction(fn: AstNode, effectNames: EffectNames): boolean {
  if (fn.type !== "FunctionExpression" || fn.generator !== true) return false;
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  const direct = getEffectMethod(call, effectNames);
  if (direct !== undefined && GENERATOR_OWNERS.has(direct)) return true;
  if (call.callee?.type === "CallExpression") {
    const outer = getEffectMethod(call.callee, effectNames);
    return outer !== undefined && GENERATOR_OWNERS.has(outer);
  }
  return false;
}

function enclosingEffectGenerator(node: AstNode, effectNames: EffectNames): AstNode | undefined {
  const fn = enclosingFunction(node);
  return fn !== undefined && isEffectGeneratorFunction(fn, effectNames) ? fn : undefined;
}

/**
 * Where a function is given to something: in place, and by its name in `Effect.map(load, step)`. An `async` function
 * with a name counts in place only: other code may await it, and there a throw is right.
 */
function placesOf(fn: AstNode, context: RuleContext): readonly (AstNode | null | undefined)[] {
  const name = fn.async === true ? undefined : bindingOf(fn);
  const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  let holder = fn.parent;
  // `((id) => { … }) as Step`.
  while (holder != null && isTransparentWrapper(holder)) holder = holder.parent;
  return [holder, ...uses.filter(({ init }) => init !== true).map(({ identifier }) => identifier.parent)];
}

/** Whether a call of Effect gets the function around `node`. */
function isInsideEffectCallback(node: AstNode, effectNames: EffectNames, context: RuleContext): boolean {
  const fn = enclosingFunction(node);
  return fn !== undefined && placesOf(fn, context).some((holder) => isEffectCallback(holder, effectNames));
}

function isEffectCallback(holder: AstNode | null | undefined, effectNames: EffectNames): boolean {
  // `Effect.tryPromise({ try: () => ... })` holds its callback in an options object.
  const method = getEffectMethod(holder?.type === "Property" ? holder.parent?.parent : holder, effectNames) ?? "";
  // `Effect.try` turns a throw into its failure; only a throw in its `catch` mapper is lost.
  return TRY_METHODS.has(method) ? getPropertyName(holder?.key) === "catch" : CALLBACK_EFFECT_METHODS.has(method);
}

/** A `break` ends the nearest loop or `switch`; one with a label is taken to end the loop we ask about. */
function endsLoop(node: AstNode, loop: AstNode): boolean {
  if (node.label !== null && node.label !== undefined) return true;
  let owner = node.parent;
  while (owner !== null && owner !== undefined && !BREAK_OWNERS.has(owner.type)) owner = owner.parent;
  return owner === loop;
}

/** `return yield* Effect.fail(...)` or `return yield* new NotFound()`: `Effect.forEach` stops at a failure too. */
function returnsFailure(node: AstNode, effectNames: EffectNames): boolean {
  const yielded = unwrapExpression(node.argument);
  if (yielded?.type !== "YieldExpression") return false;
  const { root } = unwrapPipeChain(yielded.argument, effectNames);
  return root?.type === "NewExpression" || FAIL_METHODS.has(getEffectMethod(root, effectNames) ?? "");
}

/** The loop stops at its first match (a `break` or `return` of its own), so its steps cannot run together. */
function stopsEarly(loop: AstNode, effectNames: EffectNames): boolean {
  let stops = false;
  walkAst(isAstNode(loop.body) ? loop.body : undefined, (child) => {
    if (stops || FUNCTION_TYPES.has(child.type)) return false;
    if (child.type === "BreakStatement") stops = endsLoop(child, loop);
    if (child.type === "ReturnStatement") stops = !returnsFailure(child, effectNames);
    return !stops;
  });
  return stops;
}

/** `for (const batch of batches) yield* db.….where(inArray(users.id, batch))` asks for many at once already. */
function asksPerBatch(loop: AstNode, query: AstNode): boolean {
  const declared = loop.left?.type === "VariableDeclaration" ? loop.left.declarations?.[0]?.id : undefined;
  const batch = getIdentifierName(declared);
  let asks = false;
  walkAst(query, (node) => {
    const isList = node.type === "CallExpression" && nameOf(node.callee) === "inArray";
    if (isList && batch !== undefined && getIdentifierName(unwrapExpression(node.arguments?.[1])) === batch)
      asks = true;
  });
  return asks;
}

/**
 * True when `node` runs once per item of a list. A `while`, `do` or `for (;;)` loop (queue worker, polling, paging)
 * has no list, and each round depends on the one before.
 */
function runsOncePerItem(node: AstNode, effectNames: EffectNames): boolean {
  let child: AstNode = node;
  for (let cur = node.parent; cur !== null && cur !== undefined; child = cur, cur = cur.parent) {
    if (FUNCTION_TYPES.has(cur.type)) return false;
    const isListLoop =
      ((cur.type === "ForOfStatement" || cur.type === "ForInStatement") && cur.right !== child) ||
      (cur.type === "ForStatement" && cur.init !== child && cur.test != null);
    if (isListLoop && !stopsEarly(cur, effectNames) && !asksPerBatch(cur, node)) return true;
  }
  return false;
}

/** Not `new Error()`: the compiler reports that one (`globalErrorInEffectFailure` in `tsconfig/effect.json`). */
function getUntypedFailureKind(node: AstNode | null | undefined, rawParamName?: string): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  // `"Ended" as const` keeps its own type, and a caller can match on it.
  if (isAsConstExpression(node)) return undefined;
  if (target.type === "Literal" || target.type === "TemplateLiteral") return "a raw literal";
  if (rawParamName !== undefined && getIdentifierName(target) === rawParamName) {
    return `the raw caught parameter \`${rawParamName}\``;
  }
  return undefined;
}

function getCallbackReturnedExpressions(fn: AstNode | undefined): readonly AstNode[] {
  const target = unwrapExpression(fn);
  if (target === undefined || (target.type !== "ArrowFunctionExpression" && target.type !== "FunctionExpression")) {
    return [];
  }
  const body = target.body;
  if (!isAstNode(body)) return [];
  if (body.type !== "BlockStatement") return [body];
  const returns: AstNode[] = [];
  walkAst(body, (child) => {
    if (FUNCTION_TYPES.has(child.type)) return false;
    if (child.type === "ReturnStatement" && child.argument !== null && child.argument !== undefined) {
      returns.push(child.argument);
    }
    return undefined;
  });
  return returns;
}

function isCaughtByPromiseCatch(node: AstNode): boolean {
  let prev: AstNode = node;
  for (let cur = node.parent; cur !== null && cur !== undefined; prev = cur, cur = cur.parent) {
    if (cur.type === "MemberExpression" && cur.object === prev) {
      if (getMemberPropertyName(cur) === "catch") return true;
      continue;
    }
    if (cur.type === "CallExpression" && cur.callee === prev) {
      continue;
    }
    break;
  }
  return false;
}

/** The step that runs a D1 statement, after `prepare` or `bind`: `env.DB.prepare(text).bind(id).run()`. */
const RUNS_STATEMENT = new Set(["raw", "run"]);
/** `env.IMAGES_BUCKET.put(…)` and `kv.get(…)`: each is a request to Cloudflare's R2 or KV. */
const STORE_CALLS = new Set(["delete", "get", "head", "list", "put"]);
const STORE_NAME = /^(?:r2|kv|bucket)$|(?:Bucket|Kv)$|(?:^|_)(?:BUCKET|KV|R2)$/;
/** The second step of a Drizzle query, and what comes before it, whatever the handle is called. */
const QUERY_STEPS: ReadonlyMap<string, RegExp> = new Map([
  ["from", /^select(?:Distinct(?:On)?)?$/],
  ["set", /^update$/],
  ["values", /^insert$/],
  ["where", /^delete$/],
]);

/** Whether a method sends something to a database or a store of Cloudflare, which can refuse it. */
function asksStore(method: string, owner: AstNode | undefined): boolean {
  if (STORE_CALLS.has(method) && STORE_NAME.test(nameOf(owner) ?? "")) return true;
  if (owner?.type !== "CallExpression") return false;
  const before = nameOf(owner.callee) ?? "";
  if (QUERY_STEPS.get(method)?.test(before) === true) return true;
  const statement = before === "bind" ? unwrapExpression(unwrapExpression(owner.callee)?.object) : owner;
  return RUNS_STATEMENT.has(method) && nameOf(statement?.callee) === "prepare";
}

function findRejectingCallInCallback(fn: AstNode | undefined): string | undefined {
  const target = unwrapExpression(fn);
  if (target === undefined || (target.type !== "ArrowFunctionExpression" && target.type !== "FunctionExpression")) {
    return undefined;
  }
  const body = target.body;
  if (!isAstNode(body)) return undefined;

  const state: { hit: string | undefined } = { hit: undefined };
  walkAst(body, (current) => {
    if (state.hit !== undefined) return false;
    // Code inside `try { ... } catch { ... }` handles rejections explicitly.
    if (current.type === "TryStatement" && current.handler !== null && current.handler !== undefined) {
      return false;
    }
    if (current.type === "CallExpression") {
      if (isCaughtByPromiseCatch(current) || loadsOwnModules(current)) return false;
      const callee = unwrapExpression(current.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined && REJECTING_CALLS.has(name)) {
        state.hit = name;
        return false;
      }
      if (name !== undefined && callee?.type === "MemberExpression") {
        const recv = unwrapExpression(callee.object);
        const isDatabase = DB_REJECTING_CALLS.has(name) && DB_RECEIVER_PATTERN.test(nameOf(recv) ?? "");
        if (isDatabase || asksStore(name, recv)) {
          state.hit = name;
          return false;
        }
      }
    }
    return undefined;
  });
  return state.hit;
}

/** The `Effect` method of a pipe step, called or not. */
function getStepMethod(step: AstNode, effectNames: EffectNames): string {
  return effectMember(step.type === "CallExpression" ? step.callee : step, effectNames) ?? "";
}

/** The steps after `node` in `node.pipe(...)` and `pipe(node, ...)`. */
function stepsAfter(node: AstNode): readonly AstNode[] {
  const pipe = node.parent;
  const [piped, ...steps] = pipe?.arguments ?? [];
  if (piped === node && getIdentifierName(unwrapExpression(pipe?.callee)) === "pipe") return steps;
  const call = pipe?.type === "MemberExpression" && getMemberPropertyName(pipe) === "pipe" ? pipe.parent : undefined;
  return call?.arguments ?? [];
}

const TAKES_ANY_ERROR = new Set(["catch", "catchCause", "mapError", "match", "matchCause", "matchEffect"]);

/** Whether the pipe of the generator around `node` takes every error of it, and reads that error. */
function isReadAfterGenerator(node: AstNode, effectNames: EffectNames): boolean {
  const generator = enclosingEffectGenerator(node, effectNames)?.parent;
  const taker = (isAstNode(generator) ? stepsAfter(generator) : []).find((step) =>
    TAKES_ANY_ERROR.has(getStepMethod(step, effectNames)),
  );
  const given = unwrapExpression(taker?.arguments?.[0]);
  const onFailure = given?.type === "ObjectExpression" ? getObjectProperty(given, "onFailure")?.value : given;
  const param = isAstNode(onFailure) ? unwrapExpression(onFailure)?.params?.[0] : undefined;
  return param !== undefined && isAstNode(onFailure) && usesName(onFailure, getIdentifierName(param));
}

/** Whether `name` stands in the code `atLeast` times: twice in a function that has it as a parameter. */
function usesName(code: AstNode, name: string | undefined, atLeast = 2): boolean {
  let uses = 0;
  walkAst(code, (node) => {
    if (name !== undefined && getIdentifierName(node) === name) uses += 1;
  });
  return uses >= atLeast;
}

/** Whether a later step of the same pipe handles the failure of `node`, or gives it a type. */
function isHandledInPipe(node: AstNode, effectNames: EffectNames): boolean {
  return stepsAfter(node).some((step) => {
    const method = getStepMethod(step, effectNames);
    return RECOVERY_PIPE_METHOD.test(method) || TYPES_FAILURE.test(method);
  });
}

/** Whether the code reads a database or sends a request, which a loop over a list repeats per item. */
function readsRemote(node: AstNode | null | undefined): boolean {
  let reads = false;
  walkAst(node, (child) => {
    const callee = child.type === "CallExpression" ? unwrapExpression(child.callee) : undefined;
    const method = nameOf(callee) ?? "";
    if (method === "inArray") return false;
    const owner = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : undefined;
    // Drizzle's relational reads end in the table: `db.query.users.findFirst()`.
    const table = owner?.type === "MemberExpression" ? unwrapExpression(owner.object) : undefined;
    const isRemote = REMOTE_OWNER.test(nameOf(owner) ?? "") || nameOf(table) === "query";
    reads ||= method === "fetch" || (READ_METHODS.has(method) && isRemote);
    return !reads;
  });
  return reads;
}

/** `[a, b]` or `{ a, b }` written out, so its length is the bound. */
function isFixedList(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  const items = target?.type === "ArrayExpression" ? target.elements : target?.properties;
  return items !== undefined && items.every((item) => item !== null && item.type !== "SpreadElement");
}

/** The end of a scope runs when the work is over, so a failure there has nobody left to tell. */
function isFinalizer(node: AstNode): boolean {
  return (
    closest(node, (around) => {
      const callee = around.type === "CallExpression" ? unwrapExpression(around.callee) : undefined;
      return nameOf(callee) === "addFinalizer";
    }) !== undefined
  );
}

/** `Effect.ignoreCause` with no `{ log: true }` or level: it hides bugs (defects), where `Effect.ignore` does not. */
function swallowsError(node: AstNode, method: string, args: readonly AstNode[]): boolean {
  if (method !== "ignoreCause" || isFinalizer(node)) return false;
  return !args.some((arg) => {
    const target = unwrapExpression(arg);
    const log = target?.type === "ObjectExpression" ? getObjectProperty(target, "log")?.value : undefined;
    return isAstNode(log) && !isUndefinedNode(log) && unwrapExpression(log)?.value !== false;
  });
}

function hasUnboundedConcurrency(args: readonly AstNode[]): AstNode | undefined {
  for (const arg of args) {
    const target = unwrapExpression(arg);
    if (target?.type !== "ObjectExpression") continue;
    const prop = getObjectProperty(target, "concurrency");
    if (prop !== undefined && isAstNode(prop.value) && getStringValue(prop.value) === "unbounded") {
      return prop;
    }
  }
  return undefined;
}

function isArrayMapCall(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "map";
}

/** `Effect.all(…, { mode: "result" })` gives each answer or failure, which `Effect.forEach` can't. */
function givesResults(options: AstNode | undefined): boolean {
  const mode = getObjectProperty(unwrapExpression(options), "mode")?.value;
  return isAstNode(mode) && getStringValue(mode) === "result";
}

function isOnExitOnlyOnFailure(fnNode: AstNode | undefined, effectNames: EffectNames): boolean {
  const fn = unwrapExpression(fnNode);
  if (fn === undefined || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")) return false;
  const body = fn.body;
  if (!isAstNode(body)) return false;

  const checkCond = (expr: AstNode | null | undefined): boolean => {
    const target = unwrapExpression(expr);
    if (target?.type !== "ConditionalExpression") return false;
    const test = unwrapExpression(target.test);
    if (test?.type !== "CallExpression") return false;
    const testCallee = unwrapExpression(test.callee);
    if (testCallee?.type !== "MemberExpression" || nameOf(testCallee.object) !== "Exit") return false;
    const asks = getMemberPropertyName(testCallee);
    const exitParam = getIdentifierName(fn.params?.[0]);
    // `Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void` needs the exit, and `onError` gives the cause alone.
    if (asks === "isSuccess") {
      const passesExit = isAstNode(target.alternate) && usesName(target.alternate, exitParam, 1);
      return !passesExit && isAstNode(target.consequent) && isEffectVoidOrUndefined(target.consequent, effectNames);
    }
    const passesExit = isAstNode(target.consequent) && usesName(target.consequent, exitParam, 1);
    return asks === "isFailure" && !passesExit && isEffectVoidOrUndefined(target.alternate, effectNames);
  };

  if (body.type !== "BlockStatement") return checkCond(body);
  const stmts = getBlockStatements(body);
  return stmts.length === 1 && stmts[0]?.type === "ReturnStatement" && checkCond(stmts[0].argument);
}

const EFFECT_VITEST_METHODS = new Set(["effect", "live", "scoped", "scopedLive", "flakyTest", "layer", "prop"]);

/** `it("…", fn)`, `it.skip("…", fn)` and `it.each(cases)("…", fn)`. */
function isVitestCallback(fn: AstNode): boolean {
  let callee = fn.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  while (callee?.type === "MemberExpression" || callee?.type === "CallExpression") {
    if (EFFECT_VITEST_METHODS.has(getMemberPropertyName(callee) ?? "")) return false;
    callee = unwrapExpression(callee.type === "MemberExpression" ? callee.object : callee.callee);
  }
  return VITEST_CALLERS.has(getIdentifierName(callee) ?? "");
}

/** Options that a caller makes, `(options: TryOptions) => Effect.tryPromise(options)`, and no function. */
function isGivenOptions(node: AstNode, context: RuleContext): boolean {
  const name = findVariable(node, context)?.defs?.[0]?.name;
  const type = name?.typeAnnotation?.typeAnnotation;
  return type != null && type.type !== "TSFunctionType";
}

/** `class OutOfStock extends Data.TaggedError("OutOfStock")<{ id: string }> {}` of this file. */
function isErrorClass(name: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(name);
  const made = target === undefined ? undefined : findVariable(target, context)?.defs?.[0]?.node?.superClass;
  let base = unwrapExpression(made);
  while (base?.type === "CallExpression") base = unwrapExpression(base.callee);
  return nameOf(base)?.endsWith("Error") === true;
}

function inspectTryCall(
  node: AstNode,
  method: string,
  effectNames: EffectNames,
  context: RuleContext,
  report: (target: AstNode, messageId: string, data: Record<string, string>) => void,
): void {
  const first = resolveConstExpr(node.arguments?.[0], context);
  if (first === undefined || isHandledInPipe(node, effectNames)) return;
  // `Effect.tryPromise(read, options)` is a function of another Effect.
  const isName = first.type === "MemberExpression" || (first.type === "Identifier" && !isGivenOptions(first, context));
  const isNamed = isName && node.arguments?.length === 1;
  if (isNamed || FUNCTION_TYPES.has(first.type)) {
    report(node, "missingCatchMapper", { method });
    return;
  }
  if (first.type !== "ObjectExpression" || hasSpreadElement(first)) return;
  const catchProp = getObjectProperty(first, "catch");
  if (catchProp === undefined) {
    report(node, "missingCatchMapper", { method });
    return;
  }
  const catchFn = isAstNode(catchProp.value) ? unwrapExpression(catchProp.value) : undefined;
  const firstParam = catchFn !== undefined ? getIdentifierName(catchFn.params?.[0]) : undefined;
  for (const retExpr of getCallbackReturnedExpressions(catchFn)) {
    const kind = getUntypedFailureKind(retExpr, firstParam);
    const isRaw = getIdentifierName(unwrapExpression(retExpr)) === firstParam;
    if (kind !== undefined && !(isRaw && isReadAfterGenerator(node, effectNames))) {
      report(retExpr, "untypedFail", { kind });
    }
  }
}

function inspectCatchCall(
  node: AstNode,
  method: string,
  args: readonly AstNode[],
  effectNames: EffectNames,
  report: (target: AstNode, messageId: string, data: Record<string, string>) => void,
): boolean {
  if (CATCH_METHODS.has(method) && args.length > 0) {
    const handler = args[args.length - 1];
    if (isSilentSwallowHandler(handler, effectNames) && !isFinalizer(node)) {
      report(node, "swallowedError", { method });
    }
    return true;
  }
  return false;
}

function isInsideEffect(node: AstNode, effectNames: EffectNames, context: RuleContext): boolean {
  return (
    enclosingEffectGenerator(node, effectNames) !== undefined || isInsideEffectCallback(node, effectNames, context)
  );
}

interface EffectErrorChannelOptions {
  /** Report each effect of the program's own, `yield* loadUser(id)`, that runs once per item of a list. */
  readonly checkNPlusOneHelpers?: boolean;
  /** Report `concurrency: "unbounded"` wherever it stands. */
  readonly checkUnboundedConcurrency?: boolean;
}

export const effectErrorChannel: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect 4 error-channel and concurrency discipline: typed Data.TaggedError failures, inline try/tryPromise catch mappers, no throw/plain yield/return Effect/nested run* inside generators, no yield* loops, no unbounded concurrency, no rejecting calls in Effect.promise, and no unrun Effects.",
    },
    messages: {
      missingCatchMapper:
        "Effect.{{method}}() without a 'catch' mapper yields an untyped UnknownException; pass { try: () => ..., catch: (cause) => new TaggedError({ cause }) }.",
      swallowedError:
        "Effect.{{method}}() drops every failure here and says nothing; log it, map it to a typed error, return a recovery value, or write `Effect.ignore` when any failure may be dropped.",
      dieString:
        "Effect.die() with a raw string loses the stack trace; pass `new Error(...)` or a typed error instance instead.",
      untypedFail:
        "Fail with a `Data.TaggedError` class instead of {{kind}}, so callers can match exhaustively with `Effect.catchTag`.",
      errorClass: "Declare expected Effect failures with `Data.TaggedError` from `effect`, not `extends {{name}}`.",
      throwInGenerator:
        "Throwing inside `Effect.gen` / `Effect.fn` creates a defect, not a typed error; write `return yield* new TaggedError(...)`.",
      throwInCallback:
        "Throwing inside an Effect combinator callback creates a defect instead of a typed error; return `Effect.fail(new TaggedError(...))` or wrap with `Effect.try`.",
      yieldWithoutStar: "Use `yield*` inside `Effect.gen` / `Effect.fn`; plain `yield` does not run the Effect.",
      returnEffectInGenerator:
        "Returning `Effect.{{method}}(...)` inside `Effect.gen`/`Effect.fn` yields a nested `Effect<Effect<...>>` instead of running it. Write `return yield* Effect.{{method}}(...)`.",
      nestedRun:
        "Calling `Effect.{{method}}()` inside an Effect generator starts a nested runtime and breaks interruption/error propagation; compose with `yield*`.",
      rejectingPromise:
        "`Effect.promise` turns rejections into defects (500). `{{name}}()` can reject; wrap it in `Effect.tryPromise({ try, catch })` with a tagged error.",
      unboundedConcurrency:
        "Unbounded concurrency in `Effect.{{method}}` can exhaust outbound connections or DB pools; pass a numeric cap such as `{ concurrency: 4 }`.",
      yieldInLoop:
        "`yield*` once per item runs one query or request at a time (N+1). Use one batched query or `Effect.forEach(items, fn, { concurrency: N })`; without `concurrency` it keeps the order.",
      promiseConcurrencyInEffect:
        "Avoid `Promise.{{method}}()` inside Effect modules — it bypasses structured interruption, typed errors, and bounded concurrency. Use `Effect.all({ ... }, { concurrency: N })` or `Effect.race(...)` instead.",
      allOfMap:
        "Prefer `Effect.forEach(items, fn, { concurrency: N })` over `Effect.all(items.map(...))` so Effects are built lazily and fail fast.",
      onExitOnlyOnFailure: "`Effect.onExit` that returns `Effect.void` on success is clearer as `Effect.onError`.",
      floatingEffect:
        "This `Effect.{{method}}(...)` expression is discarded and never runs; `yield*` it inside `Effect.gen`/`Effect.fn` or return it.",
      failWithoutReturn:
        "Write `return yield* Effect.{{method}}(...)` so TypeScript narrows following code as unreachable.",
      testReturnsEffect:
        "Vitest only awaits Promises, so a returned Effect never runs and the test passes silently. Write `await Effect.runPromise(...)` instead.",
    },
    schema: [
      {
        type: "object",
        properties: {
          checkNPlusOneHelpers: { type: "boolean" },
          checkUnboundedConcurrency: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as EffectErrorChannelOptions;
    let importsEffect = false;
    const effectNames: EffectNames = { modules: new Set(["Effect"]), functions: new Map() };

    const checkErrorClass = (node: AstNode): void => {
      if (!importsEffect) return;
      const baseName = getIdentifierName(unwrapExpression(node.superClass));
      const name = node.type === "ClassExpression" ? node.parent?.id : node.id;
      if (baseName === undefined || !BUILTIN_ERRORS.has(baseName) || !isAstNode(name)) return;
      const uses = findVariable(name, context)?.references ?? [];
      const isFailure = uses.some(({ identifier: { parent } }) => {
        const outer = parent?.type === "NewExpression" ? parent.parent : undefined;
        return outer?.type === "YieldExpression" || FAIL_METHODS.has(getEffectMethod(outer, effectNames) ?? "");
      });
      if (isFailure) {
        context.report({ node, messageId: "errorClass", data: { name: baseName } });
      }
    };

    /** `pipe(work, Effect.ignoreCause)`: the calls among the steps are read as any other call. */
    const checkUncalledSteps = (steps: readonly AstNode[]): void => {
      for (const [at, step] of steps.entries()) {
        const method = effectMember(step, effectNames) ?? "";
        if (EFFECT_RUNNERS.test(method) && enclosingEffectGenerator(step, effectNames) !== undefined) {
          context.report({ node: step, messageId: "nestedRun", data: { method } });
        }
        // A step before it may have looked at the error.
        const isObserved = steps
          .slice(0, at)
          .some((before) => ERROR_OBSERVING_PIPE_METHOD.test(getEffectMethod(before, effectNames) ?? ""));
        if (method === "ignoreCause" && !isObserved && !isFinalizer(step)) {
          context.report({ node: step, messageId: "swallowedError", data: { method } });
        }
      }
    };

    const checkConcurrency = (method: string, args: readonly AstNode[]): void => {
      if (!CONCURRENCY_METHODS.has(method)) return;
      const isBounded = (args.length > 1 && isFixedList(args[0])) || !args.some((arg) => readsRemote(arg));
      if (isBounded && options.checkUnboundedConcurrency !== true) return;
      const unbounded = hasUnboundedConcurrency(args);
      if (unbounded !== undefined) {
        context.report({ node: unbounded, messageId: "unboundedConcurrency", data: { method } });
      }
    };

    /** Returns whether the call only joins Promises, or starts a runtime, where the Effect around it would do. */
    const checkLeavesEffect = (node: AstNode, method: string | undefined): boolean => {
      // Code outside an Effect can only join Promises as Promises.
      const joined = importsEffect ? getPromiseConcurrencyMethod(node) : undefined;
      if (joined !== undefined && isInsideEffect(node, effectNames, context)) {
        context.report({ node, messageId: "promiseConcurrencyInEffect", data: { method: joined } });
        return true;
      }
      // `Effect.runForkWith(yield* Effect.context())` is how a callback of another library gets a runner.
      const isRun = method !== undefined && EFFECT_RUNNERS.test(method) && !method.endsWith("With");
      if (!isRun || enclosingEffectGenerator(node, effectNames) === undefined) return false;
      context.report({ node, messageId: "nestedRun", data: { method } });
      return true;
    };

    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        const source = getStringValue(node.source);
        if (source === undefined) return;
        const specs = node.specifiers ?? [];
        const hasValueImport = specs.length === 0 || specs.some((spec) => spec.importKind !== "type");
        if (!hasValueImport) return;
        if (source === "effect" || (source.startsWith("effect/") && source !== "effect/Redacted")) {
          importsEffect = true;
        }
        if (source === "effect") {
          for (const spec of specs) {
            if (spec.importKind === "type") continue;
            const local = getIdentifierName(spec.local) ?? "";
            if (spec.type === "ImportNamespaceSpecifier") effectNames.modules.add(`${local}.Effect`);
            else if (getPropertyName(spec.imported) === "Effect") effectNames.modules.add(local);
          }
        } else if (source === "effect/Effect") {
          for (const spec of specs) {
            if (spec.importKind === "type") continue;
            if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) effectNames.modules.add(local);
            } else {
              effectNames.functions.set(getIdentifierName(spec.local) ?? "", getPropertyName(spec.imported) ?? "");
            }
          }
        }
      },
      ClassDeclaration: checkErrorClass,
      ClassExpression: checkErrorClass,
      ThrowStatement(node) {
        if (!importsEffect) return;
        if (enclosingEffectGenerator(node, effectNames) !== undefined) {
          context.report({ node, messageId: "throwInGenerator" });
        } else if (isInsideEffectCallback(node, effectNames, context)) {
          context.report({ node, messageId: "throwInCallback" });
        }
      },
      YieldExpression(node) {
        if (!importsEffect) return;
        if (enclosingEffectGenerator(node, effectNames) === undefined) return;
        if (node.delegate !== true) {
          context.report({ node, messageId: "yieldWithoutStar" });
          return;
        }
        const isEarlyReturn = node.parent?.type === "ReturnStatement";
        const { root, hasRecovery } = unwrapPipeChain(node.argument, effectNames);
        // What a helper of the program does isn't seen here. `yield* Effect.log(id)` only logs.
        const isHelper = root?.type === "CallExpression" && getEffectMethod(root, effectNames) === undefined;
        const mayAsk = readsRemote(node.argument) || (options.checkNPlusOneHelpers === true && isHelper);
        if (!isEarlyReturn && mayAsk && runsOncePerItem(node, effectNames)) {
          context.report({ node, messageId: "yieldInLoop" });
        }
        if (node.parent?.type === "ExpressionStatement") {
          if (hasRecovery) return;
          const yieldedMethod = getEffectMethod(root, effectNames);
          if (yieldedMethod !== undefined && FAIL_METHODS.has(yieldedMethod)) {
            context.report({ node, messageId: "failWithoutReturn", data: { method: yieldedMethod } });
          } else if (root?.type === "NewExpression") {
            const failure = nameOf(root.callee) ?? "";
            if (failure.endsWith("Error") || isErrorClass(root.callee, context)) {
              context.report({ node, messageId: "failWithoutReturn", data: { method: `fail(new ${failure})` } });
            }
          }
        }
      },
      ExpressionStatement(node) {
        if (!importsEffect) return;
        const { root, runner } = unwrapPipeChain(node.expression, effectNames);
        const method = runner ?? getEffectMethod(root, effectNames);
        if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
          context.report({ node, messageId: "floatingEffect", data: { method } });
        }
      },
      ReturnStatement(node) {
        if (!importsEffect) return;
        const { root, runner } = unwrapPipeChain(node.argument, effectNames);
        const method = runner ?? getEffectMethod(root, effectNames);
        if (method === undefined || EFFECT_RUNNERS.test(method)) return;
        if (enclosingEffectGenerator(node, effectNames) !== undefined) {
          context.report({ node, messageId: "returnEffectInGenerator", data: { method } });
          return;
        }
        const fn = enclosingFunction(node);
        if (fn !== undefined && isVitestCallback(fn)) context.report({ node, messageId: "testReturnsEffect" });
      },
      ArrowFunctionExpression(node) {
        if (!importsEffect) return;
        if (isAstNode(node.body) && node.body.type !== "BlockStatement" && isVitestCallback(node)) {
          const { root, runner } = unwrapPipeChain(node.body, effectNames);
          const method = runner ?? getEffectMethod(root, effectNames);
          if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
            context.report({ node: node.body, messageId: "testReturnsEffect" });
          }
        }
      },
      CallExpression(node) {
        if (importsEffect && nameOf(node.callee) === "pipe") checkUncalledSteps(node.arguments ?? []);
        const method = getEffectMethod(node, effectNames);
        if (checkLeavesEffect(node, method) || method === undefined) return;
        const args = node.arguments ?? [];

        if (TRY_METHODS.has(method)) {
          inspectTryCall(node, method, effectNames, context, (target, messageId, data) => {
            context.report({ node: target, messageId, data });
          });
          return;
        }

        if (method === "promise") {
          const rejecting = findRejectingCallInCallback(args[0]);
          if (rejecting !== undefined) {
            context.report({ node, messageId: "rejectingPromise", data: { name: rejecting } });
          }
          return;
        }

        if (method === "fail") {
          const kind = getUntypedFailureKind(args[0]);
          if (kind !== undefined) context.report({ node, messageId: "untypedFail", data: { kind } });
          return;
        }

        if (method === "failSync") {
          for (const retExpr of getCallbackReturnedExpressions(args[0])) {
            const kind = getUntypedFailureKind(retExpr);
            if (kind !== undefined) context.report({ node: retExpr, messageId: "untypedFail", data: { kind } });
          }
          return;
        }

        if (method === "die" && args.length > 0 && isStringOrTemplateNode(args[0])) {
          context.report({ node, messageId: "dieString" });
          return;
        }

        checkConcurrency(method, args);

        if (method === "all" && isArrayMapCall(args[0]) && !givesResults(args[1])) {
          context.report({ node, messageId: "allOfMap" });
          return;
        }

        if (method === "onExit" && args.length > 0 && isOnExitOnlyOnFailure(args[args.length - 1], effectNames)) {
          context.report({ node, messageId: "onExitOnlyOnFailure" });
          return;
        }

        if (
          inspectCatchCall(node, method, args, effectNames, (target, messageId, data) => {
            context.report({ node: target, messageId, data });
          })
        ) {
          return;
        }

        if (swallowsError(node, method, args)) {
          context.report({ node, messageId: "swallowedError", data: { method } });
        }
      },
    };
  },
};
