import type { RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  followConsts,
  getClassListFunctionName,
  HOLE,
  type ClassToken,
} from "../class-lists.ts";

const BRACKET_VALUE = /^[^[]*\[([^\]]+)\]/;
const THEME_EXPR = /(?:var\(--[\w-]+(?:\s*,[^)]+)?\)|--spacing\([^)]+\)|env\(safe-area-inset-[a-z]+\))/g;
const CUSTOM_PROP_DECL = /^--[\w-]+:/;
const HAS_DIGIT = /\d/;
/**
 * `13px`, `1.5rem`, `.5em`, `30ch` and `86dvh`, in any unit of length. Not `0px`, which is the same in every theme, nor
 * `100dvh` and `100cqw`, which are the whole screen or box.
 */
const SIZE = (() => {
  const box = "(?:[dls]?v|cq)(?:min|max|[bhiw])";
  const unit = `(?:${box}|r?(?:cap|ch|em|ex|ic|lh)|px|pt|pc|cm|mm|in)(?![a-z])`;
  return new RegExp(`(?<![a-z\\d.])(?!0+(?:\\.0*)?${unit}|100${box}(?![a-z]))(?:\\d+(?:\\.\\d+)?|\\.\\d+)${unit}`, "i");
})();

interface NoArbitraryValuesOptions {
  readonly classFunctions?: readonly string[];
  readonly allowKeywordProperties?: boolean;
  readonly allowValues?: readonly string[];
}

function isDisallowedArbitraryUtility(utility: string, allowKeywordProperties: boolean): boolean {
  const match = BRACKET_VALUE.exec(utility);
  if (match === null) return false;
  // Any number can fill a hole.
  const inside = (match[1] ?? "").replaceAll(HOLE, "1");
  const stripped = inside.replace(THEME_EXPR, "");
  // A custom property may hold any value, such as a count or a side. Only a size has a scale to come from.
  if (CUSTOM_PROP_DECL.test(inside)) return SIZE.test(stripped);

  const hadThemeExpr = stripped !== inside;
  if (hadThemeExpr && !HAS_DIGIT.test(stripped)) return false;

  if (allowKeywordProperties && !HAS_DIGIT.test(inside.replace(/(?:^|[\s_,(])\d+fr\b/g, "")) && !inside.includes("#")) {
    return false;
  }

  return true;
}

export const noArbitraryValues: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow arbitrary Tailwind bracket values (`w-[347px]`, `scale-[0.92]`, `[--gap:13px]`), also in a const of the file, while allowing theme variables (`var(--*)`, `--spacing()`, `env(safe-area-inset-*)`).",
    },
    messages: {
      arbitraryValue:
        "Avoid arbitrary Tailwind value `{{cls}}`; use a theme scale utility or CSS custom property (`var(--*)` / `--spacing()`). A list of names has no scale, such as `transition-[width,height]`: turn on `allowKeywordProperties` for it, and don't write `transition-all`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          classFunctions: { type: "array", items: { type: "string" } },
          allowKeywordProperties: { type: "boolean" },
          allowValues: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoArbitraryValuesOptions;
    const allowKeywordProperties = options.allowKeywordProperties === true;
    const allowValues = new Set<string>(options.allowValues ?? []);
    const follow = followConsts(context);

    const inspectTokens = (tokens: readonly ClassToken[]): void => {
      for (const token of tokens) {
        if (!token.utility.includes("[")) continue;
        if (allowValues.has(token.utility) || allowValues.has(token.raw)) continue;
        if (isDisallowedArbitraryUtility(token.utility, allowKeywordProperties)) {
          context.report({ node: token.node, messageId: "arbitraryValue", data: { cls: token.raw } });
        }
      }
    };

    return {
      JSXAttribute(node) {
        const tokens = collectJsxClassAttributeTokens(node, follow);
        if (tokens.length > 0) inspectTokens(tokens);
      },
      CallExpression(node) {
        const fnName = getClassListFunctionName(node, options.classFunctions);
        if (fnName === undefined) return;
        const tokens = collectCallClassTokens(node, fnName, follow);
        if (tokens.length > 0) inspectTokens(tokens);
      },
    };
  },
};
