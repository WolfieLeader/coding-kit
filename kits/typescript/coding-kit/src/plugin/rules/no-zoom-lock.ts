import {
  closest,
  findVariable,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const USER_SCALABLE_LOCK = /(?:^|[\s,;"'])(user-scalable\s*=\s*(?:no|0))(?=$|[\s,;"'])/i;
const MAX_SCALE_LOCK = /(?:^|[\s,;"'])(maximum-scale\s*=\s*(?:1(?:\.0+)?|0(?:\.\d+)?))(?=$|[\s,;"'])/i;
const VIEWPORT_CONTEXT = /\b(?:width\s*=|initial-scale\s*=|viewport)\b/i;

function findZoomLockDirective(text: string): string | undefined {
  const userScalable = USER_SCALABLE_LOCK.exec(text);
  if (userScalable?.[1] !== undefined) return userScalable[1];
  const maxScale = MAX_SCALE_LOCK.exec(text);
  if (maxScale?.[1] !== undefined) return maxScale[1];
  return undefined;
}

function getJsxAttributeName(attr: AstNode): string | undefined {
  if (attr.type !== "JSXAttribute" || !isAstNode(attr.name)) return undefined;
  if (attr.name.type === "JSXIdentifier" && typeof attr.name.name === "string") {
    return attr.name.name;
  }
  return undefined;
}

function getJsxAttributeText(attr: AstNode): string | undefined {
  if (!isAstNode(attr.value)) return undefined;
  if (attr.value.type === "Literal" && typeof attr.value.value === "string") {
    return attr.value.value;
  }
  if (attr.value.type === "JSXExpressionContainer") {
    const expr = attr.value.expression;
    const direct = getStringValue(expr);
    if (direct !== undefined) return direct;
    if (expr?.type === "TemplateLiteral") {
      return (expr.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" ");
    }
  }
  return undefined;
}

function isMetaElement({ name }: AstNode): boolean {
  return (
    isAstNode(name) &&
    name.type === "JSXIdentifier" &&
    typeof name.name === "string" &&
    name.name.toLowerCase() === "meta"
  );
}

function isInsideMetaJsxAttribute(node: AstNode): boolean {
  let current = node.parent;
  while (current?.type === "JSXAttribute" || current?.type === "JSXExpressionContainer") current = current.parent;
  return current?.type === "JSXOpeningElement" && isMetaElement(current);
}

/** Next.js reads an exported `viewport`, or what an exported `generateViewport` returns, also through `export { viewport }`. */
function isNextViewport(object: AstNode | null | undefined, context: RuleContext): boolean {
  const maker = closest(object, ({ type }) => type === "VariableDeclarator" || type === "FunctionDeclaration");
  const statement = maker?.type === "VariableDeclarator" ? maker.parent : maker;
  const uses = maker?.id == null ? [] : (findVariable(maker.id, context)?.references ?? []);
  const exported = uses.map(({ identifier: { parent } }) =>
    parent?.type === "ExportSpecifier" ? parent.exported : null,
  );
  if (statement?.parent?.type === "ExportNamedDeclaration") exported.push(maker?.id);
  return exported.some((name) => /^(?:viewport|generateViewport)$/.test(getPropertyName(name) ?? ""));
}

/** `maximumScale: 1`, `userScalable: false` and `userScalable: "no"`. Next.js leaves the number 0 out of the tag. */
function locksZoom(property: AstNode, context: RuleContext): boolean {
  const value = isAstNode(property.value) ? property.value : undefined;
  const key = getPropertyName(property.key, Boolean(property.computed));
  const given = resolveConstExpr(value, context)?.value;
  if (key === "userScalable") return resolveStaticBoolean(value, context) === false || given === "no" || given === "0";
  const scale = key === "maximumScale" ? given : undefined;
  return typeof scale === "number" && scale <= 1;
}

export const noZoomLock: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow viewport meta directives that lock pinch-to-zoom (user-scalable=no/0 or maximum-scale<=1).",
    },
    messages: {
      zoomLock:
        "Viewport directive '{{directive}}' disables pinch-to-zoom and violates WCAG 1.4.4 accessibility; remove user-scalable=no/0 and maximum-scale<=1.",
    },
    schema: [],
  },
  create(context) {
    const checkViewportString = (node: AstNode, text: string): void => {
      if (isInsideMetaJsxAttribute(node)) return;
      const directive = findZoomLockDirective(text);
      if (directive === undefined) return;
      if (USER_SCALABLE_LOCK.test(text) || VIEWPORT_CONTEXT.test(text)) {
        context.report({ node, messageId: "zoomLock", data: { directive } });
      }
    };

    return {
      // `export const viewport = { maximumScale: 1 }`
      Property(node) {
        if (!locksZoom(node, context) || !isNextViewport(node.parent, context)) return;
        context.report({ node, messageId: "zoomLock", data: { directive: context.sourceCode.getText(node) } });
      },
      JSXOpeningElement(node) {
        if (!isMetaElement(node)) return;

        let isViewport = false;
        let contentAttr: AstNode | undefined;

        for (const attr of node.attributes ?? []) {
          const attrName = getJsxAttributeName(attr)?.toLowerCase();
          if (attrName === "name") {
            const val = getJsxAttributeText(attr);
            if (val?.trim().toLowerCase() === "viewport") {
              isViewport = true;
            }
          } else if (attrName === "content") {
            contentAttr = attr;
          }
        }

        if (!isViewport || contentAttr === undefined) return;
        const contentText = getJsxAttributeText(contentAttr);
        if (contentText === undefined) return;

        const directive = findZoomLockDirective(contentText);
        if (directive !== undefined) {
          context.report({ node: contentAttr, messageId: "zoomLock", data: { directive } });
        }
      },
      Literal(node) {
        if (typeof node.value === "string") {
          checkViewportString(node, node.value);
        }
      },
      TemplateLiteral(node) {
        const text = (node.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" ");
        checkViewportString(node, text);
      },
    };
  },
};
