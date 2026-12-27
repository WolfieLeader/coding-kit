import { describe, expect, it } from "vitest";

import { RULE_PRECHECKS } from "../../src/plugin/fast.ts";
import { createTester, getRule } from "./rule-tester.ts";
import { variants } from "./variants.ts";

// `createTester()` runs each rule without its precheck on the variants of every invalid case that the precheck skips.
describe("the variants that every precheck is tested on", () => {
  it("writes the same code with escapes, comments and spaces", () => {
    expect(variants('import cp from "cp"; cp.exec(`ls ${dir}`);', "ts")).toStrictEqual([
      String.raw`import cp from "\x63\x70"; cp.exec(${"`"}\x6c\x73 ${"${dir}`"});`,
      String.raw`import cp from "\u0063\u0070"; cp.exec(${"`"}\u006c\u0073 ${"${dir}`"});`,
      String.raw`import cp from "\u{63}\u{70}"; cp.exec(${"`"}\u{6c}\u{73} ${"${dir}`"});`,
      String.raw`import cp from "\c\p"; cp.exec(${"`"}\l\s\ ${"${dir}`"});`,
      'import cp from "c\\\np"; cp.exec(`ls\\\n ${dir}\\\n`);',
      String.raw`import \u0063p from "cp"; \u0063p.\u0065xec(${"`ls ${"}\u0064ir${"}`"});`,
      'import  /**/ cp /**/  from  /**/ "cp" /**/ ;  /**/ cp /**/ . /**/ exec /**/ (`ls ${ /**/ dir /**/ }`);',
      'import   cp   from   "cp"  ;   cp  .  exec  (`ls ${  dir  }`);',
    ]);
  });

  it("puts strings together from two parts, and writes octal escapes", () => {
    expect(variants('const cp = require("cp"); run({ "a b": cp["exec"] });', "ts")).toStrictEqual(
      expect.arrayContaining([
        String.raw`const cp = require("\143\160"); run({ "\141 \142": cp["\145\170\145\143"] });`,
        'const cp = require(("c" + "p")); run({ "a b": cp[("ex" + "ec")] });',
        'const cp = require((`${"c"}${"p"}`)); run({ "a b": cp[(`${"ex"}${"ec"}`)] });',
        'const part0 = "c"; const part1 = "ex"; const cp = require((part0 + "p")); run({ "a b": cp[(part1 + "ec")] });',
      ]),
    );
  });

  it.each([
    ["<img", 'const a = <img src="a.png" />;'],
    ["disabled=", "const a = <button disabled={isPending} />;"],
    ["style=", "const a = <p style={{ top: 1 }} />;"],
    ["it(", 'it("works", () => {});'],
    ["child_process", 'import { exec } from "child_process";'],
    ["chmodSync", 'fs["chmodSync"](path, 0o777);'],
    ["Date", "new Date(text);"],
  ])("show that a search for %j alone misses code", (needle, code) => {
    expect(code).toContain(needle);
    expect(variants(code, "tsx").some((variant) => !variant.includes(needle))).toBe(true);
  });
});

const tester = createTester("tsx");

tester.run("no-weak-crypto (a module with an escape in its name)", getRule("no-weak-crypto"), {
  valid: [],
  invalid: [
    String.raw`import { createCipher } from "node:crypt\x6f"; createCipher("aes192", password);`,
    String.raw`import { createCipher } from "node:crypt\u006f"; createCipher("aes192", password);`,
    String.raw`import { createCipher } from "node:cr\ypto"; createCipher("aes192", password);`,
    'import { createCipher } from "node:cry\\\npto"; createCipher("aes192", password);',
    String.raw`const { createCipher } = require("node:crypt\157"); createCipher("aes192", password);`,
  ].map((code) => ({ code, errors: [{ messageId: "deprecatedCreateCipher" }] })),
});

