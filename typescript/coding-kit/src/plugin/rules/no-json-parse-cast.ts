import {
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

function isJsonParseCall(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return false;
  return isGlobalOrBareIdentifier(callee.object, "JSON") && getMemberPropertyName(callee) === "parse";
}

function isUnknownTypeAnnotation(node: AstNode | null | undefined): boolean {
  return node?.type === "TSUnknownKeyword";
}

export const noJsonParseCast: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow casting JSON.parse() directly to a concrete type without runtime schema validation or narrowing.",
    },
    messages: {
      unsafeCast:
        "Casting JSON.parse() skips runtime validation and silently produces invalid data; parse into unknown and validate with a schema (for example Zod or Effect Schema) instead.",
    },
    schema: [],
  },
  create(context) {
    const checkAssertion = (node: AstNode): void => {
      if (isUnknownTypeAnnotation(node.typeAnnotation)) return;
      if (!isJsonParseCall(node.expression)) return;
      // If wrapped in an outer concrete assertion (e.g. `JSON.parse(x) as unknown as T`),
      // report once on the outermost concrete assertion rather than twice.
      const parent = node.parent;
      if (
        parent !== null &&
        parent !== undefined &&
        (parent.type === "TSAsExpression" || parent.type === "TSTypeAssertion") &&
        parent.expression === node &&
        !isUnknownTypeAnnotation(parent.typeAnnotation)
      ) {
        return;
      }
      context.report({ node, messageId: "unsafeCast" });
    };

    return {
      TSAsExpression: checkAssertion,
      TSTypeAssertion: checkAssertion,
    };
  },
};
