import { execFileSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

/**
 * Trojan Source (CVE-2021-42574) BiDi controls, zero-width formatting characters, invisible Hangul
 * fillers and the rest of Unicode's Default_Ignorable_Code_Point (what a program shows as nothing),
 * Unicode Tag block characters (U+E0000..U+E007F), 2+ Variation Selectors with nothing visible
 * between, a NUL byte, and U+2028 and U+2029, where JavaScript ends a line and an editor doesn't.
 *
 * Allows what a text needs: a UTF-8 BOM at byte 0, a single Variation Selector (U+FE00..U+FE0F or IVS), one
 * of Mongolian's own after a Mongolian letter, and what `isNeeded` and `withoutNeeded` say below.
 */
const INVISIBLE_CHAR_RE =
  /\0|\u034F|\u17B4|\u17B5|[\u2028\u2029]|(?<![\p{L}&&\p{sc=Mong}])[\u180B-\u180D\u180F]+|[\u180B-\u180D\u180F]{2,}|[\u200C\u200D]+|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB]|[\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E00FF}\u{E01F0}-\u{E0FFF}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}](?:[\u200C\u200D]*[\uFE00-\uFE0F\u{E0100}-\u{E01EF}])+[\u200C\u200D]*/gv;

const EMOJI_BEFORE_RE = /\p{Extended_Pictographic}\p{Emoji_Modifier}?\uFE0F?$/v;
const EMOJI_AFTER_RE = /^\p{Extended_Pictographic}/v;
/** A letter of a script whose letters can join, such as Arabic and Hindi, and the marks on it. */
const JOINING = String.raw`[\p{L}--[\p{sc=Latn}\p{sc=Grek}\p{sc=Cyrl}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]]\p{M}*`;
const JOINING_BEFORE_RE = new RegExp(`${JOINING}$`, "v");
const JOINING_AFTER_RE = new RegExp(`^${JOINING}`, "v");

/** Whether a joiner (U+200D) or a non-joiner (U+200C) changes what a reader sees. Anywhere else it only hides. */
function isNeeded(text: string, index: number, run: string): boolean {
  if (run.length > 1) return false;
  const before = text.slice(Math.max(0, index - 8), index);
  const after = text.slice(index + 1, index + 3);
  if (run === "\u200D" && EMOJI_BEFORE_RE.test(before) && EMOJI_AFTER_RE.test(after)) return true;
  // A letter keeps its joined form before U+200D and its own before U+200C, also at the end of a word.
  if (JOINING_BEFORE_RE.test(before)) return true;
  return JOINING_AFTER_RE.test(after) && /[\p{L}\p{M}\p{N}_]$/v.test(before);
}

/** The flags of England, Scotland and Wales: a black flag, `gbeng`, `gbsct` or `gbwls` in tag letters, and an end. */
const REGION_FLAG_RE =
  /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;
/** U+200B says where a line may break in these scripts, which put no space between words. */
const LINE_BREAK_RE =
  /(?<=[\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}])\u200B(?=[\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}])/gv;
const STRING_RE = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\\n])*`/g;
const RIGHT_TO_LEFT_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
/** A comment's mark, but not the `//` of a web address. Moving one on screen hides what runs. */
const COMMENT_MARK_RE = /\/\*|--|(?<!:)\/\//;
/** One pair of direction isolates, with none inside. */
const ISOLATE_RE = /[\u2066-\u2068]([^\u2066-\u2069\n]*)\u2069/g;

/** A string without the direction isolates that a translation needs: around right-to-left letters or a placeholder. */
function withoutIsolates(string: string): string {
  const hasCode = string.startsWith("`") && string.includes("${");
  const hasRightToLeft = RIGHT_TO_LEFT_RE.test(string);
  return string.replaceAll(ISOLATE_RE, (pair, isolated: string) => {
    const rightToLeft = RIGHT_TO_LEFT_RE.test(isolated);
    if (!hasRightToLeft && !/\{[^{}]*\}/.test(isolated)) return pair;
    // Read right to left, by request or by its first letter, a template's code would change places.
    const isSafe = pair.startsWith("\u2067")
      ? rightToLeft && !hasCode
      : pair.startsWith("\u2066") || !(rightToLeft && hasCode);
    return isSafe ? ` ${isolated} ` : pair;
  });
}

/**
 * The text with a space for each hidden character that a flag, a line or a translation needs, so that every other one
 * keeps its place. `coding-kit/no-invisible-characters` allows the same ones.
 */
