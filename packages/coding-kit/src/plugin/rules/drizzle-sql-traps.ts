import { createModuleImportTracker, type RuleModule } from "../ast.ts";

const COMBINATORS = new Set(["and", "or"]);

function isDrizzleSource(source: string): boolean {
  return source === "drizzle-orm" || source.startsWith("drizzle-orm/");
}

export const drizzleSqlTraps: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject Drizzle `and(...list)` and `or(...list)` spreads, which return `undefined` on an empty list and silently drop the WHERE clause.",
    },
    messages: {
      spreadCondition:
        "`{{name}}(...list)` returns `undefined` when `list` is empty, causing Drizzle to drop the predicate and match every row. Guard empty arrays explicitly or pass fixed arguments.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(isDrizzleSource);

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const combinator = tracker.resolveCallName(node.callee, context);
        if (combinator === undefined || !COMBINATORS.has(combinator)) return;
        if ((node.arguments ?? []).some((arg) => arg.type === "SpreadElement")) {
          context.report({ node, messageId: "spreadCondition", data: { name: combinator } });
        }
      },
    };
  },
};
