import type { RuleModule } from "../ast.ts";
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
  "transition-all": {
    why: "animates every layout property and causes jank",
    instead: "transition-colors, transition-opacity, or transition-transform",
  },
  "h-screen": {
    why: "uses 100vh which clips behind mobile browser chrome",
    instead: "h-dvh or h-svh",
  },
  "min-h-screen": {
    why: "uses 100vh which overflows behind mobile browser toolbars",
    instead: "min-h-dvh or min-h-svh",
  },
  "max-h-screen": {
    why: "uses 100vh which miscomputes on mobile viewports",
    instead: "max-h-dvh or max-h-svh",
  },
  "overflow-x-hidden": {
    why: "breaks `position: sticky` descendants",
    instead: "overflow-x-clip",
  },
};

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
        "Disallow universal CSS/Tailwind footguns (`transition-all`, `h-screen`/`min-h-screen`, `overflow-x-hidden`), with opt-in logical RTL enforcement and numeric `z-index` bans.",
    },
    messages: {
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
    const bannedMap: Record<string, BannedUtility> = {
      ...(banFootguns ? DEFAULT_FOOTGUN_CLASSES : undefined),
      ...options.extraBannedClasses,
    };

    const inspectTokens = (tokens: readonly ClassToken[]): void => {
      const hasCenterTranslate = tokens.some((t) => t.utility === "-translate-x-1/2");
      for (const token of tokens) {
        const footgun = bannedMap[token.utility];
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
