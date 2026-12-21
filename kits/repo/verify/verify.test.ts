import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LOCKED_DISABLE_RULES,
  bufSteps,
  buildStepEnv,
  detectChangedFiles,
  findDisallowedDisables,
  parseArgs,
  selectStepsByPart,
  versionWarning,
} from "./verify.ts";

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

describe("bufSteps", () => {
  const userProto = (fields: string): string =>
    `syntax = "proto3";\n\npackage acme.user.v1;\n\nmessage User {\n${fields}}\n`;
  const run = (repo: string): Record<string, number | null> =>
    Object.fromEntries(
      bufSteps("main", repo).map((step) => [
        step.name,
        spawnSync(step.program, [...step.args], { cwd: step.cwd, stdio: "pipe" }).status,
      ]),
    );

  it("passes an added field and fails a renumbered one against the merge base, and fails an unformatted file, with the template buf.yaml", () => {
    const repo = mkdtempSync(join(tmpdir(), "coding-kit-buf-"));
    try {
      git(repo, ["init", "-b", "main"]);
      // No buf.yaml on the base: nothing to break yet, so only lint runs.
      writeFileSync(join(repo, "README.md"), "app\n");
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "init"]);
      git(repo, ["checkout", "-b", "feat/proto"]);
      copyFileSync(new URL("../../go/templates/proto/buf.yaml", import.meta.url), join(repo, "buf.yaml"));
      mkdirSync(join(repo, "proto", "acme", "user", "v1"), { recursive: true });
      const proto = join(repo, "proto", "acme", "user", "v1", "user.proto");
      writeFileSync(proto, userProto("  string id = 1;\n  string email = 2;\n"));
      git(repo, ["add", "."]);
      git(repo, ["commit", "-m", "add proto"]);
      expect(run(repo)).toEqual({ "buf format": 0, "buf lint": 0 });

      git(repo, ["checkout", "main"]);
      git(repo, ["merge", "--ff-only", "feat/proto"]);
      git(repo, ["checkout", "-b", "feat/change"]);
      writeFileSync(proto, userProto("  string id = 1;\n  string email = 2;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "add a field"]);
      expect(run(repo)).toEqual({ "buf format": 0, "buf lint": 0, "buf breaking": 0 });

      writeFileSync(proto, userProto("  string id = 1;\n  string email = 4;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "renumber a field"]);
      expect(run(repo)).toEqual({ "buf format": 0, "buf lint": 0, "buf breaking": 100 });

      writeFileSync(proto, userProto("  string id = 1;\n  string   email = 4;\n  string name = 3;\n"));
      git(repo, ["commit", "-am", "misformat a field"]);
      expect(run(repo)["buf format"]).not.toBe(0);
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
  it("catches blanket disables (including with -- reason), multi-line block disables, template interpolation disables, and locked rules while surviving JSX apostrophes and regex quotes", () => {
    const src = [
      "/* oxlint-disable */",
      "/* oxlint-disable -- blanket with reason */",
      "const r = /'/;",
      "const tick = /`/;",
      "const el = <p>Don't panic</p>;",
      "const jsx = <div>hi</div>; // oxlint-disable-next-line coding-kit/no-shell-exec -- bypass after JSX close tag",
      "const tpl = `${/* oxlint-disable coding-kit/no-shell-exec */ 1}`;",
      "/*\n oxlint-disable coding-kit/no-weak-crypto -- bypass\n*/",
      "const a = 1; // oxlint-disable-line coding-kit/disable-needs-reason -- bypass",
      "// oxlint-disable-next-line coding-kit/no-raw-sql-sinks -- bypass",
      "// oxlint-disable-next-line coding-kit/no-sensitive-output -- bypass",
      "// oxlint-disable-next-line eslint/no-bitwise -- protocol mask requires bitwise OR",
      'const docExample = "// oxlint-disable-next-line coding-kit/no-shell-exec -- docs only";',
    ].join("\n");

    const findings = findDisallowedDisables("src/db.tsx", src);
    expect(findings).toHaveLength(8);
    expect(findings[0]).toContain("blanket lint disable");
    expect(findings[1]).toContain("blanket lint disable");
    expect(findings[2]).toContain("coding-kit/no-shell-exec");
    expect(findings[3]).toContain("coding-kit/no-shell-exec");
    expect(findings[4]).toContain("coding-kit/no-weak-crypto");
    expect(findings[5]).toContain("coding-kit/disable-needs-reason");
    expect(findings[6]).toContain("coding-kit/no-raw-sql-sinks");
    expect(findings[7]).toContain("coding-kit/no-sensitive-output");
    expect(LOCKED_DISABLE_RULES).toContain("coding-kit/require-secure-cookie-flags");
    expect(LOCKED_DISABLE_RULES).toContain("coding-kit/no-confusable-identifiers");
    expect(LOCKED_DISABLE_RULES).toContain("coding-kit/no-append-only-writes");
    expect(LOCKED_DISABLE_RULES).toContain("coding-kit/no-redacted-value");
  });

  it("ends the rule list at the first -- like Oxlint, so `rule-- reason` still names the rule", () => {
    const findings = findDisallowedDisables(
      "src/a.ts",
      [
        "// oxlint-disable-next-line coding-kit/no-shell-exec-- glued reason",
        "/* oxlint-disable coding-kit/no-weak-crypto--reason */",
        "// oxlint-disable-next-line eslint/no-bitwise-- protocol mask",
      ].join("\n"),
    );
    expect(findings).toHaveLength(2);
    expect(findings[0]).toContain("coding-kit/no-shell-exec");
    expect(findings[1]).toContain("coding-kit/no-weak-crypto");
  });
});

describe("parseArgs & buildStepEnv", () => {
  it("parses --fast, --part, --full, and sets NODE_COMPILE_CACHE and TURBO_SCM_BASE", () => {
    const parsed = parseArgs(["--fast", "--part", "lint", "--base=origin/release"], {});
    expect(parsed).toEqual({
      full: false,
      fast: true,
      quiet: false,
      baseRef: "origin/release",
      part: "lint",
    });

    const env = buildStepEnv({ PATH: process.env["PATH"] }, parsed);
    expect(env["NODE_COMPILE_CACHE"]).toBeTruthy();
    expect(env["TURBO_SCM_BASE"]).toBe("origin/release");

    const steps = [{ name: "betterleaks" }, { name: "pnpm lint" }, { name: "pnpm test" }];
    expect(selectStepsByPart(steps, "pnpm lint").matched.map((s) => s.name)).toEqual(["pnpm lint"]);
    expect(selectStepsByPart(steps, "betterleaks,pnpm test").matched.map((s) => s.name)).toEqual([
      "betterleaks",
      "pnpm test",
    ]);
    // Substring match, unknown parts, and mixed valid+unknown parts must ALL fail loudly.
    expect(selectStepsByPart(steps, "lint").error).toContain("unknown step");
    expect(selectStepsByPart(steps, "nonexistent").error).toContain("unknown step");
    const mixed = selectStepsByPart(steps, "pnpm lint,database-1");
    expect(mixed.matched).toEqual([]);
    expect(mixed.error).toContain("database-1");
  });
});
