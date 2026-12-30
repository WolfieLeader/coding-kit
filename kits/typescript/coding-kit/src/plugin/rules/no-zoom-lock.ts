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

const USER_SCALABLE_LOCK = /(?:^|[\s,;"'])(user-scalable\s*=\s*(?:no|false|0))(?=$|[\s,;"'])/i;
const MAX_SCALE_LOCK = /(?:^|[\s,;"'])(maximum-scale\s*=\s*(?:[01](?:\.\d*)?|\.\d+))(?=$|[\s,;"'])/i;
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

/**
 * Next.js reads an exported `viewport`, or what an exported `generateViewport` returns, also through
 * `export { viewport }` and through a const that either of them uses.
 */
function isNextViewport(node: AstNode | null | undefined, context: RuleContext, seen = new Set<unknown>()): boolean {
  const maker = closest(node, ({ type }) => type === "VariableDeclarator" || type === "FunctionDeclaration");
  if (maker === undefined || seen.has(maker)) return false;
  seen.add(maker);
  const statement = maker.type === "VariableDeclarator" ? maker.parent : maker;
  const uses = maker.id == null ? [] : (findVariable(maker.id, context)?.references ?? []);
  const exported = uses.map(({ identifier: { parent } }) =>
    parent?.type === "ExportSpecifier" ? parent.exported : null,
  );
  if (statement?.parent?.type === "ExportNamedDeclaration") exported.push(maker.id);
  if (exported.some((name) => /^(?:viewport|generateViewport)$/.test(getPropertyName(name) ?? ""))) return true;
  if (isNextViewport(maker.parent, context, seen)) return true;
  return maker.type === "VariableDeclarator" && uses.some((use) => isNextViewport(use.identifier, context, seen));
}

const LOCKED = new Set<unknown>(["no", "false", "0"]);

/** `maximumScale: 1`, `userScalable: false` and `userScalable: "no"`. Next.js leaves the number 0 out of the tag. */
function locksZoom(property: AstNode, context: RuleContext): boolean {
  const value = isAstNode(property.value) ? property.value : undefined;
  const key = getPropertyName(property.key, Boolean(property.computed));
  const given = resolveConstExpr(value, context)?.value;
  if (key === "userScalable") return resolveStaticBoolean(value, context) === false || LOCKED.has(given);
  const scale = key === "maximumScale" ? given : undefined;
  return typeof scale === "number" && scale < 2;
}

export const noZoomLock: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow viewport meta directives that lock pinch-to-zoom (`user-scalable=no`, or a `maximum-scale` below 2).",
    },
    messages: {
      zoomLock:
        "Viewport directive '{{directive}}' keeps people from zooming to 200%, which WCAG 1.4.4 asks for; remove it, or set maximum-scale to 2 or more.",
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
