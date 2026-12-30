// Copy-and-adapt ratcheting file-size guard (`node scripts/code-shape.ts`).
//
// Design:
// - Warns on source files over 800 lines, fails over 1,500 lines (test files warn over 1,000).
// - Existing exceptions in `scripts/file-size-exceptions.txt` (`<path> <ceiling>`) ONLY ratchet
//   downward unless `--allow-raise` is passed explicitly.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

export const FILE_WARN = 800;
export const FILE_FAIL = 1500;
export const TEST_WARN = 1000;

const SOURCE_RE = /\.(?:[cm]?[jt]sx?|go|rs|py)$/;
const SKIPPED_RE =
  /(?:^|\/)(?:node_modules|vendor|third_party|generated|__generated__|gen|fixtures?)\/|\.d\.[cm]?ts$|\.(?:generated|gen|g|pb|min)\.(?:[cm]?[jt]sx?|go|rs|py)$/;
/** What a build writes, at the root or in a package. `src/out/` and `internal/build/` are source. */
const BUILT_RE =
  /^(?:(?:apps|packages|services|crates|libs|kits|examples|tools)\/(?:@[^/]+\/)?[^/]+\/)?(?:target|dist|build|out)\//;
const TEST_RE =
  /(?:^|\/)(?:tests?|benches|e2e|__tests__)\/|(?:^|\/)tests?\.(?:rs|go)$|_test\.(?:go|rs|py)$|(?:^|\/)test_[^/]+\.py$|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;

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

export function parseExceptions(text: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const raw of text.split("\n")) {
    const cleaned = (raw.split("#", 1)[0] ?? "").trim();
    if (!cleaned) continue;
    const parts = cleaned.split(/\s+/);
    const file = parts[0];
    const ceiling = Number.parseInt(parts[1] ?? "", 10);
    if (file && Number.isFinite(ceiling) && ceiling > 0) {
      map.set(file, ceiling);
    }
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
    const lines = countLines(content);
    if (isTestFile(filePath)) {
      if (lines > TEST_WARN) {
        testOffenders.push({ path: filePath, lines, fails: false });
      }
      continue;
    }

    sources += 1;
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

function runCli(): void {
  const args = new Set(process.argv.slice(2));
  const update = args.has("--update-exceptions");
  const allowRaise = args.has("--allow-raise");
  const excFile = "scripts/file-size-exceptions.txt";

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

  const existing = parseExceptions(readIfPresent(excFile) ?? "");

  if (update) {
    const violations = new Map<string, number>();
    for (const [rel, content] of fileContents) {
      if (isTestFile(rel)) continue;
      const lines = countLines(content);
      if (lines > FILE_FAIL) violations.set(rel, lines);
    }
    const next = ratchetExceptions(violations, existing, allowRaise);
    const lines = [
      `# <path> <ceiling>: non-test line ceilings above ${String(FILE_FAIL)}. Ceilings only ratchet down.`,
      ...[...next.entries()].toSorted(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${String(v)}`),
      "",
    ];
    writeFileSync(excFile, lines.join("\n"), "utf8");
    console.log(`wrote ${excFile} (${String(next.size)} entries)`);
    return;
  }

  const report = evaluateCodeShape(fileContents, existing);
  const hardFails = report.files.filter((f) => f.fails);
  for (const offender of report.files) {
    const mark = offender.fails ? "FAIL" : "WARN";
    console.log(`${mark}  ${String(offender.lines).padStart(5)} lines  ${offender.path}`);
  }
  for (const offender of report.tests) {
    console.log(`WARN  ${String(offender.lines).padStart(5)} lines  ${offender.path} (test)`);
  }
  if (hardFails.length > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
