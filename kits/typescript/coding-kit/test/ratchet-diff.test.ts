import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ratchetDiff } from "../src/bin/ratchet-diff.ts";

/** Path → text. A file that `undefined` stands for is deleted. */
type Files = Readonly<Record<string, string | undefined>>;

/** A file with this many suppressions. */
const disables = (count: number, rest = ""): string =>
  `${"// oxlint-disable-next-line no-console -- the answer of a command\nconsole.log(1);\n".repeat(count)}${rest}`;
/** Code enough for Git to see that a file moved. */
const BODY = Array.from({ length: 20 }, (_, i) => `export const value${String(i)} = ${String(i)};\n`).join("");

describe("ratchet-diff", () => {
  let dir = "";
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-diff-test-")));
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const git = (...args: readonly string[]): string => {
    const { status, stdout, stderr } = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
    return stdout;
  };
  const write = (files: Files): void => {
    for (const [file, text] of Object.entries(files)) {
      const full = path.join(dir, file);
      fs.rmSync(full, { force: true });
      if (text === undefined) continue;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
    }
  };
  const commit = (files: Files): void => {
    write(files);
    git("add", "--all");
    git("commit", "-q", "--no-verify", "--allow-empty", "-m", "a");
  };
  /** A branch that turns the files of `main` from `before` into `after`. */
  const branch = (before: Files, after: Files): void => {
    commit({ "README.md": "# a\n", ...before });
    git("checkout", "-q", "-b", "topic");
    commit(after);
  };
  const run = (args: readonly string[] = [], env: NodeJS.ProcessEnv = {}) =>
    ratchetDiff("coding-kit ratchet-diff", ["--base=main", ...args], {
      cwd: dir,
      env: { PATH: process.env["PATH"], HOME: dir, ...env },
    });
  const rows = (args: readonly string[] = []): { readonly code: number; readonly [list: string]: unknown } => {
    const { code, stdout, stderr } = run(["--json", ...args]);
    expect(stderr).toBe("");
    const answer: object = JSON.parse(stdout);
    return { code, ...answer };
  };
  const row = (file: string, metric: string, base: number, head: number) => ({
    file,
    metric,
    base,
    head,
    delta: head - base,
  });

  describe("compares a file with what it was", () => {
    it("passes 3 -> 3, also when the lines moved", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": `${BODY}${disables(3)}` });
      expect(rows()).toMatchObject({ code: 0, ok: true, files: 1, regressions: [], moved: [], improvements: [] });
    });

    it("passes 3 -> 2, and says that it got better", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(2) });
      expect(rows()).toMatchObject({
        code: 0,
        ok: true,
        regressions: [],
        improvements: [row("src/a.ts", "suppressions", 3, 2)],
      });
      expect(run().stdout).toContain("better: src/a.ts: suppressions 3 -> 2 (-1)\n");
    });

    it("fails 3 -> 4 with the file, the metric, both counts and the difference", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(4) });
      expect(rows()).toMatchObject({
        code: 1,
        ok: false,
        shadow: false,
        regressions: [row("src/a.ts", "suppressions", 3, 4)],
      });
      const { code, stdout, stderr } = run();
      expect({ code, stderr }).toStrictEqual({ code: 1, stderr: "" });
      expect(stdout).toContain("error: src/a.ts: suppressions 3 -> 4 (+1)\n");
    });

    it("fails a new file, 0 -> 1, also one that Git doesn't know yet", () => {
      branch({}, { "src/new.ts": disables(1) });
      write({ "src/newer.ts": disables(1) });
      expect(rows()).toMatchObject({
        code: 1,
        regressions: [row("src/new.ts", "suppressions", 0, 1), row("src/newer.ts", "suppressions", 0, 1)],
      });
    });

    it("passes a deleted file, 3 -> 0", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": undefined });
      expect(rows()).toMatchObject({ code: 0, improvements: [row("src/a.ts", "suppressions", 3, 0)] });
    });

    it("follows a file to its new name", () => {
      branch({ "src/a.ts": disables(3, BODY) }, { "src/a.ts": undefined, "lib/b.ts": disables(3, BODY) });
      expect(rows()).toMatchObject({ code: 0, files: 1, regressions: [], moved: [], improvements: [] });

      write({ "lib/b.ts": disables(4, BODY) });
      expect(rows()).toMatchObject({
        code: 1,
        regressions: [{ ...row("lib/b.ts", "suppressions", 3, 4), from: "src/a.ts" }],
      });
      expect(run().stdout).toContain("error: lib/b.ts (was src/a.ts): suppressions 3 -> 4 (+1)\n");
    });

    it("compares with the commit that the branch started from, and not with what main has now", () => {
      branch({ "src/a.ts": disables(3) }, { "src/b.ts": BODY });
      git("checkout", "-q", "main");
      commit({ "src/a.ts": disables(1), "src/b.ts": undefined });
      git("checkout", "-q", "topic");
      expect(rows()).toMatchObject({ code: 0, files: 1, regressions: [] });
    });

    it("leaves a file alone that the branch doesn't touch", () => {
      branch({ "src/old.ts": disables(9) }, { "src/a.ts": BODY });
      expect(rows()).toMatchObject({ code: 0, files: 1, regressions: [], improvements: [] });
    });
  });

  describe("counts over all the files that the branch touches", () => {
    it("passes a file that is split in two, and shows what moved", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(1), "src/b.ts": disables(2) });
      expect(rows()).toMatchObject({
        code: 0,
        regressions: [],
        moved: [row("src/b.ts", "suppressions", 0, 2)],
        improvements: [row("src/a.ts", "suppressions", 3, 1)],
      });
      expect(run().stdout).toContain("moved: src/b.ts: suppressions 0 -> 2 (+2)\n");
    });

    it("fails when a file takes more than the others gave up, and says by how much", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(2), "src/b.ts": disables(2) });
      expect(rows()).toMatchObject({
        code: 1,
        totals: expect.arrayContaining([{ metric: "suppressions", base: 3, head: 4, delta: 1 }]),
        regressions: [row("src/b.ts", "suppressions", 0, 2)],
      });
      expect(run().stdout).toContain("suppressions 3 -> 4 (+1) in the files that this branch touches");
    });

    it("lets no metric pay for another", () => {
      const todo = "// TODO: remove this\n";
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": `${disables(1)}${todo}` });
      expect(rows()).toMatchObject({ code: 1, regressions: [row("src/a.ts", "todos", 0, 1)] });
    });
  });

  describe("--shadow", () => {
    it("reports 3 -> 4, says that it is a trial, and exits 0", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(4) });
      const { code, stdout } = run(["--shadow"]);
      expect(code).toBe(0);
      expect(stdout).toContain("shadow: src/a.ts: suppressions 3 -> 4 (+1)\n");
      expect(stdout).toContain("It is a trial, and stops nothing.\n");
      expect(rows(["--shadow"])).toMatchObject({
        code: 0,
        ok: false,
        shadow: true,
        regressions: [row("src/a.ts", "suppressions", 3, 4)],
      });
    });

    it("says nothing about a trial when no count went up", () => {
      branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(3, BODY) });
      const { code, stdout } = run(["--shadow"]);
      expect(code).toBe(0);
      expect(stdout).not.toContain("trial");
    });

    it("still exits 2 when it could not compare", () => {
      branch({}, {});
      expect(run(["--shadow", "--base=nope"]).code).toBe(2);
    });
  });

  it("puts what went up in the summary of a GitHub job, and nothing else", () => {
    const summary = path.join(dir, ".git/summary.md");
    branch({ "src/a.ts": disables(1) }, { "src/a.ts": disables(2) });
    const { stdout } = run(["--shadow"], { GITHUB_STEP_SUMMARY: summary });
    expect(fs.readFileSync(summary, "utf8")).toBe(`### Ratchet (shadow)\n\n\`\`\`text\n${stdout}\`\`\`\n`);

    fs.rmSync(summary);
    write({ "src/a.ts": disables(1) });
    run([], { GITHUB_STEP_SUMMARY: summary });
    expect(fs.existsSync(summary)).toBe(false);
  });

  it("writes a line break in a file's name as \\n, so a name can't add a line", () => {
    branch({}, { "src/a\n::error::b.ts": disables(1) });
    expect(run().stdout).toContain(String.raw`error: src/a\n::error::b.ts: suppressions 0 -> 1 (+1)`);
  });

  describe("what it counts", () => {
    /** Each text in a file of its own, as a branch that adds them all. Every example has one row. */
    const counted = (examples: readonly (readonly [file: string, text: string])[]): readonly string[] => {
      const files = examples.map(([file, text], i) => [`${String(i)}/${file}`, `${text}\n`] as const);
      branch({}, Object.fromEntries(files));
      const { stdout } = run();
      return files.map(([file]) => {
        const found = stdout.split("\n").filter((line) => line.startsWith(`error: ${file}: `));
        return found.map((line) => line.slice(`error: ${file}: `.length)).join();
      });
    };

    const SUPPRESSIONS = [
      ["a.ts", "foo(); // oxlint-disable-line no-foo -- why"],
      ["a.tsx", "<a>{/* eslint-disable-next-line no-foo */}</a>"],
      ["a.mts", "// @ts-expect-error -- the types are wrong"],
      ["a.test.ts", "// @ts-ignore"],
      ["a.ts", "// biome-ignore lint/a: why"],
      ["a.vue", "<!-- eslint-disable-next-line vue/no-v-html -->"],
      ["a.html", "<!-- [html-validate-disable-next void-style -- why] -->"],
      ["a.css", "/* stylelint-disable-next-line a */"],
      ["a.ts", "// deno-lint-ignore no-explicit-any"],
      ["a.ts", "// deno-lint-ignore-file"],
      ["a.go", "f() //nolint:errcheck // why"],
      ["a.go", "md5.New() // #nosec G401"],
      ["a.go", "//gosec:disable G204"],
      ["a.cpp", "f(); // NOLINT"],
      ["a.h", "// NOLINTNEXTLINE(google-explicit-constructor)"],
      ["a.cc", "// NOLINTBEGIN"],
      ["a.py", "import os  # noqa: F401"],
      ["a.py", "import os  # NOQA: F401"],
      ["a.py", "import os  # NoQA"],
      ["a.py", "# ruff: NOQA: F401"],
      ["a.py", "import os  # ruff: ignore[F401]"],
      ["a.py", "# ruff: file-ignore[F401]"],
      ["a.py", "# ruff: disable[F401]"],
      ["a.py", "# pylint: disable=unused-import"],
      ["a.py", "# pylint: skip-file"],
      ["a.py", "x = f()  # type: ignore[no-any]"],
      ["a.rs", "#[allow(dead_code)]"],
      ["a.rs", "#![allow(dead_code)]"],
      ["A.kt", '@Suppress("UNCHECKED_CAST")'],
      ["A.java", '@SuppressWarnings ("unchecked")'],
      ["a.swift", "// swiftlint:disable:next force_cast"],
      ["A.cs", "#pragma warning disable CA1822"],
      ["a.sh", "# shellcheck disable=SC2086"],
      ["Dockerfile", "# hadolint ignore=DL3008"],
      ["ci.yml", "- uses: a/b@v1 # zizmor: ignore[unpinned-uses]"],
      ["a.sql", "-- squawk-ignore ban-drop-column"],
    ] as const;
    it("one suppression in each of these", () => {
      expect(counted(SUPPRESSIONS)).toStrictEqual(SUPPRESSIONS.map(() => "suppressions 0 -> 1 (+1)"));
    });

    const MARKERS = [
      ["a.ts", "// TODO: remove this"],
      ["a.ts", "f(); /* the FIXME of last week */"],
      ["a.ts", "/**\n * TODO(team): say why\n */"],
      ["a.py", "# TODO remove this"],
      ["a.sql", "-- FIXME"],
      ["a.html", "<!-- TODO -->"],
    ] as const;
    it("one marker in each of these", () => {
      expect(counted(MARKERS)).toStrictEqual(MARKERS.map(() => "todos 0 -> 1 (+1)"));
    });

    it("one in a bundle of 5 MB on one line, without reading it again for each comment", () => {
      branch({}, { "a.js": `${"f(/*c*/a, //b".repeat(400_000)}\n// TODO\n` });
      expect(rows()).toMatchObject({ regressions: [row("a.js", "todos", 0, 1)] });
    });

    const NEITHER = {
      "a string that holds a comment": ["a.ts", 'lint("// oxlint-disable-next-line a", "/* TODO */");'],
      "a name": ["a.ts", 'const status: "TODO" | "DONE" = TODO; // what is left'],
      "a web address": ["a.ts", "fetch(`https://example.com/TODO`);"],
      "a file's name after a glob": ["a.ts", 'const files = ["src/**/*.ts", "@/*", "{a,b}/*", "docs/TODO.md"];'],
      "a heading in a link": ["a.sh", "open README.md#TODO"],
      "prose about a rule": ["a.ts", "// the rule asks for a reason in an oxlint-disable comment"],
      "a comment that turns a rule on": ["a.ts", "/* eslint-enable no-foo */"],
      "the end of a range in C++": ["a.cpp", "// NOLINTEND"],
      "the end of a range in Python": ["a.py", "# ruff: enable[F401]"],
      "a comment of another language": ["a.ts", "const a = 1; # noqa"],
      "a test that asserts a type error": ["a.test.ts", "// @ts-expect-error -- a string is no id"],
      documentation: ["README.md", "<!-- TODO --> `// oxlint-disable-next-line a`"],
      "generated code": ["src/generated/client.ts", "/* eslint-disable */\n// TODO"],
      "a minified file": ["web/a.min.js", "/* eslint-disable */"],
      "a fixture": ["testdata/a.go", "f() //nolint"],
    } as const;
    it("none of these", () => {
      const found = counted(Object.values(NEITHER));
      expect(Object.fromEntries(Object.keys(NEITHER).map((name, i) => [name, found[i]]))).toStrictEqual(
        Object.fromEntries(Object.keys(NEITHER).map((name) => [name, ""])),
      );
    });

    it("not the file that a link leads to", () => {
      branch({ "src/a.ts": disables(2) }, {});
      fs.symlinkSync("src/a.ts", path.join(dir, "b.ts"));
      expect(rows()).toMatchObject({ code: 0, files: 1, regressions: [] });
    });

    it("not a submodule that moves", () => {
      const pin = (commit: string): void => {
        git("update-index", "--add", "--cacheinfo", `160000,${commit.repeat(40)},sub`);
        git("commit", "-q", "-m", "a");
      };
      fs.mkdirSync(path.join(dir, "sub"));
      pin("a");
      git("checkout", "-q", "-b", "topic");
      pin("b");
      write({ "a.ts": "// a\n" });
      expect(rows()).toMatchObject({ code: 0, files: 2, regressions: [] });
      expect(run(["--command=echo {}"])).toMatchObject({ code: 0, stderr: "" });
    });

    it("rules that a linter's config turns off, when --metrics asks for them", () => {
      const config = (...rules: readonly string[]): string =>
        `export default { rules: { a: "error", ${rules.map((rule) => `"${rule}": "off"`).join(", ")} } };\n`;
      branch({ "oxlint.config.ts": config("b") }, { "oxlint.config.ts": config("b", "c"), "src/a.ts": disables(1) });
      expect(rows(["--metrics=overrides"])).toMatchObject({
        code: 1,
        regressions: [row("oxlint.config.ts", "overrides", 1, 2)],
      });
      expect(rows(["--metrics", "overrides, todos"])).toMatchObject({ code: 1, files: 2 });
      expect(rows()).toMatchObject({ regressions: [row("src/a.ts", "suppressions", 0, 1)] });
    });
  });

  describe("--command", () => {
    /** A linter of one rule, `no-<word>`, whose word is in its config. It prints JSON as Oxlint, Ruff or golangci-lint. */
    const LINTER = `
      import fs from "node:fs";
      import path from "node:path";
      const [, , shape, config] = process.argv;
      const word = fs.readFileSync(config, "utf8").trim();
      const files = fs.readdirSync("src").map((name) => "src/" + name);
      const found = files.flatMap((file) => fs.readFileSync(file, "utf8").split(word).slice(1).map(() => file));
      const rule = "no-" + word;
      const shapes = {
        oxlint: () => ({ diagnostics: found.map((filename) => ({ filename, code: rule })), number_of_files: 1 }),
        ruff: () => found.map((file) => ({ filename: path.resolve(file), code: rule })),
        golangci: () => ({ Issues: found.map((Filename) => ({ FromLinter: rule, Pos: { Filename } })), Report: {} }),
        map: () => Object.fromEntries(files.map((file) => [file, { [rule]: found.filter((f) => f === file).length }])),
        parse: () => ({ diagnostics: found.map((filename) => ({ filename, message: "Unexpected token" })) }),
      };
      console.log(JSON.stringify(shapes[shape]()));
      process.exit(found.length > 0 ? 1 : 0);
    `;
    const node = JSON.stringify(process.execPath).slice(1, -1);
    const lint = (shape: string): string => `--command=${node} lint.mjs ${shape} rule.txt`;
    const main = { "lint.mjs": LINTER, "rule.txt": "bad\n" };

    it.each(["oxlint", "ruff", "golangci", "map"])("counts each rule in what %s prints", (shape) => {
      branch(
        { ...main, "src/a.ts": "bad bad bad\n", "src/b.ts": "bad\n", "src/old.ts": "bad\n" },
        { "src/a.ts": "bad bad bad bad\n", "src/b.ts": "good\n", "src/c.ts": "bad\n" },
      );
      expect(rows([lint(shape)])).toMatchObject({
        code: 1,
        files: 3,
        totals: [{ metric: "no-bad", base: 4, head: 5, delta: 1 }],
        regressions: [row("src/a.ts", "no-bad", 3, 4), row("src/c.ts", "no-bad", 0, 1)],
        improvements: [row("src/b.ts", "no-bad", 1, 0)],
      });
    });

    it("counts a finding without a rule too, such as code that doesn't parse", () => {
      branch({ ...main, "src/a.ts": "good\n" }, { "src/a.ts": "bad\n" });
      expect(rows([lint("parse")])).toMatchObject({ code: 1, regressions: [row("src/a.ts", "no rule", 0, 1)] });
    });

    it("counts the suppressions beside it only when --metrics asks for them", () => {
      branch({ ...main, "src/a.ts": "bad\n" }, { "src/a.ts": disables(1) });
      expect(rows([lint("map")])).toMatchObject({ code: 0, regressions: [] });
      expect(rows([lint("map"), "--metrics=suppressions"])).toMatchObject({
        code: 1,
        regressions: [row("src/a.ts", "suppressions", 0, 1)],
        improvements: [row("src/a.ts", "no-bad", 1, 0)],
      });
    });

    // A new rule finds old code in every file. Only what the branch adds counts.
    it("judges both sides by the branch's config when --config names it", () => {
      branch({ "lint.mjs": LINTER, "src/a.ts": "bad bad\n" }, { "rule.txt": "bad\n", "src/a.ts": "bad bad // a\n" });
      const { code, stderr } = run([lint("oxlint")]);
      expect(code).toBe(2);
      expect(stderr).toContain("in the files of the base. When this branch adds a file that it reads, pass --config\n");
      expect(rows([lint("oxlint"), "--config=rule.txt"])).toMatchObject({ code: 0, regressions: [] });

      write({ "src/a.ts": "bad bad bad\n" });
      expect(rows([lint("oxlint"), "--config=rule.txt"])).toMatchObject({
        code: 1,
        regressions: [row("src/a.ts", "no-bad", 2, 3)],
      });
    });

    it("finds the installed packages on both sides, and leaves them as they are", () => {
      const installed = { ".gitignore": "node_modules\n", "packages/a/package.json": "{}\n" };
      branch({ ...installed, "src/a.ts": "a\n" }, { "src/a.ts": "b\n" });
      const bin = "#!/bin/sh\ncat packages/a/node_modules/answer.json\n";
      write({ "node_modules/.bin/lint": bin, "packages/a/node_modules/answer.json": '{ "src/a.ts": { "a": 1 } }' });
      fs.chmodSync(path.join(dir, "node_modules/.bin/lint"), 0o755);
      expect(rows(["--command=lint --json"])).toMatchObject({ code: 0, totals: [{ metric: "a", base: 1, head: 1 }] });
      expect(fs.readFileSync(path.join(dir, "node_modules/.bin/lint"), "utf8")).toBe(bin);
    });

    it.each([
      ["a program that isn't there", "no-such-linter", "ENOENT"],
      ["another exit code than 0 and 1", `${node} --eval process.exit(3)`, "ended with 3"],
      ["nothing to run", " ", "--command names no program"],
      ["text", "git --version", "printed no JSON"],
    ])("exits 2 for %s", (_, command, says) => {
      branch({}, { "a.ts": "a\n" });
      const { code, stdout, stderr } = run([`--command=${command}`]);
      expect({ code, stdout }).toStrictEqual({ code: 2, stdout: "" });
      expect(stderr).toContain(says);
    });

    it.each([
      ["null", "printed no JSON list or object"],
      ['{ "a.ts": { "a": "1" } }', "can't read a finding"],
      ['{ "a.ts": { "a": -1 } }', "can't read a finding"],
      ['[{ "code": "a" }]', "can't read a finding"],
      ['{ "error": "bad config" }', "printed JSON that isn't the findings of a linter"],
      ['{ "a.ts": 3 }', "printed JSON that isn't the findings of a linter"],
      ['{ "results": [], "errors": [] }', "printed JSON that isn't the findings of a linter"],
      ['{ "diagnostics": null }', "printed JSON that isn't the findings of a linter"],
      ['{ "Issues": {} }', "printed JSON that isn't the findings of a linter"],
    ])("exits 2 for an answer such as %s, and doesn't read it as no findings", (answer, says) => {
      branch({ "answer.json": answer }, { "a.ts": "a\n" });
      expect(run(["--command=cat answer.json"])).toMatchObject({ code: 2, stderr: expect.stringContaining(says) });
    });
  });

  describe("--config", () => {
    const command = "--command=echo {}";
    /** A folder beside the repository, with a file that nothing may write to. */
    let outside = "";
    beforeEach(() => {
      outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-diff-outside-")));
      fs.writeFileSync(path.join(outside, "lint.json"), "theirs");
    });
    afterEach(() => {
      fs.rmSync(outside, { recursive: true, force: true });
    });

    it.each(["../lint.json", "a/../../lint.json", "/etc/hosts"])("refuses %s, outside the repository", (file) => {
      branch({}, { "a.ts": "a\n" });
      const { code, stdout, stderr } = run([command, `--config=${file}`]);
      expect({ code, stdout }).toStrictEqual({ code: 2, stdout: "" });
      expect(stderr).toContain(`--config ${file} is outside the repository`);
    });

    it("writes nothing through a folder that was a link where the branch started", () => {
      commit({});
      fs.symlinkSync(outside, path.join(dir, "config"));
      commit({});
      git("checkout", "-q", "-b", "topic");
      fs.unlinkSync(path.join(dir, "config"));
      commit({ "config/lint.json": "ours", "config/new/lint.json": "ours" });
      for (const file of ["config/lint.json", "config/new/lint.json"]) {
        const { code, stderr } = run([command, `--config=${file}`]);
        expect(code).toBe(2);
        expect(stderr).toContain(`--config ${file} is behind a link out of the repository`);
      }
      expect(fs.readdirSync(outside)).toStrictEqual(["lint.json"]);
      expect(fs.readFileSync(path.join(outside, "lint.json"), "utf8")).toBe("theirs");
    });

    it("replaces a file that was a link, and follows a folder that was one inside the repository", () => {
      const target = path.join(outside, "lint.json");
      commit({ "configs/a.json": "{}", "a.ts": "a\n" });
      fs.symlinkSync(target, path.join(dir, "lint.json"));
      fs.symlinkSync("configs", path.join(dir, "linked"));
      commit({});
      git("checkout", "-q", "-b", "topic");
      commit({ "lint.json": '{ "a.ts": { "a": 1 } }', "linked/a.json": undefined, "a.ts": "b\n" });
      write({ "configs/a.json": "{}" });
      expect(rows(["--command=cat lint.json", "--config=lint.json", "--config=linked/a.json"])).toMatchObject({
        code: 0,
        totals: [{ metric: "a", base: 1, head: 1 }],
      });
      expect(fs.readFileSync(target, "utf8")).toBe("theirs");
    });
  });

  // A checkout without credentials, as the workflow has, can't fetch what an older commit points to.
  it("downloads nothing from Git LFS for the files of the base", () => {
    const smudge = 'if [ "$GIT_LFS_SKIP_SMUDGE" = 1 ]; then cat; else exit 1; fi';
    branch({ "a.bin": "old pointer\n" }, { "a.bin": "new pointer\n", ".gitattributes": "*.bin filter=lfs\n" });
    git("config", "filter.lfs.smudge", smudge);
    git("config", "filter.lfs.clean", "cat");
    git("config", "filter.lfs.required", "true");
    expect(run()).toMatchObject({ code: 0, stderr: "" });
    expect(run(["--command=echo {}"])).toMatchObject({ code: 0, stderr: "" });
  });

  it("leaves no folder behind, and the repository as it was", () => {
    branch({ "src/a.ts": disables(3) }, { "src/a.ts": disables(4) });
    const temp = path.join(dir, ".git/temp");
    fs.mkdirSync(temp);
    vi.stubEnv("TMPDIR", temp);
    run(["--command=git --version"]);
    run();
    vi.unstubAllEnvs();
    expect(fs.readdirSync(temp)).toStrictEqual([]);
    expect(git("status", "--porcelain")).toBe("");
  });

  describe("what it can't compare", () => {
    it.each([
      ["a base that isn't there", ["--base=nope"], "no commit in common with nope: fetch it"],
      ["an option in place of a base", ["--base=--octopus"], "no commit in common with --octopus"],
      ["another one", ["--base=--independent"], "no commit in common with --independent"],
      ["a third one", ["--base=--fork-point"], "no commit in common with --fork-point"],
      ["a metric that it doesn't know", ["--metrics=suppressions,todo"], '"todo" is no metric'],
      ["an option that it doesn't know", ["--shadw"], "--shadw"],
      ["a config and no command", ["--config=a.json"], "--config needs --command"],
    ])("exits 2 for %s", (_, args, says) => {
      branch({}, { "a.ts": disables(1) });
      const { code, stdout, stderr } = run(args);
      expect({ code, stdout }).toStrictEqual({ code: 2, stdout: "" });
      expect(stderr).toContain(says);
    });

    it("exits 2 in a folder that is no repository", () => {
      fs.rmSync(path.join(dir, ".git"), { recursive: true });
      expect(run()).toMatchObject({ code: 2, stderr: expect.stringContaining("not a git repository") });
    });
  });

  it("takes its base from VERIFY_BASE, and works in a folder of the repository", () => {
    branch({ "src/a.ts": disables(1) }, { "src/a.ts": disables(2) });
    const options = { cwd: path.join(dir, "src"), env: { PATH: process.env["PATH"], VERIFY_BASE: "main" } };
    expect(ratchetDiff("a", [], options).stdout).toContain("error: src/a.ts: suppressions 1 -> 2 (+1)\n");
  });

  it("is the same code as the script that other repositories copy", () => {
    const read = (file: string): string => fs.readFileSync(path.resolve(import.meta.dirname, file), "utf8");
    const own = read("../src/bin/ratchet-diff.ts");
    const copy = read("../../../repo/verify/ratchet-diff.ts");
    expect(copy.slice(0, own.length)).toBe(own);
    expect(copy.slice(own.length)).toMatch(/^\nif \(import\.meta\.main\) \{\n(?: {2}.+\n)+\}\n$/);
  });
});
