import { getMemberPropertyName, getPropertyName, getStringValue, unwrapExpression, type RuleModule } from "../ast.ts";
import { isOlderThan } from "../versions.ts";

export const drizzleNoLegacyV0Api: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow removed/deprecated Drizzle v0 APIs in Drizzle 1.0+ (`relations` -> `defineRelations`, `.enableRLS()` -> `pgTable.withRLS()`).",
    },
    messages: {
      legacyRelations:
        "Drizzle 1.0 replaced `relations()` with `defineRelations()`. Import `defineRelations` from `drizzle-orm` instead.",
      legacyEnableRls:
        "Drizzle 1.0 deprecated `.enableRLS()` on table definitions. Use `pgTable.withRLS(...)` instead.",
    },
    schema: [],
  },
  create(context) {
    let importsDrizzle = false;

    return {
      ImportDeclaration(node) {
        const mod = getStringValue(node.source);
        if (mod === undefined) return;
        if (mod !== "drizzle-orm" && !mod.startsWith("drizzle-orm/")) return;
        if (isOlderThan(context.filename, "drizzle-orm", [1, 0])) return;
        importsDrizzle = true;
        if (mod === "drizzle-orm") {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getPropertyName(spec.imported) === "relations") {
              context.report({ node: spec, messageId: "legacyRelations" });
            }
          }
        }
      },
      CallExpression(node) {
        if (!importsDrizzle) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getMemberPropertyName(callee) === "enableRLS") {
          context.report({ node: callee.property ?? node, messageId: "legacyEnableRls" });
        }
      },
    };
  },
};
