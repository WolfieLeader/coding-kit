import {
  getIdentifierName,
  getMemberPropertyName,
  isGlobalOrBareIdentifier,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { letsAnyTextIn, originOf } from "../origin.ts";

/**
 * A file, the browser's lasting storage and an answer over the network: another program or an older release wrote the
 * text. `sessionStorage` ends with the tab, so the same page wrote what it holds.
 */
const OUTSIDE_READ = /\b(?:readFile(?:Sync)?|localStorage\.getItem|text)\(|\.data\b/;

/** The text that `JSON.parse(text)` parses. */
function parsedText(node: AstNode | null | undefined): AstNode | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const isParse = isGlobalOrBareIdentifier(callee.object, "JSON") && getMemberPropertyName(callee) === "parse";
  return isParse ? target.arguments?.[0] : undefined;
}

/** False for a map's own key or a row of the program's own table, which it wrote with `JSON.stringify` from the type. */
function comesFromOutside(text: AstNode, context: RuleContext): boolean {
  const source = context.sourceCode.getText(resolveConstExpr(text, context) ?? text);
  return !source.startsWith("JSON.stringify(") && (letsAnyTextIn(text, context) || OUTSIDE_READ.test(source));
}

/**
 * True when the type claims nothing that a check has yet to show: `unknown`, `{ version?: unknown }`,
 * `Record<string, unknown>` and `unknown[]`. The compiler makes the code check before it reads. An optional field and
 * `Partial<Settings>` admit that a field may be gone, which is enough for the program's own old file (`isSent` false).
 */
function claimsNothing(type: AstNode | null | undefined, isSent: boolean): boolean {
  switch (type?.type) {
    case "TSNullKeyword":
    case "TSUndefinedKeyword":
    case "TSUnknownKeyword":
      return true;
    case "TSArrayType":
      return claimsNothing(type.elementType, isSent);
    case "TSUnionType":
      return (type.types ?? []).every((part) => claimsNothing(part, isSent));
    case "TSTypeLiteral":
      return (type.members ?? []).every(
        (member) =>
          (member.optional === true && !isSent) || claimsNothing(member.typeAnnotation?.typeAnnotation, isSent),
      );
    case "TSTypeReference": {
      const name = getIdentifierName(type.typeName);
      const args = type.typeArguments?.params ?? [];
      return (name === "Partial" && !isSent) || (name === "Record" && claimsNothing(args[1], isSent));
    }
    default:
      return false;
  }
}

export const noJsonParseCast: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow casting `JSON.parse()` to a concrete type when the text comes from outside the program (a request, a file, browser storage, a caller) and nothing checks it.",
    },
    messages: {
      unsafeCast:
        "Casting JSON.parse() skips runtime validation and silently produces invalid data; parse into unknown and validate with a schema (for example Zod or Effect Schema) instead.",
    },
    schema: [],
  },
  create(context) {
    const checkAssertion = (node: AstNode): void => {
      const text = parsedText(node.expression);
      if (text === undefined || !comesFromOutside(text, context)) return;
      const isSent = originOf(text, context) === "request";
      if (claimsNothing(node.typeAnnotation, isSent)) return;
      // If wrapped in an outer concrete assertion (e.g. `JSON.parse(x) as unknown as T`),
      // report once on the outermost concrete assertion rather than twice.
      const parent = node.parent;
      if (
        parent !== null &&
        parent !== undefined &&
        (parent.type === "TSAsExpression" || parent.type === "TSTypeAssertion") &&
        parent.expression === node &&
        !claimsNothing(parent.typeAnnotation, isSent)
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
