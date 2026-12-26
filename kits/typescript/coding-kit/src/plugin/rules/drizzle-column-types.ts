import {
  createModuleImportTracker,
  findVariable,
  getMemberPropertyName,
  getObjectProperty,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type ModuleImportTracker,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const NARROW = new Set(["integer", "smallint", "serial", "smallserial"]);
/** What makes a column a key: `serial` counts up by itself, and these methods say so for the others. */
const KEY_METHODS = new Set(["primaryKey", "generatedAlwaysAsIdentity", "generatedByDefaultAsIdentity"]);

/** A key gets a new number for each row ever written, where a count or a size stays small. */
function isKey(name: string, column: AstNode): boolean {
  if (name.endsWith("serial")) return true;
  let current = column;
  while (current.parent?.type === "MemberExpression" && current.parent.object === current) {
    if (KEY_METHODS.has(getMemberPropertyName(current.parent) ?? "")) return true;
    if (current.parent.parent?.type !== "CallExpression") return false;
    current = current.parent.parent;
  }
  return false;
}

/** Whether a builder's arguments set `withTimezone: true`. */
function withTimezone(args: readonly AstNode[], context: RuleContext): boolean {
  return args.some((arg) => {
    const config = resolveConstExpr(arg, context);
    if (config?.type !== "ObjectExpression") return false;
    const option = getObjectProperty(config, "withTimezone");
    return isAstNode(option?.value) && resolveStaticBoolean(option.value, context) === true;
  });
}

/** `serial` in `pgTable("orders", (t) => ({ id: t.serial() }))`, also for a table of `pgTableCreator`. */
function callbackBuilder(call: AstNode, tracker: ModuleImportTracker, context: RuleContext): string | undefined {
  const callee = unwrapExpression(call.callee);
  const builders = unwrapExpression(callee?.object);
  const defined = builders?.type === "Identifier" ? findVariable(builders, context)?.defs?.[0] : undefined;
  const fn = defined?.node;
  const table = fn?.parent?.type === "CallExpression" ? fn.parent : undefined;
  if (table?.arguments?.[1] !== fn || defined?.name !== fn?.params?.[0]) return undefined;
  const maker = resolveConstExpr(table?.callee, context);
  const isTable =
    tracker.resolveCallName(table?.callee, context) === "pgTable" ||
    (maker?.type === "CallExpression" && tracker.resolveCallName(maker.callee, context) === "pgTableCreator");
  return isTable ? getMemberPropertyName(callee) : undefined;
}

export const drizzleColumnTypes: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject Drizzle PostgreSQL columns that squawk reports only in the SQL `drizzle-kit generate` writes: `timestamp()` without `withTimezone: true`, and a 32-bit or 16-bit key.",
    },
    messages: {
      timestamp:
        "`timestamp()` without `withTimezone: true` stores a time with no offset: write `timestamp(name, { withTimezone: true })`.",
      narrow:
        'A `{{name}}()` key is 32 or 16 bits wide, and it runs out of values: write `bigint(name, { mode: "number" }).generatedAlwaysAsIdentity()`.',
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
        const name = tracker.resolveCallName(node.callee, context) ?? callbackBuilder(node, tracker, context);
        if (name !== undefined && NARROW.has(name) && isKey(name, node)) {
          context.report({ node, messageId: "narrow", data: { name } });
        } else if (name === "timestamp" && !withTimezone(node.arguments ?? [], context)) {
          context.report({ node, messageId: "timestamp" });
        }
      },
    };
  },
};
