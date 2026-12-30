import {
  closest,
  getStringValue,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  followConsts,
  classFunctionNames,
  getClassListFunctionName,
  hasHole,
  type ClassToken,
} from "../class-lists.ts";

interface BannedUtility {
  readonly why: string;
  readonly instead: string;
}

const DEFAULT_FOOTGUN_CLASSES: Readonly<Record<string, BannedUtility>> = {
  "h-screen": {
    why: "is 100vh, and a phone's browser bars cover the end of it",
    instead: "h-dvh or h-svh",
  },
  "max-h-screen": {
    why: "is 100vh, and a phone's browser bars cover the end of it",
    instead: "max-h-dvh or max-h-svh",
  },
};

/** Harmless around a long page. It shows where the class list places things by that height. */
const TALL_PAGE: BannedUtility = {
  why: "is 100vh, more than a phone shows, so what is centered in it sits too low and the page scrolls for nothing",
  instead: "min-h-dvh or min-h-svh",
};
const PLACES_BY_HEIGHT = /^(?:items|justify|content|place-items|place-content)-(?:center|between|end|around|evenly)$/;

/** Tailwind's transition for one kind of change, by the utilities that make the change. */
const TRANSITIONS: readonly (readonly [instead: string, utility: RegExp])[] = [
  [
    "transition-colors",
    // Every other value of these utilities, from `border-dotted` to `text-balance`, is no colour.
    /^(?:bg|text|border(?:-[trblxyse])?|fill|stroke|decoration|outline|from|via|to)-(?!\d|\[(?:\d|length:)|(?:xs|sm|base|lg|xl|none|hidden|auto|solid|dashed|dotted|double|wavy|cover|contain|center|top|bottom|left|right|start|end|justify|clip|ellipsis|wrap|nowrap|balance|pretty|shadow|offset|spacing|collapse|separate|fixed|local|scroll|repeat|no-repeat|origin|blend|size|position|from-font|linear|radial|conic|gradient|[trblxyse])(?:-|$))/,
  ],
  ["transition-opacity", /^opacity-/],
  ["transition-transform", /^-?(?:scale|translate|rotate|skew)-/],
  ["transition-shadow", /^(?:shadow|ring)(?:-|$)/],
];

/** A variant that comes and goes while the page is open: `hover:`, `group-focus:`, `data-[state=open]:`. */
const STATE_VARIANT =
  /(?:hover|focus|active|disabled|checked|open|closed|selected|pressed|invalid|starting|data-|aria-)/;
/** A width breakpoint that phones do not reach. */
const WIDE_VARIANT = /(?:^|:)(?:md|lg|xl|2xl):/;

const DISPLAY = /^(?:block|contents|flex|flow-root|grid|inline|inline-block|inline-flex|inline-grid|table)$/;

/** `hidden lg:block`, and not `hidden data-open:flex lg:p-4`, which a phone can show too. */
function showsOnlyWhenWide(tokens: readonly ClassToken[]): boolean {
  const shows = tokens.filter((token) => DISPLAY.test(token.utility));
  return (
    tokens.some((token) => token.variants === "" && token.utility === "hidden") &&
    shows.length > 0 &&
    shows.every((token) => WIDE_VARIANT.test(token.variants))
  );
}

/** Whether an element around this one shows only from a wide screen on. */
function isHiddenOnPhones(node: AstNode): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (cur.type !== "JSXElement") continue;
    const tokens = (cur.openingElement?.attributes ?? []).flatMap((attr) => collectJsxClassAttributeTokens(attr));
    if (showsOnlyWhenWide(tokens)) return true;
  }
  return false;
}

/** A page under `embed` is shown in a frame, where 100vh is the height of the frame. */
const SHOWN_IN_FRAME = /[/\\]embeds?(?:[+_/\\.-]|$)/i;

/** `<Toast.Viewport className="max-h-screen">`: the list grows from an edge, and few ever get that long. */
function isToastList(node: AstNode, context: RuleContext): boolean {
  const tag = closest(node, ({ type }) => type === "JSXOpeningElement");
  return tag !== undefined && /^<[\w.]*toast/i.test(context.sourceCode.getText(tag));
}

/** Whether the classes of `node` are there only under a condition, or for one variant. */
function isConditional(node: AstNode): boolean {
  const choice = closest(node, ({ type }) =>
    /^(?:JSXAttribute|VariableDeclarator|.+Statement)$|^(?:Conditional|Logical|Object)Expression$/.test(type),
  );
  return /^(?:Conditional|Logical|Object)Expression$/.test(choice?.type ?? "");
}

