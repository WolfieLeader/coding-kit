// Copy-and-adapt ratcheting guard for the size of files and folders (`node scripts/code-shape.ts`).
//
// Design:
// - Warns on source files over 800 lines, fails over 1,500 lines (test files warn over 1,000). The
//   lines that Rust builds only for tests (`#[cfg(test)]`) don't count.
// - Warns on folders of more than 40 source files, fails over 60, and warns about `x.rs` beside two
//   or more `x_*.rs`, which want a folder `x/`. Tests don't count.
// - Existing exceptions in `scripts/file-size-exceptions.txt` and `scripts/folder-shape-exceptions.txt`
//   (`<path> <ceiling>`) ONLY ratchet downward unless `--allow-raise` is passed explicitly.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

export const FILE_WARN = 800;
export const FILE_FAIL = 1500;
export const TEST_WARN = 1000;
export const FOLDER_WARN = 40;
export const FOLDER_FAIL = 60;

const SOURCE_RE = /\.(?:[cm]?[jt]sx?|go|rs|py|swift|kts?|cs|blood)$/;
const SKIPPED_RE =
  /(?:^|\/)(?:node_modules|vendor|third_party|Pods|generated|__generated__|gen|fixtures?)\/|\.d\.[cm]?ts$|\.(?:generated|gen|g|pb|min)\.(?:[cm]?[jt]sx?|go|rs|py|swift|kts?|cs|blood)$|(?:\.Designer|ModelSnapshot)\.cs$/;
/** What a build writes, at the root or in a package. `src/out/` and `internal/build/` are source. */
const BUILT_RE =
  /^(?:(?:apps|packages|services|crates|libs|kits|examples|tools)\/(?:@[^/]+\/)?[^/]+\/)?(?:target|dist|build|out)\//;
const TEST_RE =
  /(?:^|\/)(?:tests?|benches|e2e|__tests__)\/|(?:^|\/)tests?\.(?:rs|go|blood)$|_test\.(?:go|py)$|_tests?\.(?:rs|blood)$|(?:^|\/)test_[^/]+\.py$|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|Tests?(?:\/.+)?\.(?:swift|kts?|cs)$/;
/** Each file here is a program or a step of its own, so no subfolder would bring them closer. */
const LOOSE_FOLDER_RE = /(?:^|\/)(?:examples|bin|[Mm]igrations?|(?:alembic|migrations)\/versions)\/$/;

export interface Offender {
  readonly path: string;
  readonly lines: number;
  readonly fails: boolean;
}

export interface ShapeReport {
  readonly sources: number;
  readonly files: readonly Offender[];
  readonly tests: readonly Offender[];
  readonly excepted: number;
}

export interface WideFolder {
  /** With a slash at its end, and `./` for the root. */
  readonly path: string;
  readonly files: number;
  readonly fails: boolean;
}

/** A file `x.rs` beside files `x_*.rs`. */
export interface FileFamily {
  readonly path: string;
  /** How many take its name, without itself. */
  readonly files: number;
}

export interface FolderReport {
  readonly folders: readonly WideFolder[];
  readonly families: readonly FileFamily[];
  readonly excepted: number;
}

export function isSourceFile(filePath: string): boolean {
  return SOURCE_RE.test(filePath) && !SKIPPED_RE.test(filePath) && !BUILT_RE.test(filePath);
}

export function isTestFile(filePath: string): boolean {
  return TEST_RE.test(filePath);
}