function withoutNeeded(text: string): string {
  const plain = text.replaceAll(REGION_FLAG_RE, (flag) => " ".repeat(flag.length)).replaceAll(LINE_BREAK_RE, " ");
  if (!plain.includes("\u2069")) return plain;
  return plain
    .split("\n")
    .map((line) =>
      line.includes("\u2069") && !COMMENT_MARK_RE.test(line) ? line.replaceAll(STRING_RE, withoutIsolates) : line,
    )
    .join("\n");
}

/**
 * In the name of a file, all of these are flagged, also one variation selector: two names that look the same are two
 * files. A joiner may stand where a script or an emoji needs one, between two characters that are neither ASCII nor Latin.
 */
const HIDDEN_IN_NAME_RE =
  /(?<![^\p{ASCII}\p{Script=Latin}\p{Default_Ignorable_Code_Point}])[\u200C\u200D]|[\u200C\u200D](?![^\p{ASCII}\p{Script=Latin}\p{Default_Ignorable_Code_Point}])|(?![\u200C\u200D])[\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu;

/**
 * Letters that a reader takes for Latin ones: Cyrillic `а`, Greek `Ο`. `β`, `γ`, `κ`, `λ` and `Δ` look like themselves,
 * and people write them in `TGFβ.md`.
 */
const LOOKALIKE_RE =
  /[\p{L}&&[\p{sc=Armn}\p{sc=Cher}\p{sc=Copt}АВЕЅІЈКМНОРСТУХҮԌԚԜаеорсухѕіјһԁԛԝӏΑΒΕΖΗΙΚΜΝΟΡΤΥΧινορυϲϳ]]/gv;
/**
 * Letters of one such script with a Latin one beside them. In `ОтчетReport` a reader sees two words: `ч` is no Latin
 * letter. In `userА` nobody sees a second script.
 */
const OTHER_SCRIPT_RE = /[[\p{sc=Cyrl}\p{sc=Grek}\p{sc=Armn}\p{sc=Cher}\p{sc=Copt}]&&\p{L}]+/gv;

export interface UnicodeFinding {
  /** With `<U+200D>` for a hidden character in its name, so that a reader sees it. */
  readonly file: string;
  /** 0 for the name of the file. */
  readonly line: number;
  readonly column: number;
  readonly codePoint: string;
  /** Set for a letter of another script in an English word of the file's name. A reader sees it, and takes it for another. */
  readonly isLookalike?: true;
}

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** These are text whatever they hold, as is a `Dockerfile`. Git shows one with a NUL byte as binary, with no diff. */
const TEXT_FILE_RE =
  /(?:\.(?:[cm]?[jt]sx?|svelte|vue|astro|jsonc?|ya?ml|toml|xml|svg|mdx?|txt|html?|s?css|go|mod|py|rs|rb|java|kts?|swift|php|c|cc|cpp|h|sh|bash|zsh|fish|ps1|bat|sql|graphql|proto|tf|hcl|blood|tsv|csv|ini|cfg|conf|env|properties|lock)|file|(?:^|\/)(?:\.(?:git(?:attributes|ignore|modules)|npmrc|editorconfig|env(?:\.[^/]+)?|[a-z]+ignore)|CODEOWNERS|LICENSE))$/i;

function isBinary(file: string, buf: Buffer): boolean {
  return !TEXT_FILE_RE.test(file) && !buf.subarray(0, 2).equals(Buffer.from("#!")) && buf.subarray(0, 8192).includes(0);
}

export function scanTextForInvisibleChars(file: string, source: string): readonly UnicodeFinding[] {
  const findings: UnicodeFinding[] = [];
  const text = withoutNeeded(source);

  let line = 1;
  let lineStart = 0;
  let cursor = 0;

  for (const { 0: ch, index: offset } of text.matchAll(INVISIBLE_CHAR_RE)) {
    if (offset === 0 && ch === "\uFEFF") continue;
    if (/^[\u200C\u200D]/.test(ch) && isNeeded(text, offset, ch)) continue;
    while (cursor < offset) {
      if (text.charCodeAt(cursor) === 10) {
        line += 1;
        lineStart = cursor + 1;
      }
      cursor += 1;
    }
    findings.push({ file, line, column: offset - lineStart + 1, codePoint: formatCodePoint(ch) });
  }

  return findings;
}

function scanName(name: string): readonly UnicodeFinding[] {
  const lookalikes = [...name.matchAll(OTHER_SCRIPT_RE)].flatMap(({ 0: word, index }) => {
    const isBeside =
      /\p{sc=Latn}\p{M}*$/v.test(name.slice(0, index)) || /^\p{sc=Latn}/v.test(name.slice(index + word.length));
    const found = isBeside ? [...word.matchAll(LOOKALIKE_RE)] : [];
    if (found.map(([letter]) => letter).join("") !== word) return [];
    return found.map((match) => ({ ch: match[0], at: index + match.index, isLookalike: true as const }));
  });
  const hidden = [...name.matchAll(HIDDEN_IN_NAME_RE)].map((match) => ({
    ch: match[0],
    at: match.index,
    isLookalike: false as const,
  }));
  const found = [...hidden, ...lookalikes].toSorted((a, b) => a.at - b.at);
  const file = found.reduceRight(
    (text, { ch, at }) => `${text.slice(0, at)}<${formatCodePoint(ch)}>${text.slice(at + ch.length)}`,
    name,
  );
  return found.map(({ ch, at, isLookalike }) => ({
    file,
    line: 0,
    column: at + 1,
    codePoint: formatCodePoint(ch),
    ...(isLookalike ? { isLookalike } : {}),
  }));
}

function matchesIgnorePrefix(rel: string, prefix: string): boolean {
  return `${rel}/`.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
}

/** A file that is gone, one below what is no folder, and a link that leads back to itself. */
const NO_FILE = new Set<unknown>(["ENOENT", "ENOTDIR", "ELOOP"]);

/** Whether something has this name: a file, a folder, or a link wherever it leads. */
function isThere(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && NO_FILE.has(error.code)) return false;
    throw error;
  }
}

