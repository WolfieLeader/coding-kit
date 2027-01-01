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
    ["with a type in a type", 'experiment<Record<string, string[]>>("x1")'],
    ["with a type of its own", 'experiment<{ on: "a" | "b" }>("x1")'],
    ["with a type in Rust", 'experiment::<Option<u32>>("x1")'],
    ["with a cast", 'isFeatureEnabled("x1" as Flag)'],
    ["with two casts", 'isFeatureEnabled("x1" as unknown as Flag, user)'],
    ["with a check of its type", 'isFeatureEnabled("x1" satisfies Flag)'],
  ])("reads a name %s", (_name, code) => {
    expect(inFile(code)).toContain("undeclared flag x1");
  });

  it.each(['config.get::<u32>("x1")', 'config.get<Record<string, string[]>>("x1")', 'config.get("x1" as Key)'])(
    "reads the config key of %s",
    (code) => {
      expect(inFile(code)).toStrictEqual(["undeclared config key x1"]);
    },
  );

  it.each([
    ["a constant", 'const mode = "x1";\nexperiment(mode);'],
    ["a constant that is exported and typed", 'export const mode: Flag = "x1";\nexperiment(mode);'],
    ["a constant with a cast at the call", 'const MODE = "x1";\nexperiment(MODE as Flag);'],
    ["a constant of Rust", 'pub(crate) const MODE: &str = "x1";\nfn on() { experiment(MODE) }'],
    ["a constant in a list of Go", 'const (\n\tNewCart = "x1"\n)\nfunc on() { experiment(NewCart) }'],
    ["a constant of Python", 'MODE = "x1"\nexperiment(MODE)'],
    [
      "a constant of a class",
      'class A {\n  private static final String MODE = "x1";\n  boolean on = experiment(MODE);\n}',
    ],
    ["a name in an object", 'const FLAGS = { old: "x0", newCart: "x1" } as const;\nexperiment(FLAGS.newCart);'],
    [
      "a name in a longer object",
      'export const FLAGS: Flags = {\n  newCart: "x1",\n};\nexperiment(FLAGS.newCart, user);',
    ],
    ["a name in an enum", 'enum Flag {\n  NewCart = "x1",\n}\nexperiment(Flag.NewCart);'],
  ])("follows %s in the same file, also to a name that nobody listed", (_name, code) => {
    expect(inFile(code)).toStrictEqual(["undeclared flag x1"]);
    expect(inFile(code, { declaredFlags: ["x1"] })).toStrictEqual([]);
  });

  it("stays fast on a long line", () => {
    const start = performance.now();
    expect(inFile(`experiment(Ab.c);\n${"const Ab ".repeat(30_000)}`)).toStrictEqual([]);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("says where the call is, and not the constant", () => {
    expect(audit({ files: { "src/a.ts": 'const MODE = "x1";\n\nexperiment(MODE);' } })).toStrictEqual([
      { kind: "flag", problem: "undeclared", name: "x1", file: "src/a.ts", line: 3 },
    ]);
  });

  it.each([
    ["a name that is put together", ["experiment(`cart-$", "{id}`); experiment('a' + b)"].join("")],
    ["a name that it can't know", "experiment(name)"],
    ["the function itself", "export function experiment(name: string): boolean { return on.has(name); }"],
    ["a function that ends the same", 'runExperiment("x"); myconfig.get("x")'],
    ["a comment", '// experiment("x")\n/* experiment("x")\n * experiment("x")\n */\n  # experiment("x")'],
    ["a method of something else", 'request.headers.get("x"); map.get("y")'],
    [
      "a parameter, beside a field with its name",
      'const user = { name: "Bob" };\nconst on = (name: Flag) => experiment(name);',
    ],
    [
      "a parameter, beside a local constant with its name",
      'function a() {\n  const name = "Bob";\n}\nfunction b(name: Flag) {\n  return experiment(name);\n}',
    ],
    ["a list from elsewhere, beside one with the same key", 'enum State {\n  On = "on",\n}\nexperiment(Flag.On);'],
    ["a constant that is put together", ["const MODE = `x-$", "{id}`;\nexperiment(MODE);"].join("")],
    ["a comparison", 'if (experiment < 3 && depth > 2) go("x1");'],
  ])("says nothing about %s", (_name, code) => {
    expect(inFile(code)).toStrictEqual([]);
  });

  it("reads a private field, which also starts with #", () => {
    expect(inFile('class A {\n  #on = experiment("x1");\n}')).toStrictEqual(["undeclared flag x1"]);
  });

  it("reads the code after a short comment", () => {
    expect(inFile('/* istanbul ignore next */ experiment("x1");')).toStrictEqual(["undeclared flag x1"]);
  });

  const RUST_TESTS = 'mod tests {\n    fn t() {\n        experiment("b")\n    }\n}\n';
  it.each([
    ["at the end", `#[cfg(test)]\n${RUST_TESTS}`, []],
    ["with another attribute", `#[cfg(test)]\n#[allow(clippy::unwrap_used)]\npub(crate) ${RUST_TESTS}`, []],
    ["in a file of their own", '#[cfg(test)]\nmod tests;\n\nfn c() { experiment("c") }\n', [["c", 6]]],
    ["with code after them", `#[cfg(test)]\n${RUST_TESTS}\npub fn c() { experiment("c") }\n`, [["c", 10]]],
    [
      "with a text that looks like their end",
      '#[cfg(test)]\nmod tests {\n    const A: &str = r#"\n{\n}\n"#;\n    fn t() { experiment("b") }\n}\n',
      [],
    ],
    ["that are empty", '#[cfg(test)]\nmod tests {}\nfn c() {\n    experiment("c")\n}\n', [["c", 6]]],
  ])("leaves out the tests of a Rust file %s, and nothing else", (_name, tests, after) => {
    const code = `fn on() { experiment("a") }\n\n${tests}`;
    const found = auditFeatureMap({
      declaredFlags: [],
      declaredConfigKeys: [],
      files: new Map([["src/lib.rs", code]]),
    });
    const places = found.map((finding) => [finding.name, "line" in finding ? finding.line : 0]);
    expect(places).toStrictEqual([["a", 1], ...after]);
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
      "src/cart/tests.rs": 'fn t() { experiment("new-cart") }',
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
    ["has nothing in place of its flags", JSON.stringify({ ...MANIFEST, flags: null })],
    ["has nothing in place of its settings", JSON.stringify({ ...MANIFEST, config: null })],
    ["names no function for its flags", JSON.stringify({ ...MANIFEST, flagCallers: [] })],
    ["names no function for its settings", JSON.stringify({ ...MANIFEST, configCallers: [] })],
    ["has functions for flags, and no flags", JSON.stringify({ config: MANIFEST.config, flagCallers: ["flagOn"] })],
  ])("exits with 2 when the list %s", (_name, manifest) => {
    const { status, stderr } = run({
      "src/a.ts": CODE,
      ...(manifest === undefined ? {} : { "features.json": manifest }),
    });
    expect(status).toBe(2);
    expect(stderr).toMatch(/^check-feature-map: .*features\.json/);
  });
});
