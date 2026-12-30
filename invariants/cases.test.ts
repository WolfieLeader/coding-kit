import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { type Case, gapProblem, parseInvariant, problem } from "./cases.ts";
import { blood } from "./kits.ts";

const HEAD =
  "# A rule\n\nChecked by `one` (TypeScript) and `two` or `three` (Go).\n\n> **No Python case:** why.\n\n> **No Blood case:** why.\n\n> **No Rust case:** why.\n\n";
const leftOut = (languages: readonly string[]): string =>
  languages.map((language) => `> **No ${language} case:** why.\n\n`).join("");
const block = (fence: string, code: string): string => `\`\`\`${fence}\n${code}\n\`\`\`\n`;
const both = (title: string, code: string): string => `## ${title}\n\n${block("ts", code)}\n${block("go", code)}\n`;
const REST = both("Good: right", "ok()") + both("Look-alike: near", "near()");
const parse = (cases: string): Case[] => [...(parseInvariant(HEAD + cases).cases.get("TypeScript") ?? [])];

describe("an invariant's file", () => {
  it("names each kit's rule, and holds each case's files and marked lines", () => {
    const { rules, cases } = parseInvariant(HEAD + both("Bad: wrong", "x() // bad") + REST);
    expect([...rules]).toEqual([
      ["TypeScript", ["one"]],
      ["Go", ["two", "three"]],
    ]);
    expect([...cases.keys()]).toEqual(["TypeScript", "Go"]);
    const [bad] = parse(
      `## Bad: wrong\n\n${block("ts src/a.ts", "a()\nb() // bad")}\n${block("ts", "c()")}\n${block("go", "x() // bad")}\n${REST}`,
    );
    expect([...(bad?.files.keys() ?? [])]).toEqual(["src/a.ts", "main.ts"]);
    expect(bad?.bad).toEqual(["src/a.ts:2"]);
  });

  it("may name no rule for a language, and still holds its cases", () => {
    const head = HEAD.replace("`one` (TypeScript)", "nothing yet (TypeScript)");
    const { rules, cases } = parseInvariant(head + both("Bad: wrong", "x() // bad") + REST);
    expect(rules.get("TypeScript")).toEqual([]);
    expect(cases.get("TypeScript")).toHaveLength(3);
  });

  it("retires a gap when a rule reports a marked line", () => {
    const [one] = parse(both("Bad: wrong", "x() // bad") + REST);
    if (!one) throw new Error("Missing case");
    expect(gapProblem(one, "main.ts:2", "other")).toBeUndefined();
    expect(gapProblem(one, "main.ts:1", "one")).toContain("one reports main.ts:1");
  });

  it.each([
    [
      "a language that the text above the cases forgets",
      HEAD.replace("> **No Blood case:** why.", ""),
      "name the Blood rule",
    ],
    ["a language with a rule that is also left out", `${HEAD}Also \`four\` (Blood).\n\n`, "name the Blood rule"],
  ])("refuses %s", (_, head, message) => {
    expect(() => parseInvariant(head + both("Bad: wrong", "x() // bad") + REST)).toThrow(message);
  });

  it("writes `<U+200B>` as the character that nobody could review", () => {
    const [bad] = parse(both("Bad: hidden", '"a<U+200B>b" // bad') + REST);
    expect(bad?.files.get("main.ts")).toBe('"a\u200Bb" // bad\n');
  });

  it.each([
    ["a Bad case with no marked line", both("Bad: wrong", "x()") + REST, "mark each bad line"],
    [
      "a marked line in a Good case",
      both("Bad: wrong", "x() // bad") + both("Good: right", "y() // bad"),
      "mark each bad line",
    ],
    ["a missing kind", both("Bad: wrong", "x() // bad") + both("Good: right", "ok()"), "Look-alike"],
    ["another title", both("Wrong", "x() // bad") + REST, "start it with Bad, Good, Look-alike"],
    [
      "a language left out without a reason",
      `## Bad: wrong\n\n${block("ts", "x() // bad")}\n${REST}`,
      'add a Go case, or a "No Go case" line',
    ],
    ["a misspelled language", `## Bad: wrong\n\n${block("typescript", "x() // bad")}`, "not the start or end"],
    ["a code block with no end", "## Bad: wrong\n\n```ts\nx() // bad\n", "has no end"],
    [
      "a file that the rule doesn't read",
      `## Bad: wrong\n\n${block("ts a.test.ts", "x() // bad")}\n${block("go", "x() // bad")}\n${REST}`,
      "like one in a Bad case: .test.ts",
    ],
    [
      "a known difference with nothing to show for it",
      `${both("Bad: wrong", "x() // bad")}## Good: right\n\n> **TypeScript differs:** why.\n\n${block("ts", "ok()")}\n${block("go", "ok()")}`,
      "a kit differs when",
    ],
  ])("refuses %s", (_, cases, message) => {
    expect(() => parse(cases)).toThrow(message);
  });
});