/** The one transition that covers all of a class list's state changes, or undefined when none or several do. */
function exactTransition(transition: ClassToken, tokens: readonly ClassToken[]): string | undefined {
  // Any of the branches of a condition may be the one that shows, and it can change anything.
  if (tokens.some((token) => token.node !== transition.node && isConditional(token.node))) return undefined;
  const changes = tokens.filter((token) => STATE_VARIANT.test(token.variants));
  if (changes.length === 0) return undefined;
  return TRANSITIONS.find(([, utility]) => changes.every((change) => utility.test(change.utility)))?.[0];
}

const PHYSICAL_TO_LOGICAL: Readonly<Record<string, string>> = {
  "ml-": "ms-",
  "mr-": "me-",
  "pl-": "ps-",
  "pr-": "pe-",
  "left-": "start-",
  "right-": "end-",
  "border-l": "border-s",
  "border-r": "border-e",
  "rounded-l": "rounded-s",
  "rounded-r": "rounded-e",
  "rounded-tl": "rounded-ss",
  "rounded-tr": "rounded-se",
  "rounded-bl": "rounded-es",
  "rounded-br": "rounded-ee",
  "float-left": "float-start",
  "float-right": "float-end",
  "clear-left": "clear-start",
  "clear-right": "clear-end",
  "scroll-ml-": "scroll-ms-",
  "scroll-mr-": "scroll-me-",
  "scroll-pl-": "scroll-ps-",
  "scroll-pr-": "scroll-pe-",
  "text-left": "text-start",
  "text-right": "text-end",
};

/** Takes the browser's focus ring away, in every state or once the focus is there. */
const REMOVES_RING = /^outline-(?:none|0|hidden)$/;
/** An element that shows its focus some other way, also from `data-[highlighted]:`, which menus set on the item with the focus. */
const FOCUS_VARIANT = /(?:focus|highlighted|selected|active-item)/;
const RINGLESS_STATE = /hover|active|disabled|not-focus-visible|:not\(:focus-visible\)|not-\[/;
const SHOWS_FOCUS =
  /^-?(?:(?:inset-)?(?:ring|shadow)|outline|border|bg|text|underline|decoration|from|to|via|fill|stroke|scale|translate|brightness|opacity|not-sr-only)(?:-|$)/;
const HIDES = /-(?:none|0|hidden|transparent)$/;

const isRemoval = ({ variants, utility }: ClassToken): boolean =>
  REMOVES_RING.test(utility) && !RINGLESS_STATE.test(variants);
const showsFocus = ({ variants, utility }: ClassToken): boolean =>
  FOCUS_VARIANT.test(variants) && !RINGLESS_STATE.test(variants) && SHOWS_FOCUS.test(utility) && !HIDES.test(utility);

const FOCUSABLE = new Set(["a", "button", "select", "summary"]);
/** The other types show a caret, or open a list, where the focus is. */
const INPUTS_WITHOUT_CARET = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const MARKED_BY_INDEX = /=== *\w*(?:active|focused|highlighted|selected)\w*index\b/i;

/** Whether the Tab key brings a person to this element, which then shows nothing of its own. */
function takesFocus(opening: AstNode): boolean {
  const valueOf = (wanted: string): AstNode | undefined => {
    const found = (opening.attributes ?? []).find(({ name }) => isAstNode(name) && name.name === wanted)?.value;
    const value = isAstNode(found) && found.type === "JSXExpressionContainer" ? found.expression : found;
    return isAstNode(value) ? unwrapExpression(value) : undefined;
  };
  const tag = isAstNode(opening.name) && opening.name.type === "JSXIdentifier" ? String(opening.name.name) : "";
  const role = getStringValue(valueOf("role")) ?? "";
  // A caret shows where the focus is.
  if (/^(?:combobox|searchbox|textbox)$/.test(role) || valueOf("contentEditable") !== undefined) return false;
  const tabIndex = valueOf("tabIndex") ?? valueOf("tabindex");
  if (tabIndex !== undefined) return tabIndex.value === 0 || tabIndex.value === "0";
  return FOCUSABLE.has(tag) || (tag === "input" && INPUTS_WITHOUT_CARET.has(getStringValue(valueOf("type")) ?? ""));
}

const NUMERIC_Z_INDEX = /^-?z-(?:\d+|\[[^\]]+\])$/;

