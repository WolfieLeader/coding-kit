import {
  closest,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  importedName,
  isAstNode,
  isTransparentWrapper,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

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

interface DrizzleNoOuterDbInTxOptions {
  /** Your own functions that open a transaction and hand it to their callback, such as `withTenant`. */
  readonly openers?: readonly string[];
}

interface TxScope {
  readonly fnNode: AstNode;
  /** The handle that opened the transaction, or `undefined` when a helper did: then it is any handle named `db`. */
  readonly outerKey: string | undefined;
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

function firstParamName(fnNode: AstNode): string | undefined {
  const first = fnNode.params?.[0];
  return getIdentifierName(first?.type === "AssignmentPattern" ? first.left : first);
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

function isTxCallback(node: AstNode | undefined): boolean {
  return node !== undefined && (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression");
}

/**
 * True when the transaction is an Effect. Drizzle's Effect drivers run the callback in the client's
 * `withTransaction`, which keeps the connection in the fiber, so the outer handle runs inside the transaction too.
 * An async callback is a promise driver's.
 */
function isEffectTransaction(call: AstNode, callback: AstNode): boolean {
  if (callback.async === true) return false;
  let parent = call.parent;
  while (parent !== null && parent !== undefined && isTransparentWrapper(parent)) parent = parent.parent;
  if (parent?.type === "YieldExpression") return parent.delegate === true;
  if (parent?.type === "MemberExpression" && getMemberPropertyName(parent) === "pipe") return true;
  const body = isAstNode(callback.body) ? callback.body : undefined;
  const last = getBlockStatements(body).at(-1);
  const result = unwrapExpression(last?.type === "ReturnStatement" ? last.argument : body);
  // `Effect.runPromise(...)` returns a promise, for a promise driver.
  return (
    result?.type === "CallExpression" &&
    getRootIdentifierName(result.callee) === "Effect" &&
    getMemberPropertyName(unwrapExpression(result.callee))?.startsWith("run") !== true
  );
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
function openedScope(call: AstNode, openers: ReadonlySet<string>, context: RuleContext): TxScope | undefined {
  const callee = unwrapExpression(call.callee);
  if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "transaction") {
    const callback = unwrapExpression(call.arguments?.[0]);
    if (callback === undefined || !isTxCallback(callback) || isEffectTransaction(call, callback)) return undefined;
    if (isSqliteDriver(callee.object, context)) return undefined;
    const outerKey = receiverPath(callee.object);
    const txParamName = firstParamName(callback);
    return outerKey === undefined || outerKey === txParamName ? undefined : { fnNode: callback, outerKey, txParamName };
  }
  const isOpener = openers.has(nameOf(callee) ?? "");
  for (const argument of call.arguments ?? []) {
    const callback = unwrapExpression(argument);
    if (callback === undefined || !isTxCallback(callback)) continue;
    const txParamName = firstParamName(callback);
    if (txParamName === undefined || !(isOpener || TX_NAME.test(txParamName))) continue;
    if (isEffectTransaction(call, callback)) continue;
    if (isOpener || runsQueriesOn(callback, txParamName)) return { fnNode: callback, outerKey: undefined, txParamName };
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
        properties: { openers: { type: "array", items: { type: "string", minLength: 1 } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { openers = [] } = (context.options?.[0] ?? {}) as DrizzleNoOuterDbInTxOptions;
    const openerNames = new Set(openers);

    /** Whether `handle`, written as `key`, is from outside the callback of `scope`. */
    const isOuter = ({ outerKey, fnNode }: TxScope, handle: AstNode, key: string): boolean => {
      if (outerKey !== undefined) return key === outerKey;
      if (!DB_HANDLE.test(key)) return false;
      // `const db = drizzle(tx)` runs in the transaction.
      let root: AstNode | undefined = unwrapExpression(handle);
      while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
      const madeAt = root?.type === "Identifier" ? findVariable(root, context)?.defs?.[0]?.name?.range[0] : undefined;
      return madeAt === undefined || madeAt < fnNode.range[0] || madeAt > fnNode.range[1];
    };

    const scopeStack: TxScope[] = [];
    const pendingScopes = new WeakMap<AstNode, TxScope>();

    const enterFn = (node: AstNode): void => {
      const pending = pendingScopes.get(node);
      if (pending !== undefined) {
        scopeStack.push(pending);
      }
    };

    const exitFn = (node: AstNode): void => {
      const top = scopeStack[scopeStack.length - 1];
      if (top !== undefined && top.fnNode === node) {
        scopeStack.pop();
      }
    };

    return {
      CallExpression(node) {
        const opened = openedScope(node, openerNames, context);
        if (opened !== undefined) pendingScopes.set(opened.fnNode, opened);
        const callee = unwrapExpression(node.callee);
        const isMethod = callee?.type === "MemberExpression";
        if (isMethod && getMemberPropertyName(callee) === "transaction") return;

        if (scopeStack.length === 0) return;
        const calleeOwner = getIdentifierName(isMethod ? unwrapExpression(callee.object) : callee);
        if (calleeOwner !== undefined && NON_DB_CALL_OWNERS.has(calleeOwner)) return;

        const passed = passedValues(node);
        // `bind(db, tx)` gets the transaction too, and runs on that.
        const tx = scopeStack.at(-1)?.txParamName;
        if (tx !== undefined && passed.some((arg) => receiverPath(arg) === tx)) return;
        for (const candidate of passed) {
          const key = receiverPath(candidate);
          if (key === undefined) continue;
          const scope = scopeStack.findLast((around) => isOuter(around, candidate, key));
          if (scope === undefined) continue;
          context.report({
            node: candidate,
            messageId: "outerDbInTx",
            data: { outer: key, tx: scope.txParamName ?? "tx" },
          });
        }
      },

      ArrowFunctionExpression: enterFn,
      "ArrowFunctionExpression:exit": exitFn,
      FunctionExpression: enterFn,
      "FunctionExpression:exit": exitFn,

      MemberExpression(node) {
        if (scopeStack.length === 0) return;
        if (!isDrizzleUsage(node)) return;

        const objectKey = receiverPath(node.object);
        if (objectKey === undefined) return;

        for (const scope of scopeStack.toReversed()) {
          if (scope.txParamName !== undefined && objectKey === scope.txParamName) {
            return;
          }
          if (isAstNode(node.object) && isOuter(scope, node.object, objectKey)) {
            context.report({
              node,
              messageId: "outerDbInTx",
              data: {
                outer: objectKey,
                tx: scope.txParamName ?? "tx",
              },
            });
            return;
          }
        }
      },
    };
  },
};
