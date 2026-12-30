import { walkAst, type AstNode, type RuleModule } from "../ast.ts";

/**
 * Flags Trojan Source BiDi override characters (CVE-2021-42574), invisible zero-width formatting
 * characters, Hangul fillers and the rest of Unicode's Default_Ignorable_Code_Point (what a program
 * shows as nothing), Unicode Tag block (U+E0000..U+E007F), and 2+ Variation Selectors with nothing
 * visible between them (Unicode smuggling). Mongolian has its own selectors, one after a letter of it.
 * U+2028 and U+2029 end a line for JavaScript, and an editor may show none: code after one looks like a part of the comment.
 * Permits UTF-8 BOM at offset 0, and permits ZWJ (U+200D), ZWNJ (U+200C), and a single Variation
 * Selector in string/comment text (e.g. emoji) — while ALWAYS rejecting them inside identifiers.
 * A joiner with no emoji and no letter of another script before it, or four in a row, joins nothing: it can spell out
 * hidden data, and `"admin\u200D"` is not `"admin"`.
 * One before a letter of a script that has joiners is spelling: a Persian ending on an English word needs it, and one
 * on what a bracket or a closing quote ends, such as `${count}`. A straight quote opens a text too, so there it stays out.
 * Permits a pair of direction isolates (U+2066..U+2069) on one line of one string, template or JSX text
 * that has right-to-left letters or a placeholder: translations need them. Nested ones stay out, since
 * they can swap two parts of a string that is code itself, such as a query.
 */
const INVISIBLE_CHAR_PATTERN =
  /[\u034F\u2028\u2029]|(?<![\p{sc=Mongolian}])[\u180B-\u180D\u180F]+|[\u180B-\u180D\u180F]{2,}|\u17B4|\u17B5|(?<![\p{L}\p{M}\p{N}\p{Pe}\p{Pf}\p{Extended_Pictographic}\p{Emoji_Modifier}\u200C\u200D])[\u200C\u200D]+|(?<=[\p{Pe}\p{Pf}])[\u200C\u200D]+(?![\u200C\u200D\p{sc=Arabic}\p{sc=Syriac}\p{sc=Nko}\p{sc=Adlam}\p{sc=Mongolian}\p{sc=Devanagari}\p{sc=Bengali}\p{sc=Gurmukhi}\p{sc=Gujarati}\p{sc=Oriya}\p{sc=Tamil}\p{sc=Telugu}\p{sc=Kannada}\p{sc=Malayalam}\p{sc=Sinhala}\p{sc=Khmer}\p{sc=Myanmar}])|(?<=[\p{sc=Latin}\p{N}])[\u200C\u200D]+(?![\u200C\u200D]|(?![\p{sc=Latin}\p{sc=Cyrillic}\p{sc=Greek}])\p{L})|[\u200C\u200D]{4,}|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB]|[\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E00FF}\u{E01F0}-\u{E0FFF}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}](?:[\u200C\u200D]*[\uFE00-\uFE0F\u{E0100}-\u{E01EF}])+/gu;

/** The flags of England, Scotland and Wales: a black flag, `gbeng`, `gbsct` or `gbwls` in tag letters, and an end. */
const REGION_FLAG =
  /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;
/** U+200B says where a line may break in these scripts. Chinese and Japanese break between any two letters without it. */
const LINE_BREAK = (() => {
  const letter = "[\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}\\p{sc=Myanmar}]";
  return new RegExp(`(?<=${letter})\\u200B(?=${letter})`, "gu");
})();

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

/** `{name}` or `{{name}}`, and a template's `${code}` once blanked. */
const PLACEHOLDER = /\{[^{}]*\}/;
/** Text that is code itself: moving a comment's mark on screen hides what runs. */
const COMMENT_MARK = /\/\*|--/;
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/** Offsets in `text` of the isolates that a translation needs. `${code}` in a template is blanked to `{   }`. */
function translationIsolates(text: string, hasCode: boolean): number[] {
  if (COMMENT_MARK.test(text)) return [];
  const hasRightToLeft = RIGHT_TO_LEFT.test(text);
  const offsets: number[] = [];
  let depth = 0;
  let opener = 0;
  let nested = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 10) depth = 0;
    else if (code >= 0x2066 && code <= 0x2068) {
      nested = depth > 0;
      if (depth === 0) opener = i;
      depth += 1;
    } else if (code === 0x2069 && depth > 0) {
      depth -= 1;
      if (depth > 0 || nested) continue;
      const isolated = text.slice(opener, i);
      if (!hasRightToLeft && !PLACEHOLDER.test(isolated)) continue;
      const rightToLeft = RIGHT_TO_LEFT.test(isolated);
      const direction = text.charCodeAt(opener);
      // Read right to left, by request or by its first letter, a template's code would change places.
      if (direction === 0x2067 ? rightToLeft && !hasCode : direction === 0x2066 || !(rightToLeft && hasCode)) {
        offsets.push(opener, i);
      }
    }
  }
  return offsets;
}

/** Offsets in the file of the isolates that its strings, templates and JSX texts need. */
function findTranslationIsolates(program: AstNode, text: string): ReadonlySet<number> {
  const out = new Set<number>();
  if (!text.includes("\u2069")) return out;
  walkAst(program, (node) => {
    const isText = node.type === "TemplateLiteral" || node.type === "JSXText" || typeof node.value === "string";
    if (!isText || node.parent?.type === "TaggedTemplateExpression") return;
    const [start, end] = node.range;
    const expressions = node.expressions ?? [];
    let own = text.slice(start, end);
    for (const { range } of expressions) {
      const [from, to] = [range[0] - start, range[1] - start];
      own = own.slice(0, from) + " ".repeat(to - from) + own.slice(to);
    }
    for (const offset of translationIsolates(own, expressions.length > 0)) out.add(start + offset);
  });
  return out;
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
    /** The names reported, so that the text's own search doesn't report them again. */
    const names: (readonly [number, number])[] = [];
    const checkIdentifier = (node: AstNode): void => {
      const { name } = node;
      if (typeof name !== "string") return;
      const hit = findInvisibleInIdentifier(name);
      if (hit !== undefined) {
        names.push(node.range);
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
      "Program:exit"(node) {
        const source = context.sourceCode.text;
        // Blanked at the same length, so that an offset stays an offset in the file.
        const text = source.replace(REGION_FLAG, (flag) => " ".repeat(flag.length)).replace(LINE_BREAK, " ");
        const isolates = findTranslationIsolates(node, text);
        for (const { 0: ch, index } of text.matchAll(INVISIBLE_CHAR_PATTERN)) {
          if ((index === 0 && ch === "\uFEFF") || isolates.has(index)) continue;
          if (names.some(([start, end]) => index >= start && index < end)) continue;
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(index),
              end: context.sourceCode.getLocFromIndex(index + ch.length),
            },
            messageId: "invisibleChar",
            data: { codePoint: formatCodePoint(ch) },
          });
        }
      },
    };
  },
};
