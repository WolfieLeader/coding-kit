import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  FILE_FAIL,
  FILE_WARN,
  FOLDER_FAIL,
  FOLDER_WARN,
  countCodeLines,
  evaluateCodeShape,
  evaluateFolderShape,
  isSourceFile,
  isTestFile,
  parseExceptions,
  ratchetExceptions,
} from "./code-shape.ts";

function repeatLines(count: number): string {
  return Array.from({ length: count }, (_, i) => `export const x${String(i)} = ${String(i)};`).join("\n") + "\n";
}

describe("code-shape ratcheting file-size guard", () => {
  it("fails source files over the hard ceiling and warns over the soft threshold", () => {
    const files = new Map<string, string>([
      ["src/ok.ts", repeatLines(200)],
      ["src/warn.ts", repeatLines(FILE_WARN + 5)],
      ["src/too-big.ts", repeatLines(FILE_FAIL + 10)],
      ["src/generated/client.gen.ts", repeatLines(FILE_FAIL + 500)],
    ]);

    const report = evaluateCodeShape(files);
    expect(report.sources).toBe(3);
    expect(report.files).toStrictEqual([
      { path: "src/too-big.ts", lines: FILE_FAIL + 10, fails: true },
      { path: "src/warn.ts", lines: FILE_WARN + 5, fails: false },
    ]);
  });

  it.each([
    "e2e/orders.ts",
    "web/orders.e2e.ts",
    "web/orders.spec.jsx",
    "src/orders_test.rs",
    "tests/test_pay.py",
    "src/pay_test.py",
    "src/test_pay.py",
    "src/orders_tests.rs",
    "Tests/AppTests/Helpers.swift",
    "App/OrdersTests.swift",
    "app/src/androidTest/kotlin/Helpers.kt",
    "app/src/main/kotlin/OrdersTest.kt",
    "Shop.Tests/Helpers.cs",
    "src/OrdersTests.cs",
    "src/orders_test.blood",
    "src/orders_tests.blood",
    "tests/helpers.blood",
  ])("warns about a long test, and fails none: %s", (file) => {
    expect(isTestFile(file)).toBe(true);
    expect(evaluateCodeShape(new Map([[file, repeatLines(FILE_FAIL + 10)]])).tests).toHaveLength(1);
  });

  it("tells source from what a build writes, and reads a folder of source with the name of one", () => {
    const source = [
      "src/a.js",
      "src/a.mjs",
      "src/a.jsx",
      "src/a.py",
      "src/out/a.ts",
      "internal/build/a.go",
      "apps/web/src/dist/a.ts",
      "App/Orders.swift",
      "app/src/main/kotlin/Orders.kt",
      "app/build.gradle.kts",
      "src/Orders.cs",
      "src/orders.blood",
      // No tests: a word that ends the same way, and Go builds `_tests.go` into the package.
      "src/Contest.kt",
      "src/Latest.cs",
      "internal/load_tests.go",
    ];
    expect(source.filter((file) => !isSourceFile(file) || isTestFile(file))).toStrictEqual([]);
    const built = [
      "dist/a.js",
      "target/debug/a.rs",
      "apps/web/dist/a.js",
      "packages/@acme/ui/build/a.js",
      "vendor/a/a.go",
      "src/a.gen.ts",
      "src/client.min.js",
      "Pods/Alamofire/Source/Session.swift",
      "src/orders.pb.swift",
      "src/Form1.Designer.cs",
      "src/Migrations/ShopContextModelSnapshot.cs",
    ];
    expect(built.filter(isSourceFile)).toStrictEqual([]);
  });

  it("allows files within their ratcheted ceiling and fails if they grow above it", () => {
    const exceptions = parseExceptions("# comment\nsrc/legacy.ts 1600\n");

    const okReport = evaluateCodeShape(new Map([["src/legacy.ts", repeatLines(1600)]]), exceptions);
    expect(okReport.excepted).toBe(1);
    expect(okReport.files).toStrictEqual([]);

    const grownReport = evaluateCodeShape(new Map([["src/legacy.ts", repeatLines(1601)]]), exceptions);
    expect(grownReport.files).toStrictEqual([{ path: "src/legacy.ts", lines: 1601, fails: true }]);
  });

  it("ratchets ceilings strictly downward unless allowRaise is set", () => {
    const existing = new Map<string, number>([
      ["src/shrank.ts", 1800],
      ["src/grew.ts", 1600],
    ]);
    const current = new Map<string, number>([
      ["src/shrank.ts", 1650],
      ["src/grew.ts", 1700],
      ["src/new-offender.ts", 1550],
    ]);

    const ratcheted = ratchetExceptions(current, existing, false);
    expect([...ratcheted.entries()]).toStrictEqual([
      ["src/shrank.ts", 1650],
      ["src/grew.ts", 1600],
    ]);

    const raised = ratchetExceptions(current, existing, true);
    expect(raised.get("src/new-offender.ts")).toBe(1550);
    expect(raised.get("src/grew.ts")).toBe(1700);
  });

  it("reads the ceiling of a path with a space in it", () => {
    expect([...parseExceptions("My App/Main View.swift 1600 # from before\nMy App/ 70\n")]).toStrictEqual([
      ["My App/Main View.swift", 1600],
      ["My App/", 70],
    ]);
  });
});

