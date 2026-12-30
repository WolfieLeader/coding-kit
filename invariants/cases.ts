/** Reads an invariant's file: the rule in plain words, and the cases that every kit must agree on. */
export type Language = "TypeScript" | "Go" | "Python" | "Blood" | "Rust";
export const LANGUAGES: readonly Language[] = ["TypeScript", "Go", "Python", "Blood", "Rust"];
const FENCES: ReadonlyMap<string, Language> = new Map([
  ["ts", "TypeScript"],
  ["go", "Go"],
  ["py", "Python"],
  ["blood", "Blood"],
  ["rs", "Rust"],
]);
const KINDS = ["Bad", "Good", "Look-alike"] as const;

/** One case in one language: its files, and the places in them (`file:line`) that matter. */
export type Case = {
  readonly title: string;
  readonly files: ReadonlyMap<string, string>;
  /** The lines marked `// bad`, or `# bad` in Python: what a rule must report. */
  readonly bad: readonly string[];
  /** What this kit reports today: `bad`, or something else in a case with a known difference. */
  readonly expected: readonly string[];
};
export type Invariant = {
  /** The rules that check it in each language: none when nothing does yet, and no entry when the file has no cases for it. */
  readonly rules: ReadonlyMap<Language, readonly string[]>;
  readonly cases: ReadonlyMap<Language, readonly Case[]>;
};

