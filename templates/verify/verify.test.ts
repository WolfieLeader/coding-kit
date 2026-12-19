import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectChangedFiles, findDisallowedDisables, versionWarning } from "./verify.ts";

function git(cwd: string, args: readonly string[]): void {
  execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdio: "pipe",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
}

describe("detectChangedFiles", () => {
  it("reports deletions, both sides of renames, and falls back to full on unknown base", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-verify-"));
    try {
      git(repo, ["init", "-b", "main"]);
      mkdirSync(join(repo, "packages", "a"), { recursive: true });
      mkdirSync(join(repo, "kits", "b"), { recursive: true });
      writeFileSync(join(repo, "packages", "a", "one.ts"), "export const one = 1;\n");
      writeFileSync(join(repo, "kits", "b", "old.ts"), "export const oldVal = 1;\n");
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);

      git(repo, ["checkout", "-b", "feat/change"]);
      // Delete the only file in packages/a
      unlinkSync(join(repo, "packages", "a", "one.ts"));
      // Rename across directories
      mkdirSync(join(repo, "apps", "c"), { recursive: true });
      git(repo, ["mv", "kits/b/old.ts", "apps/c/moved.ts"]);
      git(repo, ["add", "-A"]);
      git(repo, ["commit", "-m", "delete and move"]);

      const detected = detectChangedFiles("main", repo);
      expect(detected.fallbackFull).toBe(false);
      expect(detected.files).toContain("packages/a/one.ts");
      expect(detected.files).toContain("kits/b/old.ts");
      expect(detected.files).toContain("apps/c/moved.ts");

      // Missing base ref must fall back to full verification instead of returning empty.
      const missingBase = detectChangedFiles("origin/does-not-exist", repo);
      expect(missingBase.fallbackFull).toBe(true);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe("versionWarning", () => {
  it("warns when local tool version diverges from CI workflow or tools.tsv pin and stays quiet when aligned", () => {
    const workflow = "      - name: Install actionlint 1.7.12\n";
    expect(versionWarning("actionlint", "1.7.12", workflow)).toBeUndefined();
    expect(versionWarning("actionlint", "1.7.9", workflow)).toContain("1.7.12");
    expect(versionWarning("zizmor", "1.33.1", workflow)).toBeUndefined();

    const toolsTsv = "zizmor\t1.33.1\tsha256\n";
    expect(versionWarning("zizmor", "zizmor 1.33.1", toolsTsv)).toBeUndefined();
    expect(versionWarning("zizmor", "zizmor 1.30.0", toolsTsv)).toContain("1.33.1");
  });
});

describe("findDisallowedDisables", () => {
  it("catches blanket disables, self-suppression, and locked security rule disables outside Oxlint", () => {
    const src = [
      "/* oxlint-disable */",
      "const a = 1; // oxlint-disable-line coding-kit/disable-needs-reason -- bypass",
      "// oxlint-disable-next-line coding-kit/no-raw-sql-sinks -- bypass",
      "// oxlint-disable-next-line eslint/no-bitwise -- protocol mask requires bitwise OR",
    ].join("\n");

    const findings = findDisallowedDisables("src/db.ts", src);
    expect(findings).toHaveLength(3);
    expect(findings[0]).toContain("blanket lint disable");
    expect(findings[1]).toContain("coding-kit/disable-needs-reason");
    expect(findings[2]).toContain("coding-kit/no-raw-sql-sinks");
  });
});
