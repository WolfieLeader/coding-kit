import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { auditExpiries } from "./check-expiry.ts";

const TODAY = "2027-06-15";
// Put together here, so that the check can read this file too.
const marker = (date: string): string => ["compat", "expires", date].join(": ");
const audit = (file: string, ...lines: readonly string[]): readonly (readonly [number, string, string])[] =>
  auditExpiries(new Map([[file, lines.join("\n")]]), TODAY).map(({ line, date, what }) => [line, date, what]);

/** A section as `REVIEW.md` has it, with these dates. */
const risks = (...until: readonly string[]): string[] => [
  "## Accepted risks",
  "",
  "| Risk | Why it is fine | Until |",
  "| --- | --- | --- |",
  ...until.map((cell, index) => `| Risk ${String(index)} | Nobody is hurt | ${cell} |`),
];

describe("auditExpiries on comments", () => {
  it("says where the date is, and what stands there", () => {
    const files = new Map([["src/a.ts", `const a = 1;\n  // ${marker("2027-06-14")} (#12): the old cart\n`]]);
    expect(auditExpiries(files, TODAY)).toStrictEqual([
      {
        file: "src/a.ts",
        line: 2,
        date: "2027-06-14",
        what: "expired",
        context: `// ${marker("2027-06-14")} (#12): the old cart`,
      },
    ]);
  });

  it.each([
    ["the same day", "2027-06-15"],
    ["the day after", "2027-06-16"],
    ["years later", "9999-12-31"],
  ])("lets a date stand until it has passed: %s", (_name, date) => {
    expect(audit("src/a.ts", `// ${marker(date)}`)).toStrictEqual([]);
  });

  it.each([
    ["src/a.py", `# ${marker("2026-01-01")}`],
    ["src/a.sql", `-- ${marker("2026-01-01")}`],
    ["src/a.rs", `let x = 1; /* ${marker("2026-01-01")}. */`],
    ["src/a.css", `/* ${marker("2026-01-01")}*/`],
    ["src/a.jsx", `{/* ${marker("2026-01-01T00:00:00Z")} */}`],
    ["Makefile", `#${marker("2026-01-01").replaceAll(" ", "")}`],
    ["src/a.go", `// ${marker("2026-01-01").replace("compat", "Compat")}`],
  ])("reads the comments of %s", (file, line) => {
    expect(audit(file, line)).toStrictEqual([[1, "2026-01-01", "expired"]]);
  });

  it.each(["2027-02-30", "2027-13-01", "2027-7-1", "2027/07/01", "20270701"])(
    "stops %s, which would never expire",
    (date) => {
      expect(audit("src/a.ts", `// ${marker(date)}`)).toStrictEqual([[1, date, "no real date"]]);
    },
  );

  it.each([
    ["with the month as a word", "Jan 1, 2026 (#12): the old cart", "Jan 1, 2026"],
    ["with the day first", "1 Jan 2026", "1 Jan 2026"],
    ["that nobody knows yet", "TBD (#12)", "TBD"],
    ["that is a word", "soon: waits for the new API", "soon"],
    ["in quotes", '"2026-01-01"', '"2026-01-01"'],
    ["that isn't there", "", ""],
  ])("stops a date %s", (_name, text, date) => {
    const found = [[1, date, "no real date"]];
    expect(audit("src/a.ts", `// ${marker(text)}`)).toStrictEqual(found);
    expect(audit("src/a.css", `a {} /* ${marker(text)} */`)).toStrictEqual(found);
    expect(audit("docs/a.md", `<!-- ${marker(text)} -->`)).toStrictEqual(found);
  });

  it("stops such a date after other words too", () => {
    expect(audit("src/a.ts", `go(); // For now, ${marker("Jan 1, 2026")}`)).toStrictEqual([
      [1, "Jan 1, 2026", "no real date"],
    ]);
  });

  it.each([
    ["the form in a guide", marker("YYYY-MM-DD (#N)")],
    ["the same in a comment", `// ${marker("YYYY-MM-DD (#N)")}`],
    ["the same in brackets", `// ${marker("<date>")}, # ${marker("{date}")}`],
    ["a sentence about it", `// A comment with ${marker("says when it goes")}`],
    ["a message about it", `fail("write it behind ${marker("")}")`],
    ["another use of the word", "// the token expires: 2020-01-01"],
    ["a word that ends the same", `// in${marker("2020-01-01")}`],
    // Both as the tests of a public repository have them.
    ["a string with a comment in it", `assert !is_waived("// ${marker("2020-01-01")}")`],
    ["a string", `expect(read('${marker("2020-01-01")}')).toBe(1);`],
  ])("leaves out %s", (_name, line) => {
    expect(audit("src/a.ts", line)).toStrictEqual([]);
  });

  it("finds each date of a line, with Windows line ends too", () => {
    const line = `// ${marker("2026-01-01")}, ${marker("2026-02-02")}`;
    expect(audit("src/a.ts", "a\r", `${line}\r`)).toStrictEqual([
      [2, "2026-01-01", "expired"],
      [2, "2026-02-02", "expired"],
    ]);
  });

  it("takes an example in Markdown for what it is, and reads a comment there", () => {
    expect(audit("docs/a.md", `Write \`// ${marker("2020-01-01")}\`.`)).toStrictEqual([]);
    expect(audit("docs/a.md", `<!-- ${marker("2020-01-01")} -->`)).toStrictEqual([[1, "2020-01-01", "expired"]]);
  });

  it("takes a comment in a block of code in Markdown for an example", () => {
    const comment = `<!-- ${marker("2020-01-01")} -->`;
    expect(audit("docs/a.md", "```html", comment, "```", comment)).toStrictEqual([[4, "2020-01-01", "expired"]]);
  });

  it("stays fast on a long line of signs", () => {
    const lines = [`${"`".repeat(100_000)} \``, `${marker("2026-01-01")} `.repeat(20_000)];
    const start = performance.now();
    expect(audit("docs/a.md", ...lines)).toStrictEqual([]);
    expect(audit("src/a.ts", ...lines)).toHaveLength(20_000);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("cuts a long line", () => {
    const [finding] = auditExpiries(new Map([["a.js", `/* ${marker("2020-01-01")} */${"x".repeat(9_000)}`]]), TODAY);
    expect(finding?.context.length).toBeLessThanOrEqual(160);
  });
});

describe("auditExpiries on accepted risks", () => {
  it("finds the rows whose date has passed", () => {
    expect(audit("REVIEW.md", ...risks("2027-06-14", "2027-06-15", "No end", "the next release", ""))).toStrictEqual([
      [5, "2027-06-14", "expired"],
    ]);
  });

  it.each([
    ["with words around it", "until **2026-01-01** (#12)", [[5, "2026-01-01", "expired"]]],
    ["that is no day", "2027-02-30", [[5, "2027-02-30", "no real date"]]],
    ["that somebody moved", "~~2026-01-01~~ 2028-01-01", []],
  ])("reads a date %s", (_name, cell, found) => {
    expect(audit("REVIEW.md", ...risks(cell))).toStrictEqual(found);
  });

  it.each(["2026/01/01", "1 Jan 2026", "2026-01", "01.01.2026", "**Q1 2027**", "20270101"])(
    "stops %s, which would never expire",
    (cell) => {
      expect(audit("REVIEW.md", ...risks(cell))).toStrictEqual([[5, cell, "no real date"]]);
    },
  );

  it.each([
    "No end (#12)",
    "until #12 is done",
    "No end ([#12](https://example.com/issues/12))",
    "the release after [this](https://example.com/2020-01-01/notes)",
    "~~2026-01-01~~ No end",
  ])("doesn't take a number for a date in %s", (cell) => {
    expect(audit("REVIEW.md", ...risks(cell))).toStrictEqual([]);
  });

  it("finds the column by its name, past a bar that is text", () => {
    const table = ["### Accepted risks", "Risk | **Until** | Why", "--- | --- | ---"];
    expect(audit("docs/risks.mdx", ...table, "`a \\| b` | 2026-01-01 | since 2020-01-01")).toStrictEqual([
      [4, "2026-01-01", "expired"],
    ]);
  });

  it.each([
    ["of another section", ["## Node versions", ...risks("2020-01-01").slice(1)]],
    ["after the section ends", ["## Accepted risks", "", "# Support", ...risks("2020-01-01").slice(1)]],
    ["in an example", ["```md", ...risks("2020-01-01"), "```"]],
    ["without the column", [...risks().slice(0, 2), "| Risk | Since |", "| --- | --- |", "| One | 2020-01-01 |"]],
  ])("leaves out a table %s", (_name, lines) => {
    expect(audit("REVIEW.md", ...lines)).toStrictEqual([]);
  });

  it.each([
    ["in a longer fence", ["````md", "```", ...risks("2020-01-01"), "```", "````"]],
    ["in a fence of the other kind", ["~~~md", "```", ...risks("2020-01-01"), "~~~"]],
    ["in a fence that a line with a language doesn't close", ["```md", "```js", ...risks("2020-01-01"), "```"]],
    ["in a fence of a list", ["- ```md", ...risks("2020-01-01").map((line) => `  ${line}`), "  ```"]],
  ])("leaves out a table %s", (_name, lines) => {
    expect(audit("REVIEW.md", ...lines)).toStrictEqual([]);
  });

  it.each([
    ["a block in a list", ["- ```sh", "  make", "  ```"]],
    ["a block in a numbered list", ["1. ```sh", "   make", "   ```"]],
    ["three backticks inside a line", ["```make``` builds it."]],
    ["a block with a longer end", ["```sh", "make", "`````"]],
  ])("reads the table after %s", (_name, lines) => {
    expect(audit("REVIEW.md", ...lines, ...risks("2026-01-01")).map(([, date]) => date)).toStrictEqual(["2026-01-01"]);
  });

  it("goes on after a smaller heading with the same words", () => {
    const table = (date: string): string[] => risks(date).slice(1);
    const lines = [
      ...risks("2026-01-01"),
      "### Accepted risks of the API",
      ...table("2026-02-02"),
      "### Others",
      ...table("2026-03-03"),
      "## Support",
      ...table("2026-04-04"),
    ];
    const dates = audit("REVIEW.md", ...lines).map(([, date]) => date);
    expect(dates).toStrictEqual(["2026-01-01", "2026-02-02", "2026-03-03"]);
  });

  it("goes on with a smaller heading, and with a second table", () => {
    const lines = [...risks("2026-01-01"), "", "### Older ones", ...risks("2026-02-02").slice(1)];
    expect(audit("REVIEW.md", ...lines).map(([, date]) => date)).toStrictEqual(["2026-01-01", "2026-02-02"]);
  });

  it("reads no table in a file that is no Markdown", () => {
    expect(audit("src/a.ts", ...risks("2020-01-01"))).toStrictEqual([]);
  });
});

describe("the command", () => {
  const SCRIPT = join(import.meta.dirname, "check-expiry.ts");

  function run(files: Readonly<Record<string, string>>, add: readonly string[] = ["."]) {
    const dir = mkdtempSync(join(tmpdir(), "check-expiry-"));
    try {
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
      }
      spawnSync("git", ["init", "--quiet"], { cwd: dir });
      if (add.length > 0) spawnSync("git", ["add", "--", ...add], { cwd: dir });
      const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8" });
      return { status, stdout, stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("names each place, and fails", () => {
    const { status, stderr } = run({
      "REVIEW.md": risks("2020-01-01").join("\n"),
      "src/my file.ts": `// ${marker("2020-02-02")} (#7)\n`,
      "src/é.ts": `// ${marker("2020-03-03")}\n`,
      "src/b.ts": `// ${marker("TBD")}\n`,
    });
    expect(status).toBe(1);
    expect(stderr).toContain("REVIEW.md:5: expired on 2020-01-01: | Risk 0 | Nobody is hurt | 2020-01-01 |");
    expect(stderr).toContain("src/my file.ts:1: expired on 2020-02-02: ");
    expect(stderr).toContain("src/é.ts:1: expired on 2020-03-03: ");
    expect(stderr).toContain("src/b.ts:1: `TBD` is no date such as 2027-01-31: ");
  });

  it("passes when nothing has passed, or there is no date at all", () => {
    expect(run({ "src/a.ts": `// ${marker("9999-12-31")}\n` }).status).toBe(0);
    expect(run({ "src/a.ts": "export const a = 1;\n" }).status).toBe(0);
  });

  it("doesn't read a file that git doesn't track", () => {
    expect(run({ "src/a.ts": "", "notes.ts": `// ${marker("2020-01-01")}\n` }, ["src/a.ts"]).status).toBe(0);
  });
});
