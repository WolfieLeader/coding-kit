import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { type FeatureMapInput, auditFeatureMap } from "./check-feature-map.ts";

type Case = Partial<Omit<FeatureMapInput, "files">> & { readonly files: Readonly<Record<string, string>> };
const audit = ({ files, ...rest }: Case) =>
  auditFeatureMap({ declaredFlags: [], declaredConfigKeys: [], ...rest, files: new Map(Object.entries(files)) });
/** What it finds in one file, as `problem kind name`. */
const inFile = (text: string, rest: Omit<Case, "files"> = {}): string[] =>
  audit({ files: { "src/a.ts": text }, ...rest }).map(({ problem, kind, name }) => `${problem} ${kind} ${name}`);

describe("auditFeatureMap", () => {
  it("finds nothing when the list and the code agree", () => {
    const files = {
      "src/cart.ts": 'if (isFeatureEnabled("new-cart")) render();',
      "src/history.ts": 'const days = config.get("retentionDays");',
    };
    expect(audit({ files, declaredFlags: ["new-cart"], declaredConfigKeys: ["retentionDays"] })).toStrictEqual([]);
  });

  it("finds a knob that nobody listed, once, where it is read first", () => {
    const files = {
      "src/a.ts": 'const a = 1;\nif (experiment("secret-mode")) go();\nexperiment("secret-mode");',
      "src/b.ts": 'experiment("secret-mode"); config.get("depth");',
    };
    expect(audit({ files })).toStrictEqual([
      { kind: "flag", problem: "undeclared", name: "secret-mode", file: "src/a.ts", line: 2 },
      { kind: "config key", problem: "undeclared", name: "depth", file: "src/b.ts", line: 1 },
    ]);
  });

  it("finds a listed name that no code reads", () => {
    const declared = { declaredFlags: ["old-cart"], declaredConfigKeys: ["depth"] };
    expect(audit({ files: { "src/a.ts": "export const a = 1;" }, ...declared })).toStrictEqual([
      { kind: "flag", problem: "dead", name: "old-cart" },
      { kind: "config key", problem: "dead", name: "depth" },
    ]);
  });

  it("keeps flags and config keys apart", () => {
    const code = 'experiment("depth");';
    expect(inFile(code, { declaredConfigKeys: ["depth"] })).toStrictEqual([
      "undeclared flag depth",
      "dead config key depth",
    ]);
  });

  it.each([
    ["in single quotes", "experiment('x1')"],
    ["in backticks", "experiment(`x1`)"],
    ["of a client", 'posthog.isFeatureEnabled("x1")'],
    ["with a default", 'featureFlag("x1", false)'],
    ["with a type", 'featureFlag<boolean>("x1")'],
    ["on a line of its own", 'featureFlag(\n  "x1",\n  false,\n)'],
    ["with an optional call", 'config?.get("y"); experiment("x1")'],
  ])("reads a name %s", (_name, code) => {
    expect(inFile(code)).toContain("undeclared flag x1");
  });

  it.each([
    ["a name that is put together", ["experiment(`cart-$", "{id}`); experiment('a' + b)"].join("")],
    ["a name that it can't know", "experiment(name)"],
    ["the function itself", "export function experiment(name: string): boolean { return on.has(name); }"],
    ["a function that ends the same", 'runExperiment("x"); myconfig.get("x")'],
    ["a comment", '// experiment("x")\n/* experiment("x")\n * experiment("x")\n */\n  # experiment("x")'],
    ["a method of something else", 'request.headers.get("x"); map.get("y")'],
  ])("says nothing about %s", (_name, code) => {
    expect(inFile(code)).toStrictEqual([]);
  });

  it("reads a private field, which also starts with #", () => {
    expect(inFile('class A {\n  #on = experiment("x1");\n}')).toStrictEqual(["undeclared flag x1"]);
  });

  it("reads the code after a short comment", () => {
    expect(inFile('/* istanbul ignore next */ experiment("x1");')).toStrictEqual(["undeclared flag x1"]);
  });

  it("leaves out the tests at the end of a Rust file", () => {
    const code = 'fn on() { experiment("a") }\n\n#[cfg(test)]\nmod tests {\n    fn t() { experiment("b") }\n}\n';
    const inRust = audit({ files: { "src/lib.rs": code } }).map(({ name }) => name);
    expect(inRust).toStrictEqual(["a"]);
  });

  it("doesn't count a comment as a use", () => {
    expect(inFile('// experiment("old")', { declaredFlags: ["old"] })).toStrictEqual(["dead flag old"]);
  });

  it.each([
    ["a constant", 'const NEW_CART = "new-cart";', "experiment(NEW_CART)"],
    [
      "a list of constants",
      'export const FLAGS = { newCart: "new-cart" } as const;',
      "experiment(FLAGS.newCart, user)",
    ],
    ["a typed constant", 'pub const NEW_CART: &str = "new-cart";', "experiment(flags::NEW_CART)"],
  ])("follows %s to another file", (_name, constant, code) => {
    const files = { "src/flags.ts": constant, "src/cart.ts": code };
    expect(audit({ files, declaredFlags: ["new-cart"] })).toStrictEqual([]);
  });

  it("calls a constant dead that no call takes", () => {
    const files = { "src/flags.ts": 'export const NEW_CART = "new-cart";', "src/a.ts": "experiment(OTHER)" };
    expect(audit({ files, declaredFlags: ["new-cart"] })).toStrictEqual([
      { kind: "flag", problem: "dead", name: "new-cart" },
    ]);
  });

  it("takes your own functions in place of the usual ones", () => {
    const callers = { flagCallers: ["handoff::experiment"], configCallers: ["settings.read"] };
    const code = 'handoff::experiment("a"); this.settings.read("b"); isFeatureEnabled("c"); config.get("d");';
    expect(inFile(code, callers)).toStrictEqual(["undeclared flag a", "undeclared config key b"]);
    expect(inFile('experiment("a")', { flagCallers: [] })).toStrictEqual([]);
  });
});

