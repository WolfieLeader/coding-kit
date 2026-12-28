import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { scanFilesForInvisibleChars, scanTextForInvisibleChars } from "./check-unicode.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "coding-kit-unicode-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-unicode", () => {
  it("flags BiDi overrides, zero-width spaces, and Unicode Tag characters", () => {
    const sample = [
      "const ok = true;",
      `const bidi = "safe\u202Eevil";`,
      `const zwsp = "a\u200Bb";`,
      `const tag = "x\u{E0001}y";`,
      `const hangul = "a\u3164b";`,
      `const stackedVs = "a\uFE00\uFE01b";`,
      `const music = "a\u{1D173}b";`,
      `const old = "a\u206Ab";`,
    ].join("\n");

    const findings = scanTextForInvisibleChars("src/a.ts", sample);
    expect(findings).toStrictEqual([
      { file: "src/a.ts", line: 2, column: 19, codePoint: "U+202E" },
      { file: "src/a.ts", line: 3, column: 16, codePoint: "U+200B" },
      { file: "src/a.ts", line: 4, column: 15, codePoint: "U+E0001" },
      { file: "src/a.ts", line: 5, column: 18, codePoint: "U+3164" },
      { file: "src/a.ts", line: 6, column: 21, codePoint: "U+FE00" },
      { file: "src/a.ts", line: 7, column: 17, codePoint: "U+1D173" },
      { file: "src/a.ts", line: 8, column: 15, codePoint: "U+206A" },
    ]);
  });

  it("allows UTF-8 BOM at offset 0, ZWJ emoji, ZWNJ, and Variation Selectors", () => {
    const sample = '\uFEFFconst emoji = "👩\u200D💻";\nconst vs = "☀\uFE0F";\nconst zwnj = "می\u200Cخواهم";\n';
    expect(scanTextForInvisibleChars("src/ok.ts", sample)).toStrictEqual([]);
  });

  it("flags joiners that carry data", () => {
    const sample = `const a = "ok\u200C\u200D\u200C\u200C";\nconst b = "ad\u200Cmin";\nconst c = "API\u200Cها";\n`;
    expect(scanTextForInvisibleChars("src/a.ts", sample).map(({ line }) => line)).toStrictEqual([1, 2]);
  });

  // Git shows a file with a NUL byte as binary, so a reviewer sees no diff at all.
  it.each(["a.ts", "a.svelte", "Dockerfile", "Makefile"])("reads %s with a NUL byte in it", (file) => {
    const dir = makeTempDir();
    writeFileSync(join(dir, file), "// \0\nexport const role = 1;\n");
    expect(scanFilesForInvisibleChars(dir, [file])).toStrictEqual([{ file, line: 1, column: 4, codePoint: "U+0000" }]);
  });

  it("reads a script without an extension that has a NUL byte in it", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, "deploy"), "#!/bin/sh\n# \0\n");
    expect(scanFilesForInvisibleChars(dir, ["deploy"])).toHaveLength(1);
  });

  // Two names that look the same are two files, and an import takes the one that nobody sees.
  it.each([
    ["a joiner", "src/role\u200D.ts", "src/role<U+200D>.ts", 9, "U+200D"],
    ["a joiner between English letters", "src/ro\u200Cle.ts", "src/ro<U+200C>le.ts", 7, "U+200C"],
    ["a variation selector", "src/role\uFE0F.ts", "src/role<U+FE0F>.ts", 9, "U+FE0F"],
    ["a Mongolian selector", "src/role\u180B.ts", "src/role<U+180B>.ts", 9, "U+180B"],
    ["an old format character", "ro\u206Ale.ts", "ro<U+206A>le.ts", 3, "U+206A"],
    ["a character in its folder", "s\u200Brc/a.ts", "s<U+200B>rc/a.ts", 2, "U+200B"],
    ["an annotation mark", "a\uFFF9.png", "a<U+FFF9>.png", 2, "U+FFF9"],
  ])("flags %s in the name of a file", (_, name, shown, column, codePoint) => {
    const dir = makeTempDir();
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), Buffer.from([0x00]));
    expect(scanFilesForInvisibleChars(dir, [name]).filter(({ line }) => line === 0)).toStrictEqual([
      { file: shown, line: 0, column, codePoint },
    ]);
    expect(scanFilesForInvisibleChars(dir, [name], [name])).toStrictEqual([]);
  });

  it("allows a name in a script that needs a joiner, and reads none of a file that is gone", () => {
    const dir = makeTempDir();
    const names = ["می\u200Cخواهم.txt", "क्\u200Dष.txt", "👩\u200D💻.txt", "日本語.txt", "é.txt", "a b.txt"];
    for (const name of names) writeFileSync(join(dir, name), "");
    expect(scanFilesForInvisibleChars(dir, names)).toStrictEqual([]);
    expect(scanFilesForInvisibleChars(dir, ["gone\u200D.ts", "é.txt/gone\u200D.ts"])).toStrictEqual([]);
  });

  it("flags variation selectors that joiners keep apart", () => {
    const hidden = [0xe0148, 0xe0165, 0xe016c].map((code) => `${String.fromCodePoint(code)}\u200D`).join("");
    const sample = `const a = "ok${hidden}";\nconst b = "❤\uFE0F\u200D🔥";\nconst c = "👁\uFE0F\u200D🗨\uFE0F";\n`;
    expect(scanTextForInvisibleChars("src/a.ts", sample)).toStrictEqual([
      { file: "src/a.ts", line: 1, column: 14, codePoint: "U+E0148" },
    ]);
  });

  it("flags BOM after offset 0", () => {
    const findings = scanTextForInvisibleChars("src/bom.ts", "const a = 1;\n\uFEFFconst b = 2;\n");
    expect(findings).toStrictEqual([{ file: "src/bom.ts", line: 2, column: 1, codePoint: "U+FEFF" }]);
  });

  it("skips a file that is gone, as in a commit that deletes it", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, "bad.ts"), "// \u202E\n");
    symlinkSync("loop.ts", join(dir, "loop.ts"));
    expect(scanFilesForInvisibleChars(dir, ["gone.ts", "bad.ts/gone.ts", "loop.ts", "bad.ts"])).toHaveLength(1);
  });

  // Whoever may read everything can read this one too.
  it.skipIf(process.getuid?.() === 0)("fails on a file that it can't read, and passes none unread", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, "closed.ts"), "// \u202E\n");
    chmodSync(join(dir, "closed.ts"), 0o000);
    expect(() => scanFilesForInvisibleChars(dir, ["closed.ts"])).toThrow(/EACCES/);
  });

  it.skipIf(process.platform === "win32")("doesn't wait for whoever writes to a pipe", () => {
    const dir = makeTempDir();
    execFileSync("mkfifo", [join(dir, "pipe")]);
    expect(scanFilesForInvisibleChars(dir, ["pipe"])).toStrictEqual([]);
  });

  it("skips directories (submodules), binary files, and ignored prefixes", () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "submodule-dir"), { recursive: true });
    mkdirSync(join(dir, "locales"), { recursive: true });
    writeFileSync(join(dir, "binary.bin"), Buffer.from([0x00, 0xe2, 0x80, 0xae]));
    writeFileSync(join(dir, "locales/ar.json"), `{"rtl":"abc\u200F"}`);
    writeFileSync(join(dir, "bad.ts"), `export const x = "a\u202Eb";\n`);

    const findings = scanFilesForInvisibleChars(
      dir,
      ["submodule-dir", "binary.bin", "locales/ar.json", "bad.ts"],
      ["locales/"],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ file: "bad.ts", codePoint: "U+202E" });
  });

  describe("from the command line", () => {
    const run = (...args: readonly string[]): { readonly status: number | null; readonly stderr: string } => {
      const dir = makeTempDir();
      execFileSync("git", ["init", "-q"], { cwd: dir });
      mkdirSync(join(dir, "fixtures"));
      writeFileSync(join(dir, "bad.ts"), "// \u202E\n");
      writeFileSync(join(dir, "ok.ts"), "// ok\n");
      return spawnSync(process.execPath, [join(import.meta.dirname, "check-unicode.ts"), ...args], {
        cwd: dir,
        encoding: "utf8",
      });
    };

    it.each([
      [[], 1],
      [["bad.ts"], 1],
      [["ok.ts"], 0],
      [["--ignore", "bad.ts"], 0],
      [["--ignore", "fixtures", "--ignore", "bad.ts"], 0],
    ])("reads the files that %j names", (args, status) => {
      expect(run(...args).status).toBe(status);
    });

    it("shows where the character in a name is", () => {
      const dir = makeTempDir();
      execFileSync("git", ["init", "-q"], { cwd: dir });
      writeFileSync(join(dir, "role\u200D.ts"), "");
      const { status, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, "check-unicode.ts")], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stderr).toContain("role<U+200D>.ts: hidden Unicode character U+200D in the file's name");
      expect(status).toBe(1);
    });

    it.each([
      [["--ignored", "fixtures"], "--ignored"],
      [["--ignore"], "--ignore"],
      [["ok.ts", "nosuch.ts"], "nosuch.ts"],
      // It reads no folder, so naming one checks nothing.
      [["fixtures"], "fixtures"],
    ])("refuses %j, which would check nothing", (args, said) => {
      const { status, stderr } = run(...args);
      expect(stderr).toContain(said);
      expect(status).toBe(2);
    });
  });
});
