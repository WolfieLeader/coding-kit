import { execFileSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

/**
 * Trojan Source (CVE-2021-42574) BiDi controls, zero-width formatting characters, invisible Hangul
 * fillers and the rest of Unicode's Default_Ignorable_Code_Point (what a program shows as nothing),
 * Unicode Tag block characters (U+E0000..U+E007F), 2+ Variation Selectors with nothing visible
 * between, and a NUL byte. Mongolian's own selectors stay out: its text needs them.
 * Allows UTF-8 BOM at byte 0, a single Variation Selector (U+FE00..U+FE0F or IVS), and ZWJ (U+200D)
 * or ZWNJ (U+200C) where a script or an emoji needs one: not between two English letters, nor four in a row.
 */
export const INVISIBLE_CHAR_RE =
  /\0|\u034F|\u17B4|\u17B5|(?<=\w)[\u200C\u200D]+(?=\w)|[\u200C\u200D]{4,}|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB]|[\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E00FF}\u{E01F0}-\u{E0FFF}]|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}](?:[\u200C\u200D]*[\uFE00-\uFE0F\u{E0100}-\u{E01EF}])+/gu;

/**
 * In the name of a file, all of these are flagged, also one variation selector: two names that look the same are two
 * files. A joiner may stand where a script or an emoji needs one, between two characters that are neither ASCII nor Latin.
 */
const HIDDEN_IN_NAME_RE =
  /(?<![^\p{ASCII}\p{Script=Latin}\p{Default_Ignorable_Code_Point}])[\u200C\u200D]|[\u200C\u200D](?![^\p{ASCII}\p{Script=Latin}\p{Default_Ignorable_Code_Point}])|(?![\u200C\u200D])[\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu;

export interface UnicodeFinding {
  /** With `<U+200D>` for a hidden character in its name, so that a reader sees it. */
  readonly file: string;
  /** 0 for the name of the file. */
  readonly line: number;
  readonly column: number;
  readonly codePoint: string;
}

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** These are text whatever they hold, as is a `Dockerfile`. Git shows one with a NUL byte as binary, with no diff. */
const TEXT_FILE_RE =
  /(?:\.(?:[cm]?[jt]sx?|svelte|vue|astro|jsonc?|ya?ml|toml|xml|svg|mdx?|txt|html?|s?css|go|mod|py|rs|rb|java|kts?|swift|php|c|cc|cpp|h|sh|sql|graphql|proto|tf|hcl|blood)|file)$/i;

function isBinary(file: string, buf: Buffer): boolean {
  return !TEXT_FILE_RE.test(file) && !buf.subarray(0, 2).equals(Buffer.from("#!")) && buf.subarray(0, 8192).includes(0);
}

export function scanTextForInvisibleChars(file: string, text: string): readonly UnicodeFinding[] {
  const findings: UnicodeFinding[] = [];
  INVISIBLE_CHAR_RE.lastIndex = 0;

  let line = 1;
  let lineStart = 0;
  let cursor = 0;

  let match = INVISIBLE_CHAR_RE.exec(text);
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
      findings.push({
        file,
        line,
        column: offset - lineStart + 1,
        codePoint: formatCodePoint(ch),
      });
    }
    match = INVISIBLE_CHAR_RE.exec(text);
  }

  return findings;
}

function scanName(name: string): readonly UnicodeFinding[] {
  const file = name.replaceAll(HIDDEN_IN_NAME_RE, (ch) => `<${formatCodePoint(ch)}>`);
  return [...name.matchAll(HIDDEN_IN_NAME_RE)].map((match) => ({
    file,
    line: 0,
    column: match.index + 1,
    codePoint: formatCodePoint(match[0]),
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
      console.error(
        f.line === 0
          ? `${f.file}: ${what} in the file's name`
          : `${f.file}:${String(f.line)}:${String(f.column)}: ${what}`,
      );
    }
    console.error(`Found ${String(findings.length)} hidden Unicode character(s).`);
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