describe("Rust's inline tests", () => {
  /** Each example is a file of which these lines are code. */
  it.each([
    ["a test module", 2, "fn a() {}\n\n#[cfg(test)]\nmod tests {\n    fn b() {}\n}\n"],
    ["code after it", 2, "fn a() {}\n#[cfg(test)]\nmod tests {\n    fn b() { if x { y() } }\n}\nfn c() {}\n"],
    ["attributes between", 1, '#[cfg(test)]\n#[path = "a]{.rs"]\n#[allow(dead_code)]\nmod tests;\nfn a() {}\n'],
    ["a brace in a string", 1, '#[cfg(test)]\nmod tests {\n    const A: &str = "}";\n    fn b() {}\n}\nfn a() {}\n'],
    [
      "a brace in a raw string",
      1,
      '#[cfg(test)]\nmod tests {\n    const A: &str = r#"}"}"#;\n    fn b() {}\n}\nfn a() {}\n',
    ],
    [
      "a brace in a comment",
      1,
      "#[cfg(test)]\nmod tests {\n    // }\n    /* } /* } */ } */\n    fn b() {}\n}\nfn a() {}\n",
    ],
    [
      "a brace in a character, beside a lifetime",
      1,
      "#[cfg(test)]\nmod tests {\n    fn b<'a>(x: &'a str) { f('}', '\\'', '\\u{7D}') }\n    fn c() {}\n}\nfn a() {}\n",
    ],
    ["a use with braces", 1, "#[cfg(test)]\nuse a::{\n    B,\n    C,\n};\nfn a() {}\n"],
    ["a function with two types", 1, "#[cfg(test)]\nfn b<A, B>(a: A, b: B) {\n    c();\n}\nfn a() {}\n"],
    ["an array", 1, "#[cfg(test)]\nconst A: [u8; 2] = [\n    1,\n    2,\n];\nfn a() {}\n"],
    ["tests with a feature", 1, '#[cfg(all(test, feature = "db"))]\nmod tests {\n    fn b() {}\n}\nfn a() {}\n'],
  ])("leaves out %s", (_, code, text) => {
    expect(countCodeLines("src/a.rs", text)).toBe(code);
  });

  it.each([
    [
      "a field, and not what follows its struct",
      5,
      "struct A {\n    #[cfg(test)]\n    calls: Vec<u8>,\n    b: u8,\n}\nimpl A {\n}\n",
    ],
    ["the last field", 4, "struct A {\n    #[cfg(test)]\n    calls: u8\n}\nimpl A {\n}\n"],
  ])("leaves out %s", (_, code, text) => {
    expect(countCodeLines("src/a.rs", text)).toBe(code);
  });

  it.each([
    ["code that tests leave out", "#[cfg(not(test))]\nfn a() {\n}\n"],
    ["code that a feature also builds", '#[cfg(any(test, feature = "testing"))]\nfn a() {\n}\n'],
    ["an attribute in a string", 'const A: &str = "\n#[cfg(test)]\n";\n'],
    ["an attribute in a comment", "/*\n#[cfg(test)]\n*/\nfn a() {}\n"],
  ])("counts %s", (_, text) => {
    expect(countCodeLines("src/a.rs", text)).toBe(text.trimEnd().split("\n").length);
  });

  it("reads the attribute in Rust only", () => {
    const text = "fn a() {}\n#[cfg(test)]\nmod tests {\n}\n";
    expect(countCodeLines("src/a.ts", text)).toBe(4);
  });

  it("passes a file that is long because of its tests, and fails it once the code is", () => {
    const tests = `#[cfg(test)]\nmod tests {\n${repeatLines(FILE_FAIL)}}\n`;
    expect(evaluateCodeShape(new Map([["src/a.rs", `fn a() {}\n${tests}`]])).files).toStrictEqual([]);
    expect(evaluateCodeShape(new Map([["src/a.rs", `${repeatLines(FILE_FAIL + 1)}${tests}`]])).files).toStrictEqual([
      { path: "src/a.rs", lines: FILE_FAIL + 1, fails: true },
    ]);
  });
});

