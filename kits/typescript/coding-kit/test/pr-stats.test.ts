import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { appLines } from "../../../repo/verify/check-pr.ts";
import { formatPrStats, readPrStatsArgs } from "../src/bin/pr-stats.ts";

const repository = path.resolve(import.meta.dirname, "../../../..");
const read = (file: string): string => readFileSync(path.join(repository, file), "utf8");

const numstat = (...files: readonly (readonly [added: number | "-", deleted: number | "-", file: string])[]): string =>
  files.map((fields) => `${fields.join("\t")}\n`).join("");

const KINDS: Readonly<Record<"app" | "tests" | "docs", readonly string[]>> = {
  app: [
    "src/billing/charge.ts",
    "src/latest/contest.go",
    "src/docs/page.tsx",
    "app/docs/[slug]/page.tsx",
    "api/openapi.spec.yaml",
    "requirements.txt",
    "package.json",
    ".github/workflows/ci.yml",
    "src/Latest.kt",
    "pages/license.tsx",
    "kits/typescript/templates/testing/clock.ts",
  ],
  tests: [
    "src/billing/charge.test.ts",
    "web/orders.spec.tsx",
    "web/orders.e2e.ts",
    "src/types.test-d.ts",
    "billing/charge_test.go",
    "src/orders/tests.rs",
    "src/test_pay.py",
    "tests/conftest.py",
    "spec/models/user_spec.rb",
    "src/kit_tests.blood",
    "src/main/ChargeTest.kt",
    "Shop.Tests/Orders.cs",
    "Tests/ShopTests/OrderTests.swift",
    "src/__snapshots__/page.tsx.snap",
    "testdata/fixtures/README.md",
  ],
  docs: [
    "README.md",
    "docs/images/flow.svg",
    "packages/api/docs/example.ts",
    "atlases/bun/trial.json",
    "LICENSE",
    "LICENSE-MIT",
    "src/content/post.mdx",
    "pnpm-lock.yaml",
    "go.sum",
    "crates/api/Cargo.lock",
  ],
};
const CASES = Object.entries(KINDS).flatMap(([kind, files]) => files.map((file) => ({ kind, file })));

