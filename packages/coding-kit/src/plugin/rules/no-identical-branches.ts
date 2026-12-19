import { isAstNode, unwrapExpression, type RuleModule } from "../ast.ts";

function normalizeCode(text: string): string {
  return text.replace(/\s+/g, " ").trim();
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

        const consText = normalizeCode(context.sourceCode.getText(cons));
        const altText = normalizeCode(context.sourceCode.getText(alt));
        if (consText.length > 0 && consText === altText) {
          context.report({ node, messageId: "identicalIfElse" });
        }
      },
      ConditionalExpression(node) {
        const cons = isAstNode(node.consequent) ? unwrapExpression(node.consequent) : undefined;
        const alt = unwrapExpression(node.alternate);
        if (cons === undefined || alt === undefined) return;

        const consText = normalizeCode(context.sourceCode.getText(cons));
        const altText = normalizeCode(context.sourceCode.getText(alt));
        if (consText.length > 0 && consText === altText) {
          context.report({ node, messageId: "identicalTernary" });
        }
      },
    };
  },
};
