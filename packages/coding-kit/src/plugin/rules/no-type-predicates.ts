import { getIdentifierName, isAllowedRelativePath, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

interface NoTypePredicatesOptions {
  readonly allowPaths?: readonly string[];
  /** When true, also flag single-argument `isFoo(x)` value-check helper functions outside `allowPaths`. */
  readonly disallowIsHelpers?: boolean;
}

const IS_HELPER_NAME_RE = /^is[A-Z]/;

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
      isHelper:
        "Hand-written `{{name}}(value)` check duplicates schema validation. Validate untrusted values with a schema or isolate it inside an allowlisted boundary module.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: {
            type: "array",
            items: { type: "string" },
          },
          disallowIsHelpers: {
            type: "boolean",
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
    const disallowIsHelpers = options.disallowIsHelpers === true;

    return {
      TSTypePredicate(node: AstNode) {
        context.report({ node, messageId: "typePredicate" });
      },
      FunctionDeclaration(node: AstNode) {
        if (!disallowIsHelpers) return;
        const name = getIdentifierName(node.id);
        if (name !== undefined && IS_HELPER_NAME_RE.test(name) && (node.params?.length ?? 0) === 1) {
          context.report({ node, messageId: "isHelper", data: { name } });
        }
      },
      VariableDeclarator(node: AstNode) {
        if (!disallowIsHelpers) return;
        const name = getIdentifierName(node.id);
        if (name === undefined || !IS_HELPER_NAME_RE.test(name)) return;
        const init = unwrapExpression(node.init);
        if (
          (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression") &&
          (init.params?.length ?? 0) === 1
        ) {
          context.report({ node, messageId: "isHelper", data: { name } });
        }
      },
    };
  },
};