interface DesignSystemFootgunsOptions {
  readonly classFunctions?: readonly string[];
  /** Whether each of the four below is on where it doesn't say so itself. */
  readonly banFootgunClasses?: boolean;
  readonly banViewportHeight?: boolean;
  readonly banWideTransition?: boolean;
  readonly banDynamicClasses?: boolean;
  readonly banFocusRingRemoval?: boolean;
  readonly enforceLogical?: boolean;
  readonly banNumericZIndex?: boolean;
  readonly allowZZero?: boolean;
  readonly extraBannedClasses?: Readonly<Record<string, BannedUtility>>;
}

function findLogicalReplacement(utility: string): string | undefined {
  const negative = utility.startsWith("-");
  const core = negative ? utility.slice(1) : utility;
  for (const [physical, logical] of Object.entries(PHYSICAL_TO_LOGICAL)) {
    if (physical.endsWith("-")) {
      if (core.startsWith(physical)) {
        return `${negative ? "-" : ""}${logical}${core.slice(physical.length)}`;
      }
    } else if (core === physical || core.startsWith(`${physical}-`)) {
      return `${negative ? "-" : ""}${logical}${core.slice(physical.length)}`;
    }
  }
  return undefined;
}

export const designSystemFootguns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse Tailwind classes that break on phones or stutter (`h-screen`, `min-h-screen` where the layout centers by it, and `transition-all` where one exact transition covers the change), that Tailwind never writes (a value from code between the brackets), or that hide where the keyboard is (`outline-none` with no other focus style), with opt-in logical RTL enforcement and numeric `z-index` bans.",
    },
    messages: {
      wideTransition:
        "`{{cls}}` also animates every size and position that changes, which stutters; only one kind of thing changes here, so use `{{instead}}`.",
      dynamicClass:
        "Tailwind reads this file as text and never sees the value in `{{cls}}`, so it writes no CSS for the class. Pick from whole class names, or set a custom property in `style` and use `w-(--width)`.",
      focusRing:
        "`{{cls}}` hides where the keyboard is (WCAG 2.4.7), and nothing here takes its place; add a style such as `focus-visible:ring-2`.",
      footgunClass: "Avoid `{{cls}}` ({{why}}); use `{{instead}}` instead.",
      physicalClass:
        "Avoid physical-direction class `{{cls}}` for RTL-safe layouts; use logical `{{instead}}` instead.",
      numericZIndex: "Avoid raw numeric z-index `{{cls}}`; reference a semantic z-index layer token instead.",
    },
    schema: [
      {
        type: "object",
        properties: {
          classFunctions: { type: "array", items: { type: "string" } },
          banFootgunClasses: { type: "boolean" },
          banViewportHeight: { type: "boolean" },
          banWideTransition: { type: "boolean" },
          banDynamicClasses: { type: "boolean" },
          banFocusRingRemoval: { type: "boolean" },
          enforceLogical: { type: "boolean" },
          banNumericZIndex: { type: "boolean" },
          allowZZero: { type: "boolean" },
          extraBannedClasses: { type: "object" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as DesignSystemFootgunsOptions;
    const classFunctions = classFunctionNames(options.classFunctions);
    const byDefault = options.banFootgunClasses !== false;
    const {
      banViewportHeight = byDefault,
      banWideTransition = byDefault,
      banDynamicClasses = byDefault,
      banFocusRingRemoval = byDefault,
    } = options;
    const follow = followConsts(context);
    const enforceLogical = options.enforceLogical === true;
    const banNumericZ = options.banNumericZIndex === true;
    const allowZZero = options.allowZZero !== false;
    const isInFrame = SHOWN_IN_FRAME.test(context.filename);

    const findBanned = (token: ClassToken, tokens: readonly ClassToken[], user: AstNode): BannedUtility | undefined => {
      const written = token.raw.slice(token.variants.length); // `!mt-4`, whose utility is `mt-4`
      const extra = options.extraBannedClasses?.[written] ?? options.extraBannedClasses?.[token.utility];
      if (extra !== undefined || !banViewportHeight || WIDE_VARIANT.test(token.variants)) return extra;
      const utility = token.utility.replace(/^((?:m(?:ax|in)-)?h-)\[100vh\]$/, "$1screen");
      const isTallPage = utility === "min-h-screen" && tokens.some((t) => PLACES_BY_HEIGHT.test(t.utility));
      const footgun = isTallPage ? TALL_PAGE : DEFAULT_FOOTGUN_CLASSES[utility];
      if (footgun === undefined || isInFrame) return undefined;
      if (utility === "max-h-screen" && isToastList(user, context)) return undefined;
      // Another string in the list is a condition's branch, so only the same one says when this element shows.
      const own = tokens.filter((t) => t.node === token.node);
      return showsOnlyWhenWide(own) || isHiddenOnPhones(user) ? undefined : footgun;
    };

    const inspectTokens = (tokens: readonly ClassToken[], user: AstNode): void => {
      const isCentered = (side: string): boolean =>
        (side === "left-1/2" && tokens.some((t) => t.utility === "-translate-x-1/2")) ||
        (side === "right-1/2" && tokens.some((t) => t.utility === "translate-x-1/2"));
      for (const token of tokens) {
        if (banDynamicClasses && hasHole(token)) {
          context.report({ node: token.node, messageId: "dynamicClass", data: { cls: token.raw } });
          continue;
        }
        const exact =
          banWideTransition && token.utility === "transition-all" ? exactTransition(token, tokens) : undefined;
        if (exact !== undefined) {
          const instead = `${token.variants}${exact}`;
          context.report({ node: token.node, messageId: "wideTransition", data: { cls: token.raw, instead } });
          continue;
        }
        const footgun = findBanned(token, tokens, user);
        if (footgun !== undefined) {
          context.report({
            node: token.node,
            messageId: "footgunClass",
            data: { cls: token.raw, why: footgun.why, instead: footgun.instead },
          });
          continue;
        }

        if (enforceLogical) {
          if (isCentered(token.utility)) continue;
          const logical = findLogicalReplacement(token.utility);
          if (logical !== undefined) {
            context.report({
              node: token.node,
              messageId: "physicalClass",
              data: { cls: token.raw, instead: `${token.variants}${logical}` },
            });
            continue;
          }
        }

        if (banNumericZ && NUMERIC_Z_INDEX.test(token.utility)) {
          if (allowZZero && token.utility === "z-0") continue;
          context.report({ node: token.node, messageId: "numericZIndex", data: { cls: token.raw } });
        }
      }
    };

    /** Every class of an element, in and out of `cn()`, or undefined when another function gives some of them. */
    const classesOf = (attribute: AstNode): readonly ClassToken[] | undefined => {
      const value = unwrapExpression(isAstNode(attribute.value) ? attribute.value.expression : undefined);
      if (value?.type !== "CallExpression") return collectJsxClassAttributeTokens(attribute, followConsts(context));
      const fnName = getClassListFunctionName(value, classFunctions);
      const isKnown = fnName !== undefined && !(value.arguments ?? []).some(({ type }) => type === "CallExpression");
      return isKnown ? collectCallClassTokens(value, fnName, followConsts(context)) : undefined;
    };

    const showsFocusAround = (node: AstNode): boolean =>
      closest(node.parent?.parent, ({ openingElement }) =>
        (openingElement?.attributes ?? []).flatMap((attr) => classesOf(attr) ?? []).some(showsFocus),
      ) !== undefined;

    return {
      JSXOpeningElement(node) {
        if (!banFocusRingRemoval || !takesFocus(node)) return;
        const attribute = (node.attributes ?? []).find(
          ({ name }) => isAstNode(name) && (name.name === "className" || name.name === "class"),
        );
        const tokens = attribute === undefined ? undefined : classesOf(attribute);
        const removal = tokens?.find(isRemoval);
        // `index === selectedIndex ? "bg-accent" : ""`: the arrow keys move a mark, and the focus stays in the editor.
        if (attribute !== undefined && MARKED_BY_INDEX.test(context.sourceCode.getText(attribute))) return;
        if (removal === undefined || tokens?.some(showsFocus) === true || showsFocusAround(node)) return;
        context.report({ node: removal.node, messageId: "focusRing", data: { cls: removal.raw } });
      },
      JSXAttribute(node) {
        const tokens = collectJsxClassAttributeTokens(node, follow);
        if (tokens.length > 0) inspectTokens(tokens, node);
      },
      CallExpression(node) {
        const fnName = getClassListFunctionName(node, classFunctions);
        if (fnName === undefined) return;
        const tokens = collectCallClassTokens(node, fnName, follow);
        if (tokens.length > 0) inspectTokens(tokens, node);
      },
    };
  },
};
