import {
  getIdentifierName,
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  isStaticString,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

/** String methods that compile a non-RegExp argument with `new RegExp(argument)`. */
const STRING_PATTERN_METHODS: ReadonlySet<string> = new Set(["match", "matchAll", "search"]);

function isRegExpEscapeCall(node: AstNode): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  return (
    callee?.type === "MemberExpression" &&
    isGlobalOrBareIdentifier(callee.object, "RegExp") &&
    getMemberPropertyName(callee) === "escape"
  );
}

function isStaticRegExpSource(node: AstNode | undefined, staticConsts: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return true;
  if (isStaticString(target)) return true;
  if (target.type === "Literal" && target.value instanceof RegExp) return true;
  if (isRegExpEscapeCall(target)) return true;
  if (target.type === "Identifier") {
    const name = getIdentifierName(target);
    return name !== undefined && staticConsts.has(name);
  }
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return (
      isStaticRegExpSource(target.left ?? undefined, staticConsts) &&
      isStaticRegExpSource(target.right ?? undefined, staticConsts)
    );
  }
  if (target.type === "TemplateLiteral") {
    return (target.expressions ?? []).every((expr) => isStaticRegExpSource(expr, staticConsts));
  }
  return false;
}

function hasStringPart(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (isStaticString(target) || target.type === "TemplateLiteral") return true;
  return (
    target.type === "BinaryExpression" &&
    target.operator === "+" &&
    (hasStringPart(target.left) || hasStringPart(target.right))
  );
}

/** True for a template or `+` concatenation, here or in the const it names, with a part that is not constant. */
function isBuiltFromInput(node: AstNode, staticConsts: ReadonlySet<string>, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target === undefined || isStaticRegExpSource(target, staticConsts)) return false;
  if (target.type === "TemplateLiteral") return true;
  return target.type === "BinaryExpression" && target.operator === "+" && hasStringPart(target);
}

/** True for an identifier declared with a `: string` annotation, such as a `(query: string)` parameter. */
function isDeclaredString(node: AstNode, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  const name = getIdentifierName(target);
  if (target === undefined || name === undefined || typeof context.sourceCode.getScope !== "function") return false;
  for (let scope = context.sourceCode.getScope(target); scope !== null && scope !== undefined; scope = scope.upper) {
    const variable = scope.variables.find((v) => v.name === name);
    if (variable !== undefined) {
      return variable.defs?.[0]?.name?.typeAnnotation?.typeAnnotation?.type === "TSStringKeyword";
    }
  }
  return false;
}

/** Methods that exist only on strings and return a string, so their result is a string. */
const STRING_RESULT_METHODS: ReadonlySet<string> = new Set([
  "toString",
  "trim",
  "trimStart",
  "trimEnd",
  "toLowerCase",
  "toUpperCase",
  "toLocaleLowerCase",
  "toLocaleUpperCase",
  "normalize",
  "padStart",
  "padEnd",
  "repeat",
  "replaceAll",
  "substring",
]);

/**
 * True when an expression is provably a string: a string or template literal, a `: string` binding, `String(x)`,
 * or a string method's result. Caches, routers and search indexes have `match` or `search` methods too.
 */
function isStringValued(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "TemplateLiteral" || (target.type === "Literal" && typeof target.value === "string")) return true;
  if (target.type === "Identifier") return isDeclaredString(target, context);
  if (target.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  if (isGlobalOrBareIdentifier(callee, "String")) return true;
  const method = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : undefined;
  return method !== undefined && STRING_RESULT_METHODS.has(method);
}

export const noDynamicRegexp: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow constructing RegExp, or calling `match`, `matchAll` or `search` with a string, from non-static expressions to prevent ReDoS and regex injection.",
    },
    messages: {
      dynamicStringPattern:
        "`{{method}}()` compiles a string argument as a regex, so a string built from input can trigger ReDoS or regex injection; pass a static regex or `new RegExp(RegExp.escape(...))`, or use `includes()` for a plain substring.",
      dynamic:
        "Dynamic RegExp construction can trigger ReDoS or regex injection; use a static regex literal (/.../), `RegExp.escape(...)`, a static const pattern, or an exact string check instead.",
    },
    schema: [],
  },
  create(context) {
    const staticConsts = new Set<string>();

    const checkStringPattern = (node: AstNode): void => {
      const callee = unwrapExpression(node.callee);
      if (callee?.type !== "MemberExpression" || node.arguments?.length !== 1) return;
      const method = getMemberPropertyName(callee);
      const arg = node.arguments[0];
      if (method === undefined || !STRING_PATTERN_METHODS.has(method) || arg === undefined) return;
      if (!isStringValued(callee.object, context)) return;
      if (isBuiltFromInput(arg, staticConsts, context) || isDeclaredString(arg, context)) {
        context.report({ node, messageId: "dynamicStringPattern", data: { method } });
      }
    };

    const check = (node: AstNode): void => {
      if (node.type === "CallExpression") checkStringPattern(node);
      if (!isGlobalOrBareIdentifier(node.callee, "RegExp")) return;
      const firstArg = node.arguments?.[0];
      if (firstArg === undefined) return;
      if (!isStaticRegExpSource(firstArg, staticConsts)) {
        context.report({ node, messageId: "dynamic" });
      }
    };

    return {
      VariableDeclarator(node) {
        const decl = node.parent;
        if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") return;
        const name = getIdentifierName(node.id);
        if (
          name !== undefined &&
          node.init !== null &&
          node.init !== undefined &&
          isStaticRegExpSource(node.init, staticConsts)
        ) {
          staticConsts.add(name);
        }
      },
      NewExpression: check,
      CallExpression: check,
    };
  },
};
