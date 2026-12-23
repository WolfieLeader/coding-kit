import {
  findVariable,
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { letsAnyTextIn } from "../origin.ts";

/** String methods that compile a non-RegExp argument with `new RegExp(argument)`. */
const STRING_PATTERN_METHODS: ReadonlySet<string> = new Set(["match", "matchAll", "search"]);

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
 * True when an expression is provably a string: a string or template literal, text joined with `+`, a `: string`
 * binding, `String(x)`, or a string method's result. Caches, routers and search indexes have `match` or `search` methods too.
 */
function isStringValued(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target === undefined) return false;
  if (target.type === "TemplateLiteral" || (target.type === "Literal" && typeof target.value === "string")) return true;
  if (target.type === "BinaryExpression" && target.operator === "+") {
    return isStringValued(target.left, context) || isStringValued(target.right, context);
  }
  if (target.type === "Identifier") {
    const type = findVariable(target, context)?.defs?.[0]?.name?.typeAnnotation?.typeAnnotation;
    return type?.type === "TSStringKeyword";
  }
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
        "Disallow a RegExp, or a string pattern for `match`, `matchAll` or `search`, that any text can get into, to prevent ReDoS and regex injection.",
    },
    messages: {
      dynamicStringPattern:
        "`{{method}}()` compiles a string argument as a regex, and any text can get into this one, which allows ReDoS and regex injection; pass a static regex or `new RegExp(RegExp.escape(...))`, or use `includes()` for a plain substring.",
      dynamic:
        "Any text can get into this RegExp, which allows ReDoS and regex injection; wrap the part in `RegExp.escape(...)`, type it as the texts you allow, first check it against a list of them, or compare strings instead.",
    },
    schema: [],
  },
  create(context) {
    const checkStringPattern = (node: AstNode): void => {
      const callee = unwrapExpression(node.callee);
      if (callee?.type !== "MemberExpression" || node.arguments?.length !== 1) return;
      const method = getMemberPropertyName(callee);
      const arg = node.arguments[0];
      if (method === undefined || !STRING_PATTERN_METHODS.has(method) || arg === undefined) return;
      if (!isStringValued(callee.object, context)) return;
      if (isStringValued(arg, context) && letsAnyTextIn(arg, context)) {
        context.report({ node, messageId: "dynamicStringPattern", data: { method } });
      }
    };

    const check = (node: AstNode): void => {
      if (node.type === "CallExpression") checkStringPattern(node);
      if (!isGlobalOrBareIdentifier(node.callee, "RegExp")) return;
      if (letsAnyTextIn(node.arguments?.[0], context)) context.report({ node, messageId: "dynamic" });
    };

    return {
      NewExpression: check,
      CallExpression: check,
    };
  },
};
