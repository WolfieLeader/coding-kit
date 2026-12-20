import {
  createModuleImportTracker,
  getObjectProperty,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const COMBINATORS = new Set(["and", "or"]);

function isDrizzleSource(source: string): boolean {
  return source === "drizzle-orm" || source.startsWith("drizzle-orm/");
}

export const drizzleSqlTraps: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Reject Drizzle `and(...list)` and `or(...list)` spreads, which return `undefined` on an empty list and silently drop the WHERE clause, and optionally `jit: true`, whose row mappers are built from strings where that throws or runs slowly (Cloudflare Workers, `bun compile`).",
    },
    messages: {
      spreadCondition:
        "`{{name}}(...list)` returns `undefined` when `list` is empty, causing Drizzle to drop the predicate and match every row. Guard empty arrays explicitly or pass fixed arguments.",
      jitMappers:
        "`jit: true` makes Drizzle build its row mappers from strings at run time. Cloudflare Workers refuse that, so Drizzle logs an error on each `drizzle()` call and falls back; a `bun compile` executable interprets them, and on Bun 1.5.0 all 6 measured queries ran 1.2x to 2.3x slower there. Leave `jit` off, Drizzle's default.",
    },
    schema: [
      {
        type: "object",
        properties: {
          disallowJit: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const opts = (context.options?.[0] ?? {}) as { readonly disallowJit?: boolean };
    const disallowJit = opts.disallowJit === true;
    const tracker = createModuleImportTracker(isDrizzleSource);

    // `drizzle({ client, jit: true })` or `drizzle(url, { jit: true })`; a spread after `jit` may turn it off.
    const checkJit = (arg: AstNode): void => {
      const config = resolveConstExpr(arg, context);
      if (config?.type !== "ObjectExpression") return;
      const jit = getObjectProperty(config, "jit");
      if (!isAstNode(jit?.value) || resolveStaticBoolean(jit.value, context) !== true) return;
      const properties = config.properties ?? [];
      if (properties.slice(properties.indexOf(jit) + 1).some((property) => property.type === "SpreadElement")) return;
      context.report({ node: jit, messageId: "jitMappers" });
    };

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
      },
      CallExpression(node) {
        const combinator = tracker.resolveCallName(node.callee, context);
        if (disallowJit && combinator === "drizzle") {
          for (const arg of node.arguments ?? []) checkJit(arg);
          return;
        }
        if (combinator === undefined || !COMBINATORS.has(combinator)) return;
        const args = node.arguments ?? [];
        const hasSpread = args.some((arg) => arg.type === "SpreadElement");
        if (!hasSpread) return;
        // A fixed leading non-spread predicate (e.g. `and(eq(t.orgId, id), ...filters)`) guarantees
        // Drizzle never collapses the combinator to `undefined` even if `filters` is empty.
        const hasFixedPredicate = args.some((arg) => arg.type !== "SpreadElement");
        if (!hasFixedPredicate) {
          context.report({ node, messageId: "spreadCondition", data: { name: combinator } });
        }
      },
    };
  },
};