describe("formatPrStats", () => {
  it("writes the size line, the bar, the areas and what to read first", () => {
    const text = formatPrStats(
      numstat(
        [30, 10, "src/billing/charge.ts"],
        [15, 5, "src/billing/refund.ts"],
        [90, 10, "src/billing/charge.test.ts"],
        [2, 0, "src/orders/list.ts"],
        [38, 0, "README.md"],
      ),
    );
    expect(text).toBe(
      [
        "**Size:** `███▓▓▓▓▓░░` █ app +47 / -15 · ▓ tests +90 / -10 · ░ docs +38 / -0 · 5 files",
        "",
        "| Area | App | Tests | Docs | Files |",
        "| --- | --- | --- | --- | --- |",
        "| `src/billing` | +45 / -15 | +90 / -10 | 0 | 3 |",
        "| `src/orders` | +2 / -0 | 0 | 0 | 1 |",
        "| `(root)` | 0 | 0 | +38 / -0 | 1 |",
        "",
        "**Read:** `src/billing/charge.ts` (+30 / -10), `src/billing/refund.ts` (+15 / -5), `src/orders/list.ts` (+2 / -0)",
      ].join("\n"),
    );
  });

  it.each(CASES)("counts $file as $kind, and so does check-pr.ts", ({ kind, file }) => {
    const changed = numstat([7, 2, file]);
    expect(JSON.parse(formatPrStats(changed, { json: true }))).toMatchObject({ [kind]: { added: 7, deleted: 2 } });
    expect(appLines(changed)).toBe(kind === "app" ? 9 : 0);
  });

  it.each([
    [[1, 999, 0], "█▓▓▓▓▓▓▓▓▓"],
    [[1, 1, 998], "█▓░░░░░░░░"],
    [[1, 1, 1], "████▓▓▓░░░"],
    [[1, 1, 0], "█████▓▓▓▓▓"],
    [[0, 0, 5], "░░░░░░░░░░"],
    [[49, 51, 0], "█████▓▓▓▓▓"],
  ] as const)("draws %j in ten blocks, and one for each kind that changed", ([app, tests, docs], bar) => {
    const text = formatPrStats(numstat([app, 0, "a.ts"], [tests, 0, "a.test.ts"], [docs, 0, "a.md"]));
    expect(text).toContain(`\`${bar}\``);
  });

  it("reads a moved file where it is now, and a quoted name without its quotes", () => {
    const stats: unknown = JSON.parse(
      formatPrStats(
        numstat(
          [4, 0, "src/{old => new}/{id}.ts"],
          [3, 0, "src/{core => }/b.ts"],
          [2, 0, "c.ts => src/c.test.ts"],
          [1, 0, String.raw`"src/say \"hi\".test.ts"`],
        ),
        { json: true },
      ),
    );
    expect(stats).toMatchObject({
      app: { added: 7 },
      tests: { added: 3 },
      read: [{ path: "src/new/{id}.ts" }, { path: "src/b.ts" }],
    });
  });

  it("counts a binary file, which has no lines", () => {
    expect(formatPrStats(numstat(["-", "-", "src/logo.png"]))).toContain("░ docs +0 / -0 · 1 file\n");
  });

  it("says that nothing changed", () => {
    expect(formatPrStats("")).toBe("**Size:** no changes");
  });

  it("names docs to read only when no code changed", () => {
    const docs = numstat([9, 0, "docs/a.md"], [1, 0, "docs/a.test.ts"]);
    expect(formatPrStats(docs)).toContain("**Read:** `docs/a.md` (+9 / -0)");
    expect(formatPrStats(numstat([1, 0, "a.test.ts"]))).toContain("**Read:** `a.test.ts` (+1 / -0)");
    expect(formatPrStats(docs + numstat([1, 0, "a.ts"]))).toContain("**Read:** `a.ts` (+1 / -0)");
  });

  it("warns above the limit for app lines, added and deleted, and never for tests or docs", () => {
    const warning = "**Warning:** 501 app lines changed, and 500 is the limit";
    expect(formatPrStats(numstat([400, 101, "a.ts"]))).toContain(warning);
    expect(formatPrStats(numstat([400, 100, "a.ts"], [9000, 0, "a.test.ts"], [9000, 0, "a.md"]))).not.toContain(
      "Warning",
    );
    expect(formatPrStats(numstat([11, 0, "a.ts"]), { maxAppLines: 10 })).toContain("11 app lines changed, and 10 is");
    expect(JSON.parse(formatPrStats(numstat([11, 0, "a.ts"]), { maxAppLines: 10, json: true }))).toMatchObject({
      maxAppLines: 10,
      isTooLarge: true,
    });
  });

  it("refuses text that git diff --numstat didn't write", () => {
    expect(() => formatPrStats(" src/a.ts | 2 +-\n")).toThrow("no line of git diff --numstat");
  });
});

describe("readPrStatsArgs", () => {
  it("compares with origin/main and warns above 500 lines by default", () => {
    expect(readPrStatsArgs([])).toStrictEqual({ base: "origin/main", json: false, maxAppLines: 500, help: false });
    expect(readPrStatsArgs(["--base=dev", "--json", "--max-app-lines", "80"])).toStrictEqual({
      base: "dev",
      json: true,
      maxAppLines: 80,
      help: false,
    });
  });

  // `...HEAD` compares HEAD with itself, and no number is above NaN: both would say that all is well.
  it.each([
    [["--base="], "--base is empty"],
    [["--max-app-lines=many"], "--max-app-lines"],
    [["--max-app-lines=-1"], "--max-app-lines"],
    [["--bse=dev"], "--bse"],
  ])("refuses %j", (args, says) => {
    expect(() => readPrStatsArgs(args)).toThrow(says);
  });
});

describe("pull_request_template.md", () => {
  const template = read("kits/repo/pull_request_template.md");

  // Nothing says that GitHub follows a link here, so it is a copy.
  it("is the same in .github", () => {
    expect(read(".github/pull_request_template.md")).toBe(template);
  });

  it("shows the lines that pr-stats writes", () => {
    const [size = "", , ...table] = formatPrStats(numstat([0, 0, "src/orders/list.ts"])).split("\n");
    expect(template).toContain(size.slice(size.indexOf("█ app"), size.indexOf(" · 1 file")));
    expect(template).toContain(table.slice(0, 2).join("\n"));
  });
});
