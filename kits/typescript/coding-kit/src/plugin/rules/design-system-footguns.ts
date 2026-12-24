import { closest, type AstNode, type RuleContext, type RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  getClassListFunctionName,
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
    /^(?:bg|text|border|fill|stroke|decoration|from|via|to)-(?!\d|\[\d|(?:xs|sm|base|lg|xl|none|solid|dashed|cover|contain|center|left|right|[trblxyse])(?:-|$))/,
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

/** The one transition that covers all of a class list's state changes, or undefined when none or several do. */
function exactTransition(transition: ClassToken, tokens: readonly ClassToken[]): string | undefined {
  // Another string in the list is a condition's branch, and it can change anything.
  if (tokens.some((token) => token.node !== transition.node)) return undefined;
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
  "text-left": "text-start",
  "text-right": "text-end",
};

const NUMERIC_Z_INDEX = /^-?z-(?:\d+|\[[^\]]+\])$/;

interface DesignSystemFootgunsOptions {
  readonly classFunctions?: readonly string[];
  readonly banFootgunClasses?: boolean;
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
        "Refuse Tailwind classes that break on phones or stutter (`h-screen`, `min-h-screen` where the layout centers by it, and `transition-all` where one exact transition covers the change), with opt-in logical RTL enforcement and numeric `z-index` bans.",
    },
    messages: {
      wideTransition:
        "`{{cls}}` also animates every size and position that changes, which stutters; only one kind of thing changes here, so use `{{instead}}`.",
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
    const banFootguns = options.banFootgunClasses !== false;
    const enforceLogical = options.enforceLogical === true;
    const banNumericZ = options.banNumericZIndex === true;
    const allowZZero = options.allowZZero !== false;
    const isInFrame = SHOWN_IN_FRAME.test(context.filename);

    const findBanned = (token: ClassToken, tokens: readonly ClassToken[]): BannedUtility | undefined => {
      const written = token.raw.slice(token.variants.length); // `!mt-4`, whose utility is `mt-4`
      const extra = options.extraBannedClasses?.[written] ?? options.extraBannedClasses?.[token.utility];
      if (extra !== undefined || !banFootguns || WIDE_VARIANT.test(token.variants)) return extra;
      const isTallPage = token.utility === "min-h-screen" && tokens.some((t) => PLACES_BY_HEIGHT.test(t.utility));
      const footgun = isTallPage ? TALL_PAGE : DEFAULT_FOOTGUN_CLASSES[token.utility];
      if (footgun === undefined || isInFrame) return undefined;
      if (token.utility === "max-h-screen" && isToastList(token.node, context)) return undefined;
      // Another string in the list is a condition's branch, so only the same one says when this element shows.
      const own = tokens.filter((t) => t.node === token.node);
      return showsOnlyWhenWide(own) || isHiddenOnPhones(token.node) ? undefined : footgun;
    };

    const inspectTokens = (tokens: readonly ClassToken[]): void => {
      const hasCenterTranslate = tokens.some((t) => t.utility === "-translate-x-1/2");
      for (const token of tokens) {
        const exact = banFootguns && token.utility === "transition-all" ? exactTransition(token, tokens) : undefined;
        if (exact !== undefined) {
          const instead = `${token.variants}${exact}`;
          context.report({ node: token.node, messageId: "wideTransition", data: { cls: token.raw, instead } });
          continue;
        }
        const footgun = findBanned(token, tokens);
        if (footgun !== undefined) {
          context.report({
            node: token.node,
            messageId: "footgunClass",
            data: { cls: token.raw, why: footgun.why, instead: footgun.instead },
          });
          continue;
        }

        if (enforceLogical) {
          if (token.utility === "left-1/2" && hasCenterTranslate) continue;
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

    return {
      JSXAttribute(node) {
        const tokens = collectJsxClassAttributeTokens(node);
        if (tokens.length > 0) inspectTokens(tokens);
      },
      CallExpression(node) {
        const fnName = getClassListFunctionName(node, options.classFunctions);
        if (fnName === undefined) return;
        const tokens = collectCallClassTokens(node, fnName);
        if (tokens.length > 0) inspectTokens(tokens);
      },
    };
  },
};
