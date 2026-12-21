import { getIdentifierName, type AstNode, type RuleModule } from "../ast.ts";

/**
 * Flags Trojan Source BiDi override characters (CVE-2021-42574), invisible zero-width formatting
 * characters, Hangul fillers / invisible identifier chars (U+034F, U+115F, U+1160, U+180E,
 * U+3164, U+FFA0, U+FFF9..U+FFFB), Unicode Tag block (U+E0000..U+E007F), and 2+ consecutive
 * Variation Selectors (Unicode smuggling).
 * Permits UTF-8 BOM at offset 0, and permits ZWJ (U+200D), ZWNJ (U+200C), and a single Variation
 * Selector in string/comment text (e.g. emoji) — while ALWAYS rejecting them inside identifiers.
 */
const INVISIBLE_CHAR_PATTERN =
  /\u034F|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{2,}/gu;

function findInvisibleInIdentifier(name: string): string | undefined {
  for (const ch of name) {
    const cp = ch.codePointAt(0);
    if (
      cp === 0x200c ||
      cp === 0x200d ||
      (cp !== undefined && ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)))
    ) {
      return ch;
    }
  }
  return undefined;
}

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

export const noInvisibleCharacters: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow BiDi override (Trojan Source), zero-width, Hangul filler, Unicode Tag block, stacked Variation Selector characters, and joiners/variation selectors in identifiers.",
      recommended: true,
    },
    schema: [],
    messages: {
      invisibleChar:
        "Hidden Unicode character {{codePoint}} found in source. Remove it or write an explicit \\u{...} escape if the character is intentional.",
      invisibleInIdentifier:
        "Hidden Unicode character {{codePoint}} found inside identifier `{{name}}`. Remove zero-width joiners and variation selectors from identifiers.",
    },
  },
  create(context) {
    const checkIdentifier = (node: AstNode): void => {
      const name = typeof node.name === "string" ? node.name : getIdentifierName(node);
      if (name === undefined) return;
      const hit = findInvisibleInIdentifier(name);
      if (hit !== undefined) {
        context.report({
          node,
          messageId: "invisibleInIdentifier",
          data: { codePoint: formatCodePoint(hit), name },
        });
      }
    };

    return {
      Identifier: checkIdentifier,
      PrivateIdentifier: checkIdentifier,
      JSXIdentifier: checkIdentifier,
      Program(node) {
        const text = context.sourceCode.text ?? context.sourceCode.getText(node);
        INVISIBLE_CHAR_PATTERN.lastIndex = 0;

        let line = 1;
        let lineStart = 0;
        let cursor = 0;

        let match = INVISIBLE_CHAR_PATTERN.exec(text);
        while (match !== null) {
          const ch = match[0];
          const offset = match.index;
          while (cursor < offset) {
            if (text.charCodeAt(cursor) === 10) {
              line += 1;
              lineStart = cursor + 1;
            }
            cursor += 1;
          }

          if (!(offset === 0 && ch === "\uFEFF")) {
            const col = offset - lineStart;
            context.report({
              loc: {
                start: { line, column: col },
                end: { line, column: col + ch.length },
              },
              messageId: "invisibleChar",
              data: { codePoint: formatCodePoint(ch) },
            });
          }
          match = INVISIBLE_CHAR_PATTERN.exec(text);
        }
      },
    };
  },
};
