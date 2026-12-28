import {
  asNodeList,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  isAllowedRelativePath,
  isAstNode,
  onlyReturnedValue,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface NoTypePredicatesOptions {
  readonly allowPaths?: readonly string[];
  /** When true, also flag sync single-arg `isFoo(x)` helpers that only check a type, a pattern or fixed values. */
  readonly disallowIsHelpers?: boolean;
  /** When true, also flag a guard that the program proves: `(e: unknown): e is ApiError => e instanceof ApiError`. */
  readonly disallowInstanceofGuards?: boolean;
}

const IS_HELPER_NAME_RE = /^is[A-Z]/;
const PURE_CHECK_METHODS = new Set(["test", "includes", "has", "some", "every"]);

interface PureCheckResult {
  readonly pure: boolean;
  readonly hasTypeOrPatternSignal: boolean;
}

const PURE_BINARY_OPS = new Set(["===", "!==", "==", "!=", "instanceof", "in"]);

function inspectPureCallExpr(node: AstNode): PureCheckResult {
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return { pure: false, hasTypeOrPatternSignal: false };
  const objName = getIdentifierName(unwrapExpression(callee.object));
  const prop = getMemberPropertyName(callee);
  if ((objName === "Array" && prop === "isArray") || (objName === "Object" && prop === "hasOwn") || prop === "test") {
    return { pure: true, hasTypeOrPatternSignal: true };
  }
  if (prop !== undefined && PURE_CHECK_METHODS.has(prop)) {
    return { pure: true, hasTypeOrPatternSignal: false };
  }
  return { pure: false, hasTypeOrPatternSignal: false };
}

function inspectPureTypeOrPatternExpr(raw: AstNode | null | undefined, depth = 0): PureCheckResult {
  if (depth > 12) return { pure: false, hasTypeOrPatternSignal: false };
  const node = unwrapExpression(raw);
  if (node === undefined) return { pure: false, hasTypeOrPatternSignal: false };
  switch (node.type) {
    case "Literal":
    case "Identifier":
    case "TemplateLiteral":
      return { pure: true, hasTypeOrPatternSignal: false };
    case "MemberExpression":
      return inspectPureTypeOrPatternExpr(node.object, depth + 1);
    case "UnaryExpression": {
      if (node.operator !== "typeof" && node.operator !== "!") {
        return { pure: false, hasTypeOrPatternSignal: false };
      }
      const inner = inspectPureTypeOrPatternExpr(node.argument, depth + 1);
      return {
        pure: inner.pure,
        hasTypeOrPatternSignal: inner.hasTypeOrPatternSignal || node.operator === "typeof",
      };
    }
    case "BinaryExpression": {
      if (node.operator === undefined || !PURE_BINARY_OPS.has(node.operator)) {
        return { pure: false, hasTypeOrPatternSignal: false };
      }
      const left = inspectPureTypeOrPatternExpr(node.left, depth + 1);
      const right = inspectPureTypeOrPatternExpr(node.right, depth + 1);
      return {
        pure: left.pure && right.pure,
        // The program proves `value instanceof Error`, and no schema says it better.
        hasTypeOrPatternSignal: left.hasTypeOrPatternSignal || right.hasTypeOrPatternSignal || node.operator === "in",
      };
    }
    case "LogicalExpression": {
      const left = inspectPureTypeOrPatternExpr(node.left, depth + 1);
      const right = inspectPureTypeOrPatternExpr(node.right, depth + 1);
      return {
        pure: left.pure && right.pure,
        hasTypeOrPatternSignal: left.hasTypeOrPatternSignal || right.hasTypeOrPatternSignal,
      };
    }
    case "CallExpression":
      return inspectPureCallExpr(node);
    default:
      return { pure: false, hasTypeOrPatternSignal: false };
  }
}

function isPureTypeCheckFunction(fnNode: AstNode): boolean {
  if (fnNode.async === true) return false;
  if ((fnNode.params?.length ?? 0) !== 1) return false;
  const body = fnNode.body;
  if (!isAstNode(body)) return false;
  if (body.type !== "BlockStatement") {
    const res = inspectPureTypeOrPatternExpr(body);
    return res.pure && res.hasTypeOrPatternSignal;
  }
  const stmts = asNodeList(body.body);
  if (stmts.length === 0 || stmts.length > 3) return false;
  let hasReturn = false;
  let hasSignal = false;
  for (const stmt of stmts) {
    if (stmt.type === "ReturnStatement") {
      const res = inspectPureTypeOrPatternExpr(stmt.argument);
      if (!res.pure) return false;
      hasReturn = true;
      hasSignal = hasSignal || res.hasTypeOrPatternSignal;
    } else if (stmt.type === "IfStatement") {
      const testRes = inspectPureTypeOrPatternExpr(stmt.test);
      if (!testRes.pure) return false;
      hasSignal = hasSignal || testRes.hasTypeOrPatternSignal;
      const cons = stmt.consequent;
      if (isAstNode(cons) && cons.type === "ReturnStatement") {
        const retRes = inspectPureTypeOrPatternExpr(cons.argument);
        if (!retRes.pure) return false;
        hasSignal = hasSignal || retRes.hasTypeOrPatternSignal;
      } else if (isAstNode(cons) && cons.type === "BlockStatement") {
        const inner = asNodeList(cons.body);
        const only = inner[0];
        if (inner.length !== 1 || only?.type !== "ReturnStatement") return false;
        const retRes = inspectPureTypeOrPatternExpr(only.argument);
        if (!retRes.pure) return false;
        hasSignal = hasSignal || retRes.hasTypeOrPatternSignal;
      } else {
        return false;
      }
    } else {
      return false;
    }
  }
  return hasReturn && hasSignal;
}

/** A text, a number, or a name that the module fixes: `"GET"`, `LIMIT` and `hosts.production`. */
function isModuleConstant(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type === "MemberExpression") return target.computed !== true && isModuleConstant(target.object, context);
  if (target?.type !== "Identifier") return target?.type === "Literal";
  const declared = findVariable(target, context)?.defs?.[0]?.node;
  // A parameter is declared by its function, which stands at module scope itself.
  return declared === undefined || (!FUNCTION_TYPES.has(declared.type) && enclosingFunction(declared) === undefined);
}