/** `<U+200B>` stands for that character, which nobody could see or review here. */
function unescapeCharacters(code: string): string {
  return code.replaceAll(/<U\+([0-9A-F]{4,6})>/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

/** Throws on a code block that no kit would run, because of a typo in its first line. */
function checkFences(title: string, section: string): void {
  const fences = section.match(/^[ \t]*(?:```|~~~).*$/gm) ?? [];
  for (const [index, fence] of fences.entries()) {
    const isValid = index % 2 === 0 ? /^```(?:ts|go|py|blood|rs)(?: \S+)?$/.test(fence) : fence === "```";
    if (!isValid) throw new Error(`${title}: not the start or end of a ts, go, py, blood or rs block: ${fence}`);
  }
  if (fences.length % 2 === 1) throw new Error(`${title}: a code block has no end`);
}

/** What starts a comment in a language. */
const commentOf = (language: Language): string => (language === "Python" ? "#" : "//");

/** The places of the lines that end in the comment `<mark>`, such as `// bad`. */
function marked(files: ReadonlyMap<string, string>, mark: string): string[] {
  return [...files].flatMap(([file, code]) =>
    code.split("\n").flatMap((line, index) => (line.endsWith(mark) ? [`${file}:${String(index + 1)}`] : [])),
  );
}

/** The part of a file's name that decides whether a rule reads it: `.test.ts`, `_test.go`, `_tests.blood`, `test_.py`. */
function ending(file: string): string {
  if (/(?:^|\/)test_[^/]*\.py$/.test(file)) return "test_.py";
  return /(?:_test|_tests(?=\.blood$))?\..+$/.exec(file)?.[0] ?? file;
}

function parseCase(section: string, language: Language): Case | undefined {
  const title = section.split("\n", 1)[0] ?? "";
  const files = new Map<string, string>();
  checkFences(title, section);
  for (const [, fence = "", name, code = ""] of section.matchAll(/^```(\w+)(?: (\S+))?\n(.*?)^```$/gms)) {
    if (FENCES.get(fence) !== language) continue;
    const file = name ?? `main.${fence}`;
    if (files.has(file)) throw new Error(`${title}: two ${language} files are named ${file}`);
    files.set(file, unescapeCharacters(code));
  }
  if (!KINDS.some((kind) => title.startsWith(`${kind}: `)))
    throw new Error(`${title}: start it with ${KINDS.join(", ")}`);
  const differs = new RegExp(`^> \\*\\*${language} differs:\\*\\* .+$`, "m").test(section);
  const missing = new RegExp(`^> \\*\\*No ${language} case:\\*\\* (.+)$`, "m").test(section);
  if (files.size === 0) {
    if (!missing) throw new Error(`${title}: add a ${language} case, or a "No ${language} case" line with the reason`);
    return undefined;
  }
  if (missing) throw new Error(`${title}: has a ${language} case, so drop its "No ${language} case" line`);
  const comment = commentOf(language);
  const bad = marked(files, `${comment} bad`);
  const reported = marked(files, `${comment} reported`);
  if (title.startsWith("Bad: ") !== bad.length > 0) {
    throw new Error(`${title}: mark each bad line of a Bad case, and of no other, with "${comment} bad" (${language})`);
  }
  if (reported.length > 0 ? bad.length > 0 || !differs : differs && bad.length === 0) {
    throw new Error(
      `${title}: a kit differs when it is silent on a Bad case, or reports a line of another case, marked "${comment} reported" (${language})`,
    );
  }
  return { title, files, bad, expected: differs ? reported : bad };
}

/** The rules named for a language above the cases, such as "`G204` or `G702` (Go)" and "nothing yet (Go)". */
function namedRules(head: string, language: Language): readonly string[] | undefined {
  const named = new RegExp(`((?:\`[^\`]+\`(?:, | or )?)+|nothing yet) \\(${language}\\)`).exec(head)?.[1];
  const isLeftOut = new RegExp(`^> \\*\\*No ${language} case:\\*\\* .+$`, "m").test(head);
  if ((named === undefined) !== isLeftOut)
    throw new Error(
      `Above the cases, name the ${language} rule, or write "nothing yet (${language})" or a "No ${language} case" line with the reason`,
    );
  return named === undefined ? undefined : [...named.matchAll(/`([^`]+)`/g)].map(([, name = ""]) => name);
}

export function parseInvariant(text: string): Invariant {
  const [head = "", ...sections] = text.split(/^## /m);
  const rules = new Map<Language, readonly string[]>();
  const cases = new Map<Language, readonly Case[]>();
  for (const language of LANGUAGES) {
    const named = namedRules(head, language);
    if (named === undefined) continue;
    rules.set(language, named);
    const parsed = sections.map((section) => parseCase(section.trimEnd(), language)).filter((one) => one !== undefined);
    for (const kind of KINDS) {
      if (!parsed.some(({ title }) => title.startsWith(`${kind}: `)))
        throw new Error(`Add a "${kind}: " case for ${language}`);
    }
    // A rule that doesn't read a file is silent on it, and that would look like the right answer.
    const read = new Set(parsed.flatMap(({ bad }) => bad.map((place) => ending(place.split(":", 1)[0] ?? ""))));
    for (const { title, files } of parsed) {
      if (![...files.keys()].some((file) => read.has(ending(file))))
        throw new Error(`${title}: name a ${language} file like one in a Bad case: ${[...read].join(", ")}`);
    }
    cases.set(language, parsed);
  }
  return { rules, cases };
}

/** What is wrong with a kit's answer, given the places it reported, or undefined when the answer is as written. */
export function problem({ bad, expected }: Case, reported: ReadonlySet<string>): string | undefined {
  const silent = expected.filter((place) => !reported.has(place));
  const extra = [...reported].filter((place) => !expected.includes(place));
  if (silent.length === 0 && extra.length === 0) return undefined;
  if (expected !== bad && bad.length === reported.size && bad.every((place) => reported.has(place)))
    return "agrees now, so drop its known difference";
  return [...silent.map((place) => `doesn't report ${place}`), ...extra.map((place) => `reports ${place}`)].join(", ");
}

/** An unrelated report elsewhere in the file does not close a gap. */
export function gapProblem({ bad }: Case, place: string, rule: string): string | undefined {
  return bad.includes(place) ? `${rule} reports ${place}, so replace "nothing yet"` : undefined;
}
