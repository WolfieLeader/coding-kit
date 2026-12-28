import {
  closest,
  findVariable,
  FUNCTION_TYPES,
  getMemberPropertyName,
  getRootIdentifierName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_MATCHERS = new Set(["toContain", "toMatch", "toHaveClass"]);
const STRING_METHODS = new Set(["includes", "match", "matchAll"]);
/** `assert.match(html, /p-4/)`: the pattern comes after the text. */
const ASSERT_METHODS = new Set(["doesNotMatch", "include", "match", "notInclude"]);
const ASSERTIONS = new Set(["assert", "expect"]);
/** What stands around the classes in a pattern: a kept `\[`, then `class="[^"]*`, `\b`, `.*`, `(?:^|\s)` and the like. */
const PATTERN_GLUE =
  /\\([^\w\s])|\bclass(?:Name)?=|\[\^[^[\]]*\][*+]?\??|\\[bBsS][*+?]?|\.[*+]\??|\(\?(?:[:=!]|<[=!])|[\^$|()"']/g;

/** `@media`, `.card:hover` and `.sheet[data-closing]`, also with the escapes of a regex. */
const STYLESHEET_SYNTAX =
  /@(?:keyframes|media|container|layer|starting-style)\b|\.[a-z][\w-]*:(?:hover|focus|active|before|after)|(?<![\w)\]])\.[a-z][\w-]*\\?\[(?:aria|data)-/i;
/**
 * `color: red;`, and neither `Error: no name; try again` on a page nor `id: string;` in generated code. For that reason
 * a property that is a common word, such as `content` or `order`, isn't in the list. Nor is a custom property,
 * `--accent: red;`: it is a value that the program sets, such as the theme that someone picked.
 */
const CSS_DECLARATION =
  /(?<![\w-])(?:-(?:moz|ms|webkit)-[a-z-]+|(?:accent|caret|list|mix|tab|table|user)-[a-z-]+|(?:align|animation|aspect|backdrop|background|border|bottom|box|clip|color|cursor|display|fill|filter|flex|float|font|gap|grid|height|inset|justify|left|letter|line|margin|max|min|object|opacity|outline|overflow|padding|place|pointer|position|right|scroll|stroke|text|top|touch|transform|transition|vertical|visibility|white|width|will|word|z)(?:-[a-z]+)*)\s*:\s*[^\s;][^;\n]*;/;

/** What may be a Tailwind class with a value, and may be `content-type` or `self-service`. */
const TAILWIND_PARAM_UTILITY =
  /^(?:[a-z0-9-]+:)*(?:-?(?:bg|text|border|ring|outline|fill|stroke|from|via|to|p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|w|h|min-w|max-w|min-h|max-h|size|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end|z|rounded|shadow|opacity|blur|scale|rotate|translate-x|translate-y|skew-x|skew-y|font|tracking|leading|duration|delay|ease|grid-cols|grid-rows|col-span|row-span|items|justify|content|self|place-items|place-content|overflow|cursor|pointer-events|select|aspect|object|transition|animate)-[\w/.\-[\]%()#]+|order-(?:\d+|first|last|none))$/;

const VARIANTS_AND_SIGN = /^(?:[a-z0-9-]+:)*-?/;
/** The values that only Tailwind writes after such a name: a list of classes has at least one. */
const TAILWIND_VALUES = [
  // `p-4`, `-mt-px`, `w-1/2`, `opacity-50`. `text-1` and `item-1` are ids.
  /^(?:[mp][belrstxy]?|[hw]|(?:max|min)-[hw]|size|(?:gap|space)(?:-[xy])?|inset(?:-[xy])?|top|right|bottom|left|start|end|z|opacity|(?:rotate|scale|skew|translate)(?:-[xyz])?|duration|delay|leading|border(?:-[belrstxy])?|(?:outline|ring)(?:-offset)?|stroke|grid-(?:cols|rows)|(?:col|row)-span|order)-(?:\d+(?:\.\d+)?(?:\/\d+)?|px|auto|full)$/,
  /^(?:from|via|to)-\d+%$/,
  // `text-[13px]`, `bg-(--brand)/50` and `bg-white/[0.03]`.
  /[-/](?:\[[^\]]+\]|\(--[\w-]+\))(?:\/\d+)?$/,
  // `text-red-500`, `border-b-primary`, `text-muted-foreground` and `text-ink/50`.
  /^(?:text|border(?:-[belrstxy])?|(?:outline|ring)(?:-offset)?|fill|stroke|from|via|to|shadow)-(?:(?:inherit|current|transparent|black|white|primary|secondary|muted|accent|destructive|success|warning|danger|background|foreground|chart-\d|[a-z]+(?:-[a-z]+)*-(?:foreground|50|[1-9]00|950))(?:\/\d+)?|[a-z]+(?:-[a-z]+)*\/\d+)$/,
  // Names that are no English word take any value of the theme: `bg-surface`, `grid-cols-subgrid`.
  /^(?:bg|animate|(?:max|min)-[hw]|(?:gap|space|inset|skew|translate)-[xy]|grid-(?:cols|rows)|(?:col|row)-span|place-(?:items|content)|pointer-events)-[a-z][\da-z/-]*$/,
  /^(?:(?:max-|min-)?[hw]|size)-(?:screen|min|max|fit|[dls]?v[hw]|[2-7]?xl|[23]?xs|sm|md|lg)$/,
  /^text-(?:xs|sm|md|base|lg|[2-9]?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/,
  /^font-(?:sans|serif|mono|thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/,
  /^(?:tracking|leading)-(?:tighter|tight|snug|normal|relaxed|loose|wide|wider|widest|none)$/,
  /^border-(?:[belrstxy]|border|input|ring|solid|dashed|dotted|double|hidden|none|collapse|separate)$/,
  /^(?:outline|ring)-(?:none|hidden|inset|ring|dashed|dotted|double)$/,
  /^rounded(?:-(?:[belrst]|[tb][lr]|[se][se]))?-(?:[2-4]?xl|xs|sm|md|lg|full|none)$|^rounded-(?:[belrst]|[tb][lr]|[se][se])$/,
  /^(?:shadow|blur)-(?:[23]?xl|2?xs|sm|md|lg|inner|none)$/,
  /^(?:justify(?:-items|-self)?|items|content|self)-(?:auto|normal|start|end|center|between|around|evenly|baseline|stretch)$/,
  /^overflow-(?:[xy]-)?(?:auto|hidden|clip|visible|scroll)$/,
  /^cursor-(?:auto|default|pointer|wait|text|move|help|not-allowed|none|progress|crosshair|grab|grabbing|[a-z]+-resize|zoom-in|zoom-out)$/,
  /^select-(?:none|text|all|auto)$/,
  /^aspect-(?:square|video|auto|\d+\/\d+)$/,
  /^object-(?:contain|cover|fill|none|scale-down|top|bottom|center|left|right)$/,
  /^transition-(?:all|colors|opacity|shadow|transform|none)$/,
  /^ease-(?:linear|in|out|in-out|initial)$/,
  /^order-(?:first|last|none)$/,
];

const TAILWIND_BARE_UTILITY =
  /^(?:[a-z0-9-]+:)*(?:flex|grid|block|inline|inline-flex|inline-block|hidden|relative|absolute|fixed|sticky|static|truncate|italic|underline|uppercase|lowercase|capitalize|sr-only|not-sr-only|antialiased|isolate|container)$/;

interface NoStyleAssertionsOptions {
  readonly matchers?: readonly string[];
}

/** `expect(…)`, `expect.soft(…)`, `assert(…)` and `assert.ok(…)`. */
function isAssertion(node: AstNode): boolean {
  return node.type === "CallExpression" && ASSERTIONS.has(getRootIdentifierName(node.callee) ?? "");
}

/** Whether a test asserts this value, in place or by the name that it gets: `const isRed = …; assert(isRed)`. */
function isAsserted(node: AstNode, context: RuleContext): boolean {
  const isIn = (value: AstNode): boolean => closest(value.parent, isAssertion) !== undefined;
  if (isIn(node)) return true;
  const holder = closest(node, ({ type }) => type === "VariableDeclarator" || FUNCTION_TYPES.has(type));
  const variable = holder?.type === "VariableDeclarator" && holder.id ? findVariable(holder.id, context) : undefined;
  return variable?.references.some(({ identifier }) => isIn(identifier)) === true;
}

/** The classes that a pattern asks for, with a space for what stands around them. */
export function classesInPattern(source: string): string {
  return source.replaceAll(PATTERN_GLUE, (_, kept: string | undefined) => kept ?? " ");
}

function looksLikeTailwindClassAssertion(text: string): boolean {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  let hasTailwindValue = false;
  for (const token of tokens) {
    if (TAILWIND_PARAM_UTILITY.test(token)) {
      const utility = token.replace(VARIANTS_AND_SIGN, "");
      hasTailwindValue ||= TAILWIND_VALUES.some((values) => values.test(utility));
      continue;
    }
    if (TAILWIND_BARE_UTILITY.test(token)) {
      continue;
    }
    return false;
  }
  return hasTailwindValue;
}

export const noStyleAssertions: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow asserting CSS class names or stylesheet rules in UI tests; assert user-observable text, ARIA roles, or semantic state instead.",
    },
    messages: {
      styleAssertion:
        "Assert user-observable behavior, ARIA roles, accessible names, or `data-*` state instead of CSS classes or stylesheet text (`{{sample}}`).",
    },
    schema: [
      {
        type: "object",
        properties: {
          matchers: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoStyleAssertionsOptions;
    const matchers = new Set<string>(options.matchers ?? DEFAULT_MATCHERS);

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const prop = getMemberPropertyName(callee);
        if (prop === undefined) return;

        const isAssertMethod = ASSERT_METHODS.has(prop) && getRootIdentifierName(callee) === "assert";
        const isStringMethod = STRING_METHODS.has(prop) && isAsserted(node, context);
        if (!matchers.has(prop) && !isAssertMethod && !isStringMethod) return;

        const wanted = node.arguments?.[isAssertMethod ? 1 : 0];
        const value = unwrapExpression(wanted)?.value;
        const text = value instanceof RegExp ? value.source : getStringValue(wanted);
        if (prop === "toHaveClass") {
          context.report({ node, messageId: "styleAssertion", data: { sample: text ?? "class" } });
          return;
        }
        if (text === undefined) return;

        const classes = value instanceof RegExp ? classesInPattern(text) : text;
        if (STYLESHEET_SYNTAX.test(text) || CSS_DECLARATION.test(text) || looksLikeTailwindClassAssertion(classes)) {
          context.report({ node: wanted ?? node, messageId: "styleAssertion", data: { sample: text } });
        }
      },
    };
  },
};
