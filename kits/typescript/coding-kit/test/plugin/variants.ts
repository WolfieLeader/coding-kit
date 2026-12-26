import { parseSync } from "oxc-parser";

/** What oxc-parser gives, as far as this file reads it. */
interface ParsedNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly name?: unknown;
  readonly value?: unknown;
}

function isNode(value: unknown): value is ParsedNode {
  return typeof value === "object" && value !== null && "type" in value && "start" in value && "end" in value;
}

/** Every node of a file, and its place in the node around it: `Property.key`. */
function nodesOf(program: ParsedNode): readonly (readonly [ParsedNode, string])[] {
  const nodes: [ParsedNode, string][] = [];
  const visit = (value: unknown, place: string): void => {
    if (Array.isArray(value)) for (const item of value) visit(item, place);
    if (!isNode(value)) return;
    nodes.push([value, place]);
    for (const [key, child] of Object.entries(value)) visit(child, `${value.type}.${key}`);
  };
  visit(program, "");
  return nodes;
}

/** Where the grammar takes a string and no other expression. */
const ONLY_A_STRING =
  /^(?:Import|Export|JSX|TS)|^(?:Property|PropertyDefinition|MethodDefinition|AccessorProperty)\.key$|^ExpressionStatement\./;

interface Edit {
  readonly at: number;
  readonly end: number;
  readonly text: string;
}

function apply(code: string, edits: readonly Edit[]): string {
  // Shorthand such as `{ exec }` has two nodes in one place.
  const unique = new Map(edits.map((edit) => [`${edit.at}:${edit.end}`, edit]));
  let out = code;
  for (const { at, end, text } of [...unique.values()].toSorted((a, b) => b.at - a.at || b.end - a.end)) {
    out = out.slice(0, at) + text + out.slice(end);
  }
  return out;
}

const hex = (char: string): string => char.charCodeAt(0).toString(16);

/**
 * The same code in the ways that a precheck, which only searches the text, can fail to see: strings with each kind of
 * escape, or put together from two parts, names with `\u` escapes, and comments or spaces between the tokens. One that no
 * longer parses is left out.
 */
export function variants(code: string, lang: "ts" | "tsx"): readonly string[] {
  const parse = (text: string) => parseSync(`file.${lang}`, text, { lang });
  const { program, errors } = parse(code);
  if (errors.length > 0) return [];
  const nodes = nodesOf(program);

  const strings = nodes.flatMap(([node, place]): Edit[] => {
    // An attribute of JSX has no escapes, and what has one already stays.
    const isString = node.type === "Literal" && typeof node.value === "string" && !place.startsWith("JSXAttribute");
    const text = code.slice(node.start, node.end);
    if ((!isString && node.type !== "TemplateElement") || text.includes("\\")) return [];
    return [{ at: node.start, end: node.end, text }];
  });
  const rewriteStrings = (rewrite: (text: string) => string): string =>
    apply(
      code,
      strings.map((edit) => ({ ...edit, text: rewrite(edit.text) })),
    );
  const escapeStrings = (letter: RegExp, escape: (char: string) => string): string =>
    rewriteStrings((text) => text.replaceAll(letter, escape));

  const parts = nodes.flatMap(([{ type, value, start, end }, place]) => {
    if (type !== "Literal" || typeof value !== "string" || value.length < 2 || ONLY_A_STRING.test(place)) return [];
    const half = Math.ceil(value.length / 2);
    return [{ at: start, end, head: JSON.stringify(value.slice(0, half)), tail: JSON.stringify(value.slice(half)) }];
  });
  const joinParts = (join: (head: string, tail: string, index: number) => string): string =>
    apply(
      code,
      parts.map(({ at, end, head, tail }, index) => ({ at, end, text: join(head, tail, index) })),
    );
  const heads = parts.map(({ head }, index) => `const part${index} = ${head}; `).join("");

  const names = nodes.flatMap(([node]): Edit[] => {
    const { type, start, name } = node;
    if ((type !== "Identifier" && type !== "JSXIdentifier") || typeof name !== "string") return [];
    // The range of a parameter holds its type too.
    return code.startsWith(name, start) ? [{ at: start, end: start + name.length, text: name }] : [];
  });
  const escapedNames = names.flatMap((edit): Edit[] => {
    const isJsx = nodes.some(([node]) => node.type === "JSXIdentifier" && node.start === edit.at);
    return isJsx || !/^[a-z]/i.test(edit.text)
      ? []
      : [{ ...edit, text: `\\u00${hex(edit.text)}${edit.text.slice(1)}` }];
  });
  const around = (gap: string): string =>
    apply(
      code,
      [...names, ...strings.filter(({ text }) => /^["']/.test(text))].map((edit) => ({
        ...edit,
        text: `${gap}${edit.text}${gap}`,
      })),
    );

  return [
    escapeStrings(/[a-z]/gi, (char) => String.raw`\x${hex(char)}`),
    escapeStrings(/[a-z]/gi, (char) => String.raw`\u00${hex(char)}`),
    escapeStrings(/[a-z]/gi, (char) => String.raw`\u{${hex(char)}}`),
    escapeStrings(/[a-z]/gi, (char) => `\\${char.charCodeAt(0).toString(8)}`),
    // A letter with a meaning of its own after a backslash stays, such as the `n` of `\n`.
    escapeStrings(/[ac-eg-mo-qswyz_ /:-]/gi, (char) => `\\${char}`),
    rewriteStrings((text) => `${text.slice(0, text.length / 2)}\\\n${text.slice(text.length / 2)}`),
    joinParts((head, tail) => `(${head} + ${tail})`),
    joinParts((head, tail) => `(\`\${${head}}\${${tail}}\`)`),
    heads + joinParts((_head, tail, index) => `(part${index} + ${tail})`),
    apply(code, escapedNames),
    around(" /**/ "),
    around("  "),
  ].filter((variant) => variant !== code && parse(variant).errors.length === 0);
}
