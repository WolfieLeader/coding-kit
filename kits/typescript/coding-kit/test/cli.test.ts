import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const src = path.resolve(import.meta.dirname, "../src");

describe("coding-kit", () => {
  let dir = "";
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-cli-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const run = (args: readonly string[], bin = path.join(src, "bin/coding-kit.ts")) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: "utf8" });
    return { status, stdout, stderr };
  };
  /** Runs `command` on a schemas file with this text, and with `kit` for the CLI. */
  const prebuild = (command: "effect" | "zod", text: string, bin?: string) => {
    fs.writeFileSync(path.join(dir, "schemas.mjs"), text);
    return run([`${command}-prebuild`, "schemas.mjs", "--out", `schemas.${command}.gen.js`, "--check"], bin);
  };
  /** The CLI in a project that has none of the optional peers. */
  const withoutPeers = (): string => {
    fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "module" }');
    for (const folder of ["bin", "effect", "zod"]) {
      fs.cpSync(path.join(src, folder), path.join(dir, "src", folder), { recursive: true });
    }
    return path.join(dir, "src/bin/coding-kit.ts");
  };

  it.each([["--help"], ["-h"], ["zod-prebuild --help"], ["effect-prebuild -h"], ["pr-stats --help"]])(
    "prints its usage for %s",
    (args) => {
      expect(run(args.split(" "))).toStrictEqual({
        status: 0,
        stdout: expect.stringMatching(
          /^usage: coding-kit zod-prebuild .*\nusage: coding-kit effect-prebuild .*\nusage: coding-kit pr-stats .*\nusage: coding-kit ratchet-diff .*\n$/,
        ),
        stderr: "",
      });
    },
  );

  describe("pr-stats", () => {
    const git = (...args: readonly string[]): void => {
      const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
      const { status, stderr } = spawnSync("git", [...identity, ...args], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull },
      });
      expect(status, stderr).toBe(0);
    };
    beforeEach(() => {
      git("init", "--quiet", "--initial-branch=main");
      fs.writeFileSync(path.join(dir, "a.ts"), "one\ntwo\nthree\nfour\n");
      git("add", "--all");
      git("commit", "--quiet", "-m", "chore: start");
      git("switch", "--quiet", "--create", "feature");
      fs.mkdirSync(path.join(dir, "src"));
      git("mv", "a.ts", "src/é.ts");
      fs.appendFileSync(path.join(dir, "src/é.ts"), "five\n");
      fs.writeFileSync(path.join(dir, "src/a.test.ts"), "one\n");
      git("add", "--all");
      git("commit", "--quiet", "-m", "feat: more");
    });

    it("counts what the branch changed since it left the base", () => {
      const { status, stdout, stderr } = run(["pr-stats", "--base", "main"]);
      expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
      expect(stdout).toContain("█ app +1 / -0 · ▓ tests +1 / -0 · ░ docs +0 / -0 · 2 files\n");
      expect(stdout).toContain("**Read:** `src/é.ts` (+1 / -0)\n");
      expect(JSON.parse(run(["pr-stats", "--base=main", "--json"]).stdout)).toMatchObject({ files: 2 });
    });

    it.each([
      ["a base that isn't there", ["--base=gone"], "gone...HEAD"],
      ["a base that reads as an option of git", ["--base=--output=x"], "--output=x...HEAD"],
      ["an option that it doesn't know", ["--bse=main"], "usage: coding-kit pr-stats"],
    ])("ends with 2 for %s", (_, args, says) => {
      const { status, stdout, stderr } = run(["pr-stats", ...args]);
      expect({ status, stdout, stderr }).toStrictEqual({
        status: 2,
        stdout: "",
        stderr: expect.stringContaining(says),
      });
      expect(fs.readdirSync(dir).toSorted()).toStrictEqual([".git", "src"]);
    });
  });

  // `--check` answers 1 for a stale file, so a check that could not run needs another code.
  it.each(["zod", "effect"] as const)("names the package %s when it is not installed", (peer) => {
    const missing = {
      status: 2,
      stdout: "",
      stderr: `coding-kit ${peer}-prebuild needs the package "${peer}", which is not installed.\n`,
    };
    const bin = withoutPeers();
    expect(prebuild(peer, "export const a = 1;\n", bin)).toStrictEqual(missing);
    expect(prebuild(peer, `import "${peer}/mini";\n`, bin)).toStrictEqual(missing);
  });

  it.each([
    [
      "names a scoped package that the schemas import",
      'import "@acme/shared/ids";',
      'needs the package "@acme/shared"',
    ],
    ["names a file that the schemas import", 'import "./gone.mjs";', "gone.mjs"],
    ["says what the schemas throw", 'throw new Error("no DATABASE_URL");', "no DATABASE_URL"],
    ["says what the schemas throw that is no error", 'throw "no DATABASE_URL";', "no DATABASE_URL"],
    [
      "says why it can't write a schema",
      `import * as z from "${import.meta.resolve("zod")}";\nconst a = z.string();\nexport { a as "not a name" };`,
      '"not a name" is not an identifier',
    ],
  ])("%s", (_, text, says) => {
    const { status, stderr } = prebuild("zod", text);
    expect({ status, stderr }).toStrictEqual({ status: 2, stderr: expect.stringContaining(says) });
    expect(stderr).not.toMatch(/^\s+at /m);
  });

  // Only the message of the error says nothing about which of the files that the schemas import is broken.
  it.each([
    ["a syntax error", "ids.mjs", "export const a = 1;\nexport const b = ;\n", "Unexpected token ';' (sub/ids.mjs:2)"],
    ["a syntax error in TypeScript", "ids.ts", "export const a: = 1;\n", "(sub/ids.ts:1)"],
    ["a name that a file doesn't export", "ids.mjs", 'import { nope } from "node:fs";\n', "(sub/ids.mjs:1)"],
    [
      "what a function of it throws",
      "ids.mjs",
      '\nconst load = () => {\n  throw new Error("no key");\n};\nload();\n',
      "no key (sub/ids.mjs:3)",
    ],
    ["a syntax error in a folder with a space", "my ids.mjs", "export const b = ;\n", "(sub/my ids.mjs:1)"],
  ])("says where it found %s", (_, file, text, says) => {
    fs.mkdirSync(path.join(dir, "sub"));
    fs.writeFileSync(path.join(dir, "sub", file), text);
    const { status, stderr } = prebuild("zod", `import "./sub/${file}";`);
    expect({ status, stderr }).toStrictEqual({ status: 2, stderr: expect.stringContaining(says) });
    expect(stderr).not.toMatch(/^\s+at /m);
  });

  describe("ratchet-diff", () => {
    const git = (...args: readonly string[]): void => {
      expect(spawnSync("git", args, { cwd: dir, encoding: "utf8" })).toMatchObject({ status: 0 });
    };
    /** A branch that turns one suppression into this many. */
    const branchWith = (count: number): void => {
      const write = (times: number): void => {
        fs.writeFileSync(path.join(dir, "a.ts"), "// oxlint-disable-next-line no-console -- why\n".repeat(times));
      };
      git("init", "-q", "-b", "main");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.com");
      write(1);
      git("add", ".");
      git("commit", "-q", "--no-verify", "-m", "a");
      git("checkout", "-q", "-b", "topic");
      write(count);
    };

    it.each([
      ["passes a count that stays", 1, [], 0, "no count went up"],
      ["fails one that goes up", 2, [], 1, "error: a.ts: suppressions 1 -> 2 (+1)\n"],
      ["only reports it with --shadow", 2, ["--shadow"], 0, "shadow: a.ts: suppressions 1 -> 2 (+1)\n"],
      ["prints JSON with --json", 2, ["--json"], 1, '"delta":1'],
    ])("%s", (_, count, args, status, says) => {
      branchWith(count);
      expect(run(["ratchet-diff", "--base", "main", ...args])).toStrictEqual({
        status,
        stdout: expect.stringContaining(says),
        stderr: "",
      });
    });

    it("explains its options, and exits 2 when it can't compare", () => {
      expect(run(["ratchet-diff", "--help"])).toStrictEqual({
        status: 0,
        stdout: expect.stringMatching(/^usage: coding-kit ratchet-diff .*\n[\s\S]* {2}--shadow /),
        stderr: "",
      });
      expect(run(["ratchet-diff", "--base", "main"])).toStrictEqual({
        status: 2,
        stdout: "",
        stderr: expect.stringMatching(/^coding-kit ratchet-diff: .*not a git repository/),
      });
    });
  });
});
