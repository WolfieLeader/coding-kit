import { getPropertyName, type AstNode, type RuleModule } from "../ast.ts";

const HAS_LATIN = /\p{Script=Latin}/u;
const HAS_CYRILLIC = /\p{Script=Cyrillic}/u;
const HAS_GREEK = /\p{Script=Greek}/u;
const HAS_ARMENIAN = /\p{Script=Armenian}/u;

// Common Latin look-alikes from Cyrillic, Greek, Armenian, IPA/Latin-extended, and Roman numeral blocks.
const CONFUSABLE_CODEPOINTS = new Set([
  // Latin Extended / IPA look-alikes (ı, ɑ, ɡ, ɪ, ɯ, ɾ, ʋ, ᴄ, ᴇ, ᴏ, ᴘ, ᴛ, ᴠ, ᴡ, ᴢ)
  0x0131, 0x0251, 0x0261, 0x026a, 0x026f, 0x027e, 0x028b, 0x1d04, 0x1d07, 0x1d0f, 0x1d18, 0x1d1b, 0x1d20, 0x1d21,
  0x1d22,
  // Greek upper & lower look-alikes
  0x0391, 0x0392, 0x0395, 0x0396, 0x0397, 0x0399, 0x039a, 0x039c, 0x039d, 0x039f, 0x03a1, 0x03a4, 0x03a5, 0x03a7,
  0x03b1, 0x03b9, 0x03ba, 0x03bd, 0x03bf, 0x03c1, 0x03c5, 0x03c7,
  // Cyrillic upper & lower look-alikes
  0x0410, 0x0412, 0x0415, 0x041a, 0x041c, 0x041d, 0x041e, 0x0420, 0x0421, 0x0422, 0x0425, 0x0430, 0x0435, 0x043e,
  0x0440, 0x0441, 0x0443, 0x0445, 0x0455, 0x0456, 0x0458, 0x04bb, 0x04cf, 0x0501, 0x051b, 0x051d,
  // Armenian look-alikes (հ, ո, ս, ց, օ)
  0x0570, 0x0578, 0x057d, 0x0581, 0x0585,
  // Roman numerals (Ⅰ..Ⅻ, ⅰ..ⅻ)
  0x2160, 0x2161, 0x2162, 0x2163, 0x2164, 0x2165, 0x2166, 0x2167, 0x2168, 0x2169, 0x216a, 0x216b, 0x2170, 0x2171,
  0x2172, 0x2173, 0x2174, 0x2175, 0x2176, 0x2177, 0x2178, 0x2179, 0x217a, 0x217b,
]);

/**
 * `Δt`, `θmax` and `τ_1`: the Greek letters of formulas, beside one Latin letter or a word that says which value it is.
 * Inside a longer word each of them reads as a Latin letter: `usεr`, `τoken`. Only `Δ`, a change, may start any name.
 * `σ` and `γ` are left out, since Unicode lists them as look-alikes of `o` and `y`
 * (https://www.unicode.org/Public/security/latest/confusables.txt).
 */
const FORMULA_NAME =
  /^(?:[$_]*Δ\w+|(?:[\d$_ΓΔΘΛΞΠΣΦΨΩβδεζηθλμξπςτφψω]|(?<![A-Za-z])(?:[A-Za-z]|[Aa]vg|[Ee]nd|[Mm]ax|[Mm]in|[Ss]tart)(?![A-Za-z]))+)$/;

function isFullwidthAsciiLetter(cp: number): boolean {
  return (cp >= 0xff21 && cp <= 0xff3a) || (cp >= 0xff41 && cp <= 0xff5a);
}

function describeMixedScript(name: string): string | undefined {
  // Fast ASCII path covers 99.9% of identifiers with zero regex cost.
  let hasNonAscii = false;
  for (let i = 0; i < name.length; i += 1) {
    if (name.charCodeAt(i) > 0x7f) {
      hasNonAscii = true;
      break;
    }
  }
  if (!hasNonAscii || FORMULA_NAME.test(name)) return undefined;

  const hasLatin = HAS_LATIN.test(name);
  const hasCyrillic = HAS_CYRILLIC.test(name);
  const hasGreek = HAS_GREEK.test(name);
  const hasArmenian = HAS_ARMENIAN.test(name);

  if (hasLatin && hasCyrillic) return "Latin + Cyrillic";
  if (hasLatin && hasGreek) return "Latin + Greek";
  if (hasLatin && hasArmenian) return "Latin + Armenian";
  if (hasCyrillic && hasGreek) return "Cyrillic + Greek";

  // Flag identifiers whose non-ASCII characters are ALL visually confusable with ASCII Latin letters
  // (including Roman numerals like Ⅰ or pure Cyrillic/Greek/Armenian look-alikes).
  let allConfusable = true;
  for (const ch of name) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x7f) continue;
    if (!CONFUSABLE_CODEPOINTS.has(cp) && !isFullwidthAsciiLetter(cp)) {
      allConfusable = false;
      break;
    }
  }
  if (allConfusable) {
    if (hasCyrillic) return "Cyrillic look-alike of ASCII Latin";
    if (hasGreek) return "Greek look-alike of ASCII Latin";
    if (hasArmenian) return "Armenian look-alike of ASCII Latin";
    return "Unicode homoglyph look-alike of ASCII Latin";
  }

  return undefined;
}

/**
 * `ı` in `{ ı: "i", ğ: "g" }` and `α` in `{ α: "ᵅ", β: "ᵝ" }`, a table of letters: a key beside it is in the same script
 * and looks like no ASCII letter, so the letter is meant.
 */
function isLetterOfTable(node: AstNode, name: string): boolean {
  const property = node.parent;
  if (property?.type !== "Property" || property.key !== node || property.computed === true) return false;
  const script = [HAS_LATIN, HAS_CYRILLIC, HAS_GREEK, HAS_ARMENIAN].find((pattern) => pattern.test(name));
  return (property.parent?.properties ?? []).some(({ key }) => {
    const other = getPropertyName(key) ?? "";
    return script?.test(other) === true && !/[a-z]/i.test(other) && describeMixedScript(other) === undefined;
  });
}

export const noConfusableIdentifiers: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow identifiers mixing Latin with Cyrillic/Greek scripts or composed exclusively of ASCII-confusable homoglyphs.",
    },
    messages: {
      confusable:
        "Identifier `{{name}}` uses {{scripts}} characters that visually spoof ASCII names. Use plain ASCII identifiers.",
    },
    schema: [],
  },
  create(context) {
    const checkName = (node: AstNode): void => {
      const { name } = node;
      if (typeof name !== "string") return;
      const scripts = describeMixedScript(name);
      if (scripts !== undefined && (/[a-z]/i.test(name) || !isLetterOfTable(node, name))) {
        context.report({ node, messageId: "confusable", data: { name, scripts } });
      }
    };

    return {
      Identifier: checkName,
      PrivateIdentifier: checkName,
      JSXIdentifier: checkName,
    };
  },
};
