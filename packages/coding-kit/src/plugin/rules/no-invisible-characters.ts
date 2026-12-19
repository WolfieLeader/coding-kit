import type { RuleModule } from "../ast.ts";

/**
 * Flags Trojan Source BiDi override characters (CVE-2021-42574), invisible zero-width formatting
 * characters, and Unicode Tag block characters (U+E0000..U+E007F).
 * Permits UTF-8 BOM at offset 0, ZWJ (U+200D), ZWNJ (U+200C), and Variation Selectors
 * (U+FE00..U+FE0F) so emoji sequences and Persian/Arabic/Indic text work cleanly.
 */
const INVISIBLE_CHAR_PATTERN =
  /[\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

function positionAt(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart };
}

export const noInvisibleCharacters: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow BiDi override (Trojan Source), zero-width, and Unicode Tag block invisible characters in source files.",
      recommended: true,
    },
    schema: [],
    messages: {
      invisibleChar:
        "Hidden Unicode character {{codePoint}} found in source. Remove it or write an explicit \\u{...} escape if the character is intentional.",
    },
  },
  create(context) {
    return {
      Program(node) {
        const text = context.sourceCode.text ?? context.sourceCode.getText(node);
        INVISIBLE_CHAR_PATTERN.lastIndex = 0;
        let match = INVISIBLE_CHAR_PATTERN.exec(text);
        while (match !== null) {
          const ch = match[0];
          const offset = match.index;
          if (!(offset === 0 && ch === "\uFEFF")) {
            const start = positionAt(text, offset);
            const end = { line: start.line, column: start.column + ch.length };
            context.report({
              loc: { start, end },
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