describe("the command", () => {
  const SCRIPT = join(import.meta.dirname, "check-feature-map.ts");
  const MANIFEST = { flags: { "new-cart": "The cart on one page" }, config: { depth: "How deep it looks" } };
  const CODE = 'export const on = experiment("new-cart") && config.get("depth");';

  function run(files: Readonly<Record<string, string>>, ...args: readonly string[]) {
    const dir = mkdtempSync(join(tmpdir(), "check-feature-map-"));
    try {
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
      }
      spawnSync("git", ["init", "--quiet"], { cwd: dir });
      spawnSync("git", ["add", "."], { cwd: dir });
      const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: "utf8" });
      return { status, stdout, stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("passes, and says what it compared", () => {
    const { status, stdout } = run({ "features.json": JSON.stringify(MANIFEST), "src/a.ts": CODE });
    expect({ status, stdout }).toStrictEqual({
      status: 0,
      stdout: "check-feature-map: 1 flag and 1 config key agree with the code\n",
    });
  });

  it("names both kinds of drift, and doesn't count a test as a use", () => {
    const { status, stderr } = run({
      "features.json": JSON.stringify(MANIFEST),
      "src/a.ts": 'config.get("depth");\nexperiment("hidden");',
      "src/a.test.ts": 'experiment("new-cart");',
      "tests/b.py": 'experiment("new-cart")',
      "README.md": 'experiment("new-cart")',
    });
    expect(status).toBe(1);
    expect(stderr).toContain('src/a.ts:2: the flag "hidden" isn\'t in features.json');
    expect(stderr).toContain('features.json: no code reads the flag "new-cart"');
    expect(stderr).not.toContain("depth");
  });

  it("checks only the kinds that the list has, with the functions that it names", () => {
    const manifest = JSON.stringify({ flags: { a: "Does a" }, flagCallers: ["flagOn"] });
    const code = 'flagOn("a"); experiment("b"); config.get("c");';
    expect(run({ "etc/f.json": manifest, "src/a.ts": code }, "--manifest=etc/f.json").status).toBe(0);
  });

  it.each([
    ["isn't there", undefined],
    ["is no JSON", "{"],
    ["has no list", "{}"],
    ["has a key that means nothing", JSON.stringify({ ...MANIFEST, flag: {} })],
    ["has a name that says nothing", JSON.stringify({ flags: { a: " " } })],
    ["has a list in place of names with text", JSON.stringify({ flags: ["a"] })],
    ["names no function", JSON.stringify({ ...MANIFEST, flagCallers: [""] })],
  ])("exits with 2 when the list %s", (_name, manifest) => {
    const { status, stderr } = run({
      "src/a.ts": CODE,
      ...(manifest === undefined ? {} : { "features.json": manifest }),
    });
    expect(status).toBe(2);
    expect(stderr).toMatch(/^check-feature-map: .*features\.json/);
  });
});
