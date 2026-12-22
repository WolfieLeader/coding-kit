import { isAstNode, unwrapExpression, walkAst, type AstNode, type RuleContext, type RuleModule } from "../ast.ts";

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
  const text = normalizeCode(context.sourceCode.getText(a));
  return (
    text.length > 0 &&
    text === normalizeCode(context.sourceCode.getText(b)) &&
    literalTexts(a, context) === literalTexts(b, context)
  );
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

        if (isSameCode(cons, alt, context)) {
          context.report({ node, messageId: "identicalIfElse" });
        }
      },
      ConditionalExpression(node) {
        const cons = isAstNode(node.consequent) ? unwrapExpression(node.consequent) : undefined;
        const alt = unwrapExpression(node.alternate);
        if (cons === undefined || alt === undefined) return;

        if (isSameCode(cons, alt, context)) {
          context.report({ node, messageId: "identicalTernary" });
        }
      },
    };
  },
};