const WRITTEN_COLLECTIONS = new Set(["Set", "Map"]);

/** `["a", "b"]`, `new Set(["a"])` and `{ a: 1 }`, in place or in a const of this file. */
function isWrittenList(node: AstNode | null | undefined, context: RuleContext): boolean {
  const list = resolveConstExpr(node, context);
  if (list?.type === "ArrayExpression") return (list.elements ?? []).some((el) => el !== null);
  if (list?.type === "ObjectExpression") return (list.properties?.length ?? 0) > 0;
  if (list?.type === "NewExpression") {
    const ctor = getIdentifierName(unwrapExpression(list.callee));
    if (ctor === undefined || !WRITTEN_COLLECTIONS.has(ctor)) return false;
    const init = resolveConstExpr(list.arguments?.[0], context);
    return init?.type === "ArrayExpression" && (init.elements ?? []).some((el) => el !== null);
  }
  return false;
}

/** Whether an expression only holds the parameter `name` against fixed values: `method === "GET" || method === "HEAD"`. */
function onlyCompares(node: AstNode | null | undefined, name: string, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  const isParam = (part: AstNode | null | undefined): boolean => getIdentifierName(unwrapExpression(part)) === name;
  switch (target?.type) {
    case "UnaryExpression":
      return target.operator === "!" && onlyCompares(target.argument, name, context);
    case "LogicalExpression":
      return onlyCompares(target.left, name, context) && onlyCompares(target.right, name, context);
    case "BinaryExpression": {
      if (!isParam(target.left)) return false;
      if (target.operator === "in") return isWrittenList(target.right, context);
      return /^[!=]==?$/.test(target.operator ?? "") && isModuleConstant(target.right, context);
    }
    case "CallExpression": {
      const callee = unwrapExpression(target.callee);
      const method = getMemberPropertyName(callee);
      const checked = target.arguments?.at(-1);
      if (method === "hasOwn") return isParam(checked) && isWrittenList(target.arguments?.[0], context);
      // `names.some((each) => each === name)`.
      const isEach = method === "some" && checked !== undefined && comparesEach(checked, isParam);
      const isAsked = isEach || ((method === "includes" || method === "has") && isParam(checked));
      return isAsked && isWrittenList(callee?.object, context);
    }
    default:
      return false;
  }
}

function comparesEach(callback: AstNode, isParam: (part: AstNode | null | undefined) => boolean): boolean {
  const compared = onlyReturnedValue(callback);
  const item = getIdentifierName(callback.params?.[0]);
  return compared?.operator === "===" && getIdentifierName(compared.left) === item && isParam(compared.right);
}

/** `(host) => host === hosts.production`, which a schema of the allowed values says too. */
function isConstantComparison(fn: AstNode, context: RuleContext): boolean {
  const [param, ...others] = fn.params ?? [];
  const name = getIdentifierName(param);
  return (
    fn.async !== true && others.length === 0 && name !== undefined && onlyCompares(onlyReturnedValue(fn), name, context)
  );
}

/**
 * The classes that a predicate names, or undefined when it claims more than `instanceof` can show: a `Map` may be one
 * of anything, so `value is Map<string, User>` does, and `value is Promise<unknown>` doesn't.
 */
