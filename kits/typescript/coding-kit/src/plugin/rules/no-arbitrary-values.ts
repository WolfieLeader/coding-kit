import type { RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  getClassListFunctionName,
  type ClassToken,
} from "../class-lists.ts";

const BRACKET_VALUE = /^[^[]*\[([^\]]+)\]/;
const THEME_EXPR = /(?:var\(--[\w-]+(?:\s*,[^)]+)?\)|--spacing\([^)]+\)|env\(safe-area-inset-[a-z]+\))/g;
const CUSTOM_PROP_DECL = /^--[\w-]+:/;
const HAS_DIGIT = /\d/;

interface NoArbitraryValuesOptions {
  readonly classFunctions?: readonly string[];
  readonly allowKeywordProperties?: boolean;
  readonly allowValues?: readonly string[];
}

function isDisallowedArbitraryUtility(utility: string, allowKeywordProperties: boolean): boolean {
  const match = BRACKET_VALUE.exec(utility);
  if (match === null) return false;
  const inside = match[1] ?? "";
  if (CUSTOM_PROP_DECL.test(inside)) return false;

  const stripped = inside.replace(THEME_EXPR, "");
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
        "Disallow arbitrary Tailwind bracket values (`w-[347px]`, `scale-[0.92]`) while allowing theme variables (`var(--*)`, `--spacing()`, `env(safe-area-inset-*)`).",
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
