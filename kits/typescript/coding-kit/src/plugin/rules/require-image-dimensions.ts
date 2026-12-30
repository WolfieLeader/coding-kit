import {
  closest,
  FUNCTION_TYPES,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import {
  collectJsxClassAttributeTokens,
  getClassListFunctionName,
  splitTailwindVariants,
  valuesOf,
} from "../class-lists.ts";

/** Both sides of an element have a size before the picture is there. */
const BOTH_SIDES = /^(?:aspect|size)-(?!auto$|fit$|min$|max$)/;
const WIDTH = /^w-(?!auto$|fit$|min$|max$)/;
const HEIGHT = /^h-(?!auto$|fit$|min$|max$|full$)/;
/** Out of the page's flow, or not on the page. */
const OUT_OF_FLOW = /^(?:absolute|fixed|hidden|sr-only)$/;
/**
 * How a class of Tailwind starts, from the utilities of https://github.com/tailwindlabs/tailwindcss (`utilities.ts`). A
 * name such as `thumb` or `logo` has its size in a stylesheet.
 */
const TAILWIND_CLASS =
  /^-?(?:(?:min-|max-)?(?:[hw]|block|inline)|[mp][trblxyse]?|accent|align|animate|antialiased|appearance|aspect|auto-(?:cols|rows)|backdrop|backface|basis|bg|block|blur|border|bottom|box|break|brightness|capitalize|caret|clear|col|columns|contain|content|contents|contrast|cursor|decoration|delay|divide|drop-shadow|duration|ease|end|fill|filter|fixed|flex|float|flow-root|font|from|gap|grayscale|grid|group|grow|hidden|hue-rotate|hyphens|indent|inline|inset|invert|invisible|isolate|isolation|italic|items|justify|leading|left|line-clamp|line-through|list|lowercase|mask|mix-blend|not-italic|not-sr-only|object|opacity|order|origin|outline|overflow|overline|overscroll|peer|perspective|place|pointer-events|relative|resize|right|ring|rotate|rounded|row|saturate|scale|scheme|scroll|select|self|sepia|shadow|shrink|size|skew|snap|space|start|static|sticky|stroke|table|text|to|top|touch|tracking|transform|transition|translate|truncate|underline|uppercase|via|visible|whitespace|will-change|wrap|z|zoom)(?:-|$)/;
/** Pictures that a server draws from JSX: a social preview, an email or a PDF. Nobody sees one move. */
const DRAWN_FILE_RE = /(?:open-?graph|og-image|twitter-image|to-?pdf|[/\\](?:emails?|og|pdf)[/\\])/i;
const STYLESHEET = /\.(?:css|less|pcss|s[ac]ss|styl)$/;

/** The classes that an element can have at the same time. */
interface Choice {
  readonly classes: readonly string[];
  /** One of them is `styles.thumb`, whose size is in a CSS Module. */
  readonly isInModule: boolean;
}

const NO_CLASS: Choice = { classes: [], isInModule: false };
/** Past this many ways to combine them, the conditions of a class list count as met. */
const MAX_CHOICES = 64;

const together = (left: Choice, right: Choice): Choice => ({
  classes: left.classes.concat(right.classes),
  isInModule: left.isInModule || right.isInModule,
});

function combine(parts: readonly (readonly Choice[])[]): readonly Choice[] {
  return parts.reduce<readonly Choice[]>(
    (all, part) => {
      if (all.length * part.length > MAX_CHOICES) return [all.concat(part).reduce(together)];
      return all.flatMap((left) => part.map((right) => together(left, right)));
    },
    [NO_CLASS],
  );
}

const written = (text: string): Choice => ({ classes: text.split(/\s+/).filter(Boolean), isInModule: false });

/** Each set of classes that a class list can give: `isBig ? "size-10" : "size-4"` gives two. */
function choicesOf(raw: unknown, context: RuleContext, depth = 8): readonly Choice[] {
  const own = isAstNode(raw) ? unwrapExpression(raw) : undefined;
  if (own === undefined || depth === 0) return [NO_CLASS];
  const inside = (part: unknown): readonly Choice[] => choicesOf(part, context, depth - 1);
  const all = (parts: readonly unknown[]): readonly Choice[] => combine(parts.map(inside));
  if (own.type === "MemberExpression" && STYLESHEET.test(importedName(own.object, context)?.from ?? "")) {
    return [{ classes: [], isInModule: true }];
  }
  const found = valuesOf(own, context).flatMap((node): readonly Choice[] => {
    const text = getStringValue(node);
    if (text !== undefined) return [written(text)];
    switch (node.type) {
      case "JSXExpressionContainer":
        return inside(node.expression);
      case "ConditionalExpression":
        return [...inside(node.consequent), ...inside(node.alternate)];
      case "LogicalExpression":
        return [...(node.operator === "&&" ? [NO_CLASS] : inside(node.left)), ...inside(node.right)];
      case "BinaryExpression":
        return all([node.left, node.right]);
      case "TemplateLiteral": {
        const fixed = written((node.quasis ?? []).map(({ value }) => value.raw).join(" "));
        return combine([[fixed], all(node.expressions ?? [])]);
      }
      case "ArrayExpression":
        return all(node.elements ?? []);
      case "ObjectExpression":
        return combine(
          (node.properties ?? []).map((prop) => [
            NO_CLASS,
            written(getPropertyName(prop.key, prop.computed === true) ?? ""),
          ]),
        );
      case "CallExpression": {
        const isJoined = /^(?:filter|join|trim)$/.test(getMemberPropertyName(unwrapExpression(node.callee)) ?? "");
        if (isJoined) return inside(unwrapExpression(node.callee)?.object);
        return getClassListFunctionName(node) === undefined ? [NO_CLASS] : all(node.arguments ?? []);
      }
      default:
        return [NO_CLASS];
    }
  });
  return found.length === 0 ? [NO_CLASS] : found;
}

/** Whether every class is a name of the project's own, whose rules are in a stylesheet. */
function isStyledElsewhere({ classes, isInModule }: Choice): boolean {
  return isInModule || (classes.length > 0 && !classes.some((name) => /[:[]/.test(name) || TAILWIND_CLASS.test(name)));
}

/** The classes without a variant, since `md:h-8` sets no height on a phone. */
const plain = ({ classes }: Choice): readonly string[] =>
  classes
    .map((name) => splitTailwindVariants(name))
    .flatMap(({ variants, utility }) => (variants === "" ? [utility] : []));

interface Sides {
  readonly width: boolean;
  readonly height: boolean;
}

const has = (classes: readonly string[], pattern: RegExp): boolean => classes.some((name) => pattern.test(name));
const sidesOf = (classes: readonly string[]): Sides => ({
  width: has(classes, WIDTH) || has(classes, BOTH_SIDES),
  height: has(classes, HEIGHT) || has(classes, BOTH_SIDES),
});

function getAttribute(element: AstNode | null | undefined, ...names: readonly string[]): AstNode | undefined {
  return (element?.attributes ?? []).find(
    ({ type, name }) =>
      type === "JSXAttribute" && isAstNode(name) && name.type === "JSXIdentifier" && names.includes(String(name.name)),
  );
}

const classesOf = (opening: AstNode | null | undefined, context: RuleContext): readonly Choice[] =>
  choicesOf(getAttribute(opening, "className", "class")?.value, context);

/** The sides that `style={{ width: 32, height: 32 }}` sets. One with parts from elsewhere may set both. */
function styledSides(opening: AstNode, context: RuleContext): Sides {
  const value = getAttribute(opening, "style")?.value;
  const style = resolveConstExpr(isAstNode(value) ? value.expression : undefined, context);
  if (style?.type !== "ObjectExpression") return { width: false, height: false };
  const isWhole =
    getObjectProperty(style, "aspectRatio") !== undefined ||
    (style.properties ?? []).some(({ type }) => type === "SpreadElement");
  const sets = (side: string, no: RegExp): boolean => {
    const given = getObjectProperty(style, side)?.value;
    return isWhole || (isAstNode(given) && !no.test(getStringValue(given) ?? ""));
  };
  return { width: sets("width", /^auto$|-content$/), height: sets("height", /^auto$|-content$|%$/) };
}

/** `data:image/png;base64,…` is a part of the page, so nothing loads. An empty `src` stands for no picture yet. */
function isDataUri(raw: unknown, context: RuleContext, depth = 4): boolean {
  const own = isAstNode(raw) ? unwrapExpression(raw) : undefined;
  if (own === undefined || depth === 0) return false;
  const node = own.type === "JSXExpressionContainer" ? own.expression : (resolveConstExpr(own, context) ?? own);
  if (own.type === "JSXExpressionContainer") return isDataUri(node, context, depth);
  const isPart = (part: unknown): boolean => isDataUri(part, context, depth - 1);
  if (node?.type === "ConditionalExpression") return isPart(node.consequent) && isPart(node.alternate);
  if (node?.type === "BinaryExpression") return isPart(node.left);
  const text = node?.type === "TemplateLiteral" ? node.quasis?.[0]?.value.raw : getStringValue(node);
  return text !== undefined && /^(?:data:|$)/i.test(text);
}

interface Place {
  readonly element: AstNode;
  /** Nothing else in the element moves when the picture gets its size. */
  readonly isAlone: boolean;
}

/** A button on top of the picture, and the picture of the dark theme (`hidden dark:block`), which takes the same place. */
function isOutOfTheWay({ openingElement }: AstNode): boolean {
  return (openingElement?.attributes ?? [])
    .flatMap((attr) => collectJsxClassAttributeTokens(attr))
    .some(({ variants, utility }) =>
      utility === "hidden" ? isImage(openingElement) : variants === "" && OUT_OF_FLOW.test(utility),
    );
}

function takesRoom(child: AstNode): boolean {
  if (child.type === "JSXText") return typeof child.value !== "string" || child.value.trim() !== "";
  return child.expression?.type !== "JSXEmptyExpression" && !isOutOfTheWay(child);
}

function isItemCallback({ parent }: AstNode): boolean {
  const callee = parent?.type === "CallExpression" ? unwrapExpression(parent.callee) : undefined;
  return /^(?:flatMap|from|map)$/.test(getMemberPropertyName(callee) ?? "");
}

/** The element around a node, unless the node goes to a component, which puts it anywhere. */
function placeOf(node: AstNode): Place | undefined {
  let isAlone = true;
  let child = node;
  for (let cur = node.parent; isAstNode(cur); cur = cur.parent) {
    if (cur.type === "JSXAttribute") return undefined;
    // `rows.map((row) => <img />)` puts pictures beside each other.
    if (FUNCTION_TYPES.has(cur.type) && isItemCallback(cur)) isAlone = false;
    if (cur.type === "JSXElement" || cur.type === "JSXFragment") {
      const own = child;
      isAlone &&= !(cur.children ?? []).some((other) => other !== own && takesRoom(other));
      if (cur.type === "JSXElement") return { element: cur, isAlone };
    }
    child = cur;
  }
  return undefined;
}

/** Out of the page's flow, or with a size of its own that cuts off what is too big. */
function isFixedBox(choice: Choice): boolean {
  const classes = plain(choice);
  if (has(classes, /^(?:absolute|fixed)$/)) return true;
  const { width, height } = sidesOf(classes);
  return width && height && has(classes, /^overflow-(?:clip|hidden)$/);
}

/** Whether `h-full` in this element stands for a height. A component may have one, and its file says so. */
function hasHeight(place: Place | undefined, context: RuleContext, depth = 6): boolean {
  if (place === undefined || depth === 0) return false;
  const { element } = place;
  const opening = element.openingElement;
  if (!isDomElement(opening) || (opening !== undefined && opening !== null && styledSides(opening, context).height))
    return true;
  return classesOf(opening, context).every((choice) => {
    const classes = plain(choice);
    if (sidesOf(classes).height || isStyledElsewhere(choice) || has(classes, /^(?:absolute|fixed)$/)) return true;
    return classes.includes("h-full") && hasHeight(placeOf(element), context, depth - 1);
  });
}

const tagName = (opening: AstNode | null | undefined): string =>
  isAstNode(opening?.name) && opening.name.type === "JSXIdentifier" ? String(opening.name.name) : "";
const isDomElement = (opening: AstNode | null | undefined): boolean => /^[a-z]/.test(tagName(opening));
const isImage = (opening: AstNode | null | undefined): boolean => tagName(opening) === "img";

/** `<style>` beside the image that sizes `img`, or a box around it whose place doesn't depend on the image. */
function isSizedOutside(opening: AstNode, context: RuleContext): boolean {
  const inner = opening.parent;
  const nearest = closest(inner?.parent, ({ type }) => type === "JSXElement");
  if (nearest === undefined) return false;
  // It never runs past the next `<style`, so that many of them take no longer than one.
  if (/<style[\s>](?:(?!<\/?style)[^])*\bimg\b/.test(context.sourceCode.getText(nearest))) return true;
  if (classesOf(nearest.openingElement, context).every((box) => isFixedBox(box) || isStyledElsewhere(box))) return true;
  // A box further out holds the image alone, so all that moves is inside it.
  for (
    let place = inner == null ? undefined : placeOf(inner);
    place?.isAlone === true;
    place = placeOf(place.element)
  ) {
    if (classesOf(place.element.openingElement, context).every(isFixedBox)) return true;
  }
  return false;
}

/** Whether the page keeps the image's place while it loads. */
function isSized(opening: AstNode, context: RuleContext): boolean {
  const attributes = opening.attributes ?? [];
  if (attributes.some(({ type }) => type === "JSXSpreadAttribute")) return true;
  if (isDataUri(getAttribute(opening, "src")?.value, context)) return true;
  const styled = styledSides(opening, context);
  const width = styled.width || getAttribute(opening, "width") !== undefined;
  const height = styled.height || getAttribute(opening, "height") !== undefined;
  const place = opening.parent == null ? undefined : placeOf(opening.parent);
  return classesOf(opening, context).every((choice) => {
    const classes = plain(choice);
    if (has(classes, OUT_OF_FLOW) || isStyledElsewhere(choice)) return true;
    const own = sidesOf(classes);
    const isWide = width || own.width;
    // In a box with a height the image can grow to that height, and the box stays as it is.
    const isFull = has(classes, /^(?:max-)?h-full$/) && hasHeight(place, context);
    const isConventional = classes.includes("h-full") && isWide;
    return (height || own.height || isFull || isConventional) && (isWide || place?.isAlone === true);
  });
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
    if (DRAWN_FILE_RE.test(context.filename)) return {};
    return {
      JSXOpeningElement(node) {
        if (!isImage(node)) return;
        const textOf = (...names: readonly string[]): string | undefined => {
          const value = getAttribute(node, ...names)?.value;
          const own = isAstNode(value) && value.type === "JSXExpressionContainer" ? value.expression : value;
          return getStringValue(unwrapExpression(isAstNode(own) ? own : undefined))?.toLowerCase();
        };
        if (textOf("loading") === "lazy" && textOf("fetchPriority", "fetchpriority") === "high") {
          context.report({ node, messageId: "lazyHighPriority" });
        }
        if (!isSized(node, context) && !isSizedOutside(node, context)) {
          context.report({ node, messageId: "missingDimensions" });
        }
      },
    };
  },
};
