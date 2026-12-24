import {
  closest,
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
  isUndefinedNode,
  nameOf,
  unwrapExpression,
  walkAst,
  type AstNode,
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
]);
const GENERATOR_OWNERS = new Set(["gen", "fn", "fnUntraced", "fnUntracedEager"]);
const EFFECT_RUNNERS = /^run(?:Promise|Sync|Fork|Callback)(?:Exit)?(?:With)?$/;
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

function getEffectMethod(node: AstNode | null | undefined, effectNames: ReadonlySet<string>): string | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const objName = getIdentifierName(unwrapExpression(callee.object));
  if (objName === undefined || !effectNames.has(objName)) return undefined;
  return getMemberPropertyName(callee);
}

function unwrapPipeChain(
  rawNode: AstNode | null | undefined,
  effectNames: ReadonlySet<string>,
): { readonly root: AstNode | undefined; readonly hasRecovery: boolean } {
  let current = unwrapExpression(rawNode);
  let hasRecovery = false;
  while (current?.type === "CallExpression") {
    const callee = unwrapExpression(current.callee);
    if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "pipe") {
      for (const arg of current.arguments ?? []) {
        const pipeMethod = getEffectMethod(arg, effectNames);
        if (pipeMethod !== undefined && RECOVERY_PIPE_METHOD.test(pipeMethod)) {
          hasRecovery = true;
        }
      }
      current = unwrapExpression(callee.object);
      continue;
    }
    break;
  }
  return { root: current, hasRecovery };
}

function isEffectVoidOrUndefined(
  node: AstNode | null | undefined,
  effectNames: ReadonlySet<string>,
  allowExplicitUndefined = false,
): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "MemberExpression" && getMemberPropertyName(target) === "void") {
    const obj = getIdentifierName(unwrapExpression(target.object));
    return obj !== undefined && effectNames.has(obj);
  }
  if (getEffectMethod(target, effectNames) === "succeed") {
    const arg = target.arguments?.[0];
    if (arg === undefined) return true;
    if (allowExplicitUndefined && getIdentifierName(unwrapExpression(arg)) === "undefined") {
      return false;
    }
    return isUndefinedNode(arg);
  }
  return false;
}

function isSilentSwallowHandler(
  node: AstNode | undefined,
  effectNames: ReadonlySet<string>,
  allowExplicitUndefined = false,
): boolean {
  const fn = unwrapExpression(node);
  if (fn === undefined || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")) return false;
  const body = fn.body;
  if (!isAstNode(body)) return false;
  if (body.type !== "BlockStatement") return isEffectVoidOrUndefined(body, effectNames, allowExplicitUndefined);
  const statements = getBlockStatements(body);
  if (statements.length === 0) return true;
  if (statements.length === 1 && statements[0]?.type === "ReturnStatement") {
    return isEffectVoidOrUndefined(statements[0].argument, effectNames, allowExplicitUndefined);
  }
  return false;
}

function isEffectGeneratorFunction(fn: AstNode, effectNames: ReadonlySet<string>): boolean {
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

function enclosingEffectGenerator(node: AstNode, effectNames: ReadonlySet<string>): AstNode | undefined {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "ArrowFunctionExpression" ||
      cur.type === "FunctionExpression"
    ) {
      return isEffectGeneratorFunction(cur, effectNames) ? cur : undefined;
    }
  }
  return undefined;
}

function isInsideEffectCallback(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "ArrowFunctionExpression" ||
      cur.type === "FunctionExpression"
    ) {
      // `Effect.tryPromise({ try: () => ... })` holds its callback in an options object.
      const call = cur.parent?.type === "Property" ? cur.parent.parent?.parent : cur.parent;
      if (call?.type !== "CallExpression") return false;
      const method = getEffectMethod(call, effectNames);
      // `Effect.try` turns a throw into its failure; only a throw in its `catch` mapper is lost.
      if (method !== undefined && TRY_METHODS.has(method)) return getPropertyName(cur.parent?.key) === "catch";
      return method !== undefined && CALLBACK_EFFECT_METHODS.has(method);
    }
  }
  return false;
}

/** A `break` ends the nearest loop or `switch`; one with a label is taken to end the loop we ask about. */
function endsLoop(node: AstNode, loop: AstNode): boolean {
  if (node.label !== null && node.label !== undefined) return true;
  let owner = node.parent;
  while (owner !== null && owner !== undefined && !BREAK_OWNERS.has(owner.type)) owner = owner.parent;
  return owner === loop;
}

