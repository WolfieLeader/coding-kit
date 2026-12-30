import {
  closest,
  enclosingFunction,
  findVariable,
  functionOf,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getRootIdentifierName,
  importedName,
  isAstNode,
  isTransparentWrapper,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { isInside } from "../origin.ts";

const DRIZZLE_DB_METHODS = new Set([
  "select",
  "selectDistinct",
  "selectDistinctOn",
  "insert",
  "update",
  "delete",
  "execute",
  "batch",
  "run",
  "all",
  "get",
  "values",
  "with",
  "$count",
  "transaction",
]);

const NON_DB_CALL_OWNERS = new Set(["console", "expect", "assert", "Redacted", "Object", "Reflect"]);

/** Queries that say what `tx` is: a payment can be named `tx` too, and has no `insert`. */
const DRIZZLE_QUERIES = new Set(["select", "insert", "update", "delete", "execute"]);
const TX_NAME = /^(?:tx|trx|transaction)$/;
const SQLITE_DRIVERS = new Set(["better-sqlite3", "bun:sqlite"]);
const DB_HANDLE = /(?:^|\.)(?:db|database)$/;
/** `getDb()` and `useDatabase()` give the same handle each time. */
const GIVES_DB = /(?:^|[a-z_])(?:[dD]b|DB|[dD]atabase)$/;
/** `withTx(…)`, `inTransaction(…)` and `runInTx(…)` say in their name what their callback runs in. */
const TX_HELPER = /^(?:with|in|run|run_?in)_?(?:tx|trx|transaction)$/i;

interface DrizzleNoOuterDbInTxOptions {
  /** Your own functions that open a transaction and hand it to their callback, such as `withTenant`. */
  readonly openers?: readonly string[];
  /** Report `audit(tx, db)` too: a helper that gets both handles can still use the outer one. */
  readonly disallowOuterHandleArg?: boolean;
  /** Check transactions that are an Effect too, for a runner of your own that keeps no connection in the fiber. */
  readonly effectTransactions?: boolean;
}

interface TxScope {
  readonly fnNode: AstNode;
  /** The handle that opened the transaction, or `undefined` when a helper did: then it is any handle named `db`. */
  readonly outerKey: string | undefined;
  /** The handle that a helper got first, and that the callback queries: `store` in `withTx(store, async (tx) => …)`. */
  readonly givenKey?: string | undefined;
  readonly txParamName: string | undefined;
}

/** Return a canonical dotted path for simple receiver expressions (`db`, `this.db`, `ctx.db`). */
function receiverPath(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "ThisExpression") return "this";
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression" && !target.computed) {
    const base = receiverPath(target.object);
    const prop = getMemberPropertyName(target);
    if (base !== undefined && prop !== undefined) {
      return `${base}.${prop}`;
    }
  }
  return undefined;
}

interface Handle {
  readonly path: string;
  /** The name that the path starts with. */
  readonly root: AstNode;
  /** One of its names is `db`: also the `db` in `const db = c.var.drizzle`. */
  readonly isDb: boolean;
}

/** `getDb()` and `await this.getDb()`, by what they call. */
function calledHandle(call: AstNode): Handle | undefined {
  const callee = unwrapExpression(call.callee);
  const path = receiverPath(callee);
  if (callee === undefined || path === undefined || (call.arguments?.length ?? 0) > 0) return undefined;
  // In a helper's callback it may well be the transaction, so only the same call says that it is the outer one.
  return GIVES_DB.test(path) ? { path: `${path}()`, root: callee, isDb: false } : undefined;
}