/**
 * What the file holds, or undefined for a folder, a pipe or a file that is gone. It asks and reads through one handle,
 * because the path can lead to another file a moment later. `O_NONBLOCK` opens a pipe at once, and is 0 on Windows.
 */
function readRegularFile(path: string): Buffer | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    if (error instanceof Error && "code" in error && NO_FILE.has(error.code)) return undefined;
    // A file that is there and can't be read must not pass as a clean one.
    throw error;
  }
  try {
    return fstatSync(fd).isFile() ? readFileSync(fd) : undefined;
  } finally {
    closeSync(fd);
  }
}

export function scanFilesForInvisibleChars(
  rootDir: string,
  relFiles: readonly string[],
  ignorePrefixes: readonly string[] = [],
): readonly UnicodeFinding[] {
  const findings: UnicodeFinding[] = [];
  for (const rel of relFiles) {
    if (ignorePrefixes.some((prefix) => matchesIgnorePrefix(rel, prefix))) {
      continue;
    }
    const path = resolve(rootDir, rel);
    if (isThere(path)) findings.push(...scanName(rel));
    const buf = readRegularFile(path);
    if (buf === undefined || isBinary(rel, buf)) continue;

    const text = buf.toString("utf8");
    findings.push(...scanTextForInvisibleChars(rel, text));
  }
  return findings;
}

function listTrackedFiles(rootDir: string): readonly string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return out.split("\0").filter((entry) => entry.length > 0);
}

/** Refuses what would check nothing and pass: an option it doesn't know, and a name that is no file. */
function parseCli(args: readonly string[]): { readonly ignore: readonly string[]; readonly files: readonly string[] } {
  try {
    const { values, positionals: files } = parseArgs({
      args: [...args],
      options: { ignore: { type: "string", multiple: true } },
      allowPositionals: true,
    });
    const missing = files.filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile() !== true);
    if (missing.length > 0) throw new Error(`no such file: ${missing.join(", ")}`);
    return { ignore: values.ignore ?? [], files };
  } catch (error) {
    console.error(`check-unicode: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}

function runCli(): void {
  const { ignore, files } = parseCli(process.argv.slice(2));
  const rootDir = process.cwd();
  const targets = files.length > 0 ? files : listTrackedFiles(rootDir);
  const findings = scanFilesForInvisibleChars(rootDir, targets, ignore);

  if (findings.length > 0) {
    for (const f of findings) {
      const what = `hidden Unicode character ${f.codePoint}`;
      if (f.isLookalike === true) {
        console.error(`${f.file}: ${f.codePoint} is a letter of another script in an English word of the file's name`);
        continue;
      }
      console.error(
        f.line === 0
          ? `${f.file}: ${what} in the file's name`
          : `${f.file}:${String(f.line)}:${String(f.column)}: ${what}`,
      );
    }
    console.error(`Found ${String(findings.length)} hidden or misleading Unicode character(s).`);
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