describe("folder shape", () => {
  const folder = (dir: string, count: number, suffix = ".ts"): string[] =>
    Array.from({ length: count }, (_, i) => `${dir}file${String(i)}${suffix}`);

  it("warns about a wide folder, fails a wider one, and counts each folder by itself", () => {
    const report = evaluateFolderShape([
      ...folder("src/ok/", FOLDER_WARN),
      ...folder("src/wide/", FOLDER_WARN + 1),
      ...folder("src/wider/", FOLDER_FAIL + 1),
      ...folder("src/wide/sub/", FOLDER_WARN),
      ...folder("", FOLDER_FAIL + 2),
    ]);
    expect(report.folders).toStrictEqual([
      { path: "./", files: FOLDER_FAIL + 2, fails: true },
      { path: "src/wider/", files: FOLDER_FAIL + 1, fails: true },
      { path: "src/wide/", files: FOLDER_WARN + 1, fails: false },
    ]);
  });

  it("counts no tests, no generated files, and no folder whose files stand alone", () => {
    const files = [
      ...folder("src/", FOLDER_WARN),
      ...folder("src/", FOLDER_FAIL, ".test.ts"),
      ...folder("src/", FOLDER_FAIL, ".gen.ts"),
      ...folder("src/", FOLDER_FAIL, ".json"),
      ...folder("examples/", FOLDER_FAIL + 1, ".rs"),
      ...folder("src/bin/", FOLDER_FAIL + 1, ".rs"),
      ...folder("shop/migrations/", FOLDER_FAIL + 1, ".py"),
      ...folder("src/database/migration/", FOLDER_FAIL + 1),
      ...folder("alembic/versions/", FOLDER_FAIL + 1, ".py"),
      ...folder("Shop/Migrations/", FOLDER_FAIL + 1, ".cs"),
    ];
    expect(evaluateFolderShape(files).folders).toStrictEqual([]);
  });

  it("holds a folder to its ceiling", () => {
    const exceptions = parseExceptions(`src/ ${String(FOLDER_FAIL + 5)}\n`);
    expect(evaluateFolderShape(folder("src/", FOLDER_FAIL + 5), exceptions)).toMatchObject({
      folders: [],
      excepted: 1,
    });
    expect(evaluateFolderShape(folder("src/", FOLDER_FAIL + 6), exceptions).folders).toStrictEqual([
      { path: "src/", files: FOLDER_FAIL + 6, fails: true },
    ]);
  });

  it.each([
    ["Rust", ["src/order.rs", "src/order_items.rs", "src/order_totals.rs"]],
    ["Python", ["src/order.py", "src/order_items.py", "src/order_totals.py"]],
    ["Blood", ["src/order.blood", "src/order_items.blood", "src/order_totals.blood"]],
  ])("warns about a file beside two that take its name, in %s", (_, files) => {
    const ext = files[0]?.slice("src/order".length) ?? "";
    expect(evaluateFolderShape(files).families).toStrictEqual([{ path: `src/order${ext}`, files: 2 }]);
  });

  it.each([
    ["one beside it", ["src/order.rs", "src/order_items.rs"]],
    ["a test beside it", ["src/order.rs", "src/order_items.rs", "src/order_test.rs"]],
    ["no file of the name", ["src/order_items.rs", "src/order_totals.rs"]],
    ["another folder", ["src/order.rs", "src/a/order_items.rs", "src/a/order_totals.rs"]],
    ["another language", ["src/order.rs", "src/order_items.py", "src/order_totals.py"]],
    ["a longer word", ["src/order.rs", "src/orders_items.rs", "src/orders_totals.rs"]],
    // A folder is a package in Go, and `_linux` says where a file builds: neither can move.
    ["Go", ["net/dial.go", "net/dial_linux.go", "net/dial_windows.go"]],
  ])("says nothing with %s", (_, files) => {
    expect(evaluateFolderShape(files).families).toStrictEqual([]);
  });
});