export function countLines(text: string): number {
  if (text.length === 0) return 0;
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

/** A raw string, a string, a character, or the start of a comment. A lifetime such as `'a` is none of them. */
const RUST_TEXT_RE =
  /(?<!\w)[bc]?r(#*)"[\s\S]*?"\1|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|'(?:\\u\{[^}]*\}|\\x..|\\.|[^\\'\n])'|\/\/.*|\/\*/gu;

/** Where a comment that starts at `start` ends. In Rust one can hold another. */
function commentEnd(source: string, start: number): number {
  let depth = 0;
  for (const { 0: mark, index } of source.slice(start).matchAll(/\/\*|\*\//g)) {
    depth += mark === "/*" ? 1 : -1;
    if (depth === 0) return start + index + 2;
  }
  return source.length;
}

/** Rust source with a space for each character of its strings and comments, so that every brace left is one. */
function withoutRustText(source: string): string {
  let out = "";
  let from = 0;
  RUST_TEXT_RE.lastIndex = 0;
  for (let match = RUST_TEXT_RE.exec(source); match !== null; match = RUST_TEXT_RE.exec(source)) {
    const end = match[0] === "/*" ? commentEnd(source, match.index) : RUST_TEXT_RE.lastIndex;
    out += source.slice(from, match.index) + source.slice(match.index, end).replaceAll(/[^\n]/g, " ");
    from = end;
    RUST_TEXT_RE.lastIndex = end;
  }
  return out + source.slice(from);
}

/** With the attributes after it. `any(test, …)` also builds without the tests, and `not(test)` only then. */
const CFG_TEST_RE = /#\[cfg\(\s*test\s*\)\]|#\[cfg\(\s*all\(\s*test\s*,[^\]]*\)\s*\)\]/g;
const ATTRIBUTES_RE = /(?:\s*#\[(?:[^[\]]|\[[^\]]*\])*\])*\s*/y;
/** What a comma doesn't end, as in `fn a<A, B>()`. It does end a field, an argument and an arm of a `match`. */
const RUST_ITEM_RE =
  /(?:pub\b\s*(?:\([^)]*\)\s*)?)?(?:async|const|enum|extern|fn|impl|let|macro_rules|mod|static|struct|trait|type|union|unsafe|use)\b(?!\s*:)/y;

/** Where the item, field or statement ends that the attributes from `start` on are about. */
function rustItemEnd(code: string, start: number): number {
  ATTRIBUTES_RE.lastIndex = start;
  ATTRIBUTES_RE.test(code);
  const from = ATTRIBUTES_RE.lastIndex;
  RUST_ITEM_RE.lastIndex = from;
  const isItem = RUST_ITEM_RE.test(code);
  let depth = 0;
  for (let i = from; i < code.length; i += 1) {
    const char = code.charAt(i);
    if (char === "(" || char === "[" || char === "{") {
      depth += 1;
    } else if (char === ")" || char === "]" || char === "}") {
      // The end of what it is in: the last field has no comma.
      if (depth === 0) return code.slice(0, i).trimEnd().length;
      depth -= 1;
      if (depth === 0 && char === "}") return i + 1;
    } else if (depth === 0 && (char === ";" || (char === "," && !isItem))) {
      return i + 1;
    }
  }
  return code.length;
}

/** The lines of a file, without those that Rust builds only for its tests. */
export function countCodeLines(filePath: string, text: string): number {
  if (!filePath.endsWith(".rs") || !text.includes("#[cfg(")) return countLines(text);
  const code = withoutRustText(text);
  let kept = "";
  let from = 0;
  for (const { index } of code.matchAll(CFG_TEST_RE)) {
    if (index < from) continue;
    kept += code.slice(from, code.lastIndexOf("\n", index) + 1);
    const lineEnd = code.indexOf("\n", rustItemEnd(code, index));
    from = lineEnd === -1 ? code.length : lineEnd + 1;
  }
  return countLines(kept + code.slice(from));
}

export function parseExceptions(text: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const raw of text.split("\n")) {
    const entry = (raw.split("#", 1)[0] ?? "").trim();
    // The number is the last word, since a path can have a space in it.
    const cut = entry.search(/\s\d+$/);
    const ceiling = Number(entry.slice(cut));
    if (cut > 0 && ceiling > 0) map.set(entry.slice(0, cut).trimEnd(), ceiling);
  }
  return map;
}

export function evaluateCodeShape(
  files: ReadonlyMap<string, string>,
  exceptions: ReadonlyMap<string, number> = new Map(),
): ShapeReport {
  let sources = 0;
  let excepted = 0;
  const sourceOffenders: Offender[] = [];
  const testOffenders: Offender[] = [];

  for (const [filePath, content] of files) {
    if (!isSourceFile(filePath)) continue;
    if (isTestFile(filePath)) {
      const lines = countLines(content);
      if (lines > TEST_WARN) {
        testOffenders.push({ path: filePath, lines, fails: false });
      }
      continue;
    }

    sources += 1;
    const lines = countCodeLines(filePath, content);
    if (lines > FILE_FAIL) {
      const ceiling = exceptions.get(filePath);
      if (ceiling !== undefined && lines <= ceiling) {
        excepted += 1;
      } else {
        sourceOffenders.push({ path: filePath, lines, fails: true });
      }
    } else if (lines > FILE_WARN) {
      sourceOffenders.push({ path: filePath, lines, fails: false });
    }
  }

  const bySize = (a: Offender, b: Offender): number => b.lines - a.lines || a.path.localeCompare(b.path);
  sourceOffenders.sort(bySize);
  testOffenders.sort(bySize);

  return { sources, files: sourceOffenders, tests: testOffenders, excepted };
}

/** How many of the files take the name of each `x.rs` that is among them: `x_*.rs`. */
function countFamilies(names: ReadonlySet<string>): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const name of names) {
    const extension = name.slice(name.lastIndexOf("."));
    // In Go a folder is a package, and `_linux.go` says where a file builds.
    if (extension === ".go") continue;
    for (let at = name.indexOf("_"); at !== -1; at = name.indexOf("_", at + 1)) {
      const head = name.slice(0, at) + extension;
      if (names.has(head)) counts.set(head, (counts.get(head) ?? 0) + 1);
    }
  }
  return counts;
}

