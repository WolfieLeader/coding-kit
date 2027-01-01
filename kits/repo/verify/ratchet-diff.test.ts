import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** Path → text. A file that `undefined` stands for is deleted. */
type Files = Readonly<Record<string, string | undefined>>;

const disables = (count: number): string =>
  "// oxlint-disable-next-line no-console -- the answer of a command\nconsole.log(1);\n".repeat(count);
/** Code enough for Git to see that a file moved. */
const BODY = Array.from({ length: 20 }, (_, i) => `export const value${String(i)} = ${String(i)};\n`).join("");

describe("ratchet-diff", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ratchet-diff-test-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const env = { ...process.env, VERIFY_BASE: undefined, GITHUB_STEP_SUMMARY: undefined };
  const run = (program: string, args: readonly string[]) =>
    spawnSync(program, args, { cwd: dir, encoding: "utf8", env });
  const ratchet = (...args: readonly string[]) => {
    const script = join(import.meta.dirname, "ratchet-diff.ts");
    const { status, stdout, stderr } = run(process.execPath, [script, "--base=main", ...args]);
    return { status, stdout, stderr };
  };
  /** A branch that turns `before`, which `main` has, into `after`. */
  const branch = (before: Files, after: Files): void => {
    const git = (...args: readonly string[]): void => {
      expect(run("git", args)).toMatchObject({ status: 0 });
    };
    const commit = (files: Files): void => {
      for (const [file, text] of Object.entries(files)) {
        rmSync(join(dir, file), { force: true });
        if (text === undefined) continue;
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
      }
      git("add", "--all");
      git("commit", "-q", "--no-verify", "--allow-empty", "-m", "a");
    };
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    commit(before);
    git("checkout", "-q", "-b", "topic");
    commit(after);
  };

  it.each([
    ["3 -> 3", { "a.ts": disables(3) }, { "a.ts": `${BODY}${disables(3)}` }, "no count went up"],
    ["3 -> 2", { "a.ts": disables(3) }, { "a.ts": disables(2) }, "better: a.ts: suppressions 3 -> 2 (-1)\n"],
    ["a deleted file", { "a.ts": disables(3) }, { "a.ts": undefined }, "better: a.ts: suppressions 3 -> 0 (-3)\n"],
    [
      "a renamed file",
      { "a.ts": `${BODY}${disables(3)}` },
      { "a.ts": undefined, "lib/b.ts": `${BODY}${disables(3)}` },
      "no count went up against main. Files that this branch touches: 1.",
    ],
    [
      "a file that is split in two",
      { "a.ts": disables(3) },
      { "a.ts": disables(1), "b.ts": disables(2) },
      "moved: b.ts: suppressions 0 -> 2 (+2)\n",
    ],
  ])("passes %s", (_, before, after, says) => {
    branch(before, after);
    const { status, stdout, stderr } = ratchet();
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(stdout).toContain(says);
  });

  it.each([
    ["3 -> 4", { "a.ts": disables(3) }, { "a.ts": disables(4) }, "a.ts: suppressions 3 -> 4 (+1)\n"],
    ["a new file, 0 -> 1", {}, { "b.py": "import os  # noqa: F401\n" }, "b.py: suppressions 0 -> 1 (+1)\n"],
    ["a new marker", { "a.go": "" }, { "a.go": "// TODO: remove\n" }, "a.go: todos 0 -> 1 (+1)\n"],
  ])("fails %s, and only reports it with --shadow", (_, before, after, says) => {
    branch(before, after);
    const hard = ratchet();
    expect({ status: hard.status, stderr: hard.stderr }).toStrictEqual({ status: 1, stderr: "" });
    expect(hard.stdout).toContain(`error: ${says}`);

    const trial = ratchet("--shadow");
    expect({ status: trial.status, stderr: trial.stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(trial.stdout).toContain(`shadow: ${says}`);
    expect(trial.stdout).toContain("It is a trial, and stops nothing.\n");
  });

  it("counts what a linter prints, with the config of the branch on both sides", () => {
    // It finds what the rules file names, and that file is new.
    const linter = `
      import { readFileSync } from "node:fs";
      const word = readFileSync("rules.txt", "utf8").trim();
      console.log(JSON.stringify({ "a.ts": { [word]: readFileSync("a.ts", "utf8").split(word).length - 1 } }));
    `;
    branch({ "lint.mjs": linter, "a.ts": "bad bad\n" }, { "rules.txt": "bad\n", "a.ts": "bad bad bad\n" });
    const command = "--command=node lint.mjs";
    const { status, stdout } = ratchet(command, "--config=rules.txt");
    expect(status).toBe(1);
    expect(stdout).toContain("error: a.ts: bad 2 -> 3 (+1)\n");

    const without = ratchet(command);
    expect(without.status).toBe(2);
    expect(without.stderr).toContain("pass --config");
  });

  it.each(["nope", "--octopus"])("exits 2 when it can't compare with %s, also with --shadow", (base) => {
    branch({}, { "a.ts": disables(1) });
    expect(ratchet("--shadow", `--base=${base}`)).toStrictEqual({
      status: 2,
      stdout: "",
      stderr: `node scripts/ratchet-diff.ts: no commit in common with ${base}: fetch it, or name another one with --base\n`,
    });
  });
});