/** The path of a handle, behind each `const other = db`, `const { db: other } = ctx` and `const repo = { db }` on the way. */
function handleOf(node: AstNode | null | undefined, context: RuleContext, depth = 0): Handle | undefined {
  let target = unwrapExpression(node);
  if (target?.type === "AwaitExpression") target = unwrapExpression(target.argument);
  if (target?.type === "CallExpression") return calledHandle(target);
  if (target?.type === "MemberExpression") {
    const holder = depth > 4 ? undefined : resolveConstExpr(target.object, context);
    const field = getObjectProperty(holder, getMemberPropertyName(target) ?? "")?.value;
    const kept = isAstNode(field) ? handleOf(field, context, depth + 1) : undefined;
    if (kept !== undefined) return kept;
    const owner = target.computed === true ? undefined : handleOf(target.object, context, depth);
    if (owner === undefined) return undefined;
    const path = `${owner.path}.${getMemberPropertyName(target) ?? ""}`;
    return { path, root: owner.root, isDb: DB_HANDLE.test(path) };
  }
  const path = receiverPath(target);
  if (target === undefined || path === undefined) return undefined;
  const isDb = DB_HANDLE.test(path);
  const { key, owner } = pickedFrom(target, context) ?? {};
  const from = key === undefined || depth > 4 ? undefined : handleOf(owner, context, depth + 1);
  if (from !== undefined) {
    const whole = `${from.path}.${key ?? ""}`;
    return { path: whole, root: from.root, isDb: isDb || DB_HANDLE.test(whole) };
  }
  const made = resolveConstExpr(target, context, 1);
  const behind = made === target || depth > 4 ? undefined : handleOf(made, context, depth + 1);
  return behind === undefined ? { path, root: target, isDb } : { ...behind, isDb: isDb || behind.isDb };
}

function firstParamName(fnNode: AstNode): string | undefined {
  const first = fnNode.params?.[0];
  return getIdentifierName(first?.type === "AssignmentPattern" ? first.left : first);
}

/** The `tx` of `(tx) => …`, `({ tx }) => …` and `(ctx, tx) => …`, or else the first parameter. */
function txParam(fnNode: AstNode): string | undefined {
  const names = (fnNode.params ?? []).flatMap((param) =>
    param.type === "ObjectPattern"
      ? (param.properties ?? []).map(({ value }) => getIdentifierName(isAstNode(value) ? value : undefined))
      : [getIdentifierName(param)],
  );
  return names.find((name) => TX_NAME.test(name ?? "")) ?? firstParamName(fnNode);
}

/** `Effect.fn` for a member of `Effect`, also as `E.fn` or as the `fn` of `effect/Effect`. */
function isOfEffect(node: AstNode | null | undefined, methods: RegExp, context: RuleContext): boolean {
  const { from, name = "" } = importedName(node, context) ?? {};
  const isImported = from === "effect" ? name.startsWith("Effect.") : from === "effect/Effect";
  return (isImported || getRootIdentifierName(node) === "Effect") && methods.test(nameOf(node) ?? "");
}

/** `withRetries(async (tx) => { await tx.insert(users)... })`. */
function runsQueriesOn(callback: AstNode, tx: string): boolean {
  let isFound = false;
  walkAst(isAstNode(callback.body) ? callback.body : undefined, (node) => {
    isFound ||=
      node.type === "MemberExpression" &&
      getIdentifierName(node.object) === tx &&
      DRIZZLE_QUERIES.has(getMemberPropertyName(node) ?? "") &&
      isDrizzleUsage(node);
    return isFound ? false : undefined;
  });
  return isFound;
}

/** `handle.execute(…)`, or a query with its next step: `handle.insert(users).values(…)`. A cache has `delete` too. */
function queriesHandle(callback: AstNode, path: string, context: RuleContext): boolean {
  let isFound = false;
  walkAst(isAstNode(callback.body) ? callback.body : undefined, (node) => {
    const method = getMemberPropertyName(node) ?? "";
    isFound ||=
      DRIZZLE_QUERIES.has(method) &&
      isDrizzleUsage(node) &&
      (method === "execute" || node.parent?.parent?.type === "MemberExpression") &&
      handleOf(node.object, context)?.path === path;
    return !isFound;
  });
  return isFound;
}

/** `this.save` and `this.save.bind(this)`: a method of the class around it, or the function in a field. */
function methodOf(node: AstNode, context: RuleContext): AstNode | undefined {
  let target = unwrapExpression(node);
  if (target?.type === "CallExpression" && nameOf(target.callee) === "bind") {
    target = unwrapExpression(unwrapExpression(target.callee)?.object);
  }
  if (target?.type !== "MemberExpression" || unwrapExpression(target.object)?.type !== "ThisExpression") {
    return undefined;
  }
  const name = getMemberPropertyName(target);
  const members = getBlockStatements(closest(target, ({ type }) => type === "ClassBody"));
  const value = members.find(({ key, computed }) => getPropertyName(key, computed) === name)?.value;
  return isAstNode(value) ? functionOf(value, context) : undefined;
}

