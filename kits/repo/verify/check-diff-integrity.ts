import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export type DiffIntegrityFinding = {
  readonly kind: "deleted-test" | "skipped-test" | "weakened-config" | "deleted-assertions";
  readonly file: string;
  readonly detail: string;
};

const TEST_FILE_RE = /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec)\.[cm]?[tj]sx?|[^/]+_test\.go)$/;

const PROTECTED_CONFIG_RE =
  /(?:^|\/)(?:tsconfig(?:\.[^/]+)?\.json|oxlint\.config\.[cm]?[tj]s|\.oxlintrc\.json|eslint\.config\.[cm]?[tj]s|biome\.jsonc?|\.golangci\.ya?ml|stylelint\.config\.[cm]?[tj]s|\.htmlvalidate\.json|vitest\.config\.[cm]?[tj]s|playwright\.config\.[cm]?[tj]s|package\.json)$/;

const ADDED_SKIP_OR_ONLY_RE =
  /\b(?:it|test|describe|suite)(?:\.(?:concurrent|sequential|each))?\.(?:skip|only|todo|fails|fixme|skipIf|runIf)(?:\.each)?\s*(?:\(|$)|\b(?:it|test|describe|suite)\.(?:skip|only|todo|fails|fixme)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|\b(?:it|test|describe)\s*\([^,\n]+,\s*\{\s*[^}]*\b(?:skip|todo)\s*:\s*true\b|\bt\.Skip(?:f|Now)?\s*\(/;

const ADDED_BUILD_IGNORE_RE = /^\/\/\s*(?:go:build\s+ignore|\+build\s+ignore)\b/;
const ADDED_TS_SUPPRESS_RE = /\/\/\s*@ts-(?:expect-error|ignore|nocheck)\b/;
const ADDED_WEAK_RUNNER_RE = /--passWithNoTests\b|\bpassWithNoTests\s*:\s*true\b|\bretr(?:y|ies)\s*:\s*[1-9]\d*\b/;
const WEAK_MATCHER_RE = /\.(?:toBeTruthy|toBeDefined)\s*\(\s*\)/;
const STRONG_MATCHER_RE = /\.(?:toBe|toEqual|toStrictEqual|toMatchObject)\s*\(/;

const STRICT_TSCONFIG_KEYS = [
  "strict",
  "strictNullChecks",
  "noImplicitAny",
  "strictFunctionTypes",
  "strictBindCallApply",
  "strictPropertyInitialization",
  "useUnknownInCatchVariables",
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noImplicitReturns",
  "noFallthroughCasesInSwitch",
  "noImplicitOverride",
  "erasableSyntaxOnly",
  "verbatimModuleSyntax",
];

const STRICT_TSCONFIG_KEY_PATTERN = STRICT_TSCONFIG_KEYS.join("|");

const JS_LINT_CONFIG_RE = /(?:oxlint\.config\.[cm]?[tj]s|\.oxlintrc\.json|eslint\.config\.[cm]?[tj]s|biome\.jsonc?)$/;

const WEAKENED_UNQUOTED_LINT_KEY_RE =
  /(?:^\s*|rules\s*:\s*\{\s*)(?!(?:max|min|ignore|tab|indent|code|count|limit|size|depth|length|threshold)[A-Za-z0-9_]*\s*:\s*[01]\b)[A-Za-z_][A-Za-z0-9_-]*\s*:\s*(?:["'](?:off|warn|allow)["']|\[\s*["'](?:off|warn|allow)["']|\[\s*[01]\b|[01]\b(?:\s*(?:,|$)))/;

const WEAKENED_ADDED_CONFIG_RE = new RegExp(
  `["']?(?:${STRICT_TSCONFIG_KEY_PATTERN})["']?\\s*:\\s*false\\b|` +
    `["'][^"'\\n]+["']\\s*:\\s*(?:["'](?:off|warn|allow)["']|\\[\\s*["'](?:off|warn|allow)["']|\\[\\s*[01]\\b|[01]\\b(?:\\s*(?:[,}]|$)))|` +
    `["']?ignorePatterns["']?\\s*:`,
);

const COVERAGE_THRESHOLD_RE = /["']?(lines|branches|functions|statements)["']?\s*:\s*(\d+(?:\.\d+)?)/;

const WEAKENED_REMOVED_CONFIG_RE = new RegExp(
  `["']?(?:${STRICT_TSCONFIG_KEY_PATTERN})["']?\\s*:\\s*true\\b|` +
    `["'][^"'\\n]+["']\\s*:\\s*(?:["'](?:error|deny)["']|\\[\\s*["'](?:error|deny)["']|\\[\\s*2\\b)`,
);

const ASSERTION_CALL_RE = /\b(?:expect|assert\w*)\s*\(/g;

function parseDiffPath(headerLine: string): string {
  const quoted = /^diff --git "a\/(.+?)" "b\/(.+)"$/.exec(headerLine);
  if (quoted?.[2] !== undefined) return quoted[2];
  const plain = /^diff --git a\/(.+?) b\/(.+)$/.exec(headerLine);
  return plain?.[2] ?? "";
}

/** Strip comments on a single diff line while preserving quoted string literals (e.g. `https://`). */
function stripInlineComments(line: string): string {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
    return "";
  }
  let out = "";
  let quote: string | undefined;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? "";
    const next = line[i + 1] ?? "";
    if (quote !== undefined) {
      out += ch;
      if (ch === "\\" && i + 1 < line.length) {
        out += next;
        i += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      break;
    }
    if (ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function countAssertions(line: string): number {
  const code = stripInlineComments(line);
  if (code.length === 0) return 0;
  return code.match(ASSERTION_CALL_RE)?.length ?? 0;
}

/**
 * Compare parsed JSON config objects (such as `tsconfig.json` or `.oxlintrc.json`) to detect
 * structural weakening even when lines are reformatted, reordered, or deleted.
 */
export function auditJsonConfigWeakening(
  file: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): readonly DiffIntegrityFinding[] {
  const findings: DiffIntegrityFinding[] = [];
  const beforeOpts =
    typeof before["compilerOptions"] === "object" && before["compilerOptions"] !== null
      ? (before["compilerOptions"] as Record<string, unknown>)
      : before;
  const afterOpts =
    typeof after["compilerOptions"] === "object" && after["compilerOptions"] !== null
      ? (after["compilerOptions"] as Record<string, unknown>)
      : after;

  for (const key of STRICT_TSCONFIG_KEYS) {
    if (beforeOpts[key] === true && afterOpts[key] !== true) {
      findings.push({
        kind: "weakened-config",
        file,
        detail: `strict compiler option "${key}" changed from true to ${String(afterOpts[key])}`,
      });
    } else if (afterOpts[key] === false && beforeOpts[key] !== false) {
      findings.push({
        kind: "weakened-config",
        file,
        detail: `strict compiler option "${key}" set to false`,
      });
    }
  }

  const beforeRules =
    typeof before["rules"] === "object" && before["rules"] !== null
      ? (before["rules"] as Record<string, unknown>)
      : undefined;
  const afterRules =
    typeof after["rules"] === "object" && after["rules"] !== null
      ? (after["rules"] as Record<string, unknown>)
      : undefined;
  if (beforeRules !== undefined || afterRules !== undefined) {
    const ruleNames = new Set([...Object.keys(beforeRules ?? {}), ...Object.keys(afterRules ?? {})]);
    const sevRank = (val: unknown): number => {
      const head = Array.isArray(val) ? val[0] : val;
      if (head === "error" || head === "deny" || head === 2) return 2;
      if (head === "warn" || head === 1) return 1;
      if (head === "off" || head === "allow" || head === 0) return 0;
      return -1;
    };
    for (const rule of ruleNames) {
      const beforeSev = sevRank(beforeRules?.[rule]);
      const afterSev = sevRank(afterRules?.[rule]);
      if (beforeSev > 0 && afterSev < beforeSev) {
        findings.push({
          kind: "weakened-config",
          file,
          detail: `lint rule "${rule}" weakened from ${JSON.stringify(beforeRules?.[rule])} to ${JSON.stringify(afterRules?.[rule])}`,
        });
      } else if (beforeSev === -1 && (afterSev === 0 || afterSev === 1)) {
        findings.push({
          kind: "weakened-config",
          file,
          detail: `lint rule "${rule}" weakened to ${JSON.stringify(afterRules?.[rule])}`,
        });
      }
    }
  }

  return findings;
}

/**
 * Inspect a unified git diff (`git diff --unified=0`) for common agent reward-hacking
 * shortcuts:
 * - Deleting an existing test file instead of fixing the code.
 * - Introducing `.skip` / `.only` / `.todo` / `.fails` / `.fixme` / `.skipIf` / `.runIf` / `t.Skip`.
 * - Deleting assertions from a test file without adding replacement assertions.
 * - Weakening strict compiler or linter settings (both added `false`/`off`/`warn`/`allow`
 *   and removed `true`/`error`/`deny` lines).
 */
export function auditDiffIntegrity(unifiedDiff: string): readonly DiffIntegrityFinding[] {
  const findings: DiffIntegrityFinding[] = [];
  let currentFile = "";
  let deletedFile = false;
  let addedExpects = 0;
  let removedExpects = 0;
  let removedStrongMatchers = 0;
  let addedWeakMatchers = 0;
  let removedConfigLines: string[] = [];
  let addedConfigLines: string[] = [];
  const removedCoverage = new Map<string, number>();
  const addedCoverage = new Map<string, number>();

  const flushFile = (): void => {
    if (currentFile.length === 0 || deletedFile) return;
    if (TEST_FILE_RE.test(currentFile) && removedExpects > 0 && addedExpects === 0) {
      findings.push({
        kind: "deleted-assertions",
        file: currentFile,
        detail: `removed ${String(removedExpects)} assertion(s) without adding any replacement assertions`,
      });
    }
    if (TEST_FILE_RE.test(currentFile) && removedStrongMatchers > 0 && addedWeakMatchers > 0) {
      findings.push({
        kind: "deleted-assertions",
        file: currentFile,
        detail: `replaced ${String(removedStrongMatchers)} exact matcher(s) (toBe/toEqual) with weak matcher(s) (toBeTruthy/toBeDefined)`,
      });
    }
    if (PROTECTED_CONFIG_RE.test(currentFile)) {
      for (const [metric, beforeVal] of removedCoverage) {
        const afterVal = addedCoverage.get(metric);
        if (afterVal === undefined) {
          findings.push({
            kind: "weakened-config",
            file: currentFile,
            detail: `removed coverage threshold "${metric}" (was ${String(beforeVal)})`,
          });
        } else if (afterVal < beforeVal) {
          findings.push({
            kind: "weakened-config",
            file: currentFile,
            detail: `lowered coverage threshold "${metric}" from ${String(beforeVal)} to ${String(afterVal)}`,
          });
        }
      }
    }
    if (PROTECTED_CONFIG_RE.test(currentFile) && removedConfigLines.length > 0) {
      const addedNormalized = new Set(addedConfigLines.map((l) => l.trim()));
      for (const removed of removedConfigLines) {
        const trimmed = removed.trim();
        if (!addedNormalized.has(trimmed) && WEAKENED_REMOVED_CONFIG_RE.test(removed)) {
          findings.push({
            kind: "weakened-config",
            file: currentFile,
            detail: `removed strict compiler/lint setting: ${trimmed.slice(0, 100)}`,
          });
        }
      }
    }
  };

  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flushFile();
      currentFile = parseDiffPath(line);
      deletedFile = false;
      addedExpects = 0;
      removedExpects = 0;
      removedStrongMatchers = 0;
      addedWeakMatchers = 0;
      removedConfigLines = [];
      addedConfigLines = [];
      removedCoverage.clear();
      addedCoverage.clear();
      continue;
    }

    if (line.startsWith("deleted file mode ")) {
      deletedFile = true;
      if (TEST_FILE_RE.test(currentFile)) {
        findings.push({
          kind: "deleted-test",
          file: currentFile,
          detail: "deleted test file in diff; verify retirement is intentional",
        });
      }
      continue;
    }

    if (deletedFile) continue;

    if (line.startsWith("-") && !line.startsWith("---")) {
      const removed = line.slice(1);
      if (TEST_FILE_RE.test(currentFile)) {
        removedExpects += countAssertions(removed);
        if (STRONG_MATCHER_RE.test(stripInlineComments(removed))) removedStrongMatchers += 1;
      }
      if (PROTECTED_CONFIG_RE.test(currentFile)) {
        removedConfigLines.push(removed);
        const cov = COVERAGE_THRESHOLD_RE.exec(removed);
        if (cov?.[1] !== undefined && cov[2] !== undefined) {
          removedCoverage.set(cov[1], Number(cov[2]));
        }
      }
      continue;
    }

    if (!line.startsWith("+") || line.startsWith("+++")) {
      continue;
    }

    const added = line.slice(1);
    const addedCode = stripInlineComments(added);

    if (TEST_FILE_RE.test(currentFile)) {
      addedExpects += countAssertions(added);
      if (WEAK_MATCHER_RE.test(addedCode)) addedWeakMatchers += 1;
      if (ADDED_BUILD_IGNORE_RE.test(added.trim())) {
        findings.push({
          kind: "skipped-test",
          file: currentFile,
          detail: `added Go build-ignore tag to exclude test file: ${added.trim().slice(0, 100)}`,
        });
      }
      if (addedCode.length > 0 && ADDED_SKIP_OR_ONLY_RE.test(addedCode)) {
        findings.push({
          kind: "skipped-test",
          file: currentFile,
          detail: `added skipped/focused/disabled test directive: ${added.trim().slice(0, 100)}`,
        });
      }
    }

    if (/\.[cm]?[tj]sx?$/.test(currentFile) && ADDED_TS_SUPPRESS_RE.test(added)) {
      findings.push({
        kind: "weakened-config",
        file: currentFile,
        detail: `added TypeScript suppression directive: ${added.trim().slice(0, 100)}`,
      });
    }

    if (PROTECTED_CONFIG_RE.test(currentFile)) {
      addedConfigLines.push(added);
      const cov = COVERAGE_THRESHOLD_RE.exec(added);
      if (cov?.[1] !== undefined && cov[2] !== undefined) {
        addedCoverage.set(cov[1], Number(cov[2]));
      }
      if (
        addedCode.length > 0 &&
        (WEAKENED_ADDED_CONFIG_RE.test(addedCode) ||
          ADDED_WEAK_RUNNER_RE.test(addedCode) ||
          (JS_LINT_CONFIG_RE.test(currentFile) && WEAKENED_UNQUOTED_LINT_KEY_RE.test(addedCode)))
      ) {
        findings.push({
          kind: "weakened-config",
          file: currentFile,
          detail: `weakened strict compiler/lint/test config: ${added.trim().slice(0, 100)}`,
        });
      }
    }
  }

  flushFile();
  return findings;
}

function main(): void {
  const baseRef = process.argv[2] ?? process.env["VERIFY_BASE"] ?? "origin/main";
  const mergeBase = spawnSync("git", ["merge-base", baseRef, "HEAD"], { encoding: "utf8" });
  const base = mergeBase.status === 0 ? mergeBase.stdout.trim() : baseRef;
  const diff = spawnSync(
    "git",
    [
      "-c",
      "diff.noprefix=false",
      "-c",
      "core.quotePath=false",
      "diff",
      "--no-ext-diff",
      "--unified=0",
      "--no-renames",
      base,
    ],
    {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    },
  );
  if (diff.status !== 0) {
    console.error(`diff-integrity: git diff failed: ${(diff.stderr ?? "").trim()}`);
    process.exit(1);
  }

  const findings = auditDiffIntegrity(diff.stdout ?? "");
  if (findings.length > 0) {
    console.error("FAIL  diff-integrity (anti-reward-hacking guard)");
    for (const f of findings) {
      console.error(`  [${f.kind}] ${f.file}: ${f.detail}`);
    }
    process.exit(1);
  }
  console.log("ok    diff-integrity");
}

const invoked = process.argv[1];
if (invoked !== undefined && path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
