import { isAllowedRelativePath, type AstNode, type RuleModule } from "../ast.ts";

interface NoTypePredicatesOptions {
  readonly allowPaths?: readonly string[];
}

export const noTypePredicates: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow TypeScript type predicates (`x is T` and `asserts x is T`) outside configured schema/core boundary modules; validate untrusted values with a schema instead.",
    },
    messages: {
      typePredicate:
        "Type predicates and assertion signatures tell TypeScript a value has a type without runtime proof. Parse with a schema (`schema.safeParse(...)`) or isolate the parser inside an allowlisted boundary module.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoTypePredicatesOptions;
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) {
      return {};
    }

    return {
      TSTypePredicate(node: AstNode) {
        context.report({ node, messageId: "typePredicate" });
      },
    };
  },
};
