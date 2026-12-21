import { isAstNode, isStaticString, type AstNode, type RuleModule } from "../ast.ts";

/** A skip link or a URL (`/#pricing`) points at these, so their ID must stay the same on every render. */
const LINK_TARGETS = new Set([
  "article",
  "aside",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "main",
  "nav",
  "section",
]);

/** A lowercase tag is a DOM element; `<FormattedMessage id>` and `<Form.Field id>` name something else. */
function isPlainDomElement(element: AstNode | null | undefined): boolean {
  const tag = isAstNode(element?.name) ? element.name : undefined;
  return (
    tag?.type === "JSXIdentifier" &&
    typeof tag.name === "string" &&
    /^[a-z]/.test(tag.name) &&
    !LINK_TARGETS.has(tag.name)
  );
}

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
        "Disallow static literal `id` props on DOM elements other than link targets (`main`, `section`, headings); repeated component instances produce duplicate DOM IDs that break `htmlFor` and ARIA references.",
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
        if (
          attrName?.type === "JSXIdentifier" &&
          attrName.name === "id" &&
          isFixedJsxValue(attrValue) &&
          isPlainDomElement(node.parent)
        ) {
          context.report({ node, messageId: "staticId" });
        }
      },
    };
  },
};
