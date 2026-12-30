import {
  asNodeList,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

function normalizeCode(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The strings, templates and regexes in `node`, where whitespace is part of the value. */
function literalTexts(node: AstNode, context: RuleContext): string {
  const texts: string[] = [];
  walkAst(node, (current) => {
    if (current.type === "Literal" || current.type === "TemplateLiteral")
      texts.push(context.sourceCode.getText(current));
  });
  return texts.join("\n");
}

function isSameCode(a: AstNode, b: AstNode, context: RuleContext): boolean {
  // Most branches differ in what they are, and that takes no text to see.
  if (a.type !== b.type || asNodeList(a.body).length !== asNodeList(b.body).length) return false;
  const text = normalizeCode(context.sourceCode.getText(a));
  return (
    text.length > 0 &&
    text === normalizeCode(context.sourceCode.getText(b)) &&
    literalTexts(a, context) === literalTexts(b, context)
  );
}

/** `A` in `x satisfies A`. A check by the compiler against another type is no copy of this one. */
function satisfiedTypes(branch: AstNode["consequent"], context: RuleContext): string {
  const types: string[] = [];
  const end = isAstNode(branch) ? unwrapExpression(branch) : undefined;
  for (let part: unknown = branch; isAstNode(part) && part !== end; part = part.expression) {
    const type = part.type === "TSSatisfiesExpression" ? part.typeAnnotation : undefined;
    if (type != null) types.push(normalizeCode(context.sourceCode.getText(type)));
  }
  return types.join();
}

/** What a test asks the type of: `x` in `typeof x === "string"`, `x instanceof Date`, `"id" in x` and `Array.isArray(x)`. */
function typeTested(test: AstNode | null | undefined): AstNode | undefined {
  const asked = unwrapExpression(test);
  if (asked?.type === "UnaryExpression" && asked.operator === "!") return typeTested(asked.argument);
  if (asked?.type === "CallExpression") {
    const callee = unwrapExpression(asked.callee);
    const isArray = getMemberPropertyName(callee) === "isArray" && getIdentifierName(callee?.object) === "Array";
    return isArray ? unwrapExpression(asked.arguments?.[0]) : undefined;
  }
  if (asked?.type !== "BinaryExpression") return undefined;
  if (asked.operator === "instanceof") return unwrapExpression(asked.left);
  if (asked.operator === "in") return unwrapExpression(asked.right);
  const kind = [asked.left, asked.right]
    .map((side) => unwrapExpression(side))
    .find((side) => side?.operator === "typeof");
  return unwrapExpression(kind?.argument);
}

/**
 * `if (typeof x === "string") fn(x); else fn(x);`: TypeScript takes one overload of `fn` for each type, and none for
 * both together, so the same call has to stand there twice. A branch that does more than the call is a copy.
 */
function picksOverload(test: AstNode | null | undefined, branch: AstNode, context: RuleContext): boolean {
  const { getText } = context.sourceCode;
  const tested = typeTested(test);
  const statements = branch.type === "BlockStatement" ? asNodeList(branch.body) : [branch];
  const isLonger = statements.length > 1 || /^(?!Expression|Return|Throw).*Statement$/.test(statements[0]?.type ?? "");
  if (tested === undefined || isLonger) return false;
  return someNode([branch], ({ type, arguments: args }) => {
    return (
      (type === "CallExpression" || type === "NewExpression") &&
      args?.some((arg) => getText(unwrapExpression(arg)) === getText(tested)) === true
    );
  });
}

export const noIdenticalBranches: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `if`/`else` statements and ternary expressions whose branches execute identical code (copy-paste or dead-branch bug).",
    },
    messages: {
      identicalIfElse:
        "Both branches of this `if`/`else` statement are identical. Fix the diverging branch or remove the redundant conditional.",
      identicalTernary:
        "Both branches of this ternary expression are identical (`cond ? a : a`). Fix the condition/branch or simplify directly.",
    },
    schema: [],
  },
  create(context) {
    return {
      IfStatement(node) {
        const cons = node.consequent;
        const alt = node.alternate;
        if (!isAstNode(cons) || alt === null || alt === undefined) return;
        // Do not compare against an `else if (...)` chain directly; the inner `IfStatement` handles its own branches.
        if (alt.type === "IfStatement") return;

        if (isSameCode(cons, alt, context) && !picksOverload(node.test, cons, context)) {
          context.report({ node, messageId: "identicalIfElse" });
        }
      },
      ConditionalExpression(node) {
        const cons = isAstNode(node.consequent) ? unwrapExpression(node.consequent) : undefined;
        const alt = unwrapExpression(node.alternate);
        if (cons === undefined || alt === undefined) return;

        const isCheckedTwice = satisfiedTypes(node.consequent, context) !== satisfiedTypes(node.alternate, context);
        if (!isCheckedTwice && isSameCode(cons, alt, context) && !picksOverload(node.test, cons, context)) {
          context.report({ node, messageId: "identicalTernary" });
        }
      },
    };
  },
};