tester.run("no-weak-crypto (a version put together from parts)", getRule("no-weak-crypto"), {
  valid: ['connect({ minVersion: "TLS" + "v1.3" });'],
  invalid: [
    'connect({ minVersion: "TLS" + "v1.1" });',
    "const v = '1'; connect({ minVersion: `TLSv${v}` });",
    'import tls from "node:tls"; tls.DEFAULT_MIN_VERSION = "TLS" + "v1.1";',
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("safe-file-mode (a method with an escape in its name)", getRule("safe-file-mode"), {
  valid: [],
  invalid: [
    String.raw`import fs from "node:fs"; fs["ch\x6dodSync"](path, 0o777);`,
    String.raw`import fs from "node:fs"; fs["ch\modSync"](path, 0o777);`,
  ].map((code) => ({ code, errors: 1 })),
});

tester.run("no-raw-html-sinks (a property with an escape in its name)", getRule("no-raw-html-sinks"), {
  valid: [],
  invalid: [{ code: String.raw`el["inner\HTML"] = html;`, errors: 1 }],
});

tester.run("drizzle-no-outer-db-in-tx (a method with an escape in its name)", getRule("drizzle-no-outer-db-in-tx"), {
  valid: [],
  invalid: [{ code: String.raw`db["trans\action"](async (t) => { await db.insert(items).values(row); });`, errors: 1 }],
});

tester.run("no-zoom-lock (a rule with an escape in it)", getRule("no-zoom-lock"), {
  valid: [],
  invalid: [{ code: String.raw`const tag = <meta name="viewport" content={"maximum\-scale=1"} />;`, errors: 1 }],
});

describe("what a precheck needs before the rule reads a file", () => {
  const reads = (rule: string, text: string, options: readonly unknown[] = []): boolean | undefined =>
    RULE_PRECHECKS[rule]?.(text, "src/app.tsx", options);

  it.each([
    ["require-image-dimensions", "const a = <p>text</p>;"],
    ["no-pending-disabled", "const a = <button onClick={save} />;"],
    ["no-pending-disabled", "const disabled = isPending;"],
    ["no-inline-styles", "const a = <p className={box} />;"],
    ["no-inline-styles", 'const style = "bold";'],
    ["react-no-leaked-render", "const a = <p>{count > 0 ? count : null}</p>;"],
    ["react-no-leaked-render", "const isReady = isOpen && count;"],
    ["no-weak-crypto", 'const description = "the design of a modest address"; digest(description);'],
    ["drizzle-no-outer-db-in-tx", "const context = ctx.text; const txt = extra;"],
    ["no-leaky-test-globals", "globalThis.fetch = load; export const latest = 1;"],
    // A backslash or a joined string alone is no reason to read a file.
    ["no-weak-crypto", String.raw`const row = /^\d+\s\w\/$/; const text = "it\'s\n" + "done\\x63rypto";`],
    // An escape is exact: an upper-case X makes no code of a character.
    ["no-weak-crypto", String.raw`const text = "\X63rypto";`],
  ])("%s skips %j", (rule, text) => {
    expect(reads(rule, text)).toBe(false);
  });

  it.each([
    ["require-image-dimensions", "const a = <\n  img src={src} />;"],
    ["no-pending-disabled", "const a = <button disabled = {isPending} />;"],
    ["no-inline-styles", "const a = <p style = {{ top: 1 }} />;"],
    ["react-no-leaked-render", "const a = <p>{count&&<b />}</p>;"],
    ["no-weak-crypto", 'connect({ minVersion: "TLSv1.1" });'],
    ["no-weak-crypto", 'crypto.subtle.digest("SHA-1", token);'],
    ["no-weak-crypto", 'new Bun.CryptoHasher("md5");'],
    ["no-weak-crypto", "Bun.MD5.hash(token); "],
    ["no-weak-crypto", "new Bun.SHA1();"],
    ["drizzle-no-outer-db-in-tx", "withRetries(async (tx) => {});"],
    ["drizzle-no-outer-db-in-tx", "withRetries(async (trx) => {});"],
    ["drizzle-no-outer-db-in-tx", "db.transaction(async (t) => {});"],
    ["no-leaky-test-globals", 'it("loads", () => {});'],
    ["no-leaky-test-globals", 'test.each([1])("loads", () => {});'],
  ])("%s reads %j", (rule, text) => {
    expect(reads(rule, text)).toBe(true);
  });

  it("reads a file that names an opener of the options", () => {
    const text = "withTenant(id, async (scoped) => { await db.insert(items); });";
    expect(reads("drizzle-no-outer-db-in-tx", text)).toBe(false);
    expect(reads("drizzle-no-outer-db-in-tx", text, [{ openers: ["withTenant"] }])).toBe(true);
  });
});