describe("a Python case", () => {
  const head =
    "# A rule\n\nChecked by `S608` (Python).\n\n> **No TypeScript case:** why.\n\n> **No Go case:** why.\n\n> **No Blood case:** why.\n\n> **No Rust case:** why.\n\n";
  const python = (title: string, code: string, fence = "py"): string => `## ${title}\n\n${block(fence, code)}\n`;
  const rest = python("Good: right", "ok()") + python("Look-alike: near", "near()");
  const parsePython = (cases: string): readonly Case[] => parseInvariant(head + cases).cases.get("Python") ?? [];

  it("is main.py, and marks its lines with a Python comment", () => {
    const [bad] = parsePython(python("Bad: wrong", "a()\nb()  # bad") + rest);
    expect(bad?.bad).toEqual(["main.py:2"]);
    const [, reported] = parsePython(
      `${python("Bad: wrong", "x()  # bad")}## Good: right\n\n> **Python differs:** why.\n\n${block("py", "ok()  # reported")}\n${python("Look-alike: near", "near()")}`,
    );
    expect(reported?.expected).toEqual(["main.py:1"]);
  });

  it.each([
    ["the mark of another language", python("Bad: wrong", "x() // bad") + rest, 'with "# bad" (Python)'],
    [
      "a file that the rule doesn't read, because only a test file has a Bad case",
      python("Bad: wrong", "x()  # bad", "py tests/test_orders.py") + rest,
      "like one in a Bad case: test_.py",
    ],
  ])("refuses %s", (_, cases, message) => {
    expect(() => parsePython(cases)).toThrow(message);
  });
});

describe("a kit's answer", () => {
  const known = "\n> **TypeScript differs:** why.\n";
  const [bad] = parse(both("Bad: wrong", "x() // bad") + REST);
  const [silent] = parse(both("Bad: wrong", "x() // bad").replace("\n\n", `\n${known}\n`) + REST);
  const [, reported] = parse(
    `${both("Bad: wrong", "x() // bad")}## Good: right\n${known}\n${block("ts", "ok() // reported")}\n${block("go", "ok()")}\n${both("Look-alike: near", "near()")}`,
  );
  const answer = (one: Case | undefined, ...places: string[]): string | undefined => {
    if (one === undefined) throw new Error("no case");
    return problem(one, new Set(places));
  };

  it("is right on exactly the marked lines", () => {
    expect(answer(bad, "main.ts:1")).toBeUndefined();
    expect(answer(bad)).toBe("doesn't report main.ts:1");
    expect(answer(bad, "main.ts:1", "main.ts:2")).toBe("reports main.ts:2");
  });

  it("must be the known difference, and nothing else", () => {
    expect(answer(silent)).toBeUndefined();
    expect(answer(silent, "main.ts:2")).toBe("reports main.ts:2");
    expect(answer(reported, "main.ts:1")).toBeUndefined();
  });

  it("asks to drop a known difference that is gone", () => {
    expect(answer(silent, "main.ts:1")).toBe("agrees now, so drop its known difference");
    expect(answer(reported)).toBe("agrees now, so drop its known difference");
  });
});

describe("a Blood test file", () => {
  // `sleep_in_test` reads tests alone, so on `main.blood` its silence says nothing.
  const head = "# A rule\n\nChecked by `one` (Blood).\n\n" + leftOut(["TypeScript", "Go", "Python", "Rust"]);
  const cases = (good: string): string =>
    `${head}## Bad: wrong\n\n${block("blood main_tests.blood", "x() // bad")}\n` +
    `## Good: right\n\n${block(good, "ok()")}\n## Look-alike: near\n\n${block("blood main_tests.blood", "near()")}\n`;

  it("is another kind of file than the source beside it", () => {
    expect(() => parseInvariant(cases("blood"))).toThrow("name a Blood file like one in a Bad case: _tests.blood");
    expect(parseInvariant(cases("blood other_tests.blood")).cases.get("Blood")).toHaveLength(3);
  });
});

describe("the Blood kit", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("says which Blood it needs, before an older one fails on a package it can't read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "blood-version-"));
    try {
      const program = join(dir, "blood");
      writeFileSync(program, '#!/bin/sh\necho "blood 0.0.1 (#0a1b2c3d)"\n');
      chmodSync(program, 0o755);
      vi.stubEnv("PATH", dir);
      const installer = readFileSync(join(import.meta.dirname, "../kits/blood/scripts/install-blood.sh"), "utf8");
      const [, wanted = ""] = /^version=(.+)$/m.exec(installer) ?? [];
      await expect(blood(join(dir, "cases"))).rejects.toThrow(
        `This is Blood 0.0.1, and the kit needs ${wanted}: run sh kits/blood/scripts/install-blood.sh`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