/**
 * `(tx) => …`, a function of this file by its name, a method, and with `isEffect` the one in
 * `Effect.fn("save")(function* (tx) {…})`.
 */
function callbackOf(node: AstNode, isEffect: boolean, context: RuleContext): AstNode | undefined {
  const fn = functionOf(node, context) ?? methodOf(node, context);
  if (fn !== undefined || !isEffect) return fn;
  const made = resolveConstExpr(node, context);
  let maker = made?.type === "CallExpression" ? unwrapExpression(made.callee) : undefined;
  if (maker?.type === "CallExpression") maker = unwrapExpression(maker.callee);
  return isOfEffect(maker, /^fn(?:Untraced(?:Eager)?)?$/, context)
    ? functionOf(made?.arguments?.[0], context)
    : undefined;
}

/**
 * True when the transaction is an Effect. Drizzle's Effect drivers run the callback in the client's
 * `withTransaction`, which keeps the connection in the fiber, so the outer handle runs inside the transaction too.
 * An async callback is a promise driver's.
 */
function isEffectTransaction(call: AstNode, callback: AstNode, context: RuleContext): boolean {
  if (callback.async === true) return false;
  let parent = call.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) parent = parent.parent;
  if (parent?.type === "YieldExpression") return parent.delegate === true;
  if (parent?.type === "MemberExpression" && getMemberPropertyName(parent) === "pipe") return true;
  const body = isAstNode(callback.body) ? callback.body : undefined;
  const last = getBlockStatements(body).at(-1);
  const result = unwrapExpression(last?.type === "ReturnStatement" ? last.argument : body);
  // `Effect.runPromise(...)` returns a promise, for a promise driver.
  return result?.type === "CallExpression" && isOfEffect(result.callee, /^(?!run)/, context);
}

/** `db: Database` or `db: Database.Database`, with the type of a SQLite driver. */
function hasDriverType(declared: AstNode | null | undefined, context: RuleContext): boolean {
  let name = declared?.typeAnnotation?.typeAnnotation?.typeName;
  while (name?.type === "TSQualifiedName") name = name.left;
  return SQLITE_DRIVERS.has(importedName(name, context)?.from ?? "");
}

/** `new Database("app.db")`, a `const` that holds one, or a variable or parameter of that type. */
function isDriverValue(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type === "Identifier" && hasDriverType(findVariable(target, context)?.defs?.[0]?.name, context)) {
    return true;
  }
  const made = resolveConstExpr(target, context);
  return made?.type === "NewExpression" && SQLITE_DRIVERS.has(importedName(made.callee, context)?.from ?? "");
}

/** `this.db`, when its class gives it the type of a driver, or a driver each time that it sets it. */
function isDriverField(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "MemberExpression" || unwrapExpression(target.object)?.type !== "ThisExpression") return false;
  const name = getMemberPropertyName(target);
  const body = closest(target, ({ type }) => type === "ClassBody");
  if (name === undefined || body === undefined) return false;

  const declared: (AstNode | null | undefined)[] = [];
  const values: (AstNode | undefined)[] = [];
  walkAst(body, (inner) => {
    // Another class has another `this`.
    if (inner.type === "ClassBody" && inner !== body) return false;
    if (inner.type === "PropertyDefinition" && getPropertyName(inner.key, inner.computed) === name) {
      declared.push(inner);
      if (isAstNode(inner.value)) values.push(inner.value);
    } else if (inner.type === "TSParameterProperty") {
      const given = inner.parameter?.type === "AssignmentPattern" ? inner.parameter.left : inner.parameter;
      if (getIdentifierName(given) === name) declared.push(given);
    } else if (inner.type === "AssignmentExpression" && receiverPath(inner.left) === `this.${name}`) {
      values.push(inner.right ?? undefined);
    }
    return undefined;
  });
  return (
    declared.some((node) => hasDriverType(node, context)) ||
    (values.length > 0 && values.every((value) => isDriverValue(value, context)))
  );
}

/**
 * The handle of a SQLite driver by itself. Its `transaction()` hands the callback no transaction: all queries on its one
 * connection run inside.
 */
