import type { RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  getClassListFunctionName,
  type ClassToken,
} from "../class-lists.ts";

const COLOR_UTILITY_PREFIX =
  /^(?:bg|text|border|border-[trblxyse]|outline|ring|ring-offset|divide|accent|caret|fill|stroke|decoration|shadow|from|via|to|placeholder)-/;

const RAW_PALETTE_COLOR =
  /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/[\w.[\]%]+)?$/;

const RAW_WHITE_BLACK = /^(?:white|black)(?:\/[\w.[\]%]+)?$/;
const ARBITRARY_COLOR_VALUE =
  /^\[(?:color:)?(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]+\))\](?:\/[\w.[\]%]+)?$/i;

interface NoRawColorsOptions {
  readonly classFunctions?: readonly string[];
  readonly allowWhiteBlack?: boolean;
  readonly allowTokens?: readonly string[];
}

function isRawColorUtility(utility: string, allowWhiteBlack: boolean): boolean {
  const match = COLOR_UTILITY_PREFIX.exec(utility);
  if (match === null) return false;
  const colorPart = utility.slice(match[0].length);
  if (RAW_PALETTE_COLOR.test(colorPart)) return true;
  if (!allowWhiteBlack && RAW_WHITE_BLACK.test(colorPart)) return true;
  if (ARBITRARY_COLOR_VALUE.test(colorPart)) return true;
  return false;
}

export const noRawColors: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow raw Tailwind palette colors (`red-500`, `slate-200`, `white`/`black`) and arbitrary hex/rgb/hsl/oklch values so colors follow semantic theme tokens.",
    },
    messages: {
      rawColor:
        "Avoid raw color class `{{cls}}`; use a semantic theme token so surfaces follow light/dark modes and brand themes.",
    },
    schema: [
      {
        type: "object",
        properties: {
          classFunctions: { type: "array", items: { type: "string" } },
          allowWhiteBlack: { type: "boolean" },
          allowTokens: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRawColorsOptions;
    const allowWhiteBlack = options.allowWhiteBlack === true;
    const allowTokens = new Set<string>(options.allowTokens ?? []);

    const inspectTokens = (tokens: readonly ClassToken[]): void => {
      for (const token of tokens) {
        if (allowTokens.has(token.utility) || allowTokens.has(token.raw)) continue;
        if (isRawColorUtility(token.utility, allowWhiteBlack)) {
          context.report({ node: token.node, messageId: "rawColor", data: { cls: token.raw } });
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
