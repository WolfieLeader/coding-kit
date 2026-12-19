import {
  collectPatternIdentifiers,
  getBlockStatements,
  getIdentifierName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SKIP_KEYS = new Set(["parent", "loc", "range", "start", "end", "tokens", "comments"]);

function isTypeOnlyNode(type: string): boolean {
  return (
    type.startsWith("TS") &&
    type !== "TSAsExpression" &&
    type !== "TSSatisfiesExpression" &&
    type !== "TSNonNullExpression" &&
    type !== "TSTypeAssertion"
  );
}

function isNonReferenceIdentifier(node: AstNode, parent: AstNode | undefined, key: string): boolean {
  if (parent === undefined) return false;
  if (parent.type === "MemberExpression" && key === "property" && !parent.computed) return true;
  if (parent.type === "Property" && key === "key" && !parent.computed && !parent.shorthand) {
    return true;
  }
  if (
    (parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") &&
    key === "key" &&
    !parent.computed
  ) {
    return true;
  }
  if (
    (parent.type === "LabeledStatement" || parent.type === "BreakStatement" || parent.type === "ContinueStatement") &&
    key === "label"
  ) {
    return true;
  }
  if (parent.type === "VariableDeclarator" && key === "id") return true;
  if (
    (parent.type === "FunctionDeclaration" ||
      parent.type === "FunctionExpression" ||
      parent.type === "ClassDeclaration" ||
      parent.type === "ClassExpression") &&
    key === "id"
  ) {
    return true;
  }
  return false;
}

function isVoidDiscardOnly(statements: readonly AstNode[], names: ReadonlySet<string>): boolean {
  if (statements.length !== 1) return false;
  const only = statements[0];
  if (only?.type !== "ExpressionStatement") return false;
  const expr = unwrapExpression(only.expression);
  if (expr?.type !== "UnaryExpression" || expr.operator !== "void") return false;
  const argName = getIdentifierName(unwrapExpression(expr.argument));
  return argName !== undefined && names.has(argName);
}

const FUNCTION_NODE_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

function subtractShadowedNames(node: AstNode, names: ReadonlySet<string>, parent?: AstNode): ReadonlySet<string> {
  const shadowed = new Set<string>();
  if (FUNCTION_NODE_TYPES.has(node.type)) {
    for (const param of node.params ?? []) {
      collectPatternIdentifiers(param, shadowed);
    }
  } else if (node.type === "CatchClause" && parent !== undefined) {
    collectPatternIdentifiers(node.param, shadowed);
  }
  if (shadowed.size === 0) return names;
  const remaining = new Set<string>();
  for (const n of names) {
    if (!shadowed.has(n)) remaining.add(n);
  }
  return remaining;
}

function hasReferenceToAny(
  node: AstNode | null | undefined,
  names: ReadonlySet<string>,
  parent?: AstNode,
  key = "",
): boolean {
  if (node === null || node === undefined || isTypeOnlyNode(node.type)) return false;

  if (node.type === "Identifier" && typeof node.name === "string") {
    return names.has(node.name) && !isNonReferenceIdentifier(node, parent, key);
  }

  const activeNames = subtractShadowedNames(node, names, parent);
  if (activeNames.size === 0) return false;

  const isFn = FUNCTION_NODE_TYPES.has(node.type);
  for (const [childKey, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(childKey) || value === null || value === undefined) continue;
    if ((isFn && childKey === "params") || (node.type === "CatchClause" && childKey === "param")) continue;

    if (Array.isArray(value)) {
      if (value.some((item) => isAstNode(item) && hasReferenceToAny(item, activeNames, node, childKey))) {
        return true;
      }
    } else if (isAstNode(value) && hasReferenceToAny(value, activeNames, node, childKey)) {
      return true;
    }
  }

  return false;
}

export const requireCatchBinding: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow empty catch blocks and catch clauses that omit or ignore the caught error.",
    },
    messages: {
      emptyCatch:
        "Empty catch block silently swallows errors; bind the error and rethrow, wrap with { cause }, log, or return it.",
      missingBinding:
        "Catch clause omits the error binding and drops the original error; bind the error (e.g., catch (error)) and rethrow, wrap with { cause: error }, log, or return it.",
      unusedBinding:
        "Caught error '{{name}}' is ignored; rethrow it, wrap it with { cause: {{name}} }, log it, or return it.",
    },
    schema: [],
  },
  create(context) {
    return {
      CatchClause(node) {
        const body = node.body;
        if (!isAstNode(body)) return;

        const statements = getBlockStatements(body);
        if (statements.length === 0) {
          context.report({ node, messageId: "emptyCatch" });
          return;
        }

        if (node.param === null || node.param === undefined) {
          context.report({ node, messageId: "missingBinding" });
          return;
        }

        const boundNames = new Set<string>();
        collectPatternIdentifiers(node.param, boundNames);
        if (boundNames.size === 0) return;

        const primaryName = [...boundNames][0] ?? "error";
        if (isVoidDiscardOnly(statements, boundNames) || !hasReferenceToAny(body, boundNames)) {
          context.report({
            node: node.param,
            messageId: "unusedBinding",
            data: { name: primaryName },
          });
        }
      },
    };
  },
};
