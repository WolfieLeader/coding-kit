import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export type DiffIntegrityFinding = {
  readonly kind: "deleted-test" | "skipped-test" | "weakened-config";
  readonly file: string;
  readonly detail: string;
};

const TEST_FILE_RE = /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec)\.[cm]?[tj]sx?|[^/]+_test\.go)$/;

const PROTECTED_CONFIG_RE =
  /(?:^|\/)(?:tsconfig(?:\.[^/]+)?\.json|oxlint\.config\.[cm]?[tj]s|\.oxlintrc\.json|eslint\.config\.[cm]?[tj]s|biome\.jsonc?|\.golangci\.ya?ml|stylelint\.config\.[cm]?[tj]s|\.htmlvalidate\.json)$/;

const ADDED_SKIP_OR_ONLY_RE =
  /\b(?:it|test|describe|suite)(?:\.concurrent)?\.(?:skip|only|todo|skipIf|runIf)\s*\(|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|\b(?:it|test|describe)\s*\([^,\n]+,\s*\{\s*[^}]*\bskip\s*:\s*true\b|\bt\.Skip(?:f|Now)?\s*\(/;

const WEAKENED_CONFIG_LINE_RE =
  /"(?:strict|noUncheckedIndexedAccess|exactOptionalPropertyTypes|noImplicitReturns)"\s*:\s*false\b|["'][^"'\n]+["']\s*:\s*(?:["'](?:off|warn)["']|\[\s*["'](?:off|warn)["']|\[\s*0\b)/;

function parseDiffPath(headerLine: string): string {
  const quoted = /^diff --git "a\/(.+?)" "b\/(.+)"$/.exec(headerLine);
  if (quoted?.[2] !== undefined) return quoted[2];
  const plain = /^diff --git a\/(.+?) b\/(.+)$/.exec(headerLine);
  return plain?.[2] ?? "";
}

/**
 * Inspect a unified git diff (`git diff --unified=0`) for common agent reward-hacking
 * shortcuts:
 * - Deleting an existing test file instead of fixing the code.
 * - Introducing `.skip` / `.only` / `.todo` / `.skipIf` / `.runIf` / `t.Skip` in tests.
 * - Weakening strict compiler or linter settings (`strict: false`, turning rules `"off"`/`"warn"`).
 *
 * Pair this with explicit human review (or an allowlist for intentional test retirement)
 * in CI so an autonomous loop cannot silently green-wash a failing suite.
 */
export function auditDiffIntegrity(unifiedDiff: string): readonly DiffIntegrityFinding[] {
  const findings: DiffIntegrityFinding[] = [];
  let currentFile = "";
  let deletedFile = false;

  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      currentFile = parseDiffPath(line);
      deletedFile = false;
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

    if (deletedFile || !line.startsWith("+") || line.startsWith("+++")) {
      continue;
    }

    const added = line.slice(1);
    if (TEST_FILE_RE.test(currentFile) && ADDED_SKIP_OR_ONLY_RE.test(added)) {
      findings.push({
        kind: "skipped-test",
        file: currentFile,
        detail: `added skipped/focused test directive: ${added.trim().slice(0, 100)}`,
      });
    }

    if (PROTECTED_CONFIG_RE.test(currentFile) && WEAKENED_CONFIG_LINE_RE.test(added)) {
      findings.push({
        kind: "weakened-config",
        file: currentFile,
        detail: `weakened strict compiler/lint config: ${added.trim().slice(0, 100)}`,
      });
    }
  }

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
