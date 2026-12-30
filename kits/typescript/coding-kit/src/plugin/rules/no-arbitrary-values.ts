import type { RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  followConsts,
  classFunctionNames,
  getClassListFunctionName,
  hasHole,
  type ClassToken,
} from "../class-lists.ts";
import { allowedInFile, fileExceptionsSchema, type FileException } from "../file-exceptions.ts";

const BRACKET_VALUE = /^[^[]*\[([^\]]+)\]/;
const THEME_EXPR =
  /(?:--alpha\(var\(--[\w-]+\)[^)]*\)|var\(--[\w-]+(?:\s*,[^)]+)?\)|--spacing\([^)]+\)|env\(safe-area-inset-[a-z]+\))/g;
const CUSTOM_PROP_DECL = /^--[\w-]+:/;
/** What `var(--gap,13px)` gives when nobody sets `--gap`. */
const FALLBACK = /var\(--[\w-]+\s*,(.*)/;
const HAS_DIGIT = /\d/;
/** The whole box, and the zero that lets a grid column get narrower than what it holds. Neither is a number that someone picked. */
const NO_CHOICE = /(?<![\d.])100%|(?<=minmax\()0(?:px)?(?=,)/g;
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
  /** `false` reports a value of names alone too: `transition-[width,height]`. */
  readonly allowKeywordProperties?: boolean;
  readonly allowValues?: readonly string[];
  /** Hold a custom property to the same scale: `[--turn:200ms]` and `[--columns:3]` too, and not only a size. */
  readonly checkCustomProperties?: boolean;
  readonly allow?: readonly FileException<"value">[];
}

function isDisallowedArbitraryUtility(
  utility: string,
  { allowKeywordProperties = true, checkCustomProperties }: NoArbitraryValuesOptions,
): boolean {
  const match = BRACKET_VALUE.exec(utility);
  if (match === null) return false;
  const declared = match[1] ?? "";
  const inside = declared.replace(CUSTOM_PROP_DECL, "");
  const stripped = inside.replace(THEME_EXPR, "");
  if (SIZE.test(FALLBACK.exec(inside)?.[1] ?? "")) return true;
  if (inside !== declared) {
    // A custom property may hold any value, such as a count or a side. Only a size has a scale to come from.
    if (checkCustomProperties !== true) return SIZE.test(stripped);
    if (/^0(?:px)?$/.test(inside)) return false;
  }

  if (stripped !== inside && !HAS_DIGIT.test(stripped.replace(NO_CHOICE, ""))) return false;

  if (
    allowKeywordProperties &&
    !HAS_DIGIT.test(inside.replace(NO_CHOICE, "").replace(/(?:^|[\s_,(])\d+fr\b/g, "")) &&
    !inside.includes("#")
  ) {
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
        "Avoid arbitrary Tailwind value `{{cls}}`; use a theme scale utility or CSS custom property (`var(--*)` / `--spacing()`). A list of names has no scale, so don't trade `transition-[width,height]` for `transition-all`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          classFunctions: { type: "array", items: { type: "string" } },
          allowKeywordProperties: { type: "boolean" },
          allowValues: { type: "array", items: { type: "string" } },
          checkCustomProperties: { type: "boolean" },
          allow: fileExceptionsSchema("value"),
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoArbitraryValuesOptions;
    const classFunctions = classFunctionNames(options.classFunctions);
    const allowValues = new Set([...(options.allowValues ?? []), ...allowedInFile(context, options.allow, "value")]);
    const follow = followConsts(context);

    const inspectTokens = (tokens: readonly ClassToken[]): void => {
      for (const token of tokens) {
        // `design-system-footguns` reports the class with a hole, which has no value at all.
        if (!token.utility.includes("[") || hasHole(token)) continue;
        if (allowValues.has(token.utility) || allowValues.has(token.raw)) continue;
        if (isDisallowedArbitraryUtility(token.utility, options)) {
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
        const fnName = getClassListFunctionName(node, classFunctions);
        if (fnName === undefined) return;
        const tokens = collectCallClassTokens(node, fnName, follow);
        if (tokens.length > 0) inspectTokens(tokens);
      },
    };
  },
};
