import {
  claimsNothing,
  closest,
  collectPatternIdentifiers,
  enclosingFunction,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  isTypeChecked,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { isSigned, leaves, letsAnyTextIn, originOf } from "../origin.ts";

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

/** What `typeof` calls a value that holds no others: `"object"` says nothing about what is inside. */
const PLAIN_TYPES = new Set(["bigint", "boolean", "number", "string"]);
const NUMBER_CHECKS = new Set(["isFinite", "isInteger", "isSafeInteger"]);

/** `typeof id !== "string"` and `Number.isInteger(rank)` say what the value is when the code runs. */
function checkedName(test: AstNode): string | undefined {
  if (test.type === "BinaryExpression") {
    const { left, right } = test;
    const [side, other] = left?.type === "UnaryExpression" ? [left, right] : [right, left];
    const isTypeof = side?.type === "UnaryExpression" && side.operator === "typeof";
    return isTypeof && PLAIN_TYPES.has(getStringValue(other) ?? "") ? getIdentifierName(side.argument) : undefined;
  }
  const callee = test.type === "CallExpression" ? unwrapExpression(test.callee) : undefined;
  return NUMBER_CHECKS.has(getMemberPropertyName(callee) ?? "") ? getIdentifierName(test.arguments?.[0]) : undefined;
}

/**
 * `const [id, rank] = JSON.parse(text) as Cursor`, where the next statement is an `if` that checks the type of every
 * one of them and leaves. One name with no check keeps the report.
 */
function isCheckedNext(cast: AstNode): boolean {
  const declarator = cast.parent;
  const declaration = declarator?.type === "VariableDeclarator" ? declarator.parent : undefined;
  if (declarator?.id?.type !== "ArrayPattern" && declarator?.id?.type !== "ObjectPattern") return false;
  const statements = getBlockStatements(declaration?.parent);
  const next = declaration == null ? undefined : statements[statements.indexOf(declaration) + 1];
  if (next?.type !== "IfStatement" || !leaves(next.consequent)) return false;
  const names = new Set<string>();
  collectPatternIdentifiers(declarator.id, names);
  const visit = (test: AstNode | null | undefined): void => {
    const part = unwrapExpression(test);
    if (part?.type === "LogicalExpression" && part.operator === "||") {
      visit(part.left);
      visit(part.right);
    } else if (part?.type === "UnaryExpression" && part.operator === "!") {
      names.delete(checkedName(unwrapExpression(part.argument) ?? part) ?? "");
    } else if (part?.type === "BinaryExpression" && part.operator === "!==") {
      names.delete(checkedName(part) ?? "");
    }
  };
  visit(next.test);
  return names.size === 0;
}

/** ``JSON.parse(`"${raw}"`) as string``: between the quotes stands a text, or the parse throws. */
function isQuotedText(text: AstNode, type: AstNode | null | undefined): boolean {
  const pieces = text.type === "TemplateLiteral" ? (text.quasis ?? []).map(({ value }) => value.cooked ?? "") : [];
  return type?.type === "TSStringKeyword" && pieces[0] === '"' && pieces.at(-1) === '"';
}

/** False for a map's own key or a row of the program's own table, which it wrote with `JSON.stringify` from the type. */
function comesFromOutside(text: AstNode, context: RuleContext): boolean {
  const source = context.sourceCode.getText(resolveConstExpr(text, context) ?? text);
  return !source.startsWith("JSON.stringify(") && (letsAnyTextIn(text, context) || OUTSIDE_READ.test(source));
}

function isCast({ type }: AstNode): boolean {
  return type === "TSAsExpression" || type === "TSTypeAssertion";
}

/** The type that a function says it returns: `Order` for `(): Order` and for `async (): Promise<Order>`. */
function declaredResult(fn: AstNode | undefined): AstNode | null | undefined {
  const type = fn?.returnType?.typeAnnotation;
  const isPromise = fn?.async === true && getIdentifierName(type?.typeName) === "Promise";
  return isPromise ? type?.typeArguments?.params?.[0] : type;
}

export const noJsonParseCast: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow casting `JSON.parse()` to a concrete type when the text comes from outside the program (a request, a file, browser storage, a caller) and nothing checks it. In TypeScript files that is the double cast, `as unknown as T`; elsewhere every cast, and a type declared for what a request sent.",
    },
    messages: {
      unsafeCast:
        "Casting JSON.parse() skips runtime validation and silently produces invalid data; parse into unknown and validate with a schema (for example Zod or Effect Schema) instead.",
    },
    schema: [],
  },
  create(context) {
    // There, `typescript/no-unsafe-type-assertion` and `no-unsafe-assignment` report a plain cast and a declared type.
    const onlyDoubleCasts = isTypeChecked(context.filename);
    const checkAssertion = (node: AstNode): void => {
      if (onlyDoubleCasts && !(isAstNode(node.expression) && isCast(node.expression))) return;
      const text = parsedText(node.expression);
      if (text === undefined || !comesFromOutside(text, context)) return;
      if (isCheckedNext(node) || isSigned(text, context) || isQuotedText(text, node.typeAnnotation)) return;
      const isSent = originOf(text, context) === "request";
      if (claimsNothing(node.typeAnnotation, isSent)) return;
      // If wrapped in an outer concrete assertion (e.g. `JSON.parse(x) as unknown as T`),
      // report once on the outermost concrete assertion rather than twice.
      const parent = node.parent;
      if (
        parent !== null &&
        parent !== undefined &&
        isCast(parent) &&
        parent.expression === node &&
        !claimsNothing(parent.typeAnnotation, isSent)
      ) {
        return;
      }
      context.report({ node, messageId: "unsafeCast" });
    };

    /**
     * `const order: Order = JSON.parse(text)`: the parse gives `any`, so the declared type is as unchecked as a cast.
     * Many declare the type of the program's own file this way, so only what a request sent counts. `checkAssertion`
     * reads a cast under the declared type.
     */
    const checkDeclared = (value: AstNode | null | undefined, type: AstNode | null | undefined): void => {
      if (onlyDoubleCasts) return;
      const node = unwrapExpression(value);
      const text = parsedText(node);
      if (node === undefined || text === undefined || type == null || type.type === "TSAnyKeyword") return;
      const outer = closest(node, (at) => at === value || isCast(at));
      if (outer === undefined || isCast(outer)) return;
      if (originOf(text, context) !== "request" || claimsNothing(type, true)) return;
      if (isCheckedNext(node) || isSigned(text, context) || isQuotedText(text, type)) return;
      context.report({ node, messageId: "unsafeCast" });
    };

    return {
      TSAsExpression: checkAssertion,
      TSTypeAssertion: checkAssertion,
      VariableDeclarator: ({ id, init }) => checkDeclared(init, id?.typeAnnotation?.typeAnnotation),
      ReturnStatement: (node) => checkDeclared(node.argument, declaredResult(enclosingFunction(node))),
      ArrowFunctionExpression: (node) => {
        if (isAstNode(node.body) && node.body.type !== "BlockStatement") checkDeclared(node.body, declaredResult(node));
      },
    };
  },
};