/** Reads names only, so it takes the paths of a repository. */
export function evaluateFolderShape(
  files: Iterable<string>,
  exceptions: ReadonlyMap<string, number> = new Map(),
): FolderReport {
  const byFolder = new Map<string, Set<string>>();
  for (const file of files) {
    if (!isSourceFile(file) || isTestFile(file)) continue;
    const cut = file.lastIndexOf("/") + 1;
    const folder = file.slice(0, cut) || "./";
    if (LOOSE_FOLDER_RE.test(folder)) continue;
    const names = byFolder.get(folder) ?? new Set();
    byFolder.set(folder, names.add(file.slice(cut)));
  }

  let excepted = 0;
  const folders: WideFolder[] = [];
  const families: FileFamily[] = [];
  for (const [folder, names] of byFolder) {
    const fails = names.size > FOLDER_FAIL;
    if (fails && names.size <= (exceptions.get(folder) ?? 0)) excepted += 1;
    else if (names.size > FOLDER_WARN) folders.push({ path: folder, files: names.size, fails });
    for (const [head, count] of countFamilies(names)) {
      if (count > 1) families.push({ path: folder === "./" ? head : folder + head, files: count });
    }
  }

  const bySize = (a: FileFamily, b: FileFamily): number => b.files - a.files || a.path.localeCompare(b.path);
  return { folders: folders.toSorted(bySize), families: families.toSorted(bySize), excepted };
}

export function ratchetExceptions(
  currentViolations: ReadonlyMap<string, number>,
  existing: ReadonlyMap<string, number>,
  allowRaise: boolean,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const [filePath, count] of currentViolations) {
    const prev = existing.get(filePath);
    if (prev === undefined) {
      if (allowRaise) next.set(filePath, count);
    } else {
      next.set(filePath, allowRaise ? count : Math.min(prev, count));
    }
  }
  return next;
}

/** A file that is gone, and one below a folder that is a file now. */
const NO_FILE = new Set<unknown>(["ENOENT", "ENOTDIR"]);

/** The text of a file, or undefined when there is none. Asking first would leave a moment in which it can change. */
function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && NO_FILE.has(error.code)) return undefined;
    throw error;
  }
}

/** Writes the ceilings of what is over the limit now, and no list for a repository that needs none. */
function updateExceptions(
  excFile: string,
  header: string,
  violations: ReadonlyMap<string, number>,
  allowRaise: boolean,
): void {
  const before = readIfPresent(excFile);
  const next = ratchetExceptions(violations, parseExceptions(before ?? ""), allowRaise);
  if (before === undefined && next.size === 0) return;
  const lines = [
    `# ${header} Ceilings only ratchet down.`,
    ...[...next.entries()].toSorted(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${String(v)}`),
    "",
  ];
  writeFileSync(excFile, lines.join("\n"), "utf8");
  console.log(`wrote ${excFile} (${String(next.size)} entries)`);
}

function runCli(): void {
  const args = new Set(process.argv.slice(2));
  const update = args.has("--update-exceptions");
  const allowRaise = args.has("--allow-raise");
  const fileExceptions = "scripts/file-size-exceptions.txt";
  const folderExceptions = "scripts/folder-shape-exceptions.txt";

  const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (listed.status !== 0) {
    console.error("code-shape: git ls-files failed");
    process.exit(2);
  }

  const fileContents = new Map<string, string>();
  for (const rel of listed.stdout.split("\0")) {
    if (!rel || !isSourceFile(rel)) continue;
    const text = readIfPresent(rel);
    if (text !== undefined) fileContents.set(rel, text);
  }

  if (update) {
    const failing = evaluateCodeShape(fileContents).files.filter(({ fails }) => fails);
    updateExceptions(
      fileExceptions,
      `<path> <ceiling>: non-test line ceilings above ${String(FILE_FAIL)}.`,
      new Map(failing.map(({ path, lines }) => [path, lines])),
      allowRaise,
    );
    const tooWide = evaluateFolderShape(fileContents.keys()).folders.filter(({ fails }) => fails);
    updateExceptions(
      folderExceptions,
      `<folder>/ <ceiling>: ceilings above ${String(FOLDER_FAIL)} non-test source files in one folder.`,
      new Map(tooWide.map(({ path, files }) => [path, files])),
      allowRaise,
    );
    return;
  }

  const exceptions = (file: string): Map<string, number> => parseExceptions(readIfPresent(file) ?? "");
  const report = evaluateCodeShape(fileContents, exceptions(fileExceptions));
  const shape = evaluateFolderShape(fileContents.keys(), exceptions(folderExceptions));
  const print = (mark: string, count: number, unit: string, what: string): void => {
    console.log(`${mark}  ${String(count).padStart(5)} ${unit}  ${what}`);
  };
  for (const { fails, lines, path } of report.files) print(fails ? "FAIL" : "WARN", lines, "lines", path);
  for (const { lines, path } of report.tests) print("WARN", lines, "lines", `${path} (test)`);
  for (const { fails, files, path } of shape.folders) {
    print(fails ? "FAIL" : "WARN", files, "files", `${path} (group them in subfolders)`);
  }
  for (const { files, path } of shape.families) {
    const stem = path.slice(0, path.lastIndexOf("."));
    print("WARN", files, "files", `${stem}_*${path.slice(stem.length)} beside ${path} (move them into ${stem}/)`);
  }
  if ([...report.files, ...shape.folders].some(({ fails }) => fails)) {
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