describe("code-shape on a repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "coding-kit-shape-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const run = (...args: readonly string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "code-shape.ts"), ...args], { cwd: dir, encoding: "utf8" });

  it("needs no list of exceptions, holds the one that it writes, and passes a file that is gone", () => {
    writeFileSync(join(dir, "big.ts"), repeatLines(FILE_FAIL + 10));
    writeFileSync(join(dir, "gone.ts"), repeatLines(FILE_FAIL + 10));
    mkdirSync(join(dir, "old"));
    writeFileSync(join(dir, "old/gone.ts"), repeatLines(FILE_FAIL + 10));
    mkdirSync(join(dir, "scripts"));
    spawnSync("git", ["init", "--quiet"], { cwd: dir });
    spawnSync("git", ["add", "--all"], { cwd: dir });
    rmSync(join(dir, "gone.ts"));
    rmSync(join(dir, "old"), { recursive: true });
    writeFileSync(join(dir, "old"), "a file now");

    expect(run()).toMatchObject({ status: 1, stdout: `FAIL   ${String(FILE_FAIL + 10)} lines  big.ts\n` });
    expect(run("--update-exceptions", "--allow-raise")).toMatchObject({ status: 0, stderr: "" });
    expect(run()).toMatchObject({ status: 0, stdout: "" });
    writeFileSync(join(dir, "big.ts"), repeatLines(FILE_FAIL + 11));
    expect(run().status).toBe(1);

    // Git doesn't know a new file yet, and ignores one that it is told to.
    writeFileSync(join(dir, "new.ts"), repeatLines(FILE_FAIL + 20));
    writeFileSync(join(dir, "cache.ts"), repeatLines(FILE_FAIL + 20));
    writeFileSync(join(dir, ".gitignore"), "cache.ts\n");
    expect(run().stdout).toContain("new.ts");
    expect(run().stdout).not.toContain("cache.ts");
  });

  it("writes down a folder that is too wide, and lets the number only go down", () => {
    const list = join(dir, "scripts/folder-shape-exceptions.txt");
    // The first test had no wide folder, so there is no list to keep.
    expect(existsSync(list)).toBe(false);
    for (const file of ["big.ts", "new.ts"]) rmSync(join(dir, file), { force: true });
    mkdirSync(join(dir, "my routes"));
    const fill = (from: number, to: number): void => {
      for (let i = from; i < to; i += 1) writeFileSync(join(dir, `my routes/r${String(i)}.ts`), "");
    };

    fill(0, FOLDER_FAIL + 5);
    const wide = run();
    expect(wide.status).toBe(1);
    expect(wide.stdout).toMatch(/^FAIL +65 files +my routes\/ /m);
    expect(run("--update-exceptions").status).toBe(0);
    expect(run().status).toBe(1);
    expect(run("--update-exceptions", "--allow-raise").status).toBe(0);
    expect(readFileSync(list, "utf8")).toContain("\nmy routes/ 65\n");
    expect(run()).toMatchObject({ status: 0, stdout: "" });

    fill(FOLDER_FAIL + 5, FOLDER_FAIL + 6);
    expect(run().status).toBe(1);
    expect(run("--update-exceptions").status).toBe(0);
    expect(readFileSync(list, "utf8")).toContain("\nmy routes/ 65\n");

    for (const i of [0, 1, 2]) rmSync(join(dir, `my routes/r${String(i)}.ts`));
    expect(run("--update-exceptions").status).toBe(0);
    expect(readFileSync(list, "utf8")).toContain("\nmy routes/ 63\n");
  });
});
