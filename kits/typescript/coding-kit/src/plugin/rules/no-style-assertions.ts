import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_MATCHERS = new Set(["toContain", "toMatch", "toHaveClass"]);
const EXPECT_WRAPPED_STRING_METHODS = new Set(["includes", "match", "matchAll"]);

const STYLESHEET_SYNTAX =
  /@(?:keyframes|media|container|layer|starting-style)\b|\.[a-z][\w-]*:(?:hover|focus|active|before|after)/i;
/**
 * `color: red;`, and neither `Error: no name; try again` on a page nor `id: string;` in generated code. For that reason
 * a property that is a common word, such as `content` or `order`, isn't in the list.
 */
const CSS_DECLARATION =
  /(?<![\w-])(?:--[\w-]+|-(?:moz|ms|webkit)-[a-z-]+|(?:accent|caret|list|mix|tab|table|user)-[a-z-]+|(?:align|animation|aspect|backdrop|background|border|bottom|box|clip|color|cursor|display|fill|filter|flex|float|font|gap|grid|height|inset|justify|left|letter|line|margin|max|min|object|opacity|outline|overflow|padding|place|pointer|position|right|scroll|stroke|text|top|touch|transform|transition|vertical|visibility|white|width|will|word|z)(?:-[a-z]+)*)\s*:\s*[^\s;][^;\n]*;/;

// Parameterized Tailwind utility classes (excludes plain English words and avoids `order-123` ID FPs).
const TAILWIND_PARAM_UTILITY =
  /^(?:[a-z0-9-]+:)*(?:-?(?:bg|text|border|ring|outline|fill|stroke|from|via|to|p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|w|h|min-w|max-w|min-h|max-h|size|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end|z|rounded|shadow|opacity|blur|scale|rotate|translate-x|translate-y|skew-x|skew-y|font|tracking|leading|duration|delay|ease|grid-cols|grid-rows|col-span|row-span|items|justify|content|self|place-items|place-content|overflow|cursor|pointer-events|select|aspect|object|transition|animate)-[\w/.\-[\]%()]+|order-(?:\d+|first|last|none))$/;

const TAILWIND_BARE_UTILITY =
  /^(?:[a-z0-9-]+:)*(?:flex|grid|block|inline|inline-flex|inline-block|hidden|relative|absolute|fixed|sticky|static|truncate|italic|underline|uppercase|lowercase|capitalize|sr-only|not-sr-only|antialiased|isolate|container)$/;

interface NoStyleAssertionsOptions {
  readonly matchers?: readonly string[];
}

function isInsideExpectCall(node: AstNode): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (cur.type === "CallExpression" && getIdentifierName(unwrapExpression(cur.callee)) === "expect") {
      return true;
    }
  }
  return false;
}

function getAssertedPatternText(arg: AstNode | undefined): string | undefined {
  const value = unwrapExpression(arg)?.value;
  return value instanceof RegExp ? value.source : getStringValue(arg);
}

function looksLikeTailwindClassAssertion(text: string): boolean {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  let hasParamUtility = false;
  for (const token of tokens) {
    if (TAILWIND_PARAM_UTILITY.test(token)) {
      hasParamUtility = true;
      continue;
    }
    if (TAILWIND_BARE_UTILITY.test(token)) {
      continue;
    }
    return false;
  }
  return hasParamUtility;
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

        const isDirectMatcher = matchers.has(prop);
        const isExpectStringMethod = EXPECT_WRAPPED_STRING_METHODS.has(prop) && isInsideExpectCall(node);
        if (!isDirectMatcher && !isExpectStringMethod) return;

        if (prop === "toHaveClass") {
          const argText = getAssertedPatternText(node.arguments?.[0]) ?? "class";
          context.report({ node, messageId: "styleAssertion", data: { sample: argText } });
          return;
        }

        const text = getAssertedPatternText(node.arguments?.[0]);
        if (text === undefined) return;

        if (STYLESHEET_SYNTAX.test(text) || CSS_DECLARATION.test(text) || looksLikeTailwindClassAssertion(text)) {
          context.report({ node: node.arguments?.[0] ?? node, messageId: "styleAssertion", data: { sample: text } });
        }
      },
    };
  },
};
