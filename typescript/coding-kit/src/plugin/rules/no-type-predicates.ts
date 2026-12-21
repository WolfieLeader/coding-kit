import {
  asNodeList,
  getIdentifierName,
  getMemberPropertyName,
  isAllowedRelativePath,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface NoTypePredicatesOptions {
  readonly allowPaths?: readonly string[];
  /** When true, also flag sync single-arg `isFoo(x)` helpers whose body is purely type/pattern checks. */
  readonly disallowIsHelpers?: boolean;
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
        hasTypeOrPatternSignal:
          left.hasTypeOrPatternSignal ||
          right.hasTypeOrPatternSignal ||
          node.operator === "instanceof" ||
          node.operator === "in",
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

export const noTypePredicates: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow TypeScript type predicates (`x is T` and `asserts x is T`) outside configured schema/core boundary modules; validate untrusted values with a schema instead.",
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
        inAllowedPath ??= allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths);
        if (inAllowedPath) return;
        context.report({ node, messageId: "typePredicate" });
      },
      FunctionDeclaration(node: AstNode) {
        if (!disallowIsHelpers) return;
        const name = getIdentifierName(node.id);
        if (name !== undefined && IS_HELPER_NAME_RE.test(name) && isPureTypeCheckFunction(node)) {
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
          isPureTypeCheckFunction(init)
        ) {
          context.report({ node, messageId: "isHelper", data: { name } });
        }
      },
    };
  },
};