function isSqliteDriver(handle: AstNode | null | undefined, context: RuleContext): boolean {
  return isDriverValue(handle, context) || isDriverField(handle, context);
}

/**
 * The scope that `call` opens: `db.transaction((tx) => …)`, a helper that the options name, or one whose callback runs
 * queries on its `tx`.
 */
function openedScope(
  call: AstNode,
  openers: ReadonlySet<string>,
  isEffect: boolean,
  context: RuleContext,
): TxScope | undefined {
  const callee = unwrapExpression(call.callee);
  if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "transaction") {
    const [given] = call.arguments ?? [];
    const callback = given === undefined ? undefined : callbackOf(given, isEffect, context);
    if (callback === undefined || (!isEffect && isEffectTransaction(call, callback, context))) return undefined;
    if (isSqliteDriver(callee.object, context)) return undefined;
    const outerKey = handleOf(callee.object, context)?.path;
    const txParamName = firstParamName(callback);
    return outerKey === undefined || outerKey === txParamName ? undefined : { fnNode: callback, outerKey, txParamName };
  }
  const name = nameOf(callee) ?? "";
  const isOpener = openers.has(name) || TX_HELPER.test(name);
  for (const argument of call.arguments ?? []) {
    const callback = callbackOf(argument, isEffect, context);
    if (callback === undefined) continue;
    const txParamName = txParam(callback);
    if (txParamName === undefined || !(isOpener || TX_NAME.test(txParamName))) continue;
    if (!isEffect && isEffectTransaction(call, callback, context)) continue;
    if (!isOpener && !runsQueriesOn(callback, txParamName)) continue;
    const given = handleOf(call.arguments?.[0], context)?.path;
    const isQueried = given !== undefined && given !== txParamName && queriesHandle(callback, given, context);
    return { fnNode: callback, outerKey: undefined, givenKey: isQueried ? given : undefined, txParamName };
  }
  return undefined;
}

/** What a call passes on: `f(db)`, `f(...db)` and the values of `f({ db })`. */
function passedValues(call: AstNode): AstNode[] {
  return (call.arguments ?? []).flatMap((rawArg): AstNode[] => {
    const arg = unwrapExpression(rawArg.type === "SpreadElement" ? rawArg.argument : rawArg);
    if (arg?.type !== "ObjectExpression") return arg === undefined ? [] : [arg];
    return (arg.properties ?? []).flatMap((p) => (p.type === "Property" && isAstNode(p.value) ? [p.value] : []));
  });
}

function isDrizzleUsage(member: AstNode): boolean {
  const prop = getMemberPropertyName(member) ?? "";
  if (prop === "query") {
    return member.parent?.type === "MemberExpression" && member.parent.object === member;
  }
  if (!DRIZZLE_DB_METHODS.has(prop)) return false;
  return member.parent?.type === "CallExpression" && member.parent.callee === member;
}

