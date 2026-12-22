import {
  FUNCTION_TYPES,
  collectPatternIdentifiers,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  unwrapExpression,
  walkAst,
  type AstComment,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

/** They throw when the input is bad or a browser keeps storage from the page, and say nothing more than that. */
const PROBES = new Set([
  "JSON.parse",
  "URL",
  "accessSync",
  "atob",
  "decodeURI",
  "decodeURIComponent",
  "localStorage",
  "lstat",
  "lstatSync",
  "readFile",
  "readFileSync",
  "realpath",
  "realpathSync",
  "resolve",
  "sessionStorage",
  "stat",
  "statSync",
]);
/** `const text = readFileSync(path); return JSON.parse(text);`: more than this and the catch hides other failures. */
const MOST_STATEMENTS = 2;

/** True when a `try` only asks a question that a throw answers with no: is this JSON, a URL, a file that exists? */
function isProbe(tryBlock: AstNode | null | undefined): boolean {
  const statements = getBlockStatements(tryBlock);
  if (statements.length > MOST_STATEMENTS) return false;
  let probes = false;
  walkAst(tryBlock, (node) => {
    if (node.type !== "CallExpression" && node.type !== "NewExpression") return;
    const callee = unwrapExpression(node.callee);
    const owner = callee?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
    const name = getMemberPropertyName(callee) ?? getIdentifierName(callee) ?? "";
    probes ||= PROBES.has(name) || PROBES.has(owner ?? "") || PROBES.has(`${owner ?? ""}.${name}`);
  });
  return probes;
}

/** `catch { return null; }`: the caller gets a plain "no", so the drop is the answer. `return []` looks like a result. */
function answersNo(statements: readonly AstNode[]): boolean {
  const only = statements.length === 1 ? statements[0] : undefined;
  if (only?.type !== "ReturnStatement") return false;
  const answer = unwrapExpression(only.argument);
  return answer === undefined || answer.type === "Identifier" || answer.value === null || answer.value === false;
}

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

function subtractShadowedNames(node: AstNode, names: ReadonlySet<string>, parent?: AstNode): ReadonlySet<string> {
  const shadowed = new Set<string>();
  if (FUNCTION_TYPES.has(node.type)) {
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

  const isFn = FUNCTION_TYPES.has(node.type);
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
    let comments: readonly AstComment[] | undefined;
    return {
      CatchClause(node) {
        const body = node.body;
        if (!isAstNode(body)) return;

        // A comment in the block says why the error is dropped.
        comments ??= context.sourceCode.getAllComments?.() ?? [];
        const isExplained = comments.some(({ range }) => range[0] > node.range[0] && range[1] < node.range[1]);
        const dropsOnPurpose = isExplained || isProbe(node.parent?.block);

        const statements = getBlockStatements(body);
        if (statements.length === 0) {
          if (dropsOnPurpose) return;
          context.report({ node, messageId: "emptyCatch" });
          return;
        }

        if (node.param === null || node.param === undefined) {
          if (dropsOnPurpose || answersNo(statements)) return;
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
