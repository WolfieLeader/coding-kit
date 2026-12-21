import { getStringValue, isAstNode, isStaticString, type AstNode, type RuleModule } from "../ast.ts";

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
function domTag(element: AstNode | null | undefined): string | undefined {
  const tag = isAstNode(element?.name) ? element.name : undefined;
  return tag?.type === "JSXIdentifier" && typeof tag.name === "string" && /^[a-z]/.test(tag.name)
    ? tag.name
    : undefined;
}

/** Each names other elements by `id`, so a second copy of the component points at the first one's element. */
const ID_REFERENCES = new Set(["htmlFor", "aria-labelledby", "aria-describedby", "aria-controls"]);

function jsxValue(attribute: AstNode): AstNode | null | undefined {
  const value = isAstNode(attribute.value) ? attribute.value : undefined;
  return value?.type === "JSXExpressionContainer" ? value.expression : value;
}

export const noStaticElementId: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow static literal `id` props on DOM elements, except on a link target (`main`, `section`, a heading) that no `htmlFor` or ARIA attribute in the file names; repeated component instances produce duplicate DOM IDs that break those references.",
    },
    messages: {
      staticId:
        "A static JSX `id` repeats when a component mounts more than once, breaking `htmlFor` and ARIA references. Generate a unique ID with `const id = useId()` from React.",
    },
    schema: [],
  },
  create(context) {
    const linkTargets = new Map<AstNode, string>();
    const referenced = new Set<string>();
    return {
      JSXAttribute(node: AstNode) {
        const attrName = isAstNode(node.name) && node.name.type === "JSXIdentifier" ? node.name.name : undefined;
        if (typeof attrName !== "string") return;
        const value = jsxValue(node);
        if (ID_REFERENCES.has(attrName)) {
          for (const id of getStringValue(value)?.split(/\s+/) ?? []) referenced.add(id);
          return;
        }
        const tag = attrName === "id" && isStaticString(value) ? domTag(node.parent) : undefined;
        if (tag === undefined) return;
        if (LINK_TARGETS.has(tag)) linkTargets.set(node, getStringValue(value) ?? "");
        else context.report({ node, messageId: "staticId" });
      },
      "Program:exit"() {
        for (const [node, id] of linkTargets) {
          if (referenced.has(id)) context.report({ node, messageId: "staticId" });
        }
      },
    };
  },
};