export const drizzleNoOuterDbInTx: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow using the outer Drizzle db handle inside a .transaction((tx) => ...) callback instead of the transaction handle.",
    },
    messages: {
      outerDbInTx:
        "Used outer '{{outer}}' inside a transaction callback; use the transaction handle '{{tx}}' so this query runs inside the transaction and cannot deadlock the pool.",
    },
    schema: [
      {
        type: "object",
        properties: {
          openers: { type: "array", items: { type: "string", minLength: 1 } },
          disallowOuterHandleArg: { type: "boolean" },
          effectTransactions: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const {
      openers = [],
      disallowOuterHandleArg = false,
      effectTransactions = false,
    } = (context.options?.[0] ?? {}) as DrizzleNoOuterDbInTxOptions;
    const openerNames = new Set(openers);

    // A callback that is passed by its name can stand above the call that makes it one, so all wait for the end.
    // Two handles can run the same one: `db.transaction(save); replica.transaction(save)`.
    const scopes = new Map<AstNode, TxScope[]>();
    const queries: AstNode[] = [];
    const calls: AstNode[] = [];

    /** The transactions around a node, the innermost first. */
    const scopesAround = (node: AstNode): TxScope[] => {
      const around: TxScope[] = [];
      for (let fn = enclosingFunction(node); fn !== undefined; fn = enclosingFunction(fn)) {
        around.push(...(scopes.get(fn) ?? []));
      }
      return around;
    };

    /** Whether the handle is from outside the callback of `scope`. */
    const isOuter = ({ outerKey, givenKey, fnNode }: TxScope, { path, root, isDb }: Handle): boolean => {
      if (outerKey !== undefined) return path === outerKey;
      if (path !== givenKey && !isDb) return false;
      // `const db = drizzle(tx)` runs in the transaction.
      const madeAt = root.type === "Identifier" ? findVariable(root, context)?.defs?.[0]?.name?.range[0] : undefined;
      return madeAt === undefined || madeAt < fnNode.range[0] || madeAt > fnNode.range[1];
    };

    const report = (node: AstNode, handle: AstNode, { txParamName = "tx" }: TxScope): void => {
      context.report({
        node,
        messageId: "outerDbInTx",
        data: { outer: receiverPath(handle) ?? "db", tx: txParamName },
      });
    };

    /** The function of this file that a call runs, unless it stands in the callback, whose queries are checked by themselves. */
    const calledHelper = (call: AstNode, { fnNode }: TxScope): AstNode | undefined => {
      const callee = unwrapExpression(call.callee);
      const helper = functionOf(callee, context) ?? (callee === undefined ? undefined : methodOf(callee, context));
      return helper === undefined || isInside(helper, fnNode) || isInside(fnNode, helper) ? undefined : helper;
    };

    const outerQueryIn = (helper: AstNode, scope: TxScope): AstNode | undefined => {
      let found: AstNode | undefined;
      walkAst(isAstNode(helper.body) ? helper.body : undefined, (inner) => {
        if (inner.type !== "MemberExpression" || !isDrizzleUsage(inner)) return found === undefined;
        const handle = handleOf(inner.object, context);
        const defined = handle && findVariable(handle.root, context)?.defs?.[0]?.name;
        // `(id, db = tx) => …` has a handle of its own.
        const isOwn = defined != null && isInside(defined, helper);
        if (handle !== undefined && !isOwn && isOuter(scope, handle)) found ??= inner;
        return found === undefined;
      });
      return found;
    };

    const checkQuery = (node: AstNode): void => {
      const handle = handleOf(node.object, context);
      if (handle === undefined || !isAstNode(node.object)) return;
      for (const scope of scopesAround(node)) {
        if (handle.path === scope.txParamName) return;
        if (!isOuter(scope, handle)) continue;
        report(node, node.object, scope);
        return;
      }
    };

    const checkCall = (node: AstNode): void => {
      const around = scopesAround(node);
      const passed = passedValues(node);
      // `bind(db, tx)` gets the transaction too, and runs on that.
      const tx = around[0]?.txParamName;
      const getsTx = tx !== undefined && passed.some((arg) => handleOf(arg, context)?.path === tx);
      if (getsTx && !disallowOuterHandleArg) return;
      let isReported = false;
      for (const candidate of passed) {
        const handle = handleOf(candidate, context);
        const scope = handle && around.find((each) => isOuter(each, handle));
        if (scope === undefined) continue;
        report(candidate, candidate, scope);
        isReported = true;
      }
      // `await insertAudit(id)`, a function of this file that queries `db` by itself.
      const [scope] = around;
      const helper = isReported || getsTx || scope === undefined ? undefined : calledHelper(node, scope);
      const query = helper && scope && outerQueryIn(helper, scope);
      if (query?.object != null && scope !== undefined) report(node, query.object, scope);
    };

    return {
      CallExpression(node) {
        const opened = openedScope(node, openerNames, effectTransactions, context);
        if (opened !== undefined) scopes.set(opened.fnNode, [...(scopes.get(opened.fnNode) ?? []), opened]);
        const callee = unwrapExpression(node.callee);
        const isMethod = callee?.type === "MemberExpression";
        if (isMethod && getMemberPropertyName(callee) === "transaction") return;
        const calleeOwner = getIdentifierName(isMethod ? unwrapExpression(callee.object) : callee);
        if (calleeOwner === undefined || !NON_DB_CALL_OWNERS.has(calleeOwner)) calls.push(node);
      },
      MemberExpression(node) {
        if (isDrizzleUsage(node)) queries.push(node);
      },
      "Program:exit"() {
        if (scopes.size === 0) return;
        queries.forEach(checkQuery);
        calls.forEach(checkCall);
      },
    };
  },
};
