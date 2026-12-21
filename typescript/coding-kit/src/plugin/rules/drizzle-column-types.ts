import {
  createModuleImportTracker,
  getObjectProperty,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const NARROW = new Set(["integer", "smallint", "serial", "smallserial"]);

/** Whether a builder's arguments set `withTimezone: true`. */
function withTimezone(args: readonly AstNode[], context: RuleContext): boolean {
  return args.some((arg) => {
    const config = resolveConstExpr(arg, context);
    if (config?.type !== "ObjectExpression") return false;
    const option = getObjectProperty(config, "withTimezone");
    return isAstNode(option?.value) && resolveStaticBoolean(option.value, context) === true;
  });
}

export const drizzleColumnTypes: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject Drizzle PostgreSQL columns that squawk reports only in the SQL `drizzle-kit generate` writes: `timestamp()` without `withTimezone: true`, and the 32-bit and 16-bit `integer()`, `smallint()`, `serial()` and `smallserial()`.",
    },
    messages: {
      timestamp:
        "`timestamp()` without `withTimezone: true` stores a time with no offset: write `timestamp(name, { withTimezone: true })`.",
      narrow:
        '`{{name}}()` is a 32-bit or 16-bit column, and it runs out of values: write `bigint(name, { mode: "number" })`, with `.generatedAlwaysAsIdentity()` for a key.',
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(new Set(["drizzle-orm/pg-core"]));

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const name = tracker.resolveCallName(node.callee, context);
        if (name !== undefined && NARROW.has(name)) {
          context.report({ node, messageId: "narrow", data: { name } });
        } else if (name === "timestamp" && !withTimezone(node.arguments ?? [], context)) {
          context.report({ node, messageId: "timestamp" });
        }
      },
    };
  },
};
