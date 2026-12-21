import { asNodeList, getIdentifierName, isAstNode, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

interface PreferLookupObjectOptions {
  /** Minimum number of static literal-keyed branches before suggesting a lookup table (default: 6). */
  readonly minBranches?: number;
}

function isSimpleLiteral(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  if (node === undefined) return false;
  return (
    node.type === "Literal" &&
    (typeof node.value === "string" || typeof node.value === "number" || typeof node.value === "boolean")
  );
}

function isPureReturnOfLiteral(raw: AstNode | readonly AstNode[] | null | undefined): boolean {
  if (raw === null || raw === undefined) return false;
  if (Array.isArray(raw)) {
    const stmts = asNodeList(raw).filter((s) => s.type !== "BreakStatement");
    return stmts.length === 1 && stmts[0]?.type === "ReturnStatement" && isSimpleLiteral(stmts[0].argument);
  }
  if (!isAstNode(raw)) return false;
  if (raw.type === "ReturnStatement") {
    return isSimpleLiteral(raw.argument);
  }
  if (raw.type === "BlockStatement") {
    const stmts = asNodeList(raw.body);
    const only = stmts[0];
    return stmts.length === 1 && only?.type === "ReturnStatement" && isSimpleLiteral(only.argument);
  }
  return false;
}

function extractComparedSubject(test: AstNode | null | undefined): string | undefined {
  const node = unwrapExpression(test);
  if (node?.type !== "BinaryExpression" || (node.operator !== "===" && node.operator !== "==")) return undefined;
  const left = unwrapExpression(node.left);
  const right = unwrapExpression(node.right);
  if (left === undefined || right === undefined) return undefined;
  if (left.type === "Identifier" && isSimpleLiteral(right)) return getIdentifierName(left);
  if (right.type === "Identifier" && isSimpleLiteral(left)) return getIdentifierName(right);
  return undefined;
}

export const preferLookupObject: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Suggest replacing long repetitive `if`/`else if` or `switch` chains that map literal keys to literal return values with a `const` lookup object or `Record`.",
    },
    messages: {
      useLookup:
        "Replace this {{count}}-branch literal mapping chain on `{{subject}}` with a `const` lookup object (`Record<..., ...>` / `as const`) for clarity and O(1) dispatch.",
    },
    schema: [
      {
        type: "object",
        properties: {
          minBranches: { type: "integer", minimum: 3 },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as PreferLookupObjectOptions;
    const minBranches = options.minBranches ?? 6;

    return {
      SwitchStatement(node) {
        const subject = getIdentifierName(unwrapExpression(node.discriminant));
        if (subject === undefined) return;
        const cases = node.cases ?? [];
        let literalCases = 0;
        for (const c of cases) {
          if (c.test === null || c.test === undefined) continue; // default case allowed
          if (!isSimpleLiteral(c.test) || !isPureReturnOfLiteral(c.consequent)) {
            return;
          }
          literalCases += 1;
        }
        if (literalCases >= minBranches) {
          context.report({
            node,
            messageId: "useLookup",
            data: { count: String(literalCases), subject },
          });
        }
      },
      IfStatement(node) {
        // Only inspect the head of an `if / else if` chain.
        if (node.parent?.type === "IfStatement" && node.parent.alternate === node) return;

        const subject = extractComparedSubject(node.test);
        if (subject === undefined) return;

        let count = 0;
        let cur: AstNode | null | undefined = node;
        while (cur !== null && cur !== undefined && cur.type === "IfStatement") {
          if (extractComparedSubject(cur.test) !== subject) return;
          if (!isPureReturnOfLiteral(cur.consequent)) return;
          count += 1;
          cur = cur.alternate;
        }
        // Optional trailing `else { return literal; }` is fine; complex else aborts.
        if (cur !== null && cur !== undefined && !isPureReturnOfLiteral(cur)) return;

        if (count >= minBranches) {
          context.report({
            node,
            messageId: "useLookup",
            data: { count: String(count), subject },
          });
        }
      },
    };
  },
};
