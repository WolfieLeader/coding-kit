/** Reads an invariant's file: the rule in plain words, and the cases that every kit must agree on. */
export type Language = "TypeScript" | "Go";
export const LANGUAGES: readonly Language[] = ["TypeScript", "Go"];
const FENCES: ReadonlyMap<string, Language> = new Map([
  ["ts", "TypeScript"],
  ["go", "Go"],
]);
const KINDS = ["Bad", "Good", "Look-alike"] as const;

/** One case in one language: its files, and the places in them (`file:line`) that a rule must report. */
export type Case = {
  readonly title: string;
  readonly files: ReadonlyMap<string, string>;
  readonly bad: readonly string[];
  /** Why this kit answers something else today, when it does. */
  readonly differs: string | undefined;
};
export type Invariant = {
  readonly rules: ReadonlyMap<Language, string>;
  readonly cases: ReadonlyMap<Language, readonly Case[]>;
};

/** `<U+200B>` stands for that character, which nobody could see or review here. */
function unescapeCharacters(code: string): string {
  return code.replaceAll(/<U\+([0-9A-F]{4,6})>/g, (_, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );
}

function parseCase(section: string, language: Language): Case | undefined {
  const title = section.split("\n", 1)[0] ?? "";
  const files = new Map<string, string>();
  const bad: string[] = [];
  for (const [, fence = "", name, code = ""] of section.matchAll(
    /^```(\w+)(?: (\S+))?\n(.*?)^```$/gms,
  )) {
    if (FENCES.get(fence) !== language) continue;
    const file = name ?? `main.${fence}`;
    if (files.has(file)) throw new Error(`${title}: two ${language} files are named ${file}`);
    files.set(file, unescapeCharacters(code));
    for (const [index, line] of code.split("\n").entries()) {
      if (/\/\/ bad$/.test(line)) bad.push(`${file}:${String(index + 1)}`);
    }
  }
  if (!KINDS.some((kind) => title.startsWith(`${kind}: `)))
    throw new Error(`${title}: start it with ${KINDS.join(", ")}`);
  const differs = new RegExp(`^> \\*\\*${language} differs:\\*\\* (.+)$`, "m").exec(section)?.[1];
  const missing = new RegExp(`^> \\*\\*No ${language} case:\\*\\* (.+)$`, "m").test(section);
  if (files.size === 0) {
    if (!missing)
      throw new Error(
        `${title}: add a ${language} case, or a "No ${language} case" line with the reason`,
      );
    return undefined;
  }
  if (missing)
    throw new Error(`${title}: has a ${language} case, so drop its "No ${language} case" line`);
  if (differs !== undefined && bad.length > 1) {
    throw new Error(
      `${title}: a case with a known difference marks one line, so that it hides no other`,
    );
  }
  if (title.startsWith("Bad: ") !== bad.length > 0) {
    throw new Error(
      `${title}: mark each bad line of a Bad case, and of no other, with "// bad" (${language})`,
    );
  }
  return { title, files, bad, differs };
}

export function parseInvariant(text: string): Invariant {
  const [head = "", ...sections] = text.split(/^## /m);
  const rules = new Map<Language, string>();
  const cases = new Map<Language, readonly Case[]>();
  for (const language of LANGUAGES) {
    const rule = new RegExp(`\`([^\`]+)\` \\(${language}\\)`).exec(head)?.[1];
    if (rule === undefined) throw new Error(`Name the ${language} rule above the cases`);
    rules.set(language, rule);
    const parsed = sections
      .map((section) => parseCase(section.trimEnd(), language))
      .filter((one) => one !== undefined);
    for (const kind of KINDS) {
      if (!parsed.some(({ title }) => title.startsWith(`${kind}: `)))
        throw new Error(`Add a "${kind}: " case for ${language}`);
    }
    cases.set(language, parsed);
  }
  return { rules, cases };
}

/** What is wrong with a kit's answer, given the places it reported, or undefined when the answer is as written. */
export function problem({ bad, differs }: Case, reported: ReadonlySet<string>): string | undefined {
  const silent = bad.filter((place) => !reported.has(place));
  const extra = [...reported].filter((place) => !bad.includes(place));
  const agrees = silent.length === 0 && extra.length === 0;
  if (differs !== undefined) return agrees ? "agrees now, so drop its known difference" : undefined;
  if (agrees) return undefined;
  return [
    ...silent.map((place) => `doesn't report ${place}`),
    ...extra.map((place) => `reports ${place}`),
  ].join(", ");
}