function claimedClasses(type: AstNode | null | undefined, context: RuleContext): ReadonlySet<string> | undefined {
  const parts = type?.type === "TSUnionType" ? (type.types ?? []) : [type];
  const names = new Set<string>();
  for (const part of parts) {
    const args = part?.typeArguments?.params ?? [];
    if (part?.type !== "TSTypeReference" || part.typeName === null || part.typeName === undefined) return undefined;
    if (args.some((arg) => arg.type !== "TSUnknownKeyword")) return undefined;
    names.add(context.sourceCode.getText(part.typeName));
  }
  return names;
}

/**
 * The claimed classes that a condition checks, when it can only hold for an instance of one of them:
 * `e instanceof DOMException && e.name === "AbortError"`.
 */
function checkedClasses(
  condition: AstNode | null | undefined,
  param: string,
  claimed: ReadonlySet<string>,
  context: RuleContext,
): ReadonlySet<string> | undefined {
  const node = unwrapExpression(condition);
  if (node?.type === "LogicalExpression") {
    const left = checkedClasses(node.left, param, claimed, context);
    const right = checkedClasses(node.right, param, claimed, context);
    if (node.operator === "&&") return left ?? right;
    return left && right && new Set([...left, ...right]);
  }
  if (node?.type !== "BinaryExpression" || node.operator !== "instanceof") return undefined;
  const right = unwrapExpression(node.right);
  if (right === undefined || getIdentifierName(unwrapExpression(node.left)) !== param) return undefined;
  const name = context.sourceCode.getText(right);
  return claimed.has(name) ? new Set([name]) : undefined;
}

/**
 * `(e: unknown): e is DOMException => e instanceof DOMException`: the program checks what the predicate says, and each
 * class of `e is A | B`. TypeScript takes a `false` for "none of them".
 */
function isInstanceofGuard(predicate: AstNode | null | undefined, context: RuleContext): boolean {
  const fn = predicate?.parent?.parent;
  const param = getIdentifierName(predicate?.parameterName);
  if (predicate?.type !== "TSTypePredicate" || predicate.asserts === true || !fn || param === undefined) return false;
  const claimed = claimedClasses(predicate.typeAnnotation?.typeAnnotation, context);
  return claimed !== undefined && checkedClasses(onlyReturnedValue(fn), param, claimed, context)?.size === claimed.size;
}

/** A function that only looks at a type, and doesn't prove what it says as `isInstanceofGuard` does. */
function isTypeHelper(fn: AstNode, context: RuleContext): boolean {
  const isCheck = isPureTypeCheckFunction(fn) || isConstantComparison(fn, context);
  return isCheck && !isInstanceofGuard(fn.returnType?.typeAnnotation, context);
}

export const noTypePredicates: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow TypeScript type predicates (`x is T` and `asserts x is T`) outside configured schema/core boundary modules; validate untrusted values with a schema instead. A guard that returns `x instanceof T` passes.",
    },
    messages: {
      typePredicate:
        "Type predicates and assertion signatures tell TypeScript a value has a type without runtime proof. Validate with the package's schema library (zod `schema.validate(x)`, Effect `Schema.is(schema)(x)`) or isolate the parser inside an allowlisted boundary module.",
      isHelper:
        "Hand-written `{{name}}(value)` type/pattern check duplicates schema validation. Validate with the package's schema library instead.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: {
            type: "array",
            items: { type: "string" },
          },
          disallowIsHelpers: {
            type: "boolean",
          },
          disallowInstanceofGuards: {
            type: "boolean",
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoTypePredicatesOptions;
    const allowPaths = options.allowPaths ?? [];
    // Resolved on the first predicate: the path check reads the file system, and most files have no predicate.
    let inAllowedPath: boolean | undefined;
    const disallowIsHelpers = options.disallowIsHelpers === true;

    return {
      TSTypePredicate(node: AstNode) {
        if (options.disallowInstanceofGuards !== true && isInstanceofGuard(node, context)) return;
        inAllowedPath ??= allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths);
        if (inAllowedPath) return;
        context.report({ node, messageId: "typePredicate" });
      },
      FunctionDeclaration(node: AstNode) {
        if (!disallowIsHelpers) return;
        const name = getIdentifierName(node.id);
        if (name !== undefined && IS_HELPER_NAME_RE.test(name) && isTypeHelper(node, context)) {
          context.report({ node, messageId: "isHelper", data: { name } });
        }
      },
      VariableDeclarator(node: AstNode) {
        if (!disallowIsHelpers) return;
        const name = getIdentifierName(node.id);
        if (name === undefined || !IS_HELPER_NAME_RE.test(name)) return;
        const init = isAstNode(node.init) ? unwrapExpression(node.init) : undefined;
        if (
          init !== undefined &&
          (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") &&
          isTypeHelper(init, context)
        ) {
          context.report({ node, messageId: "isHelper", data: { name } });
        }
      },
    };
  },
};
