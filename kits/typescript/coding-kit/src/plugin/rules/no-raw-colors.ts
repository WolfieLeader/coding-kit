import type { RuleModule } from "../ast.ts";
import {
  collectCallClassTokens,
  collectJsxClassAttributeTokens,
  followConsts,
  classFunctionNames,
  getClassListFunctionName,
  type ClassToken,
} from "../class-lists.ts";
import { allowedInFile, fileExceptionsSchema, type FileException } from "../file-exceptions.ts";

const COLOR_UTILITY_PREFIX =
  /^(?:bg|text(?:-shadow)?|border(?:-(?:[trblxyse]|b[es]))?|outline|ring-offset|(?:inset-)?ring|divide|accent|caret|fill|stroke|decoration|(?:drop-|inset-)?shadow|from|via|to|placeholder|scrollbar-(?:thumb|track))-/;

const RAW_PALETTE_COLOR =
  /^(?:slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/[\w.()[\]%-]+)?$/;

const RAW_WHITE_BLACK = /^(?:white|black)(?:\/[\w.()[\]%-]+)?$/;
/** `[#ff0000]`, `[color:red]` or `[color-mix(…)]`, without the brackets and the hint. */
const ARBITRARY_COLOR =
  /^\[(?:color:)?(#[0-9a-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|color-mix|light-dark)\(.+\))\](?:\/[\w.()[\]%-]+)?$/i;
/** The variable that a colour comes from: `var(--ink)`, `var(--ink,#000)` and `--alpha(var(--ink)/50%)`. */
const TOKEN = /var\(--[\w-]+/g;
/** A colour that is written out: `#fff`, or a function that takes no variable. */
const WRITTEN_COLOR =
  /#[0-9a-f]{3,8}(?![\da-z])|(?:^|[^a-z\d-])(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\((?![^,/]*VAR)/i;
/** https://www.w3.org/TR/css-color-4/#named-colors, without the ones that stand for no colour of their own. */
const NAMED_COLORS = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
    "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod " +
    "darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon " +
    "darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray " +
    "dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
    "greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon " +
    "lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon " +
    "lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
    "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue " +
    "mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy " +
    "oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip " +
    "peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal " +
    "thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);

interface NoRawColorsOptions {
  readonly classFunctions?: readonly string[];
  readonly allowWhiteBlack?: boolean;
  readonly allowTokens?: readonly string[];
  readonly allow?: readonly FileException<"value">[];
}

function isNamedColor(word: string, allowWhiteBlack: boolean): boolean {
  return NAMED_COLORS.has(word) && !(allowWhiteBlack && (word === "white" || word === "black"));
}

function isRawColorUtility(utility: string, allowWhiteBlack: boolean): boolean {
  const match = COLOR_UTILITY_PREFIX.exec(utility);
  if (match === null) return false;
  const colorPart = utility.slice(match[0].length);
  if (RAW_PALETTE_COLOR.test(colorPart)) return true;
  if (!allowWhiteBlack && RAW_WHITE_BLACK.test(colorPart)) return true;
  const written = ARBITRARY_COLOR.exec(colorPart)?.[1]?.toLowerCase();
  if (written === undefined) return false;
  const own = written.replace(TOKEN, "VAR");
  return WRITTEN_COLOR.test(own) || own.split(/[^a-z-]+/).some((word) => isNamedColor(word, allowWhiteBlack));
}

export const noRawColors: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow raw Tailwind palette colors (`red-500`, `slate-200`, `white`/`black`) and arbitrary colors (`#ff0000`, `red`, `rgb(…)`, and a `color-mix(…)` of one) so colors follow semantic theme tokens.",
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
          allow: fileExceptionsSchema("value"),
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRawColorsOptions;
    const classFunctions = classFunctionNames(options.classFunctions);
    const allowWhiteBlack = options.allowWhiteBlack === true;
    const allowTokens = new Set([...(options.allowTokens ?? []), ...allowedInFile(context, options.allow, "value")]);
    const follow = followConsts(context);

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
