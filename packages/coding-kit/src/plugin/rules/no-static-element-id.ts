import { isAstNode, isStaticString, type AstNode, type RuleModule } from "../ast.ts";

function isFixedJsxValue(value: AstNode | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  const target = value.type === "JSXExpressionContainer" ? value.expression : value;
  return isStaticString(target);
}

export const noStaticElementId: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow static literal `id` props on JSX elements; repeated component instances produce duplicate DOM IDs that break `htmlFor` and ARIA references.",
    },
    messages: {
      staticId:
        "A static JSX `id` repeats when a component mounts more than once, breaking `htmlFor` and ARIA references. Generate a unique ID with `const id = useId()` from React.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node: AstNode) {
        const attrName = isAstNode(node.name) ? node.name : undefined;
        const attrValue = isAstNode(node.value) ? node.value : undefined;
        if (attrName?.type === "JSXIdentifier" && attrName.name === "id" && isFixedJsxValue(attrValue)) {
          context.report({ node, messageId: "staticId" });
        }
      },
    };
  },
};
