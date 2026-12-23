import { getStringValue, isAstNode, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const SIZED_CLASS_RE = /(?:^|[\s"'`])(?:aspect-|size-)[^\s"'`]+/;
const WIDTH_CLASS_RE = /(?:^|[\s"'`])w-(?!auto\b|fit\b|min\b|max\b)[^\s"'`]+/;
const HEIGHT_CLASS_RE = /(?:^|[\s"'`])h-(?!auto\b|fit\b|min\b|max\b)[^\s"'`]+/;

/** Tailwind writes these; a name such as `thumb` or `logo` has its size in a stylesheet. */
const UTILITY_CLASS_RE =
  /^(?:[\w-]+:)*!?-?(?:(?:min-|max-)?[hw]|[mp][trblxyse]?|bg|block|border|col|contain|flex|grid|grow|inline|inset|object|opacity|order|rounded|row|shadow|shrink|transition|z)(?:-|$)/;
/** Pictures that a server draws from JSX: a social preview, or an email. Nobody sees one move. */
const DRAWN_FILE_RE = /(?:open-?graph|og-image|twitter-image|[/\\](?:emails?|og)[/\\])/i;

function getJsxTagName(opening: AstNode): string | undefined {
  const name = opening.name;
  if (!isAstNode(name)) return undefined;
  if (name.type === "JSXIdentifier" && typeof name.name === "string") return name.name;
  return undefined;
}

function getJsxAttrName(attr: AstNode): string | undefined {
  const name = attr.name;
  if (!isAstNode(name)) return undefined;
  if (name.type === "JSXIdentifier" && typeof name.name === "string") return name.name;
  return undefined;
}

function getJsxAttrStringValue(attr: AstNode): string | undefined {
  const val = attr.value;
  if (!isAstNode(val)) return undefined;
  if (val.type === "Literal" && typeof val.value === "string") return val.value;
  if (val.type === "JSXExpressionContainer") {
    return getStringValue(unwrapExpression(val.expression));
  }
  return undefined;
}

/** True when the class sets both sides, takes the image out of the page's flow, fills its box, or leads to a stylesheet. */
function attrHasSizingClass(attr: AstNode, getText: (n?: AstNode) => string): boolean {
  const text = getJsxAttrStringValue(attr) ?? getText(attr);
  if (SIZED_CLASS_RE.test(text) || (WIDTH_CLASS_RE.test(text) && HEIGHT_CLASS_RE.test(text))) return true;
  if (/(?:^|[\s"'`])(?:absolute|fixed|hidden|(?:max-)?h-full)(?:$|[\s"'`])/.test(text)) return true;
  const names = getJsxAttrStringValue(attr)?.split(/\s+/).filter(Boolean) ?? [];
  return names.length > 0 && !names.some((name) => UTILITY_CLASS_RE.test(name));
}

function inspectImgAttributes(
  attrs: readonly AstNode[],
  getText: (n?: AstNode) => string,
): { readonly missingDims: boolean; readonly lazyHighPriority: boolean } {
  let hasWidth = false;
  let hasHeight = false;
  let hasSpread = false;
  let hasClassSizing = false;
  let isLazy = false;
  let isHighPriority = false;

  for (const attr of attrs) {
    if (attr.type === "JSXSpreadAttribute") {
      hasSpread = true;
      continue;
    }
    if (attr.type !== "JSXAttribute") continue;
    const attrName = getJsxAttrName(attr);
    if (attrName === undefined) continue;

    if (attrName === "width") hasWidth = true;
    else if (attrName === "height") hasHeight = true;
    else if (attrName === "className" || attrName === "class") {
      if (attrHasSizingClass(attr, getText)) hasClassSizing = true;
    } else if (attrName === "loading" && getJsxAttrStringValue(attr)?.toLowerCase() === "lazy") {
      isLazy = true;
    } else if (
      (attrName === "fetchPriority" || attrName === "fetchpriority") &&
      getJsxAttrStringValue(attr)?.toLowerCase() === "high"
    ) {
      isHighPriority = true;
    }
  }

  return {
    missingDims: !hasSpread && !(hasWidth && hasHeight) && !hasClassSizing,
    lazyHighPriority: isLazy && isHighPriority,
  };
}

export const requireImageDimensions: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require explicit dimensions (`width` + `height` or CSS aspect/size classes) on `<img>` elements to prevent Cumulative Layout Shift, and forbid contradictory `loading='lazy'` + `fetchPriority='high'`.",
    },
    messages: {
      missingDimensions:
        "`<img>` without explicit `width`/`height` (or `aspect-*`/`size-*`/`w-* h-*` sizing classes) causes Cumulative Layout Shift (CLS). Set intrinsic dimensions or a fixed aspect box.",
      lazyHighPriority:
        'Do not combine `loading="lazy"` with `fetchPriority="high"` on the same `<img>` — LCP hero images must load eagerly (`loading="eager"` or omitted).',
    },
    schema: [],
  },
  create(context) {
    if (DRAWN_FILE_RE.test(context.filename ?? "")) return {};
    return {
      JSXOpeningElement(node) {
        if (getJsxTagName(node) !== "img") return;
        const { missingDims, lazyHighPriority } = inspectImgAttributes(node.attributes ?? [], (n) =>
          context.sourceCode.getText(n),
        );
        if (lazyHighPriority) {
          context.report({ node, messageId: "lazyHighPriority" });
        }
        if (missingDims) {
          context.report({ node, messageId: "missingDimensions" });
        }
      },
    };
  },
};