/** `return yield* Effect.fail(...)` or `return yield* new NotFound()`: `Effect.forEach` stops at a failure too. */
function returnsFailure(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  const yielded = unwrapExpression(node.argument);
  if (yielded?.type !== "YieldExpression") return false;
  const { root } = unwrapPipeChain(yielded.argument, effectNames);
  return root?.type === "NewExpression" || FAIL_METHODS.has(getEffectMethod(root, effectNames) ?? "");
}

/** The loop stops at its first match (a `break` or `return` of its own), so its steps cannot run together. */
function stopsEarly(loop: AstNode, effectNames: ReadonlySet<string>): boolean {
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
function runsOncePerItem(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  let child: AstNode = node;
  for (let cur = node.parent; cur !== null && cur !== undefined; child = cur, cur = cur.parent) {
    if (FUNCTION_TYPES.has(cur.type)) return false;
    const { test } = cur as AstNode & { readonly test?: AstNode | null };
    const isListLoop =
      ((cur.type === "ForOfStatement" || cur.type === "ForInStatement") && cur.right !== child) ||
      (cur.type === "ForStatement" && cur.init !== child && test !== null && test !== undefined);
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
    if (
      child.type === "FunctionDeclaration" ||
      child.type === "FunctionExpression" ||
      child.type === "ArrowFunctionExpression"
    ) {
      return false;
    }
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
      if (name !== undefined && DB_REJECTING_CALLS.has(name) && callee?.type === "MemberExpression") {
        const recv = unwrapExpression(callee.object);
        const recvName = recv?.type === "MemberExpression" ? getMemberPropertyName(recv) : getIdentifierName(recv);
        if (recvName !== undefined && DB_RECEIVER_PATTERN.test(recvName)) {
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
function getStepMethod(step: AstNode, effectNames: ReadonlySet<string>): string {
  const callee = unwrapExpression(step.type === "CallExpression" ? step.callee : step);
  const isEffect = effectNames.has(getIdentifierName(unwrapExpression(callee?.object)) ?? "");
  return callee?.type === "MemberExpression" && isEffect ? (getMemberPropertyName(callee) ?? "") : "";
}

/** The steps after `node` in `node.pipe(...)`. */
function stepsAfter(node: AstNode): readonly AstNode[] {
  const pipe = node.parent;
  const call = pipe?.type === "MemberExpression" && getMemberPropertyName(pipe) === "pipe" ? pipe.parent : undefined;
  return call?.arguments ?? [];
}

const TAKES_ANY_ERROR = new Set(["catch", "catchCause", "mapError", "match", "matchCause", "matchEffect"]);

/** Whether the pipe of the generator around `node` takes every error of it, and reads that error. */
function isReadAfterGenerator(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  const generator = enclosingEffectGenerator(node, effectNames)?.parent;
  const taker = (isAstNode(generator) ? stepsAfter(generator) : []).find((step) =>
    TAKES_ANY_ERROR.has(getStepMethod(step, effectNames)),
  );
  const given = unwrapExpression(taker?.arguments?.[0]);
  const onFailure = given?.type === "ObjectExpression" ? getObjectProperty(given, "onFailure")?.value : given;
  const param = isAstNode(onFailure) ? unwrapExpression(onFailure)?.params?.[0] : undefined;
  return param !== undefined && isAstNode(onFailure) && usesName(onFailure, getIdentifierName(param));
}

function usesName(fn: AstNode, name: string | undefined): boolean {
  let uses = 0;
  walkAst(fn, (node) => {
    if (name !== undefined && getIdentifierName(node) === name) uses += 1;
  });
  return uses > 1;
}

/** Whether a later step of the same pipe handles the failure of `node`, or gives it a type. */
function isHandledInPipe(node: AstNode, effectNames: ReadonlySet<string>): boolean {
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
      return getMemberPropertyName(callee) === "addFinalizer";
    }) !== undefined
  );
}

/** `Effect.ignoreCause` with no `{ log: true }` or level: it hides bugs (defects), where `Effect.ignore` does not. */
function swallowsError(node: AstNode, method: string, args: readonly AstNode[]): boolean {
  if (isFinalizer(node)) return false;
  if (method !== "ignoreCause") return false;
  return !args.some((arg) => {
    const target = unwrapExpression(arg);
    const log = target?.type === "ObjectExpression" ? getObjectProperty(target, "log")?.value : undefined;
    return isAstNode(log) && !isUndefinedNode(log) && unwrapExpression(log)?.value !== false;
  });
}

function hasUnboundedConcurrency(args: readonly AstNode[]): AstNode | undefined {
  if (args.length > 1 && isFixedList(args[0])) return undefined;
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

function isOnExitOnlyOnFailure(fnNode: AstNode | undefined, effectNames: ReadonlySet<string>): boolean {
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
    const isSuccessCheck =
      testCallee?.type === "MemberExpression" &&
      getIdentifierName(unwrapExpression(testCallee.object)) === "Exit" &&
      getMemberPropertyName(testCallee) === "isSuccess";
    return isSuccessCheck && isAstNode(target.consequent) && isEffectVoidOrUndefined(target.consequent, effectNames);
  };

  if (body.type !== "BlockStatement") return checkCond(body);
  const stmts = getBlockStatements(body);
  return stmts.length === 1 && stmts[0]?.type === "ReturnStatement" && checkCond(stmts[0].argument);
}

const EFFECT_VITEST_METHODS = new Set(["effect", "live", "scoped", "scopedLive", "flakyTest", "layer", "prop"]);

function isVitestCallback(fn: AstNode): boolean {
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  const callee = unwrapExpression(call.callee);
  if (callee?.type === "MemberExpression") {
    const method = getMemberPropertyName(callee);
    if (method !== undefined && EFFECT_VITEST_METHODS.has(method)) {
      return false;
    }
    const root = getIdentifierName(unwrapExpression(callee.object));
    return root !== undefined && VITEST_CALLERS.has(root);
  }
  const root = callee?.type === "Identifier" ? getIdentifierName(callee) : undefined;
  return root !== undefined && VITEST_CALLERS.has(root);
}

function inspectTryCall(
  node: AstNode,
  method: string,
  firstArg: AstNode | undefined,
  effectNames: ReadonlySet<string>,
  report: (target: AstNode, messageId: string, data: Record<string, string>) => void,
): void {
  const first = unwrapExpression(firstArg);
  if (first === undefined || isHandledInPipe(node, effectNames)) return;
  if (first.type === "ArrowFunctionExpression" || first.type === "FunctionExpression") {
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
  effectNames: ReadonlySet<string>,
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

function isInsideEffect(node: AstNode, effectNames: ReadonlySet<string>): boolean {
  return enclosingEffectGenerator(node, effectNames) !== undefined || isInsideEffectCallback(node, effectNames);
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
    schema: [],
  },
  create(context) {
    let importsEffect = false;
    const effectNames = new Set<string>(["Effect"]);

    const checkErrorClass = (node: AstNode): void => {
      if (!importsEffect) return;
      const superClass = (node as AstNode & { readonly superClass?: AstNode | null }).superClass;
      const baseName = getIdentifierName(unwrapExpression(superClass));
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

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === undefined) return;
        if (source === "effect" || (source.startsWith("effect/") && source !== "effect/Redacted")) {
          importsEffect = true;
        }
        if (source === "effect") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "Effect") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) effectNames.add(local);
            }
          }
        } else if (source === "effect/Effect") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportNamespaceSpecifier" || spec.type === "ImportDefaultSpecifier") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) effectNames.add(local);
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
        } else if (isInsideEffectCallback(node, effectNames)) {
          context.report({ node, messageId: "throwInCallback" });
        }
      },
      YieldExpression(node) {
        if (!importsEffect) return;
        if (enclosingEffectGenerator(node, effectNames) === undefined) return;
        const delegate = (node as AstNode & { readonly delegate?: boolean }).delegate;
        if (delegate !== true) {
          context.report({ node, messageId: "yieldWithoutStar" });
          return;
        }
        const isEarlyReturn = node.parent?.type === "ReturnStatement";
        if (!isEarlyReturn && readsRemote(node.argument) && runsOncePerItem(node, effectNames)) {
          context.report({ node, messageId: "yieldInLoop" });
        }
        if (node.parent?.type === "ExpressionStatement") {
          const { root, hasRecovery } = unwrapPipeChain(node.argument, effectNames);
          if (hasRecovery) return;
          const yieldedMethod = getEffectMethod(root, effectNames);
          if (yieldedMethod !== undefined && FAIL_METHODS.has(yieldedMethod)) {
            context.report({ node, messageId: "failWithoutReturn", data: { method: yieldedMethod } });
          } else if (root?.type === "NewExpression") {
            const ctor = getIdentifierName(unwrapExpression(root.callee));
            if (ctor !== undefined && ctor.endsWith("Error")) {
              context.report({ node, messageId: "failWithoutReturn", data: { method: `fail(new ${ctor})` } });
            }
          }
        }
      },
      ExpressionStatement(node) {
        if (!importsEffect) return;
        const { root } = unwrapPipeChain(node.expression, effectNames);
        const method = getEffectMethod(root, effectNames);
        if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
          context.report({ node, messageId: "floatingEffect", data: { method } });
        }
      },
      ReturnStatement(node) {
        if (!importsEffect) return;
        const { root } = unwrapPipeChain(node.argument, effectNames);
        const method = getEffectMethod(root, effectNames);
        if (method === undefined || EFFECT_RUNNERS.test(method)) return;
        if (enclosingEffectGenerator(node, effectNames) !== undefined) {
          context.report({ node, messageId: "returnEffectInGenerator", data: { method } });
          return;
        }
        for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
          if (
            cur.type === "ArrowFunctionExpression" ||
            cur.type === "FunctionExpression" ||
            cur.type === "FunctionDeclaration"
          ) {
            if (isVitestCallback(cur)) {
              context.report({ node, messageId: "testReturnsEffect" });
            }
            break;
          }
        }
      },
      ArrowFunctionExpression(node) {
        if (!importsEffect) return;
        if (
          node.body !== undefined &&
          isAstNode(node.body) &&
          node.body.type !== "BlockStatement" &&
          isVitestCallback(node)
        ) {
          const { root } = unwrapPipeChain(node.body, effectNames);
          const method = getEffectMethod(root, effectNames);
          if (method !== undefined && !EFFECT_RUNNERS.test(method)) {
            context.report({ node: node.body, messageId: "testReturnsEffect" });
          }
        }
      },
      CallExpression(node) {
        // Code outside an Effect can only join Promises as Promises.
        const joined = importsEffect ? getPromiseConcurrencyMethod(node) : undefined;
        if (joined !== undefined && isInsideEffect(node, effectNames)) {
          context.report({ node, messageId: "promiseConcurrencyInEffect", data: { method: joined } });
          return;
        }
        const method = getEffectMethod(node, effectNames);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        // `Effect.runForkWith(yield* Effect.context())` is how a callback of another library gets a runner.
        if (
          EFFECT_RUNNERS.test(method) &&
          !method.endsWith("With") &&
          enclosingEffectGenerator(node, effectNames) !== undefined
        ) {
          context.report({ node, messageId: "nestedRun", data: { method } });
          return;
        }

        if (TRY_METHODS.has(method)) {
          inspectTryCall(node, method, args[0], effectNames, (target, messageId, data) => {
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

        if (CONCURRENCY_METHODS.has(method) && args.some((arg) => readsRemote(arg))) {
          const unbounded = hasUnboundedConcurrency(args);
          if (unbounded !== undefined) {
            context.report({ node: unbounded, messageId: "unboundedConcurrency", data: { method } });
          }
        }

        if (method === "all" && isArrayMapCall(args[0])) {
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
      MemberExpression(node) {
        if (!importsEffect) return;
        const objName = getIdentifierName(unwrapExpression(node.object));
        const method = getMemberPropertyName(node);
        if (objName === undefined || !effectNames.has(objName) || method === undefined || method !== "ignoreCause") {
          return;
        }
        // Only flag `Effect.ignoreCause` passed as an uncalled pipe step when no prior step in the pipe observed errors.
        const parent = node.parent;
        if (parent?.type !== "CallExpression" || parent.callee === node) return;
        const pipeCallee = unwrapExpression(parent.callee);
        const isPipeCall =
          getIdentifierName(pipeCallee) === "pipe" ||
          (pipeCallee?.type === "MemberExpression" && getMemberPropertyName(pipeCallee) === "pipe");
        if (!isPipeCall) return;
        const args = parent.arguments ?? [];
        const idx = args.indexOf(node);
        const priorObserved = args.slice(0, idx).some((prev) => {
          const prevMethod = getEffectMethod(prev, effectNames);
          return prevMethod !== undefined && ERROR_OBSERVING_PIPE_METHOD.test(prevMethod);
        });
        if (!priorObserved && !isFinalizer(node)) {
          context.report({ node, messageId: "swallowedError", data: { method } });
        }
      },
    };
  },
};
