import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { checkLockfileSingletons, checkPackageJsonDeps } from "./verify/check-deps.ts";
import { auditBaseline, auditStrict } from "./verify/check-diff-integrity.ts";
import { findForbiddenMarkers } from "./verify/check-dist.ts";
import { checkDrift } from "./verify/check-drift.ts";
import { checkMcpConfig } from "./verify/check-mcp.ts";
import { scanTextForInvisibleChars } from "./verify/check-unicode.ts";
import { findDisallowedDisables } from "./verify/verify.ts";

const read = (name: string): string => readFileSync(join(import.meta.dirname, name), "utf8");

/** Runs `use` in a new folder that holds one file. */
function withFile<T>(name: string, text: string, use: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "rules-"));
  try {
    mkdirSync(join(dir, "dist"));
    writeFileSync(join(dir, name), text);
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The lines of a diff that start with a sign, without it. */
const side = (diff: string, sign: "+" | "-"): string =>
  diff
    .split("\n")
    .filter((line) => line.startsWith(sign))
    .map((line) => line.slice(1))
    .join("\n");

/** What each section's check reports on an example. */
const CHECKS: Readonly<Record<string, (code: string) => readonly unknown[]>> = {
  "commit-message": (code) =>
    withFile("message", code, (dir) => {
      const hook = join(import.meta.dirname, "githooks/commit-msg");
      const env = { ...process.env, COMMIT_MSG_ONLY: "1" };
      const { status, stderr } = spawnSync("sh", [hook, "message"], { cwd: dir, encoding: "utf8", env });
      return status === 0 ? [] : [stderr];
    }),
  "locked-disable": (code) => findDisallowedDisables("example.ts", code),
  "strict-option": (code) => auditStrict("tsconfig.json", side(code, "-"), side(code, "+")).stops,
  "lint-baseline": (code) => auditBaseline("oxlint-suppressions.json", side(code, "-"), side(code, "+")),
  "exotic-spec": (code) => checkPackageJsonDeps(JSON.parse(code)),
  "duplicate-singleton": (code) => checkLockfileSingletons(code),
  "invisible-character": (code) => scanTextForInvisibleChars("example.ts", code.replace("<U+202E>", "\u202E")),
  "bundle-leak": (code) => withFile("dist/app.js", code, (dir) => findForbiddenMarkers(join(dir, "dist"))),
  "unpinned-mcp": (code) => checkMcpConfig(code),
  // The copy in the examples: the kit has `failure-threshold: style` there.
  "copied-file": (code) => checkDrift(code, () => "failure-threshold: error\ndisable-ignore-pragma: true\n"),
};

const sections = read("RULES.md")
  .split(/^## /mu)
  .slice(1)
  .map((text) => ({ rule: text.slice(0, text.indexOf("\n")), parts: text.split(/^✅/mu) }))
  .filter(({ rule }) => rule !== "Other checks");

const examples = (text = ""): string[] =>
  [...text.matchAll(/^```\w+\n([\s\S]*?)^```$/gmu)].map(([, code = ""]) => code);

describe("RULES.md", () => {
  it("has a section for each check, and README.md links to it", () => {
    expect(sections.map(({ rule }) => rule)).toStrictEqual(Object.keys(CHECKS));
    for (const { rule } of sections) expect(read("README.md")).toContain(`(RULES.md#${rule})`);
  });

  it.each(sections)("$rule reports each bad example once, and no good one", ({ rule, parts: [bad, good] }) => {
    const reports = (codes: readonly string[]): number[] => codes.map((code) => CHECKS[rule]?.(code).length ?? -1);
    expect(reports(examples(bad))).toStrictEqual(examples(bad).map(() => 1));
    expect(reports(examples(good))).toStrictEqual(examples(good).map(() => 0));
    expect([examples(bad).length, examples(good).length]).not.toContain(0);
  });
});
